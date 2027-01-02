// `kit undo` and `kit redo`: the live app goes back with the code, and nobody says "undone" before the live app was
// looked at. Throwaway projects driven by the real kit commands, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT, project as anyProject, read } from './helpers/iterate-project.mjs';

// The project of the request: scripts/after-merge.sh copies the app to a live folder next to it. It fails while
// a file `down` is there. Every run is a line in $RUNS
const PUT_LIVE = 'echo run >> "$RUNS"; [ ! -e "$REAL/../down" ] || { echo "the service does not start"; exit 5; }; mkdir -p "$REAL/../live" && cp app.txt "$REAL/../live/app.txt"';
function project({ script = PUT_LIVE, ...options } = {}) {
  const p = anyProject({ ports: '44000', ...options });
  if (script) p.afterMerge(script);
  const merge = (name = 'search', text = `app with ${name}\n`, header = '') => {
    p.must(['start', name]);
    p.spec(name, {}, header);
    p.change(name, 'app.txt', text);
    p.kit(['merge-anyway', name]);
    return p.git('rev-parse', 'HEAD');
  };
  const live = () => readFileSync(join(p.root, 'live/app.txt'), 'utf8');
  const runs = () => (existsSync(p.env.RUNS) ? readFileSync(p.env.RUNS, 'utf8').trim().split('\n').length : 0);
  const down = (yes) => (yes ? writeFileSync(join(p.root, 'down'), '') : rmSync(join(p.root, 'down')));
  const look = (live_, how = 'opened the app', name = 'search') => p.must(['iterate', 'handover', name, '--live', live_, how]);
  // What the owner reads: never "undone" while the live app was not seen
  const list = () => p.must(['features']);
  const state = (name = 'search') => p.feature(name).state;
  const head = () => p.git('rev-parse', 'HEAD');
  return { ...p, merge, live, runs, down, look, list, state, head };
}
const finished = /^Undone \(/m;

// ------------------------------------------------------------------------- the undo ---

test('undo: the live folder has the old version, and it is undone once somebody looked', () => {
  const p = project();
  const hash = p.merge();
  p.look('ok');
  assert.equal(p.live(), 'app with search\n');
  const out = p.must(['undo', 'search']);
  assert.equal(p.live(), 'hello\n', 'the earlier version is live');
  assert.equal(readFileSync(join(p.P, 'app.txt'), 'utf8'), 'hello\n');
  assert.match(out, /NEXT: look at the live app[\s\S]*kit iterate handover search --live/);
  assert.doesNotMatch(out, /\bundone\b/i, 'not said before the look');
  assert.deepEqual([p.state(), p.feature('search').undone, p.feature('search').unchecked], ['to-publish', true, true]);
  assert.doesNotMatch(p.list(), finished);
  assert.match(p.list(), /Undo to finish[\s\S]*search.*not looked at/);
  p.no(['iterate', 'handover', 'search', '--live', 'ok'], undefined, /Say how/);
  assert.match(p.look('ok', 'the page has no search box'), /UNDONE: search[\s\S]*the page has no search box[\s\S]*kit redo search/);
  assert.equal(p.state(), 'undone');
  assert.match(p.list(), finished);
  // Nothing is removed from the history: the merge, and its undo after it
  assert.equal(p.git('log', '-1', '--format=%b').includes(`This reverts commit ${hash}`), true);
  assert.equal(p.git('merge-base', '--is-ancestor', hash, 'HEAD'), '');
});

test('after-merge.sh fails during the undo: said plainly, never "undone", finished later without a second revert', () => {
  const p = project();
  p.merge(); p.look('ok');
  p.down(true);
  const r = p.no(['undo', 'search'], undefined, /NOT LIVE/);
  assert.equal(r.status, 13);
  assert.match(r.all, /the service does not start/);
  assert.doesNotMatch(r.all, /\bundone\b/i);
  assert.equal(p.live(), 'app with search\n', 'the live app still has the feature');
  assert.deepEqual([p.state(), p.feature('search').waitingFor, p.feature('search').undone], ['waiting', 'blocked', true]);
  assert.match(p.list(), /Blocked, needs you[\s\S]*search.*live app/);
  assert.doesNotMatch(p.list(), finished);
  for (const live of ['none', 'to-publish']) p.no(['iterate', 'handover', 'search', '--live', live], undefined, /after-merge\.sh failed/);
  assert.match(p.look('failed', 'the old page does not open'), /NOT UNDONE LIVE: search[\s\S]*the old page does not open/);
  assert.match(p.feature('search').blocked, /the old page does not open/);
  const before = p.head();
  p.down(false);
  p.must(['undo', 'search']);
  assert.equal(p.head(), before, 'the code was back already');
  assert.equal(p.live(), 'hello\n');
  assert.notEqual(p.state(), 'undone', 'the older look no longer counts');
  p.look('ok');
  assert.equal(p.state(), 'undone');
  const runs = p.runs();
  assert.match(p.must(['undo', 'search']), /ALREADY/);
  assert.deepEqual([p.head(), p.runs()], [before, runs], 'nothing left to do: nothing done');
});

test('put back: the feature is live again, said the same way, also when that fails', () => {
  const p = project();
  p.merge(); p.look('ok');
  p.no(['redo', 'search'], undefined, /not taken out|nothing to put back/i);
  p.must(['undo', 'search']); p.look('ok');
  p.down(true);
  assert.equal(p.no(['redo', 'search'], undefined, /NOT LIVE/).status, 13);
  assert.equal(p.live(), 'hello\n');
  assert.deepEqual([p.state(), p.feature('search').waitingFor, p.feature('search').undone], ['waiting', 'blocked', undefined]);
  p.down(false);
  assert.match(p.must(['redo', 'search']), /NEXT: look at the live app/);
  assert.equal(p.live(), 'app with search\n');
  assert.deepEqual([p.state(), p.feature('search').unchecked], ['live', true]);
  assert.match(p.look('ok', 'the box is there'), /BACK LIVE: search[\s\S]*the box is there/);
  assert.deepEqual([p.state(), p.feature('search').unchecked], ['live', undefined]);
  p.must(['undo', 'search']);
  assert.equal(p.live(), 'hello\n');
  assert.notEqual(p.state(), 'undone', 'the look at the first undo is not a look at this one');
});

test('a look that finds a problem after a script that worked: the live step runs again', () => {
  const p = project();
  p.merge(); p.look('ok');
  p.must(['undo', 'search']); p.look('failed', 'the box is still there');
  assert.equal(p.feature('search').waitingFor, 'blocked');
  // A failed undo is not a feature that is in
  assert.doesNotMatch(p.kit(['merge', 'search']).all, /ALREADY MERGED/);
  p.no(['start', '--feedback', 'search'], undefined, /is not merged/);
  assert.match(p.must(['iterate', 'stats']), /search: 0 round\(s\), undo to finish/);
  const [runs, head] = [p.runs(), p.head()];
  p.must(['undo', 'search']);
  assert.deepEqual([p.runs(), p.head()], [runs + 1, head]);
});

test('a feature that was improved: newest first, back oldest first, and what is still in is said', () => {
  const p = project();
  p.merge('search', 'one\n'); p.look('ok');
  p.must(['start', '--feedback', 'search']);
  p.spec('search-2'); p.change('search-2', 'app.txt', 'two\n'); p.must(['merge-anyway', 'search-2']); p.look('ok', 'seen', 'search-2');
  p.no(['undo', 'search'], undefined, /First: kit undo search-2/);
  p.no(['undo'], undefined, /last feature: kit undo search-2[^\n]*then: kit undo search\)/);
  assert.match(p.must(['undo', 'search-2']), /STILL IN: search\b/);
  assert.equal(p.live(), 'one\n');
  assert.doesNotMatch(p.must(['undo', 'search']), /STILL IN/);
  assert.equal(p.live(), 'hello\n');
  p.no(['redo', 'search-2'], undefined, /First: kit redo search\n/);
  p.must(['redo', 'search']); p.must(['redo', 'search-2']);
  assert.equal(p.live(), 'two\n');
});

// ------------------------------------------------------------------ other ways to go live ---

test('published by a separate step: not undone before it, and the kit neither pushes nor deploys', () => {
  const p = project({ agentkit: 'PUBLISH=manual\n', script: null });
  p.merge(); p.must(['published']);
  const published = p.git('rev-parse', 'refs/kit/published');
  assert.match(p.must(['undo', 'search']), /separate step/);
  assert.equal(p.git('rev-parse', 'refs/kit/published'), published);
  assert.deepEqual([p.state(), p.feature('search').undone], ['to-publish', true]);
  for (const live of ['ok', 'none']) p.no(['iterate', 'handover', 'search', '--live', live, 'looks good'], undefined, /separate step/);
  assert.match(p.look('to-publish'), /NOT UNDONE LIVE YET: search/);
  assert.doesNotMatch(p.list(), finished);
  p.must(['published']);
  assert.deepEqual([p.state(), p.feature('search').unchecked], ['to-publish', true], 'the step is done since, and nobody looked yet');
  assert.doesNotMatch(p.list(), finished);
  p.look('ok');
  assert.deepEqual([p.state(), p.feature('search').unchecked], ['undone', undefined]);
});

test('published by a push: the undo waits for the push of the owner', () => {
  const p = project({ agentkit: 'PUBLISH=push\n', script: null });
  p.merge();
  p.git('update-ref', 'refs/remotes/origin/main', 'main'); // what a push does here
  p.must(['undo', 'search']);
  assert.deepEqual([p.state(), p.feature('search').undone], ['to-publish', true]);
  p.git('update-ref', 'refs/remotes/origin/main', 'main');
  assert.notEqual(p.state(), 'undone', 'nobody looked yet');
  p.look('ok');
  assert.equal(p.state(), 'undone');
  // Never pushed: the live app never had it
  p.merge('other'); p.must(['undo', 'other']);
  assert.equal(p.state('other'), 'undone');
});

test('no after-merge.sh: said, and the restart of the owner keeps it from being undone', () => {
  const p = project({ script: null });
  p.merge();
  assert.match(p.must(['undo', 'search']), /no scripts\/after-merge\.sh/);
  assert.notEqual(p.state(), 'undone');
  p.look('to-publish', 'the owner restarts it');
  assert.deepEqual([p.state(), p.feature('search').byOwner, p.feature('search').undone], ['to-publish', true, true]);
  p.look('ok', 'restarted, the box is gone');
  assert.equal(p.state(), 'undone');
});

test('nothing runs from the project: undone with the code, no look needed', () => {
  const p = project({ script: null });
  p.merge(); p.look('none');
  p.must(['undo', 'search']);
  assert.equal(p.state(), 'undone');
});

test('a revert by hand in a project with a live step is not called undone; kit undo finishes it', () => {
  const p = project();
  const hash = p.merge(); p.look('ok');
  p.git('revert', '-m', '1', '--no-edit', hash);
  assert.equal(p.live(), 'app with search\n');
  assert.notEqual(p.state(), 'undone');
  const before = p.head();
  p.must(['undo', 'search']);
  assert.deepEqual([p.head(), p.live()], [before, 'hello\n']);
  p.look('ok');
  assert.equal(p.state(), 'undone');
});

test('the feature that brought after-merge.sh itself: nothing puts the earlier app live, and that is said', () => {
  const p = project({ script: null });
  p.must(['start', 'search']); p.spec('search');
  mkdirSync(join(p.wt('search'), 'scripts'), { recursive: true });
  writeFileSync(join(p.wt('search'), 'scripts/after-merge.sh'), `#!/usr/bin/env bash\n${PUT_LIVE}\n`, { mode: 0o755 });
  p.change('search', 'app.txt', 'new\n');
  p.must(['merge-anyway', 'search']);
  assert.equal(p.live(), 'new\n');
  const r = p.no(['undo', 'search'], undefined, /NOT LIVE: scripts\/after-merge\.sh came with the feature/);
  assert.equal(r.status, 13);
  assert.equal(p.feature('search').waitingFor, 'blocked');
  p.no(['iterate', 'handover', 'search', '--live', 'none'], undefined, /after-merge\.sh/);
});

// ------------------------------------------------------------------------------ the data ---

test('a feature that changed data: nothing runs before the script was read, and what stays changed is said', () => {
  const p = project();
  const start = p.merge('search', 'new\n', 'Database change: yes - a column "tags" in table notes'); p.look('ok');
  const r = p.no(['undo', 'search'], undefined, /--script-safe[\s\S]*--code-only/);
  assert.equal(r.status, 15);
  assert.match(r.all, /a column "tags" in table notes/);
  assert.deepEqual([p.head(), p.runs(), p.live()], [start, 1, 'new\n'], 'nothing was changed');
  const out = p.must(['undo', 'search', '--code-only']);
  assert.equal(p.runs(), 1, 'the script did not run');
  assert.match(out, /STAYS CHANGED: a column "tags"/);
  assert.notEqual(p.state(), 'undone');
  p.must(['undo', 'search', '--script-safe']);
  assert.deepEqual([p.runs(), p.live()], [2, 'hello\n']);
  assert.match(p.look('ok'), /a column "tags" in table notes/);
  assert.equal(p.no(['redo', 'search'], undefined, /--script-safe/).status, 15);
});

test('no change of data in the plan, or no word about it: said as it is', () => {
  const p = project();
  p.merge('search', 'a\n', 'Database change: no');
  assert.match(p.must(['undo', 'search']), /DATA: [^\n]*no change/);
  p.merge('other', 'b\n');
  assert.match(p.must(['undo', 'other']), /DATA: [^\n]*does not say/);
});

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
});

test('the evidence page and the numbers follow', () => {
  const p = project();
  p.approved('search'); p.must(['merge', 'search']); p.look('ok', 'the box is there');
  p.must(['undo', 'search']);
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
  for (const text of ['kit undo <name>', 'kit redo <name>', 'kit iterate handover <name> --live', '--script-safe', '--code-only']) assert.ok(skill.includes(text), text);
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
