// `kit undo` and `kit redo` when something is in the way: nothing half done, cut runs, old records; and the same rules for
// Claude and Codex. Throwaway projects, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT, read } from './helpers/iterate-project.mjs';
import { project as anyProject } from './helpers/undo-project.mjs';

const project = (options) => anyProject({ ports: '44500', ...options });

// --------------------------------------------------------------------- nothing half done ---

test('what can\'t be undone changes nothing: overlap, unsaved edits, wrong or missing name, inside a work copy', () => {
  const p = project();
  p.merge('search', 'one\n'); p.merge('other', 'two\n');
  const same = (args, why, code) => {
    const before = [p.head(), p.runs(), p.live(), p.git('status', '--porcelain')];
    const r = p.no(args, undefined, why);
    if (code) assert.equal(r.status, code, r.all);
    assert.deepEqual([p.head(), p.runs(), p.live(), p.git('status', '--porcelain')], before);
  };
  same(['undo', 'search'], /OVERLAP[\s\S]*app\.txt/, 3);
  assert.equal(existsSync(join(p.P, '.git/REVERT_HEAD')), false);
  same(['undo'], /last feature[^\n]*other/i);
  same(['undo', 'nothing'], /nothing/);
  same(['undo', 'other', '--force'], /--force/);
  same(['undo', '../other'], /Not the name/);
  writeFileSync(join(p.P, 'app.txt'), 'edited by the owner\n');
  same(['undo', 'other'], /app\.txt/, 7);
  p.git('checkout', '--', 'app.txt');
  p.must(['start', 'next']);
  p.no(['undo', 'other'], 'next', /real project/);
  // put back over later work: the same
  p.must(['undo', 'other']); p.onMain('app.txt', 'three\n');
  same(['redo', 'other'], /OVERLAP[\s\S]*app\.txt/, 3);
  p.onMain('app.txt', 'one\n');
  p.must(['undo', 'search']);
  assert.equal(p.live(), 'hello\n');
});

test('without a name: an undo that is not finished is named first', () => {
  const p = project();
  p.merge('search', 'one\n'); p.merge('other', 'two\n');
  p.must(['undo', 'other']);
  const r = p.no(['undo'], undefined, /other/);
  assert.match(r.all, /not finished[^\n]*other[\s\S]*last feature[^\n]*search/i);
  assert.match(p.must(['status']), /other\n[^\n]*live app was not looked at/);
});

test('one at a time with a merge: waits, then gives up with nothing changed', async () => {
  const p = project();
  p.merge();
  const before = p.head();
  const holder = spawn('flock', [join(p.P, '.git/kit-merge.lock'), 'sh', '-c', 'echo held; exec sleep 30'], { stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  await new Promise((ok) => holder.stdout.once('data', ok));
  try {
    const r = spawnSync('bash', [KIT, 'undo', 'search'], { cwd: p.P, env: { ...p.env, KIT_MERGE_WAIT: '1' }, encoding: 'utf8' });
    assert.equal(r.status, 11, r.stdout + r.stderr);
    assert.equal(p.head(), before);
  } finally { process.kill(-holder.pid); }
});

test('cut short after the code was changed: to finish, also without a live step, and for a put-back', () => {
  const p = project({ script: null });
  p.merge();
  // The run ends right after its git revert: everything after it is cut off
  const cut = (action) => {
    const bin = join(p.root, 'bin');
    mkdirSync(bin, { recursive: true });
    const real = spawnSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
    writeFileSync(join(bin, 'git'), `#!/usr/bin/env bash\n"${real}" "$@"; code=$?\nfor a in "$@"; do [ "$a" != revert ] || kill -9 $PPID; done\nexit $code\n`, { mode: 0o755 });
    spawnSync('bash', [KIT, action, 'search'], { cwd: p.P, env: { ...p.env, PATH: `${bin}:${p.env.PATH}` } });
  };
  const before = p.head();
  cut('undo');
  assert.notEqual(p.head(), before);
  assert.deepEqual([p.state(), p.feature('search').unchecked], ['to-publish', true]);
  assert.match(p.must(['status']), /search\n[^\n]*not looked at/);
  assert.match(p.must(['undo', 'search']), /only the live app is left/);
  p.look('ok');
  cut('redo');
  assert.deepEqual([p.state(), p.feature('search').unchecked], ['to-publish', true], 'not called live: no live step ran');
  assert.match(p.must(['status']), /search\n[^\n]*not looked at/);
  p.must(['redo', 'search']); p.look('ok');
  assert.equal(p.state(), 'live');
});

test('by hand in a project that is published by a step: still not undone before a look', () => {
  const p = project({ agentkit: 'PUBLISH=manual\n' });
  const hash = p.merge(); p.must(['published']);
  p.git('revert', '-m', '1', '--no-edit', hash); p.must(['published']);
  assert.deepEqual([p.state(), p.feature('search').unchecked], ['to-publish', true]);
});

test('improved again after an undone improvement: the same name twice, and it can still go out', () => {
  const p = project();
  p.merge('search', 'one\n');
  const round = (text) => { const copy = p.must(['start', '--feedback', 'search']).match(/WORKCOPY: .*\/(.*)/)[1]; p.spec(copy, {}, 'Database change: no'); p.change(copy, 'app.txt', text); p.must(['merge-anyway', copy]); p.look('ok', 'seen', copy); return copy; };
  p.must(['undo', round('two\n')]);
  const again = round('three\n');
  p.must(['undo', again]); p.must(['undo', 'search']);
  assert.equal(p.live(), 'hello\n');
});

// ------------------------------------------------------------------------------ the record ---

test('a feature without a record, and one whose name is open again', () => {
  const p = project();
  p.merge(); rmSync(join(p.P, '.kit/iterate'), { recursive: true });
  p.must(['undo', 'search']);
  assert.notEqual(p.state(), 'undone');
  p.must(['start', 'search']);
  p.look('ok');
  p.must(['iterate', 'stats']);
  p.must(['discard', 'search']);
  assert.equal(p.state(), 'undone');
  // A record repaired by hand without its runs: the others are still listed
  writeFileSync(join(p.P, '.kit/iterate/search.json'), '{ "name": "search" }');
  p.must(['redo', 'search', '--script-safe']);
  assert.equal(p.state(), 'live');
});

test('the evidence page and the numbers follow', () => {
  const p = project();
  p.approved('search', {}, 'Database change: no'); p.must(['merge', 'search']); p.look('ok', 'the box is there');
  p.must(['undo', 'search']);
  assert.match(p.must(['iterate', 'status', 'search']), /Next: look at the live app[\s\S]*handover search/);
  const page = () => readFileSync(join(p.P, '.kit/runs/search/review/index.html'), 'utf8');
  p.look('ok', 'the box is gone');
  assert.match(page(), /Taken out after this result[\s\S]*the box is gone[\s\S]*<h2>Result<\/h2>[\s\S]*the box is there/, 'the newest first, the result of the merge stays');
  assert.equal(JSON.parse(p.must(['iterate', 'stats', '--json'])).after.withoutRevision, 0);
  p.must(['redo', 'search']); p.look('ok', 'the box is back');
  assert.match(page(), /Put back after this result[\s\S]*the box is back/);
  assert.doesNotMatch(page(), /the box is gone/);
});

// -------------------------------------------------------------------------- Claude and Codex ---

test('Claude and Codex: the same steps, the same permissions, and no bare git revert', () => {
  const skill = read('claude/skills/feature/SKILL.md').split(/^## Undo/m)[1];
  for (const text of ['kit undo <name>', 'kit redo <name>', 'kit iterate handover <name> --live', '--script-safe', '--code-only', 'Not finished yet', 'Put back: the feature is live again', 'Nothing runs from this project']) assert.ok(skill.includes(text), text);
  assert.doesNotMatch(skill, /run `git revert/);
  assert.match(read('codex/AGENTS.md'), /"Undo" in\s+`\/opt\/agent-kit\/claude\/skills\/feature\/SKILL\.md`/);
  const rules = JSON.parse(read('claude/settings.json')).permissions;
  for (const c of ['undo', 'redo']) {
    assert.ok(rules.allow.includes(`Bash(kit ${c} *)`), c);
    assert.match(read('codex/agent-kit.rules'), new RegExp(`\\["kit", "${c}"\\],\\s+decision = "allow"`));
    assert.ok(read('README.md').includes(`\`kit ${c} <name>\``), c);
    assert.ok(spawnSync('bash', [KIT, 'help'], { encoding: 'utf8' }).stdout.includes(`kit ${c} <name>`), c);
  }
  assert.ok(rules.ask.includes('Bash(git push *)'), 'a push stays the owner\'s');
});
