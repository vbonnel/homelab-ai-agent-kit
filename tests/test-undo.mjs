// `kit undo` and `kit redo`: the live app goes back with the code, and nobody says "undone" before the live app was
// looked at. Throwaway projects driven by the real kit commands, no network. What goes wrong on the way: test-undo-safe.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { finished, project as anyProject, PUT_LIVE } from './helpers/undo-project.mjs';

const project = (options) => anyProject({ ports: '44000', ...options });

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
  p.spec('search-2', {}, 'Database change: no'); p.change('search-2', 'app.txt', 'two\n'); p.must(['merge-anyway', 'search-2']); p.look('ok', 'seen', 'search-2');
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
  p.must(['start', 'search']); p.spec('search', {}, 'Database change: no');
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

test('a script that the project got later puts the feature live too; one that was removed later is no failed undo', () => {
  const p = project({ script: null });
  p.merge('search', 'new\n'); p.look('none');
  p.afterMerge(PUT_LIVE);
  p.must(['undo', 'search', '--code-only']);
  assert.notEqual(p.state(), 'undone', 'the script was left out');
  p.no(['iterate', 'handover', 'search', '--live', 'none'], undefined, /live app/);
  p.must(['undo', 'search']); p.look('ok');
  p.merge('other', 'other\n'); p.look('ok', 'seen', 'other');
  p.git('rm', '-q', 'scripts/after-merge.sh'); p.git('commit', '-q', '-m', 'restarted by hand from now on');
  assert.match(p.must(['undo', 'other']), /there is no scripts\/after-merge\.sh/);
  p.look('to-publish', 'the owner restarts it', 'other');
  assert.equal(p.feature('other').byOwner, true);
});

test('undone where nothing ran stays undone when the project goes live, or is published, later', () => {
  const p = project({ script: null });
  p.merge('search', 'new\n'); p.look('none'); p.must(['undo', 'search']);
  assert.equal(p.state(), 'undone');
  p.afterMerge(PUT_LIVE);
  assert.equal(p.state(), 'undone');
  const q = project({ agentkit: 'PUBLISH=manual\n', script: null });
  q.merge(); q.must(['undo', 'search']);
  assert.equal(q.state(), 'undone', 'the live app never had it');
  q.must(['published']);
  assert.equal(q.state(), 'undone');
});

test('a live step next to a separate publication: a failure names a step that is possible, and the script counts before the first publication', () => {
  const p = project({ agentkit: 'PUBLISH=manual\n' });
  p.merge();
  p.must(['undo', 'search', '--code-only']);
  assert.notEqual(p.state(), 'undone', 'after-merge.sh had put it live here');
  p.must(['undo', 'search']); p.look('ok');
  p.merge('other'); p.must(['published']);
  p.down(true);
  const r = p.no(['undo', 'other'], undefined, /NOT LIVE/);
  assert.doesNotMatch(r.all.match(/NEXT: .*/)[0], /to-publish/);
  assert.match(r.all, /NEXT: [^\n]*--live failed/);
  p.look('failed', 'does not start', 'other');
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

test('no change of data in the plan is said; without a clear no, the script has to be read first', () => {
  const p = project();
  p.merge('search', 'a\n', 'Database change: no');
  assert.match(p.must(['undo', 'search']), /DATA: [^\n]*no change/);
  for (const [name, header] of [['silent', ''], ['vague', 'Database change: new column tags'], ['template', 'Database change: no | yes - <what changes>']]) {
    const before = p.merge(name, `${name}\n`, header);
    assert.equal(p.no(['undo', name], undefined, /--script-safe/).status, 15, name);
    assert.equal(p.head(), before);
    assert.match(p.must(['undo', name, '--script-safe']), /DATA: [^\n]*does not say/);
  }
});
