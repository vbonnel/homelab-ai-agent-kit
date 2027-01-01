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
// of token against the other; a subscription is not billed this way. The first that fits counts.
const PRICES = [
  [/fable-5-2/, 8, 40, 0.2], [/opus-5-[56]/, 4, 20, 0.2], [/sonnet-5-[56]/, 2, 10, 0.1], [/haiku-5/, 0.1, 0.5, 0.01],
  [/fable-5/, 10, 50, 1], [/opus-[45]/, 5, 25, 0.5], [/sonnet-5/, 2, 10, 0.2], [/sonnet-4/, 3, 15, 0.3], [/haiku-4/, 1, 5, 0.1],
];
const UNPRICED = [1, 6, 0.1]; // a model that is not in the list: for the shares only, no amount is shown
const CACHE_5_MIN = 1.25; // writing to the cache, as a multiple of the input price
const CACHE_1_HOUR = 2;
const DAY = 86400e3;
const LATE = 60_000;

const list = (dir) => { try { return readdirSync(dir); } catch { return []; } };
const lines = (file, wanted) => readFileSync(file, 'utf8').split('\n').filter((l) => wanted.test(l))
  .flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); // the last line may be half written

/** The session that runs this command, as "claude <id>" or "codex <id>"; [] in a plain terminal. */
export function sessionHere(env = process.env) {
  return Object.entries({ claude: env.CLAUDE_CODE_SESSION_ID, codex: env.CODEX_THREAD_ID }).filter(([, id]) => /^[\w-]{8,80}$/.test(id ?? '')).map((e) => e.join(' '));
}

// ------------------------------------------------------------------------- Claude Code ---
function claudeCall({ timestamp, message: { id, model = '', usage: u } }) {
  const price = PRICES.find(([name]) => name.test(model))?.slice(1) ?? null;
  const [input, output, again] = price ?? UNPRICED;
  const hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const wrote = (u.cache_creation_input_tokens ?? 0) - hour;
  const used = (u.input_tokens ?? 0) * input + wrote * input * CACHE_5_MIN + hour * input * CACHE_1_HOUR + (u.cache_read_input_tokens ?? 0) * again + (u.output_tokens ?? 0) * output;
  return { id, at: Date.parse(timestamp), priced: price !== null, cost: used / 1e6 };
}

// Who a helper is: one of the kit's reviewers, another one that says what it reviews, or just "helper"
export function helperName({ agentType = '', description = '' } = {}) {
  return agentType.match(/^kit-(\w+)-reviewer$/)?.[1] ?? (/review/i.test(description) ? description.match(/\b(code|security|qa|product|architect)/i)?.[1].toLowerCase() : null) ?? 'helper';
}

// Written by a person: not a tool's answer, a notice of a background task, or the summary of a long conversation
const byOwner = (l) => l.type === 'user' && !l.isMeta && !l.toolUseResult && !l.isCompactSummary && (l.origin?.kind ?? 'human') === 'human' && !JSON.stringify(l.message?.content ?? '').includes('"tool_result"');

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
        else if (who === 'agent' && byOwner(line)) asked.push(Date.parse(line.timestamp));
      }
    }
  }
  return { calls, asked };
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
    for (const { timestamp, payload } of lines(file, /"token_count"|"user_message"|"UserMessage"/)) {
      const at = Date.parse(timestamp);
      if (own && (payload?.type === 'user_message' || payload?.item?.type === 'UserMessage')) asked.push(at);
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
// One session can work on several features. `touches`: when a kit command touched one of them, `mine` = this one.
// Between two features, the work changes sides at the owner's message, or when the first one was handed over.
function mineAt(touches, asked) {
  const spans = touches.map((touch, i) => {
    const before = touches[i - 1];
    if (before?.mine === touch.mine) return { from: before.at, mine: touch.mine };
    const spoke = asked.filter((at) => at <= touch.at && at > (before?.at ?? 0)).at(-1);
    return { from: spoke ?? (before?.closed ? before.at : touch.at), mine: touch.mine };
  });
  return (at) => spans.findLast((s) => s.from <= at)?.mine ?? false;
}

/**
 * `touches`: [{ session: "claude <id>", at, mine, closed }], of all features; `steps`: [{ at, step }], oldest first: a call
 * belongs to the last step that began before it, and what led to the first one counts for the first. Nothing after `until` counts.
 * Answers { priced, total, steps: { <step>: { total, by: { agent, qa, ... } } } }, or null: not measured.
 */
export function measure(touches, steps, { until = '', env = process.env } = {}) {
  try {
    const starts = steps.map(({ at, step }) => ({ at: Date.parse(at), step }));
    const times = touches.map((t) => ({ ...t, at: Date.parse(t.at) })).sort((a, b) => a.at - b.at);
    const first = times.find((t) => t.mine);
    // Nobody noted the session at the start (older kit, a plain terminal): a part would be missing, so no figure at all
    if (!starts.length || !first || first.at - starts[0].at > LATE) return null;
    const end = Date.parse(until) || Infinity;
    const calls = new Map(); // one answer is noted several times while it is written: the last one has its full count
    for (const session of new Set(times.filter((t) => t.mine).map((t) => t.session))) {
      const [tool, id] = session.split(' ');
      const read = tool === 'claude' ? claudeCalls(id, env) : codexCalls(id, env, starts[0].at);
      const mine = mineAt(times.filter((t) => t.session === session), read.asked.sort((a, b) => a - b));
      for (const call of read.calls) if (call.at <= end && mine(call.at)) calls.set(call.id ?? call, call);
    }
    if (!calls.size) return null;
    const round = (n) => Number(n.toFixed(4));
    const result = { priced: true, total: 0, steps: {} };
    for (const { at, who, cost, priced } of calls.values()) {
      const step = (result.steps[(starts.findLast((s) => s.at <= at) ?? starts[0]).step] ??= { total: 0, by: {} });
      result.priced &&= priced;
      result.total = round(result.total + cost);
      step.total = round(step.total + cost);
      step.by[who] = round((step.by[who] ?? 0) + cost);
    }
    return result;
  } catch { return null; }
}
