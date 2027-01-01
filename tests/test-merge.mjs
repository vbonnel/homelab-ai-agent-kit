// `kit merge` when several things happen at once: one merge at a time, only what was tested goes
// live, and a failed restart is said clearly. Throwaway projects in a temp folder, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'bin/kit');

// A project whose tests run `testSh`. $RUNS counts the test runs, $REAL is the real project.
function project(testSh, { ports = '32000', ...more } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'kit-merge-'));
  const P = join(root, 'proj');
  mkdirSync(join(P, 'scripts'), { recursive: true });
  const env = {
    ...process.env, KIT_CONF: join(root, 'no-config'), KIT_STATE_DIR: join(root, 'state'),
    KIT_PORT_FIRST: ports, KIT_PORT_LAST: String(Number(ports) + 900), RUNS: join(root, 'runs'), REAL: P,
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid', ...more,
  };
  delete env.KIT_PORT_BASE;
  writeFileSync(join(P, 'scripts/test.sh'), `#!/usr/bin/env bash\necho run >> "$RUNS"\n${testSh}\n`);
  writeFileSync(join(P, '.gitignore'), '.env\n');
  writeFileSync(join(P, 'app.txt'), 'hello\n');
  const git = (...args) => execFileSync('git', ['-C', P, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'first');
  const kit = (args, cwd = P) => spawnSync('bash', [KIT, ...args], { cwd, env, encoding: 'utf8' });
  const kitAsync = (args) => new Promise((done) => {
    execFile('bash', [KIT, ...args], { cwd: P, env, encoding: 'utf8' },
      (err, stdout, stderr) => done({ status: err ? err.code : 0, stdout, stderr }));
  });
  const wt = (name) => join(P, '.claude/worktrees', name);
  const feature = (name, file) => {
    const s = kit(['start', name]);
    assert.equal(s.status, 0, s.stdout + s.stderr);
    writeFileSync(join(wt(name), file), `${name}\n`);
    assert.equal(kit(['save', name], wt(name)).status, 0);
  };
  const runs = () => (existsSync(env.RUNS) ? readFileSync(env.RUNS, 'utf8').trim().split('\n').length : 0);
  const afterMerge = (body) => {
    writeFileSync(join(P, 'scripts/after-merge.sh'), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(P, 'scripts/after-merge.sh'), 0o755);
    git('add', '-A'); git('commit', '-q', '-m', 'after-merge');
  };
  return { P, env, git, kit, kitAsync, wt, feature, runs, afterMerge, lock: join(P, '.git/kit-merge.lock') };
}
const all = (m) => m.stdout + m.stderr;
const MOVE = 'n=$(wc -l < "$RUNS"); echo "$n" > "$REAL/other-$n.txt"; git -C "$REAL" add -A . ":!.claude"; git -C "$REAL" commit -q -m "other $n"';

test('two merges at the same time: the second is tested on top of the first', async () => {
  // Each one passes alone; together they are broken
  const p = project('sleep 1; ! { [ -f a.txt ] && [ -f b.txt ]; }');
  p.feature('one', 'a.txt'); p.feature('two', 'b.txt');
  const m = await Promise.all([p.kitAsync(['merge-anyway', 'one']), p.kitAsync(['merge-anyway', 'two'])]);
  assert.deepEqual(m.map((x) => x.status).sort(), [0, 4], m.map(all).join('\n----\n'));
  assert.equal(p.git('log', '--format=%s', '--grep=^Feature: ').trim().split('\n').length, 1);
  assert.match(m.map(all).join('\n'), /being merged/);
});

test('the real project changes while the tests run: tested again, then merged', () => {
  const p = project(`if [ "$(wc -l < "$RUNS")" = 1 ]; then ${MOVE}; fi`, { ports: '33000' });
  p.feature('one', 'a.txt');
  const m = p.kit(['merge-anyway', 'one']);
  assert.equal(m.status, 0, all(m));
  assert.equal(p.runs(), 2);
  assert.match(all(m), /changed while the tests ran/);
  assert.ok(existsSync(join(p.P, 'a.txt')) && existsSync(join(p.P, 'other-1.txt')));
});

test('the real project never stops changing: nothing is merged, the work copy stays', () => {
  const p = project(MOVE, { ports: '34000' });
  p.feature('one', 'a.txt');
  const m = p.kit(['merge-anyway', 'one']);
  assert.equal(m.status, 12, all(m));
  assert.equal(p.runs(), 3);
  assert.equal(existsSync(join(p.P, 'a.txt')), false);
  assert.ok(existsSync(p.wt('one')));
});

test('unsaved changes that appear during the tests stop the merge', () => {
  const p = project('echo edited >> "$REAL/app.txt"', { ports: '35000' });
  p.feature('one', 'a.txt');
  const m = p.kit(['merge-anyway', 'one']);
  assert.equal(m.status, 7, all(m));
  assert.equal(existsSync(join(p.P, 'a.txt')), false);
});

test('another merge takes too long: exit 11, nothing merged', async () => {
  const p = project('true', { ports: '36000', KIT_MERGE_WAIT: '1' });
  p.feature('one', 'a.txt');
  const holder = spawn('flock', [p.lock, 'sh', '-c', 'echo held; exec sleep 30'], { stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  await new Promise((ok) => holder.stdout.once('data', ok));
  try {
    const m = p.kit(['merge-anyway', 'one']);
    assert.equal(m.status, 11, all(m));
    assert.equal(p.runs(), 0);
    assert.ok(existsSync(p.wt('one')));
  } finally { process.kill(-holder.pid); }
});

test('scripts/after-merge.sh fails: merged, but said not live (exit 13), with the undo', () => {
  const p = project('true', { ports: '37000' });
  p.afterMerge('echo "restart failed"; exit 5');
  p.feature('one', 'a.txt');
  const m = p.kit(['merge-anyway', 'one']);
  assert.equal(m.status, 13, all(m));
  assert.match(m.stdout, /MERGED, BUT NOT LIVE: 'one'/);
  assert.match(m.stdout, /UNDO: /);
  assert.ok(existsSync(join(p.P, 'a.txt')));
  assert.equal(existsSync(p.wt('one')), false);
});

test('a program left running by after-merge.sh does not keep the lock', () => {
  const p = project('true', { ports: '38000' });
  p.afterMerge('sleep 20 >/dev/null 2>&1 & echo $! > "$RUNS.pid"');
  p.feature('one', 'a.txt');
  const m = p.kit(['merge-anyway', 'one']);
  try {
    assert.equal(m.status, 0, all(m));
    assert.match(m.stdout, /MERGED: 'one'/);
    assert.equal(spawnSync('flock', ['-n', p.lock, 'true']).status, 0);
  } finally { process.kill(Number(readFileSync(`${p.env.RUNS}.pid`, 'utf8'))); }
});
