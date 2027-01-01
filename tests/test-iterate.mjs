// `kit iterate`: the agent reviews in one or two passes and approves exactly one version.
// What happens from the merge on: test-iterate-merge.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { project as anyProject, read } from './helpers/iterate-project.mjs';

const project = (options) => anyProject({ ports: '39000', ...options });

// ------------------------------------------------------------------------------- passes ---

test('first pass is enough: approved, merged without a question, handed over', () => {
  const p = project();
  p.built('search');
  assert.match(p.pass('search', 1, { fixed: 2 }), /Next: kit iterate approve/);
  p.no(['iterate', 'begin', '2'], 'search', /nothing significant/);
  assert.match(p.must(['iterate', 'approve'], 'search'), /APPROVED by the agent/);
  assert.match(p.must(['merge', 'search']), /MERGED: 'search'[\s\S]*NEXT: .*kit iterate handover search/);
  const out = p.must(['iterate', 'handover', 'search', '--live', 'ok', 'opened the page: the box is there']);
  const hash = p.git('rev-parse', 'HEAD').slice(0, 9);
  for (const line of [`Merged: version ${hash}`, 'Live: live, checked: opened the page', 'Pass 1: 2 fixed, 0 significant left, reviewed by code, qa', 'Pass 2: skipped', `Undo: git revert -m 1 ${hash}`, 'EVIDENCE: ']) assert.ok(out.includes(line), `${line}\n${out}`);
  assert.equal(p.feature('search').state, 'live');
});

test('a pass starts only from a saved, complete feature whose tests pass', () => {
  const p = project();
  p.must(['start', 'search']); p.spec('search'); p.change('search');
  p.no(['iterate', 'begin', '1'], 'search', /tests have not run/);
  p.must(['test'], 'search');
  writeFileSync(join(p.wt('search'), 'more.txt'), 'x\n');
  p.no(['iterate', 'begin', '1'], 'search', /unsaved/);
  p.must(['save', 'more'], 'search');
  p.no(['iterate', 'begin', '1'], 'search', /changed since the last kit test: more\.txt/);
  p.change('search', 'broken');
  assert.notEqual(p.kit(['test'], 'search').status, 0);
  p.no(['iterate', 'begin', '1'], 'search', /last kit test failed/);
  p.no(['iterate', 'begin', '1'], undefined, /inside the work copy/);
});

test('files tested before they were saved count as tested', () => {
  const p = project();
  p.must(['start', 'search']); p.spec('search');
  writeFileSync(join(p.wt('search'), 'new.txt'), 'x\n');
  p.must(['test'], 'search'); p.must(['save', 'build'], 'search');
  assert.match(p.must(['iterate', 'begin', '1'], 'search'), /PASS 1 OPEN/);
});

test('the reviewer gets the request, the checks and the changes; pass 2 judges before it reads the first conclusions', () => {
  const p = project();
  p.built('search', { Review: 'PASS-ONE-SAID-THIS', Handover: 'HANDOVER-TEXT' });
  p.must(['iterate', 'begin', '1'], 'search');
  const file = (n, name) => readFileSync(join(p.wt('search'), `.kit/pass-${n}/${name}`), 'utf8');
  for (const text of ['Say so when nothing matches', 'Nothing found shows a message']) assert.ok(file(1, 'brief.md').includes(text), text);
  assert.match(file(1, 'changes.diff'), /\+search/);
  p.findings('search', ['- P1 | significant | left | qa | THE-LIST-IS-SILENT | needs a second look']);
  p.must(['iterate', 'end', '--reviewers', 'code,qa', '--fixed', '0', '--remaining', '1', 'EMPTY-LIST-STAYS-SILENT'], 'search');
  p.must(['iterate', 'begin', '2'], 'search');
  for (const f of ['brief.md', 'changes.diff']) assert.doesNotMatch(file(2, f), /PASS-ONE-SAID-THIS|HANDOVER-TEXT|EMPTY-LIST-STAYS-SILENT|THE-LIST-IS-SILENT/, f);
  assert.match(file(2, 'brief.md'), /own findings first[\s\S]*earlier\.md/);
  assert.match(file(2, 'earlier.md'), /EMPTY-LIST-STAYS-SILENT[\s\S]*PASS-ONE-SAID-THIS/);
});

test('a second pass only when something significant is left, and never a third, also in a resumed session', () => {
  const p = project();
  p.built('search');
  p.no(['iterate', 'begin', '2'], 'search', /Pass 1 comes first/);
  assert.match(p.pass('search', 1, { fixed: 1, remaining: 1 }), /Next: kit iterate begin 2/);
  p.no(['iterate', 'approve'], 'search', /1 significant issue/);
  const first = p.must(['iterate', 'begin', '2'], 'search').match(/checkpoint (\w+)/)[1];
  // the session is cut here: another one goes on with the same pass and the same checkpoint
  assert.match(p.must(['iterate', 'status'], 'search'), /2 of 2 passes[\s\S]*Pass 2 \(open\)/);
  p.change('search', 'fix.txt'); p.must(['test'], 'search');
  assert.ok(p.must(['iterate', 'begin', '2'], 'search').includes(`OPEN ALREADY: go on with it (checkpoint ${first})`));
  p.findings('search', ['- P2 | significant | fixed | qa | the list is silent | test "says so"']);
  p.must(['iterate', 'end', '--reviewers', 'qa', '--fixed', '1', '--remaining', '0'], 'search');
  for (const n of ['1', '2', '3']) assert.notEqual(p.kit(['iterate', 'begin', n], 'search').status, 0, n);
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.deepEqual(p.record('search').runs[0].passes.map((x) => [x.n, x.state]), [[1, 'done'], [2, 'done']]);
});

test('something significant left after pass 2: blocked, not merged; the owner\'s answer gets one focused pass', () => {
  const p = project();
  p.built('search');
  p.no(['iterate', 'answered', 'x'], 'search', /Not needed/);
  p.pass('search', 1, { remaining: 1 });
  assert.match(p.pass('search', 2, { remaining: 1 }), /no pass is left.*kit iterate block/);
  p.no(['iterate', 'begin', '3'], 'search', /Never a third/);
  p.must(['iterate', 'block', 'which list should be searched?'], 'search');
  assert.deepEqual([p.feature('search').state, p.feature('search').waitingFor, p.feature('search').blocked], ['waiting', 'blocked', 'which list should be searched?']);
  assert.match(p.must(['features']), /Blocked, needs you \(1\)\n.*search.* - which list should be searched\?/);
  p.no(['merge', 'search'], undefined, /Not merged/);
  assert.ok(existsSync(p.wt('search')));
  p.must(['iterate', 'answered', 'the first one'], 'search');
  p.spec('search'); p.change('search', 'answer.txt'); p.must(['test'], 'search');
  p.pass('search', 1, { by: 'qa' });
  p.no(['iterate', 'begin', '2'], 'search', /./);
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.equal(p.record('search').rounds.length, 0, 'an answer is not a revision round');
});

test('a review that did not take place is said, never assumed', () => {
  const p = project({ agents: '# Rules\n\nInternet-facing: yes - the public site\n' });
  p.built('search');
  p.must(['iterate', 'begin', '1'], 'search');
  const end = (by) => ['iterate', 'end', ...by, '--fixed', '0', '--remaining', '0'];
  p.no(end([]), 'search', /no review by code, qa, security/);
  p.no(end(['--reviewers', 'code,qa']), 'search', /no review by security/);
  p.no(end(['--reviewers', 'code,qa,me']), 'search', /Unknown reviewer "me"/);
  p.no(['iterate', 'end', '--reviewers', 'code,qa,security', '--fixed', 'some', '--remaining', '0'], 'search', /--fixed <number>/);
  p.must(end(['--reviewers', 'code,qa,security']), 'search');
});

test('a pass that breaks the tests is undone alone: the earlier work and the notes stay, the lost work can be found', () => {
  const p = project();
  p.built('search');
  p.must(['iterate', 'begin', '1'], 'search');
  p.onMain('other.txt', 'from another session\n');
  p.git('-C', p.wt('search'), 'merge', '-q', '-m', 'bring in main', 'main');
  p.change('search', 'broken'); p.change('search', 'app.txt', 'spoiled\n');
  p.spec('search', { Review: 'pass 1: the repair failed', 'Acceptance checks': '- [x] Typing filters the list. proof: test "filters"\n- [x] The repair holds. proof: test "broken"' });
  writeFileSync(join(p.wt('search'), 'not-saved.txt'), 'x\n');
  assert.notEqual(p.kit(['test'], 'search').status, 0);
  p.no(['iterate', 'end', '--reviewers', 'code,qa', '--fixed', '1', '--remaining', '0'], 'search', /last kit test failed|unsaved/);
  p.no(['iterate', 'undo', '--remaining', '0'], 'search', /no review by code, qa/); // undone is not a way around the review
  const out = p.must(['iterate', 'undo', '--reviewers', 'code,qa', '--remaining', '0', 'only a detail, its repair broke the tests'], 'search');
  const at = (f) => join(p.wt('search'), f);
  assert.deepEqual([existsSync(at('broken')), existsSync(at('not-saved.txt')), readFileSync(at('app.txt'), 'utf8'), existsSync(at('search.txt'))], [false, false, 'hello\n', true]);
  assert.match(readFileSync(at('specs/search.md'), 'utf8'), /the repair failed/);
  assert.equal(p.git('show', `${out.match(/kept in version (\w+)/)[1]}:not-saved.txt`), 'x');
  assert.equal(p.git('for-each-ref', '--format=x', 'refs/kit/undone/'), 'x', 'git never cleans it up');
  p.no(['iterate', 'approve'], 'search', /the last kit test failed/);
  p.must(['test'], 'search');
  p.no(['iterate', 'approve'], 'search', /not proved: The repair holds/); // ticked in the pass that is gone
  p.spec('search'); p.must(['save', 'proofs again'], 'search');
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.ok(existsSync(join(p.P, 'other.txt')), 'the work of the other session is not taken back by the merge');
});

test('the owner changes the request after a clean pass, or answers a blocker then: one focused pass', () => {
  const p = project();
  p.built('search'); p.pass('search', 1);
  p.change('search', 'asked.txt'); p.must(['test'], 'search');
  p.no(['iterate', 'approve'], 'search', /asked by the owner: kit iterate answered/);
  p.must(['iterate', 'answered', 'also search the notes'], 'search');
  p.no(['iterate', 'approve'], 'search', /no review pass yet/);
  p.pass('search', 1, { by: 'qa' });
  p.must(['iterate', 'block', 'the address of the printer'], 'search');
  p.spec('search'); p.must(['save', 'answered: no change needed'], 'search');
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.equal(p.record('search').rounds.length, 0);
});

test('something significant is left: not one more pass on the agent\'s word that the owner spoke', () => {
  const p = project();
  p.built('search'); p.pass('search', 1, { remaining: 1 });
  p.no(['iterate', 'answered', 'go on'], 'search', /a pass is left/);
  p.pass('search', 2, { remaining: 1 });
  p.no(['iterate', 'answered', 'go on'], 'search', /the owner was not told/);
});

test('blocked in the middle of a conflict: nothing half done is saved', () => {
  const p = project();
  p.built('search'); p.change('search', 'app.txt', 'mine\n'); p.onMain('app.txt', 'theirs\n');
  assert.throws(() => p.git('-C', p.wt('search'), 'merge', 'main'));
  p.no(['iterate', 'block', 'which one?'], 'search', /half resolved/);
  p.git('-C', p.wt('search'), 'merge', '--abort');
  p.must(['iterate', 'block', 'which one?'], 'search');
});

test('blocked before the plan is written: shown with the reason all the same', () => {
  const p = project();
  p.must(['start', 'search']);
  p.must(['iterate', 'block', 'which list?'], 'search');
  assert.equal(p.feature('search').blocked, 'which list?');
});

// ----------------------------------------------------------------------------- approval ---

test('an approval needs proof of each check, a way back, a summary, and the owner for a database change', () => {
  const p = project();
  p.built('search', { 'Acceptance checks': '- [x] Filters. proof: test "a"\n- [x] Says so when empty\n- [ ] Works on a phone', Undo: '', Handover: '' }, 'Database change: yes - a new column\nPermission: none needed');
  p.no(['iterate', 'approve'], 'search', /no review pass yet/);
  p.pass('search', 1);
  const { all } = p.no(['iterate', 'approve'], 'search', /NOT APPROVED/);
  for (const why of [/not proved: Works on a phone/, /ticked without "proof: \.\.\.": Says so when empty/, /how to undo/, /no summary/, /Permission/]) assert.match(all, why);
  for (const none of ['', ' none', ' none needed.', ' not needed', ' <what the owner allowed>']) {
    p.spec('search', {}, `Database change: yes - a new column\nPermission:${none}\nRestart needed after merge: no`); p.must(['save', 'notes'], 'search');
    p.no(['iterate', 'approve'], 'search', /a database change/);
  }
  p.spec('search', {}, 'Database change: yes - a new column\nPermission: "yes, go on", the owner, 2027-01-01');
  p.must(['save', 'notes'], 'search');
  p.must(['iterate', 'approve'], 'search'); // notes in specs/ need no new test or review
});

test('the template\'s own words are no way back and no summary', () => {
  const p = project();
  const part = (h) => read('claude/skills/feature/spec-template.md').split(`## ${h}\n`)[1].split('\n## ')[0];
  p.built('search', { Undo: part('Undo'), Handover: part('Handover') }); p.pass('search', 1);
  assert.match(p.no(['iterate', 'approve'], 'search', /how to undo/).all, /no summary/);
});

test('what the kit notes itself can\'t be noted by hand', () => {
  const p = project();
  p.approved('search'); p.change('search', 'extra.txt');
  const version = p.git('rev-parse', 'feature/search');
  for (const args of [['note', 'search', 'combined', version], ['note', 'search', 'attempt', '4'], ['started', 'search'], ['gate', 'search'], ['feedback', 'search']]) p.no(['iterate', ...args], 'search', /for kit itself/);
  assert.equal(p.no(['merge', 'search'], undefined, /has changed since/).status, 14);
});

test('no approval, no merge: exit 14, and the project is untouched', () => {
  const p = project();
  p.built('search');
  const r = p.no(['merge', 'search'], undefined, /no approval is recorded[\s\S]*kit iterate begin 1[\s\S]*kit merge-anyway search/);
  assert.equal(r.status, 14);
  assert.deepEqual(p.merges(), []);
  assert.ok(existsSync(p.wt('search')));
});

test('an approval counts for one version only', () => {
  const p = project();
  p.approved('search');
  p.change('search', 'extra.txt');
  assert.equal(p.no(['merge', 'search'], undefined, /has changed since/).status, 14);
  p.must(['test'], 'search');
  p.no(['iterate', 'approve'], 'search', /changed since the review: extra\.txt/);
  p.no(['iterate', 'recheck', 'looks fine'], 'search', /Only after a merge that failed/);
});

test('what is saved in the work copy while the merge runs its tests is not merged', () => {
  const p = project({ testSh: 'echo run >> "$RUNS"; if [ "$(wc -l < "$RUNS")" = 2 ]; then echo sneaked > late.txt; git add late.txt; git commit -q -m late; fi' });
  p.approved('search');
  assert.equal(p.no(['merge', 'search'], undefined, /has changed since/).status, 14);
  assert.deepEqual(p.merges(), []);
});

test('nor when the project got a new version in the same moment', () => {
  const p = project({ testSh: 'echo run >> "$RUNS"; if [ "$(wc -l < "$RUNS")" = 2 ]; then echo sneaked > late.txt; git add late.txt; git commit -q -m late; echo x > "$REAL/other.txt"; git -C "$REAL" add other.txt; git -C "$REAL" commit -q -m other; fi' });
  p.approved('search');
  assert.equal(p.no(['merge', 'search'], undefined, /has changed since/).status, 14);
  assert.deepEqual(p.merges(), []);
});

test('the owner can have it merged as it is; the record says so', () => {
  const p = project();
  p.built('search');
  p.must(['merge-anyway', 'search']);
  assert.match(p.must(['iterate', 'handover', 'search', '--live', 'none']), /on the owner's word/);
  p.no(['merge', '--owner-ok', 'search'], undefined, /Usage/);
});

test('a work copy and a plan from the older kit can go on: the record starts at the first pass', () => {
  const p = project();
  p.built('search');
  rmSync(join(p.P, '.kit/iterate'), { recursive: true });
  const file = join(p.wt('search'), 'specs/search.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('Status: building', 'Status: ready to merge'));
  p.must(['save', 'old status'], 'search');
  assert.deepEqual([p.feature('search').state, p.feature('search').waitingFor], ['waiting', 'merge']);
  p.pass('search', 1); p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
});

test('a damaged record stops the merge instead of giving the passes again', () => {
  const p = project();
  p.approved('search');
  writeFileSync(join(p.P, '.kit/iterate/search.json'), '{ "runs": [');
  p.no(['iterate', 'begin', '1'], 'search', /can't be read/);
  assert.equal(p.no(['merge', 'search'], undefined, /can't be read/).status, 14);
});
