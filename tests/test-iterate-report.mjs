// What the owner is told about each review pass: what it found, who found it, what it used in tokens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { passLines, readFindings, share, verdict } from '../lib/pass-report.mjs';
import { helperName, measure } from '../lib/tokens.mjs';
import { project as anyProject } from './helpers/iterate-project.mjs';

const SESSION = '11111111-2222-3333-4444-555555555555';
const project = (options) => anyProject({ ports: '43000', ...options });

// One call of a model, the way Claude Code notes it. `out`: in thousands of tokens, so 50 = $1 on Opus
let calls = 0;
const call = (out, { model = 'claude-opus-5-6', at = new Date(), id = `msg_${(calls += 1)}`, ...usage } = {}) => `${JSON.stringify({ type: 'assistant', timestamp: at.toISOString(), message: { id, model, usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: out * 1000, ...usage } } })}\n`;
function sessionFiles(p, id = SESSION) {
  const dir = join(p.root, 'claude/projects/-somewhere');
  mkdirSync(join(dir, id, 'subagents'), { recursive: true });
  return {
    says: (text, at = new Date()) => appendFileSync(join(dir, `${id}.jsonl`), `${JSON.stringify({ type: 'user', timestamp: at.toISOString(), message: { content: text } })}\n`),
    agent: (...args) => appendFileSync(join(dir, `${id}.jsonl`), call(...args)),
    helper: (agentType, ...args) => {
      writeFileSync(join(dir, id, 'subagents', `agent-${agentType}.meta.json`), JSON.stringify({ agentType, description: 'x' }));
      appendFileSync(join(dir, id, 'subagents', `agent-${agentType}.jsonl`), call(...args));
    },
  };
}
const handover = (p, name) => p.must(['iterate', 'handover', name, '--live', 'none']);
const has = (out, ...parts) => { for (const part of parts) assert.ok(out.includes(part), `${part}\n---\n${out}`); };

test('each pass says what was wrong, who found it, what became of it and whether it was worth it; also on the page', () => {
  const p = project();
  p.built('search', { 'Team check': '- product: the button got a name\n- qa: a test for the empty list' });
  p.must(['iterate', 'begin', '1'], 'search');
  p.findings('search', [
    '- P1 | minor | left | qa | A very long name is cut | it is readable',
    '- P1 | significant | fixed | Product, code | The list stayed empty after a search | test "comes back"',
    '- P1 | minor | fixed | code | The box had no label | test "label"',
    '- P1 | significant | wrong | architect | Old data is lost | it is read by the same code',
  ]);
  const ended = p.must(['iterate', 'end', '--reviewers', 'code,qa,product,architect', 'the list comes back'], 'search');
  has(ended, 'Pass 1: 2 fixed, 0 significant left, reviewed by code, qa, product, architect. the list comes back', 'Worth it: 1 significant problem repaired before you could meet it', 'Tokens of this pass: not measured');
  p.must(['iterate', 'approve'], 'search'); p.must(['review'], 'search'); p.must(['merge', 'search']);
  const out = handover(p, 'search');
  has(out, 'Check of the plan, before anything was built:', 'product: the button got a name', 'Worth it: 1 significant problem',
    'Fixed, significant: The list stayed empty after a search (product, code; test "comes back")', 'Left as it is, minor: A very long name is cut (qa; it is readable)',
    'Claimed, not true, significant: Old data is lost (architect; it is read by the same code)',
    'code found 2 (1 alone); qa found 1 (1 alone); product found 1 (none alone); architect found nothing, 1 not true', 'Pass 2: skipped, nothing significant was left', 'Tokens: not measured');
  assert.ok(out.indexOf('Fixed, significant') < out.indexOf('Fixed, minor'), 'what matters most comes first');
  has(readFileSync(join(p.P, '.kit/runs/search/review/index.html'), 'utf8'), 'Worth it: 1 significant problem', 'The list stayed empty after a search (product, code;');
});

test('a pass can\'t end with findings that are missing, unreadable, or counted differently', () => {
  const p = project();
  p.built('search'); p.must(['iterate', 'begin', '1'], 'search');
  const end = (...more) => ['iterate', 'end', '--reviewers', 'code,qa', ...more];
  p.no(end(), 'search', /names no finding of pass 1[\s\S]*- P1 \| significant or minor[\s\S]*--fixed 0 --remaining 0/);
  p.no(end('--fixed', '3', '--remaining', '0'), 'search', /--fixed 3, but the plan names 0/);
  p.findings('search', ['- P1 | big | fixed | qa | x | test "x"', '- P1 | minor | fixed | security | x | test "x"', '- P1 | minor | fixed | qa | no proof', '- P2 | minor | fixed | qa | of another pass | x']);
  const { all } = p.no(end(), 'search', /Not readable/);
  has(all, '"big" is not significant or minor', '"security" did not review in this pass', 'a part is missing: - P1 | minor | fixed | qa | no proof');
  assert.ok(!all.includes('of another pass'));
  assert.equal(p.record('search').runs[0].passes[0].state, 'open');
  p.spec('search'); p.must(['save', 'nothing found'], 'search');
  has(p.must(end('--fixed', '0', '--remaining', '0'), 'search'), 'Nothing to fix: it only confirmed the result');
});

test('a second pass says what became of the problem it ran for', () => {
  const p = project();
  p.built('search'); p.pass('search', 1, { remaining: 1 });
  p.must(['iterate', 'begin', '2'], 'search');
  p.no(['iterate', 'end', '--reviewers', 'qa', '--fixed', '0', '--remaining', '0'], 'search', /say in a P2 line what became of it/);
  p.findings('search', ['- P2 | significant | fixed | agent | The list stayed empty | test "comes back"']);
  p.must(['iterate', 'end', '--reviewers', 'qa'], 'search');
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  const out = handover(p, 'search');
  has(out, 'Worth it: it found 1 significant problem, still there', 'Pass 2: 1 fixed', 'qa found nothing');
  assert.ok(!out.includes('Pass 2: skipped'));
});

test('a pass for an answer of the owner goes on counting; one that was taken back says so', () => {
  const p = project();
  p.built('search'); p.pass('search', 1, { fixed: 1 });
  p.must(['iterate', 'answered', 'also the notes'], 'search');
  assert.match(p.must(['iterate', 'begin', '1'], 'search'), /- P2 \| significant/);
  p.findings('search', ['- P2 | minor | fixed | qa | The notes had no heading | test "heading"']);
  p.change('search', 'broken');
  const out = p.must(['iterate', 'undo', '--reviewers', 'qa', '--remaining', '0', 'broke the tests'], 'search');
  assert.match(out, /UNDONE/);
  assert.deepEqual(p.record('search').runs[1].passes[0].findings.map((f) => f.outcome), ['left']);
  has(p.must(['iterate', 'status'], 'search'), 'Not worth it: its fixes broke the tests and were taken back', 'Left as it is, minor: The notes had no heading (qa; its fix was taken back)');
});

// ------------------------------------------------------------------------------ tokens ---

test('tokens: counted from the session files, by step and by reviewer, from the owner\'s message to the handover', () => {
  const p = project({ session: SESSION });
  const s = sessionFiles(p);
  const before = new Date(Date.now() - 60_000);
  s.says('an older request', before); s.agent(500, { at: before }); // not this feature
  s.says('[W-1] a search box'); s.agent(50);
  p.built('search');
  s.helper('kit-product-reviewer', 25); // the check of the plan
  p.must(['iterate', 'begin', '1'], 'search');
  s.helper('kit-qa-reviewer', 50, { model: 'claude-sonnet-5-6' }); s.agent(25, { id: 'same' }); s.agent(50, { id: 'same' }); // noted twice while it was written
  p.findings('search', ['- P1 | minor | fixed | qa | No label | test "label"']);
  has(p.must(['iterate', 'end', '--reviewers', 'code,qa'], 'search'), 'of what the feature used so far', 'about $1.50');
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  s.agent(50);
  const out = handover(p, 'search');
  // build 1 + 0.5, pass 1 + 0.5, merge 1
  has(out, 'Tokens of the whole feature: about $4.00 at list prices (a subscription is not billed this way): plan and build 38 % (helpers 13 %), review passes 38 %, merge and handover 25 %',
    'Tokens of this pass: 38 %, about $1.50 (checking, fixing and testing: 25 %)', 'qa found 1 (1 alone) for 13 %', 'code found nothing', 'Small improvements only');
  s.says('something else'); s.agent(500);
  assert.equal(p.record('search').runs[0].tokens.total, 4);
  handover(p, 'search');
  assert.equal(p.record('search').runs[0].tokens.total, 4, 'what came after the handover is not this feature');
  p.built('sort'); p.pass('sort', 1); p.must(['iterate', 'approve'], 'sort'); p.must(['merge', 'sort']);
  handover(p, 'sort');
  assert.equal(p.record('sort').runs[0].tokens.total, 10, 'the next feature of the same session starts at its own message');
  assert.ok(!readFileSync(join(p.P, '.kit/iterate/search.json'), 'utf8').includes('search box'), 'numbers only');
  has(p.must(['iterate', 'stats']), 'Tokens (2 measured', 'about $7.00 per feature', 'qa: 2 review(s), 1 found, 1 alone (0 significant), 0 not true, about $0.50 each', 'code: 2 review(s), 0 found');
});

test('tokens: each kind has its own weight, and a model with no known price gives shares only', () => {
  const p = project();
  const s = sessionFiles(p);
  const at = new Date();
  const steps = [{ at: new Date(at - 1000).toISOString(), step: 'build' }];
  const env = { ...p.env, HOME: p.root };
  s.agent(0, { at, input_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 2e6, cache_creation: { ephemeral_1h_input_tokens: 1e6, ephemeral_5m_input_tokens: 1e6 } });
  assert.equal(measure([{ claude: SESSION }], steps, { env }).total, 4 + 0.2 + 8 + 5);
  s.agent(1, { at, model: 'another-model' });
  assert.equal(measure([{ claude: SESSION }], steps, { env }).priced, false);
  assert.deepEqual(['kit-qa-reviewer', 'Explore'].map((agentType) => helperName({ agentType, description: 'find it' })), ['qa', 'helper']);
  assert.deepEqual(['/code-review medium', 'Security review of changes'].map((description) => helperName({ agentType: 'general-purpose', description })), ['code', 'security']);
});

test('tokens of a Codex session, with its sub-agents', () => {
  const p = project();
  const at = new Date();
  const [y, m, d] = at.toISOString().slice(0, 10).split('-');
  const dir = join(p.root, 'codex/sessions', y, m, d);
  mkdirSync(dir, { recursive: true });
  const line = (type, payload) => `${JSON.stringify({ timestamp: at.toISOString(), type, payload })}\n`;
  const used = (total, input, cached, output) => line('event_msg', { type: 'token_count', info: { total_token_usage: { total_tokens: total }, last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } } });
  writeFileSync(join(dir, `rollout-x-${SESSION}.jsonl`), line('session_meta', { id: SESSION }) + used(1, 2e6, 1e6, 0) + used(1, 2e6, 1e6, 0));
  writeFileSync(join(dir, 'rollout-x-child.jsonl'), line('session_meta', { id: 'child', parent_thread_id: SESSION }) + used(1, 1e6, 0, 0));
  writeFileSync(join(dir, 'rollout-x-other.jsonl'), line('session_meta', { id: 'other' }) + used(1, 9e6, 0, 0));
  const result = measure([{ codex: SESSION }], [{ at: new Date(at - 1000).toISOString(), step: 'build' }], { env: p.env });
  assert.deepEqual(result, { priced: false, total: 2.1, steps: { build: { total: 2.1, by: { agent: 1.1, helper: 1 } } } });
});

test('session files that are missing or unreadable never stop anything', () => {
  const p = project({ session: SESSION });
  const s = sessionFiles(p);
  appendFileSync(join(p.root, 'claude/projects/-somewhere', `${SESSION}.jsonl`), '{ "type":"assistant", "usage" half a line\n{"type":"assistant","message":{"usage":null}}\n');
  p.approved('search'); p.must(['merge', 'search']);
  has(handover(p, 'search'), 'Tokens: not measured');
  assert.equal(p.record('search').runs[0].tokens, null);
  s.agent(1);
  assert.equal(measure([{ claude: 'unknown-session' }], [{ at: new Date().toISOString(), step: 'build' }], { env: p.env }), null);
});

// ------------------------------------------------------------------- what reviewers read ---

test('a long change is split: code, tests and docs apart; a short one stays in one file', () => {
  const p = project();
  writeFileSync(join(p.P, 'REVIEW.md'), 'What matters here\n'); p.git('add', '-A'); p.git('commit', '-q', '-m', 'review');
  p.built('search');
  const file = (name, f) => join(p.wt(name), '.kit/pass-1', f);
  p.must(['iterate', 'begin', '1'], 'search');
  assert.ok(!existsSync(file('search', 'changes-tests.diff')));
  has(readFileSync(file('search', 'brief.md'), 'utf8'), 'REVIEW.md', 'changes.diff');
  p.must(['start', 'big']); p.spec('big');
  mkdirSync(join(p.wt('big'), 'tests')); mkdirSync(join(p.wt('big'), 'docs'));
  const long = (word) => `${word} diff --git a/tests/x b/tests/x\n`.repeat(400);
  for (const [f, word] of [['app.js', 'CODE'], ['tests/app.test.js', 'TEST'], ['docs/page.md', 'PAGE']]) p.change('big', f, long(word));
  p.must(['test'], 'big');
  const out = p.must(['iterate', 'begin', '1'], 'big');
  for (const [f, mine] of [['changes.diff', 'CODE'], ['changes-tests.diff', 'TEST'], ['changes-docs.diff', 'PAGE']]) {
    const text = readFileSync(file('big', f), 'utf8');
    assert.deepEqual(['+CODE', '+TEST', '+PAGE'].filter((w) => text.includes(w)), [`+${mine}`], f);
    has(out, f); has(readFileSync(file('big', 'brief.md'), 'utf8'), f);
  }
  assert.match(readFileSync(file('big', 'changes.diff'), 'utf8'), /docs\/page\.md +\|/, 'the list of all files comes first');
});

test('the words of a verdict, and how a line is read', () => {
  const f = (weight, outcome, by = ['qa']) => ({ weight, outcome, by, what: 'x', proof: 'y' });
  assert.match(verdict({ findings: [f('significant', 'fixed'), f('significant', 'left')], remaining: 1 }), /1 significant problem repaired.*; 1 significant problem still there/);
  assert.match(verdict({ findings: [f('minor', 'left')] }), /Nothing to fix/);
  assert.match(passLines({ state: 'done', findings: [f('minor', 'fixed')], reviewers: ['qa'] }, null, null).join(), /By reviewer: qa found 1,/, 'one reviewer: nobody else to compare with');
  assert.deepEqual(share([f('minor', 'fixed', ['qa', 'code']), f('significant', 'fixed'), f('minor', 'wrong')], 'qa'), { found: 2, alone: 1, significantAlone: 1, wrong: 1 });
  const { findings, problems } = readFindings('text\n* **P1** | Minor | Fixed | qa and tests | a | b | test "c" |\n- P12 | minor | fixed | qa | x | y', 1);
  assert.deepEqual([findings, problems], [[{ weight: 'minor', outcome: 'fixed', by: ['qa', 'tests'], what: 'a | b', proof: 'test "c"' }], []]);
});
