// What a feature used in tokens, step by step and reviewer by reviewer, for `kit iterate`.
// Nothing is sent anywhere and no model is asked: Claude Code and Codex note the tokens of each call in
// their session files on this machine, and the kit's record knows when each step began. Only numbers leave
// this file, never a word of a conversation.
// These session files are internal to both tools and can change with any version: whatever can't be read
// gives null ("not measured"), and nothing ever waits for it or fails because of it.
// Node built-ins only.
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// $ per million tokens, list prices of January 2027: input, output, read again from the cache. They weigh one kind
// of token against the other; a subscription is not billed this way.
const PRICES = { fable: [8, 40, 0.2], opus: [4, 20, 0.2], sonnet: [2, 10, 0.1], haiku: [0.1, 0.5, 0.01] };
const UNPRICED = [1, 6, 0.1]; // another maker's model: for the shares only, no amount is shown
const CACHE_5_MIN = 1.25; // writing to the cache, as a multiple of the input price
const CACHE_1_HOUR = 2;
const DAY = 86400e3;

const list = (dir) => { try { return readdirSync(dir); } catch { return []; } };
const lines = (file, wanted) => readFileSync(file, 'utf8').split('\n').filter((l) => wanted.test(l))
  .flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); // the last line may be half written

/** The session that runs this command: { claude: id } or { codex: id }; {} in a plain terminal. */
export function sessionHere(env = process.env) {
  const ids = { claude: env.CLAUDE_CODE_SESSION_ID, codex: env.CODEX_THREAD_ID };
  return Object.fromEntries(Object.entries(ids).filter(([, id]) => /^[\w-]{8,80}$/.test(id ?? '')));
}

// ------------------------------------------------------------------------- Claude Code ---
function claudeCall({ timestamp, message: { id, model = '', usage: u } }) {
  const price = PRICES[Object.keys(PRICES).find((f) => model.includes(f))] ?? null;
  const [input, output, again] = price ?? UNPRICED;
  const hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const wrote = (u.cache_creation_input_tokens ?? 0) - hour;
  const used = (u.input_tokens ?? 0) * input + wrote * input * CACHE_5_MIN + hour * input * CACHE_1_HOUR + (u.cache_read_input_tokens ?? 0) * again + (u.output_tokens ?? 0) * output;
  return { id, at: Date.parse(timestamp), priced: price !== null, cost: used / 1e6 };
}

// Who a helper is: one of the kit's reviewers, Claude Code's own reviews, or just "helper"
export function helperName({ agentType = '', description = '' } = {}) {
  return agentType.match(/^kit-(\w+)-reviewer$/)?.[1] ?? description.match(/\b(code|security)[- ]review\b/i)?.[1].toLowerCase() ?? 'helper';
}

function claudeCalls(id, env) {
  const projects = join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude'), 'projects');
  const calls = [];
  const asked = [];
  for (const dir of list(projects).map((d) => join(projects, d))) {
    const main = join(dir, `${id}.jsonl`);
    const helpers = join(dir, id, 'subagents');
    const files = [...(existsSync(main) ? [[main, 'agent']] : []), ...list(helpers).filter((f) => f.endsWith('.jsonl')).map((f) => {
      let meta = {};
      try { meta = JSON.parse(readFileSync(join(helpers, f.replace(/\.jsonl$/, '.meta.json')), 'utf8')); } catch { /* no name: "helper" */ }
      return [join(helpers, f), helperName(meta)];
    })];
    for (const [file, who] of files) {
      for (const line of lines(file, /"usage"|"type":"user"/)) {
        if (line.type === 'assistant' && line.message?.usage && line.message.model !== '<synthetic>') calls.push({ ...claudeCall(line), who });
        else if (who === 'agent' && line.type === 'user' && !line.isMeta && !line.toolUseResult && !JSON.stringify(line.message?.content ?? '').includes('"tool_result"')) asked.push(Date.parse(line.timestamp));
      }
    }
  }
  // One answer is noted several times while it is written: the last one has its full count
  return { calls: [...new Map(calls.map((c) => [c.id ?? c, c])).values()], asked };
}

// ------------------------------------------------------------------------------- Codex ---
const firstPart = (file) => { const fd = openSync(file, 'r'); try { const b = Buffer.alloc(8192); return b.toString('utf8', 0, readSync(fd, b)); } finally { closeSync(fd); } };

function codexCalls(id, env, since) {
  const root = join(env.CODEX_HOME || join(env.HOME || homedir(), '.codex'), 'sessions');
  const calls = [];
  const asked = [];
  const first = new Date(since - 7 * DAY).toISOString().slice(0, 10); // a session is filed under the day it began
  const days = list(root).flatMap((y) => list(join(root, y)).flatMap((m) => list(join(root, y, m)).map((d) => [y, m, d]))).filter((d) => d.join('-') >= first);
  for (const file of days.flatMap((d) => list(join(root, ...d)).map((f) => join(root, ...d, f)))) {
    const own = file.endsWith(`-${id}.jsonl`);
    if (!own && !firstPart(file).includes(`"parent_thread_id":"${id}"`)) continue;
    let total = 0;
    for (const { timestamp, payload } of lines(file, /"token_count"|"user_message"/)) {
      const at = Date.parse(timestamp);
      if (own && payload?.type === 'user_message') asked.push(at);
      const { last_token_usage: u, total_token_usage: sum } = payload?.info ?? {};
      if (!u || sum?.total_tokens === total) continue; // the same count, said again
      total = sum?.total_tokens;
      const [input, output, again] = UNPRICED;
      calls.push({ at, who: own ? 'agent' : 'helper', priced: false, cost: (((u.input_tokens ?? 0) - (u.cached_input_tokens ?? 0)) * input + (u.cached_input_tokens ?? 0) * again + (u.output_tokens ?? 0) * output) / 1e6 });
    }
  }
  return { calls, asked };
}

// ------------------------------------------------------------------------------ a feature ---
/**
 * `sessions`: [{ claude: id }, ...]; `steps`: [{ at, step }], oldest first: a call belongs to the last step that began
 * before it. The first step reaches back to the owner's message that asked for the feature, not past `notBefore`;
 * nothing after `until` counts.
 * Answers { priced, total, steps: { <step>: { total, by: { agent, qa, ... } } } }, or null: not measured.
 */
export function measure(sessions, steps, { notBefore = '', until = '', env = process.env } = {}) {
  try {
    if (!steps.length) return null;
    const starts = steps.map(({ at, step }) => ({ at: Date.parse(at), step }));
    const ids = new Set(sessions.flatMap((s) => Object.entries(s).map((e) => e.join(' '))));
    const read = [...ids].map((e) => e.split(' ')).map(([tool, id]) => (tool === 'claude' ? claudeCalls(id, env) : codexCalls(id, env, starts[0].at)));
    const asked = Math.max(0, ...read.flatMap((r) => r.asked).filter((at) => at <= starts[0].at));
    starts[0].at = Math.max(asked || starts[0].at, Date.parse(notBefore) || 0);
    const end = Date.parse(until) || Infinity;
    const calls = read.flatMap((r) => r.calls).filter((c) => c.at >= starts[0].at && c.at <= end);
    if (!calls.length) return null;
    const result = { priced: calls.every((c) => c.priced), total: 0, steps: {} };
    for (const { at, who, cost } of calls) {
      const step = (result.steps[starts.findLast((s) => s.at <= at).step] ??= { total: 0, by: {} });
      result.total += cost;
      step.total += cost;
      step.by[who] = (step.by[who] ?? 0) + cost;
    }
    const round = (n) => Number(n.toFixed(4));
    return { priced: result.priced, total: round(result.total), steps: Object.fromEntries(Object.entries(result.steps).map(([s, { total, by }]) => [s, { total: round(total), by: Object.fromEntries(Object.entries(by).map(([w, n]) => [w, round(n)])) }])) };
  } catch { return null; }
}
