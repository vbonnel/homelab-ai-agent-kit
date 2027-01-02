// From the agent's approval on: the merge when the project moves, a resumed session, the live result, the
// handover, the owner's feedback, the numbers; and the rules and permissions that go with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KIT, KIT_DIR, project as anyProject, read } from './helpers/iterate-project.mjs';

const project = (options) => anyProject({ ports: '39500', ...options });

// -------------------------------------------------------------------- the project moves on ---

test('the project changed since the review: merged when the two together pass the tests', () => {
  const p = project();
  p.approved('search');
  p.onMain('other.txt', 'x\n');
  p.must(['merge', 'search']);
  assert.ok(existsSync(join(p.P, 'other.txt')) && existsSync(join(p.P, 'search.txt')));
});

test('together they fail: repaired, looked at again, approved again, merged; the passes are not given back', () => {
  const p = project({ testSh: '! { [ -e search.txt ] && [ -e other.txt ] && [ ! -e repair.txt ]; }' });
  p.approved('search');
  p.onMain('other.txt', 'x\n');
  assert.equal(p.no(['merge', 'search'], undefined, /Tests failed/).status, 4);
  p.change('search', 'repair.txt'); p.must(['test'], 'search');
  p.no(['iterate', 'approve'], 'search', /changed since the review/);
  p.no(['iterate', 'begin', '2'], 'search', /nothing significant/);
  p.must(['iterate', 'recheck', 'repair and the other change, by qa'], 'search');
  p.change('search', 'more.txt'); p.must(['test'], 'search');
  p.no(['iterate', 'recheck', 'again'], 'search', /Only after a merge that failed/);
  p.git('-C', p.wt('search'), 'reset', '-q', '--hard', 'HEAD~1'); p.must(['test'], 'search');
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.deepEqual(p.record('search').runs[0].merges.map((m) => m.code), [4, 0]);
});

test('a conflict: exit 3, the repaired version needs its own look', () => {
  const p = project();
  p.built('search'); p.change('search', 'app.txt', 'mine\n'); p.must(['test'], 'search');
  p.pass('search', 1); p.must(['iterate', 'approve'], 'search');
  p.onMain('app.txt', 'theirs\n');
  assert.equal(p.no(['merge', 'search'], undefined, /OVERLAP/).status, 3);
  spawnSync('git', ['-C', p.wt('search'), 'merge', 'main'], { env: p.env });
  p.change('search', 'app.txt', 'both\n'); p.must(['test'], 'search');
  assert.equal(p.no(['merge', 'search'], undefined, /has changed since/).status, 14);
  p.must(['iterate', 'recheck', 'both texts are there'], 'search'); p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.equal(readFileSync(join(p.P, 'app.txt'), 'utf8'), 'both\n');
});

test('the project never stops changing (exit 12): the approval holds for the next try', () => {
  const p = project({ testSh: 'echo run >> "$RUNS"; n=$(wc -l < "$RUNS"); [ "$n" = 1 ] || [ "$n" -gt 4 ] || { echo "$n" > "$REAL/other-$n.txt"; git -C "$REAL" add "other-$n.txt"; git -C "$REAL" commit -q -m "other $n"; }' });
  p.approved('search');
  assert.equal(p.no(['merge', 'search'], undefined, /3 times in a row/).status, 12);
  p.must(['merge', 'search']);
  assert.equal(p.merges().length, 1);
});

test('unsaved changes in the project after it was brought in (exit 7): blocked, then merged without a new review', () => {
  const p = project({ testSh: 'echo run >> "$RUNS"; [ "$(wc -l < "$RUNS")" -ne 2 ] || echo draft >> "$REAL/app.txt"' });
  p.approved('search');
  p.onMain('other.txt', 'x\n');
  assert.equal(p.no(['merge', 'search'], undefined, /unsaved changes/).status, 7);
  p.must(['iterate', 'block', 'app.txt has unsaved changes'], 'search');
  assert.equal(p.no(['merge', 'search'], undefined, /unsaved|no approval/).status, 14);
  p.must(['save', '--main', 'my draft']);
  p.spec('search'); p.must(['save', 'the draft is saved'], 'search');
  p.must(['test'], 'search'); p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.equal(readFileSync(join(p.P, 'app.txt'), 'utf8'), 'hello\ndraft\n');
});

test('two approved merges at the same time: one waits for the other, both are merged', async () => {
  const p = project({ testSh: 'sleep 0.5' });
  p.approved('search'); p.approved('other');
  const run = (name) => new Promise((ok) => spawn('bash', [KIT, 'merge', name], { cwd: p.P, env: p.env, stdio: 'ignore' }).on('exit', ok));
  assert.deepEqual(await Promise.all([run('search'), run('other')]), [0, 0]);
  assert.deepEqual(p.merges().sort(), ['Feature: other', 'Feature: search']);
});

test('the other merge takes too long (exit 11): nothing is merged, the approval holds', async () => {
  const p = project();
  p.approved('search');
  const holder = spawn('flock', [join(p.P, '.git/kit-merge.lock'), 'sh', '-c', 'echo held; exec sleep 30'], { stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  try {
    await new Promise((ok) => holder.stdout.once('data', ok));
    p.env.KIT_MERGE_WAIT = '1';
    assert.equal(p.no(['merge', 'search'], undefined, /still running/).status, 11);
  } finally { process.kill(-holder.pid); }
  p.must(['merge', 'search']);
});

// ----------------------------------------------------------------------------- resuming ---

test('a session cut between the merge and the handover: kit status says what is left', () => {
  const p = project();
  p.merged('search');
  assert.match(p.must(['status']), /- search\n +merged, not handed over yet/);
  assert.match(p.must(['features']), /search.* - live result not checked yet/);
  p.must(['iterate', 'handover', 'search', '--live', 'ok', 'seen']);
  assert.doesNotMatch(p.must(['status']), /not handed over/);
  assert.doesNotMatch(p.must(['features']), /not checked/);
});

test('a session that resumes after the merge does not merge twice; an undone merge is not "already merged"', () => {
  const p = project();
  p.merged('search');
  const before = p.git('rev-parse', 'HEAD');
  assert.match(p.must(['merge', 'search']), /ALREADY MERGED: 'search'.*version \w+[\s\S]*UNDO: /);
  assert.equal(p.git('rev-parse', 'HEAD'), before);
  p.git('revert', '-m', '1', '--no-edit', before);
  p.no(['merge', 'search'], undefined, /No work copy/);
  for (const name of ['../iterate/search', 'Search', '']) p.no(['iterate', 'handover', name, '--live', 'none'], undefined, /Not the name/);
});

test('a merge cut short, then undone: said, and the work copy stays', () => {
  const p = project();
  p.approved('search');
  p.git('merge', '-q', '--no-ff', '-m', 'Feature: search', p.git('rev-parse', 'feature/search'));
  p.git('revert', '-m', '1', '--no-edit', 'HEAD');
  p.no(['merge', 'search'], undefined, /was merged, then undone/);
  assert.ok(existsSync(p.wt('search')));
});

test('an answer before the merge: the handover tells all the passes, and the evidence of each is kept', () => {
  const p = project();
  p.built('search'); p.pass('search', 1, { fixed: 3 });
  p.must(['iterate', 'answered', 'bigger'], 'search'); p.change('search', 'big.txt'); p.must(['test'], 'search'); p.pass('search', 1, { by: 'qa' });
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.match(p.must(['iterate', 'handover', 'search', '--live', 'none']), /Pass 1: 3 fixed[\s\S]*The owner said: bigger\n +Pass 1: 0 fixed/);
  for (const d of ['pass-1', 'pass-2']) assert.ok(existsSync(join(p.P, '.kit/runs/search', d, 'brief.md')), d);
});

test('a merge cut short before its restart is finished, not repeated', () => {
  const p = project();
  p.afterMerge('echo restarted >> "$RUNS"');
  p.approved('search'); p.approved('other');
  const tip = p.git('rev-parse', 'feature/search');
  p.git('merge', '-q', '--no-ff', '-m', 'Feature: search', tip);
  const hash = p.git('rev-parse', '--short', 'HEAD');
  p.must(['merge', 'other']);
  const out = p.must(['merge', 'search']);
  assert.match(out, /cut short/);
  assert.ok(out.includes(`git revert -m 1 ${hash}`), 'its own merge, not the last one');
  assert.deepEqual(p.merges().sort(), ['Feature: other', 'Feature: search']);
  assert.equal(readFileSync(p.env.RUNS, 'utf8'), 'restarted\nrestarted\n');
  assert.equal(existsSync(p.wt('search')), false);
});

test('a name used again starts over, also after a merge or a discard', () => {
  const p = project();
  p.merged('search');
  p.built('other'); p.pass('other', 1, { remaining: 1 }); p.must(['discard', 'other']);
  p.must(['start', 'other']);
  p.no(['merge', 'other'], undefined, /no approval is recorded/);
  assert.ok(existsSync(p.wt('other')), 'a new, empty work copy is not taken for a merged one');
  p.spec('other'); p.change('other'); p.must(['test'], 'other'); p.pass('other', 1);
  assert.equal(p.record('other').runs.length, 2);
  assert.ok(p.record('other').runs[0].discarded);
});

// ------------------------------------------------------------------------ the live result ---

test('a failed restart is never live: said at the merge, in kit features, until a check says it works', () => {
  const p = project();
  p.afterMerge('exit 5');
  p.approved('search');
  assert.equal(p.no(['merge', 'search'], undefined, /MERGED, BUT NOT LIVE/).status, 13);
  assert.deepEqual([p.feature('search').state, p.feature('search').waitingFor], ['waiting', 'blocked']);
  assert.match(p.must(['features']), /Blocked, needs you[\s\S]*not working live/);
  assert.match(p.must(['merge', 'search']), /ALREADY MERGED[\s\S]*NEXT: scripts\/after-merge\.sh failed/);
  for (const live of ['none', 'to-publish']) p.no(['iterate', 'handover', 'search', '--live', live], undefined, /after-merge\.sh failed/);
  assert.match(p.must(['iterate', 'handover', 'search', '--live', 'failed', 'the service does not start']), /NOT WORKING LIVE: the service does not start/);
  assert.match(p.feature('search').blocked, /the service does not start/);
  p.must(['iterate', 'handover', 'search', '--live', 'ok', 'restarted by hand, the page answers']);
  assert.equal(p.feature('search').state, 'live');
});

test('a repair makes the first version right too, and is not a round of the owner', () => {
  const p = project();
  p.afterMerge('test -e repair.txt');
  p.approved('search'); p.kit(['merge', 'search']);
  p.must(['iterate', 'handover', 'search', '--live', 'failed', 'does not start']);
  const copy = p.must(['start', '--feedback', 'search']).match(/WORKCOPY: .*\/(.*)/)[1];
  p.spec(copy); p.change(copy, 'repair.txt'); p.must(['test'], copy); p.pass(copy, 1, { by: 'qa' }); p.must(['iterate', 'approve'], copy); p.must(['merge', copy]);
  assert.match(p.must(['iterate', 'handover', copy, '--live', 'ok', 'it starts']), /Repaired: search/);
  assert.deepEqual([p.feature('search').state, p.feature(copy).state], ['live', 'live']);
  assert.equal(JSON.parse(p.must(['iterate', 'stats', '--json'])).after.withoutRevision, 1);
  p.must(['start', '--feedback', 'search']);
  assert.equal(JSON.parse(p.must(['iterate', 'stats', '--json'])).after.averageRounds, 1);
});

test('a restart that is the owner\'s: "to publish" until it is checked', () => {
  const p = project();
  p.merged('search');
  p.must(['iterate', 'handover', 'search', '--live', 'to-publish', 'the owner restarts it']);
  assert.equal(p.feature('search').state, 'to-publish');
  p.must(['iterate', 'handover', 'search', '--live', 'ok', 'restarted, the box is there']);
  assert.equal(p.feature('search').state, 'live');
});

test('published by a push: "to publish" until GitHub has it, then live by itself', () => {
  const p = project({ agentkit: 'PUBLISH=push\n' });
  p.merged('search');
  p.must(['iterate', 'handover', 'search', '--live', 'to-publish', 'once it is pushed']);
  assert.equal(p.feature('search').state, 'to-publish');
  p.git('update-ref', 'refs/remotes/origin/main', 'main'); // what a push does here
  assert.deepEqual([p.feature('search').state, p.feature('search').byOwner], ['live', undefined]);
  p.must(['iterate', 'handover', 'search', '--live', 'to-publish', 'pushed, the owner restarts it']);
  assert.deepEqual([p.feature('search').state, p.feature('search').byOwner], ['to-publish', true], 'said after the push: something else is left to the owner');
});

test('a separate publication: merged at once, "to publish" until it is published', () => {
  const p = project({ agentkit: 'PUBLISH=manual\n' });
  p.merged('search');
  p.no(['iterate', 'handover', 'search', '--live', 'ok', 'looks good'], undefined, /--live to-publish/);
  assert.match(p.must(['iterate', 'handover', 'search', '--live', 'to-publish']), /Live: Merged, to publish/);
  assert.equal(p.feature('search').state, 'to-publish');
  p.must(['published']);
  assert.deepEqual([p.feature('search').state, p.feature('search').unchecked], ['live', true], 'published: the older note no longer counts');
  p.must(['iterate', 'handover', 'search', '--live', 'ok', 'the site shows it']);
  assert.equal(p.feature('search').unchecked, undefined);
  assert.equal(p.feature('search').state, 'live');
});

test('a separate publication whose restart fails: blocked, and not called live before it is published', () => {
  const p = project({ agentkit: 'PUBLISH=manual\n' });
  p.afterMerge('exit 5');
  p.approved('search'); p.kit(['merge', 'search']);
  p.must(['iterate', 'handover', 'search', '--live', 'failed', 'the preview does not start']);
  assert.match(p.feature('search').blocked, /the preview does not start/);
  p.no(['iterate', 'handover', 'search', '--live', 'ok', 'fixed by hand'], undefined, /published by a separate step/);
  p.must(['published']);
  p.must(['iterate', 'handover', 'search', '--live', 'ok', 'the site shows it']);
  assert.equal(p.feature('search').state, 'live');
});

test('a live result is not claimed without saying how it was checked; nothing is handed over before a merge', () => {
  const p = project();
  p.approved('search');
  p.no(['iterate', 'handover', 'search', '--live', 'none'], undefined, /no recorded merge/);
  p.must(['merge', 'search']);
  p.no(['iterate', 'handover', 'search', '--live', 'ok'], undefined, /Say how/);
  p.no(['iterate', 'handover', 'search'], undefined, /Usage/);
});

test('the summary and the evidence can be read after the work copy is gone, at the same address', async () => {
  const p = project();
  p.approved('search', { Handover: '1. **Decisions I need to make**: None.\n2. **How to try it**: open the list.' });
  mkdirSync(join(p.wt('search'), '.kit/shots'), { recursive: true });
  writeFileSync(join(p.wt('search'), '.kit/shots/list.png'), 'png');
  p.must(['merge', 'search']); // `kit review` was forgotten: the merge makes the page
  const out = p.must(['iterate', 'handover', 'search', '--live', 'ok', 'opened it']);
  p.must(['iterate', 'handover', 'search', '--live', 'ok', 'opened it twice']);
  const file = out.match(/EVIDENCE: (.*)/)[1];
  const html = readFileSync(file, 'utf8');
  for (const text of ['<h2>Result</h2>', 'opened it twice', 'Decisions I need to make', 'How to try it', 'list.png', 'Pass 1: 0 fixed']) assert.ok(html.includes(text), text);
  assert.equal(html.match(/<h2>Result<\/h2>/g).length, 1);
  for (const f of ['pass-1/brief.md', 'test-output.txt', 'review/list.png']) assert.ok(existsSync(join(p.P, '.kit/runs/search', f)), f);

  const { startDocsServer } = await import('../lib/docs-serve.mjs');
  mkdirSync(join(p.P, 'docs/dist'), { recursive: true });
  const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
  const server = startDocsServer(join(p.P, 'docs/dist'), port, { host: '127.0.0.1' });
  try {
    await new Promise((ok) => server.once('listening', ok));
    const get = (path) => fetch(`http://127.0.0.1:${port}/_kit/review/${path}`);
    assert.match(await (await get('search/')).text(), /opened it twice/);
    assert.equal((await get('search/list.png')).status, 200);
    for (const secret of ['search/../test-output.txt', 'search/%2e%2e/test-output.txt', 'search/%2e%2e%2fpass-1%2fbrief.md', 'other/']) assert.equal((await get(secret)).status, 404, secret);
  } finally { server.close(); server.closeAllConnections(); }
});

// ----------------------------------------------------------------------------- feedback ---

test('feedback on a finished feature: linked, one focused pass, counted once however often it is asked', () => {
  const p = project();
  p.built('search', { start: ['search', '--idea', 'W-17'] }, 'Idea: W-17'); p.pass('search', 1); p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  p.must(['iterate', 'handover', 'search', '--live', 'ok', 'seen']);
  const start = () => p.must(['start', '--feedback', 'search']).match(/WORKCOPY: .*\/(.*)/)[1];
  assert.equal(start(), 'search-2');
  assert.equal(start(), 'search-2', 'the same batch, in a resumed session');
  assert.equal(p.record('search').rounds.length, 1);
  assert.deepEqual([p.feature('search-2').state, p.feature('search-2').idea], ['in-progress', 'W-17']);
  p.spec('search-2', { Request: 'Make the message bigger.' }, 'Improves: search'); p.change('search-2'); p.must(['test'], 'search-2');
  p.must(['iterate', 'begin', '1'], 'search-2');
  assert.match(readFileSync(join(p.wt('search-2'), '.kit/pass-1/brief.md'), 'utf8'), /Make the message bigger[\s\S]*It improves: Title of search[\s\S]*A search box/);
  p.findings('search-2', ['- P1 | significant | left | product | still too small | needs the owner']);
  assert.match(p.must(['iterate', 'end', '--reviewers', 'product', '--fixed', '0', '--remaining', '1'], 'search-2'), /no pass is left/);
  p.no(['iterate', 'begin', '2'], 'search-2', /one focused pass/);
  p.must(['discard', 'search-2']);
  // thrown away and started again: still the same batch
  const again = start();
  assert.equal(p.record('search').rounds.length, 1);
  p.spec(again); p.change(again); p.must(['test'], again); p.pass(again, 1, { by: 'qa' }); p.must(['iterate', 'approve'], again); p.must(['merge', again]);
  // an answer to the improved version counts on the original
  p.must(['start', '--feedback', again]);
  assert.deepEqual(p.record('search').rounds.map((r) => r.n), [1, 2]);
});

test('feedback needs a merged feature; a long name keeps its number; an older feature can get some too', () => {
  const p = project();
  p.built('search');
  p.no(['start', '--feedback', 'search'], undefined, /not merged/);
  p.no(['start', '--feedback', 'nothing'], undefined, /not merged/);
  const long = 'a-very-long-name-for-a-feature-of-forty-';
  p.must(['start', `${long}x`]);
  const name = long.slice(0, 39);
  p.spec(name); p.change(name); p.must(['merge-anyway', name]);
  rmSync(join(p.P, '.kit/iterate', `${name}.json`));
  const copy = p.must(['start', '--feedback', name]).match(/WORKCOPY: .*\/(.*)/)[1];
  assert.match(copy, /^a-very-long-name.*-2$/);
  assert.notEqual(copy, name);
});

// -------------------------------------------------------------------------------- stats ---

test('stats: rounds, share without a revision, passes, blockers, merges; no record is unknown, a follow-up is no feature', () => {
  const p = project();
  p.built('old'); p.must(['merge-anyway', 'old']); rmSync(join(p.P, '.kit/iterate/old.json'));
  p.merged('liked'); p.merged('improved');
  const copy = p.must(['start', '--feedback', 'improved']).match(/WORKCOPY: .*\/(.*)/)[1];
  p.spec(copy); p.change(copy); p.must(['test'], copy); p.pass(copy, 1, { by: 'qa' }); p.must(['iterate', 'approve'], copy); p.must(['merge', copy]);
  p.built('stuck'); p.must(['iterate', 'block', 'a password'], 'stuck'); p.kit(['merge', 'stuck']);
  const s = JSON.parse(p.must(['iterate', 'stats', '--json']));
  assert.deepEqual(s.features.map((f) => [f.name, f.rounds]).sort(), [['improved', 1], ['liked', 0]]);
  assert.deepEqual(s.before, { features: 1, averageRounds: null, withoutRevision: null });
  assert.deepEqual(s.after, { features: 2, averageRounds: 0.5, withoutRevision: 0.5 });
  assert.deepEqual([s.unknown, s.passes.first, s.passes.second, s.blockers, s.merges.done], [1, 3, 0, 1, 3]);
  const text = p.must(['iterate', 'stats']);
  assert.match(text, /Before .*unknown \(no record\)/);
  assert.match(text, /0\.5 revision rounds on average, 50 % without/);
  assert.equal(p.git('status', '--porcelain'), '', 'the records stay out of git');
});

// ------------------------------------------------------------------- rules and permissions ---

test('the skills leave every routine decision to the agent', () => {
  const feature = read('claude/skills/feature/SKILL.md');
  const iterate = read('claude/skills/iterate/SKILL.md');
  const codex = read('codex/AGENTS.md');
  assert.doesNotMatch(feature, /Here's the plan\. OK\?|Status: plan ready`,|waiting for your OK|IS the merge question/);
  assert.match(feature, /`iterate` skill|\*\*iterate\*\* skill/);
  const parts = ['Decisions I need to make', 'How to try it', 'What was built', 'What each pass improved', 'Open issues and suggestions'];
  const places = parts.map((h) => feature.indexOf(`**${h}**`));
  assert.ok(places.every((at, i) => at > 0 && at > (places[i - 1] ?? 0)), `in this order: ${places}`);
  for (const w of ['never a third pass', 'kit start --feedback', 'Only the owner says that a feature is done']) assert.ok(iterate.includes(w), w);
  for (const w of ['`code` (the', '`architect`, `security` = with the', 'no fresh reviewer could run here', 'go-ahead', 'skills/iterate/SKILL.md', 'kit iterate block', 'merge-anyway']) assert.ok(codex.includes(w), w);
  for (const h of ['## Request', '## Undo', '## Handover', 'Plan approved:', 'Permission:']) assert.ok(read('claude/skills/feature/spec-template.md').includes(h), h);
  for (const w of ['kit iterate', 'kit merge-anyway', 'kit start --feedback']) {
    assert.ok(spawnSync('bash', [KIT, 'help'], { encoding: 'utf8' }).stdout.includes(w), `help: ${w}`);
    assert.ok(read('README.md').includes(w), `README: ${w}`);
  }
});

test('kit merge runs without a question, kit merge-anyway asks; a rule of the owner is kept and reported', () => {
  const rules = JSON.parse(read('claude/settings.json')).permissions;
  for (const r of ['Bash(kit merge *)', 'Bash(kit iterate *)', 'Skill(iterate)']) assert.ok(rules.allow.includes(r), r);
  assert.ok(rules.ask.includes('Bash(kit merge-anyway *)') && !rules.ask.includes('Bash(kit merge *)'));
  assert.ok(rules.deny.includes('Edit(**/.kit/iterate/**)'));
  const home = mkdtempSync(join(tmpdir(), 'kit-home-'));
  const env = { ...process.env, HOME: home };
  const install = (...a) => spawnSync('bash', [join(KIT_DIR, 'install.sh'), '--quick', '--no-system', ...a], { env, encoding: 'utf8' });
  const settings = join(home, '.claude/settings.json');
  mkdirSync(join(home, '.claude'));
  // as an older kit left it: its own question is replaced, without a word
  writeFileSync(settings, JSON.stringify({ permissions: { ask: ['Bash(kit merge *)'] } }));
  writeFileSync(join(home, '.claude/agent-kit-managed.json'), JSON.stringify({ permissions: { ask: ['Bash(kit merge *)'] } }));
  const first = install();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.doesNotMatch(first.stdout, /not merged automatically/);
  assert.ok(!JSON.parse(readFileSync(settings, 'utf8')).permissions.ask.includes('Bash(kit merge *)'));
  assert.ok(existsSync(join(home, '.claude/skills/iterate/SKILL.md')));
  const codex = join(home, '.codex/rules/agent-kit.rules');
  assert.equal(readFileSync(codex, 'utf8'), read('codex/agent-kit.rules'));
  // a rule of the owner
  const own = JSON.parse(readFileSync(settings, 'utf8')); own.permissions.ask.push('Bash(kit *)');
  writeFileSync(settings, JSON.stringify(own));
  const second = install();
  assert.match(second.stdout, /not merged automatically here[\s\S]*ask: Bash\(kit \*\)/);
  assert.ok(JSON.parse(readFileSync(settings, 'utf8')).permissions.ask.includes('Bash(kit *)'), 'kept');
  install('--uninstall');
  assert.equal(existsSync(codex), false);
  assert.equal(existsSync(join(home, '.claude/skills/iterate')), false);
  writeFileSync(codex, '# mine\n');
  assert.match(install().stdout, /kept your own .*agent-kit\.rules/);
  assert.equal(readFileSync(codex, 'utf8'), '# mine\n');
});

test('Codex reads the rule as meant', (t) => {
  if (spawnSync('codex', ['execpolicy', '--help']).status !== 0) return t.skip('no codex here');
  const decide = (...cmd) => JSON.parse(execFileSync('codex', ['execpolicy', 'check', '--rules', join(KIT_DIR, 'codex/agent-kit.rules'), ...cmd], { encoding: 'utf8' })).decision;
  assert.deepEqual([decide('kit', 'merge', 'x'), decide('kit', 'merge-anyway', 'x'), decide('git', 'push')], ['allow', 'prompt', undefined]);
});
