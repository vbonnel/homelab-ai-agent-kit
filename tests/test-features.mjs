#!/usr/bin/env node
// Tests for `kit features` (lib/features.mjs): the true status of every feature, read from git.
// Run with: node --test tests/test-features.mjs
// Throwaway git projects driven by the real kit commands: no network ("GitHub" is a bare folder).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KIT = join(KIT_DIR, 'bin/kit');
const read = (...p) => readFileSync(join(KIT_DIR, ...p), 'utf8');

function project({ agentkit } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'kit-feat-'));
  const P = join(root, 'proj');
  mkdirSync(join(P, 'scripts'), { recursive: true });
  const env = {
    ...process.env, KIT_CONF: join(root, 'no-config'), KIT_STATE_DIR: join(root, 'state'),
    KIT_PORT_FIRST: '31000', KIT_PORT_LAST: '31900',
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  };
  delete env.KIT_PORT_BASE;
  writeFileSync(join(P, 'scripts/test.sh'), '#!/usr/bin/env bash\necho ok\n');
  writeFileSync(join(P, '.gitignore'), '.env\n');
  if (agentkit) writeFileSync(join(P, '.agentkit'), agentkit);
  const git = (...args) => execFileSync('git', ['-C', P, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  const kit = (args, cwd = P) => spawnSync('bash', [KIT, ...args], { cwd, env, encoding: 'utf8' });
  const must = (args, cwd) => { const r = kit(args, cwd); assert.equal(r.status, 0, `kit ${args.join(' ')}: ${r.stdout}${r.stderr}`); return r.stdout; };
  const wt = (name) => join(P, '.claude/worktrees', name);
  // A work copy whose spec has this status (null: no spec yet)
  const open = (name, status, title = `Title of ${name}`, idea = '') => {
    must(['start', name]);
    if (status === null) return;
    mkdirSync(join(wt(name), 'specs'), { recursive: true });
    writeFileSync(join(wt(name), `specs/${name}.md`), `# ${title}\n\nStatus: ${status}\n${idea && `Idea: ${idea}\n`}Size: small\n`);
    writeFileSync(join(wt(name), `${name}.txt`), `${name} ${Math.random()}\n`);
    must(['save', name], wt(name));
  };
  // Built and merged with the real kit, the spec still saying "ready to merge" as it does today
  const merge = (name, idea) => { open(name, 'ready to merge', undefined, idea); must(['merge-anyway', name]); return git('rev-parse', 'HEAD'); };
  const undo = (hash) => { git('revert', '-m', '1', '--no-edit', hash); return git('rev-parse', 'HEAD'); };
  const features = () => JSON.parse(must(['features', '--json'])).features;
  const state = (name) => features().find((f) => f.name === name)?.state;
  return { root, P, env, git, kit, must, wt, open, merge, undo, features, state };
}

// ------------------------------------------------------------------ finished features ---

test('a merged feature is live since its merge, whatever its spec still says', () => {
  const p = project();
  const hash = p.merge('dark-mode');
  assert.match(readFileSync(join(p.P, 'specs/dark-mode.md'), 'utf8'), /Status: ready to merge/);
  const [f] = p.features();
  assert.equal(f.state, 'live');
  assert.equal(f.title, 'Title of dark-mode');
  assert.equal(f.since, p.git('log', '-1', '--format=%cI', hash));
});

test('an undone feature is undone; undoing the undo makes it live again', () => {
  const p = project();
  const undoHash = p.undo(p.merge('dark-mode'));
  assert.equal(p.state('dark-mode'), 'undone');
  p.git('revert', '--no-edit', undoHash);
  assert.equal(p.state('dark-mode'), 'live');
});

test('undoing one feature leaves the others live', () => {
  const p = project();
  const first = p.merge('dark-mode');
  p.merge('big-buttons');
  p.undo(first);
  assert.equal(p.state('dark-mode'), 'undone');
  assert.equal(p.state('big-buttons'), 'live');
});

test('a feature built again under the same name after an undo is live, and listed once', () => {
  const p = project();
  p.undo(p.merge('dark-mode'));
  p.merge('dark-mode');
  assert.deepEqual(p.features().map((f) => [f.name, f.state]), [['dark-mode', 'live']]);
});

test('a spec saved without a merge is unknown, never live; a note without a status is not a feature', () => {
  const p = project();
  mkdirSync(join(p.P, 'specs'));
  writeFileSync(join(p.P, 'specs/by-hand.md'), '# By hand\n\nStatus: ready to merge\n');
  writeFileSync(join(p.P, 'specs/backlog.md'), '# Backlog\n\n- [ ] later: something\n');
  writeFileSync(join(p.P, 'specs/design-notes.md'), '# Design notes\n\nJust text.\n');
  p.git('add', '-A');
  p.git('commit', '-q', '-m', 'by hand');
  assert.deepEqual(p.features().map((f) => [f.name, f.state]), [['by-hand', 'unknown']]);
});

// ----------------------------------------------------------------------- idea numbers ---

test('a feature keeps the number of its idea: open, live, undone', () => {
  const p = project();
  const idea = () => p.features().map((f) => [f.state, f.idea, f.title]);
  p.open('dark-mode', 'plan ready', 'Dark mode', 'W-17');
  assert.deepEqual(idea(), [['waiting', 'W-17', 'Dark mode']]);
  assert.match(p.must(['features']), /dark-mode \(Dark mode\) \[W-17\]/);
  p.must(['merge-anyway', 'dark-mode']);
  assert.deepEqual(idea(), [['live', 'W-17', 'Dark mode']]);
  p.undo(p.git('rev-parse', 'HEAD'));
  assert.deepEqual(idea(), [['undone', 'W-17', 'Dark mode']], 'its spec is gone from the project: read from its merge');
});

test('the number given at the start counts before the spec is written, and the spec says it after', () => {
  const p = project();
  const open = () => p.features().map((f) => [f.name, f.state, f.idea]);
  p.must(['start', 'dark-mode', '--idea', 'W-17']);
  assert.deepEqual(open(), [['dark-mode', 'in-progress', 'W-17']]);
  mkdirSync(join(p.wt('dark-mode'), 'specs'), { recursive: true });
  writeFileSync(join(p.wt('dark-mode'), 'specs/dark-mode.md'), '# Dark mode\n\nStatus: planning\nIdea: W-18\n');
  assert.deepEqual(open(), [['dark-mode', 'in-progress', 'W-18']]);
  assert.equal(p.git('-C', p.wt('dark-mode'), 'status', '--short', '.kit'), '', 'it is never saved with the project');
});

test('a wrong idea number never stops the work', () => {
  const p = project();
  for (const [name, ...args] of [['a', '--idea', 'last week'], ['b', '--idea'], ['c', '--anyway', '--idea', 'HO-3']]) assert.equal(p.kit(['start', name, ...args]).status, 0, name);
  assert.deepEqual(Object.fromEntries(p.features().map((f) => [f.name, f.idea])), { a: undefined, b: undefined, c: 'HO-3' });
});

test('no idea without a number in the spec, and only a number counts', () => {
  const p = project();
  p.merge('plain');
  p.merge('words', 'the one of last week');
  p.merge('brackets', '[HO-3]');
  p.merge('left-over', '<only when the request starts with an idea number, e.g. [W-17]: W-17. Otherwise leave this line out>');
  assert.deepEqual(Object.fromEntries(p.features().map((f) => [f.name, f.idea])), { plain: undefined, words: undefined, brackets: 'HO-3', 'left-over': undefined });
});

test('Claude and Codex are told to write the number down', () => {
  for (const file of ['claude/skills/feature/SKILL.md', 'codex/AGENTS.md']) assert.match(read(file), /`Idea: W-17`/, file);
  assert.match(read('claude/skills/feature/spec-template.md'), /^Idea: /m);
});

// ------------------------------------------------------------------- open work copies ---

test('an open work copy is in progress, or waits for the owner on the plan or the merge', () => {
  const p = project();
  p.open('no-spec', null);
  p.open('planned', 'planning');
  p.open('built', 'building');
  p.open('tested', 'tests passed');
  p.open('plan-asked', 'plan ready');
  p.open('merge-asked', 'ready to merge (two notes)');
  const got = Object.fromEntries(p.features().map((f) => [f.name, [f.state, f.waitingFor]]));
  assert.deepEqual(got, {
    'no-spec': ['in-progress', undefined], planned: ['in-progress', undefined], built: ['in-progress', undefined],
    tested: ['in-progress', undefined], 'plan-asked': ['waiting', 'plan'], 'merge-asked': ['waiting', 'merge'],
  });
});

test('a live feature opened again shows the open work, once', () => {
  const p = project();
  p.merge('dark-mode');
  p.open('dark-mode', 'building');
  assert.deepEqual(p.features().map((f) => [f.name, f.state]), [['dark-mode', 'in-progress']]);
});

test('kit features asked inside a work copy answers for the real project', () => {
  const p = project();
  p.merge('dark-mode');
  p.open('next-one', 'building');
  const inside = JSON.parse(p.must(['features', '--json'], p.wt('next-one')));
  assert.deepEqual(inside, JSON.parse(p.must(['features', '--json'])));
});

// -------------------------------------------------------------- merged but to publish ---

test('PUBLISH=push: to publish until the merge is pushed', () => {
  const p = project({ agentkit: 'PUBLISH=push\n' });
  const remote = join(p.root, 'github.git');
  execFileSync('git', ['init', '-q', '--bare', remote]);
  p.git('remote', 'add', 'origin', remote);
  p.merge('dark-mode');
  assert.equal(p.state('dark-mode'), 'to-publish', 'never pushed');
  p.git('push', '-q', 'origin', 'main');
  assert.equal(p.state('dark-mode'), 'live');
  p.merge('big-buttons');
  assert.equal(p.state('big-buttons'), 'to-publish');
  assert.equal(p.state('dark-mode'), 'live');
});

test('PUBLISH=push: a push to an address typed by hand is seen too, without asking GitHub all the time', () => {
  const p = project({ agentkit: 'PUBLISH=push\n' });
  const remote = join(p.root, 'github.git');
  const asked = join(p.P, '.kit/asked-github');
  execFileSync('git', ['init', '-q', '--bare', remote]);
  p.git('remote', 'add', 'origin', remote);
  p.git('push', '-q', 'origin', 'main');
  assert.ok(!existsSync(asked), 'nothing waits for a push: not asked');
  p.merge('dark-mode');
  assert.equal(p.state('dark-mode'), 'to-publish');
  p.git('push', '-q', `file://${remote}`, 'main');
  assert.equal(p.state('dark-mode'), 'to-publish', 'asked a moment ago');
  utimesSync(asked, new Date(0), new Date(0));
  assert.equal(p.state('dark-mode'), 'live');
  p.merge('big-buttons');
  p.git('remote', 'set-url', 'origin', join(p.root, 'nowhere.git'));
  utimesSync(asked, new Date(0), new Date(0));
  assert.equal(p.state('big-buttons'), 'to-publish', 'no answer: what git knew stays');
});

test('PUBLISH=manual: to publish until kit published, and an undo has to be published too', () => {
  const p = project({ agentkit: 'PUBLISH=manual\n' });
  const hash = p.merge('dark-mode');
  assert.equal(p.state('dark-mode'), 'to-publish');
  p.must(['published']);
  assert.equal(p.state('dark-mode'), 'live');
  p.undo(hash);
  const f = p.features()[0];
  assert.deepEqual([f.state, f.undone], ['to-publish', true], 'the old version still runs');
  p.must(['published']);
  assert.equal(p.state('dark-mode'), 'undone');
});

test('PUBLISH=manual: undone before it was ever published is simply undone', () => {
  const p = project({ agentkit: 'PUBLISH=manual\n' });
  p.undo(p.merge('dark-mode'));
  assert.equal(p.state('dark-mode'), 'undone');
});

test('kit published refuses in a project that does not publish by hand', () => {
  for (const agentkit of [undefined, 'PUBLISH=push\n']) {
    const p = project({ agentkit });
    const r = p.kit(['published']);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /PUBLISH=manual/);
  }
});

test('PUBLISH with a comment after it, as in the README, is understood', () => {
  const p = project({ agentkit: 'PUBLISH=manual   # live after scripts/deploy.sh\n' });
  p.merge('dark-mode');
  assert.equal(p.state('dark-mode'), 'to-publish');
  p.must(['published']);
  assert.equal(p.state('dark-mode'), 'live');
});

test('an unknown PUBLISH value is an error, not a wrong status', () => {
  const p = project({ agentkit: 'PUBLISH=github\n' });
  const r = p.kit(['features']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /PUBLISH=github/);
});

// -------------------------------------------------------------------------- the command ---

test('kit features: plain words, what waits for the owner first; long lists are cut unless --all', () => {
  const p = project();
  assert.match(p.must(['features']), /No features yet/);
  for (let i = 1; i <= 12; i++) p.merge(`change-${i}`);
  p.open('merge-asked', 'ready to merge');
  const out = p.must(['features']);
  assert.ok(out.indexOf('Waiting for your yes') < out.indexOf('Live'), out);
  assert.match(out, /merge-asked .*merge/);
  assert.match(out, /Live \(12\)/);
  assert.match(out, /change-12 /);
  assert.doesNotMatch(out, /change-1 /);
  assert.match(out, /2 older .*--all/);
  assert.match(p.must(['features', '--all']), /change-1 /);
  assert.notEqual(p.kit(['features', '--jsno']).status, 0, 'a typo is not ignored');
});

test('kit features changes nothing in the project', () => {
  const p = project();
  p.merge('dark-mode');
  p.open('next-one', 'building');
  const picture = () => [p.git('status', '--porcelain'), p.git('for-each-ref'), p.git('worktree', 'list')].join('\n');
  const before = picture();
  p.must(['features']);
  p.must(['features', '--json']);
  assert.equal(picture(), before);
});

test('/feature marks its own approval of the plan; settings, help and README know the commands', () => {
  assert.match(read('claude/skills/feature/SKILL.md'), /`Plan approved: by the agent, <date>` and\s+`Status: approved`/);
  const s = JSON.parse(read('claude/settings.json')).permissions;
  for (const rule of ['Bash(kit features)', 'Bash(kit features *)']) assert.ok(s.allow.includes(rule), rule);
  assert.ok(s.ask.includes('Bash(kit published*)'));
  const help = spawnSync('bash', [KIT, 'help'], { encoding: 'utf8' }).stdout;
  for (const c of ['kit features', 'kit published']) {
    assert.ok(help.includes(c), `help: ${c}`);
    assert.ok(read('README.md').includes(c), `README: ${c}`);
  }
  assert.ok(read('README.md').includes('PUBLISH=manual'));
});

test('Codex is told the same statuses: none that reads as waiting for the owner, but when blocked', () => {
  const rules = read('codex/AGENTS.md');
  for (const line of ['`planning`', '`approved`', '`building`', '`review pass 1`', '`merging`', 'kit iterate block']) assert.ok(rules.includes(line), line);
  for (const file of ['codex/AGENTS.md', 'claude/skills/iterate/SKILL.md']) assert.doesNotMatch(read(file), /plan ready|ready to merge/, file);
});

// -------------------------------------------------------------- the kit's own folder ---

test('the kit brings no .agentkit to the machines: a folder with one counts as a project', () => {
  const kit = join(import.meta.dirname, '..');
  const git = (...args) => spawnSync('git', ['-C', kit, ...args], { encoding: 'utf8' });
  assert.equal(git('ls-files', '.agentkit').stdout, '', 'not in the repository');
  assert.equal(git('check-ignore', '-q', '.agentkit').status, 0, 'a local one is never added by accident');
});
