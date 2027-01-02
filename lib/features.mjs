#!/usr/bin/env node
// The true status of every feature of a project (`kit features`), for the owner and for programs.
// Finished features are read from git, not from the `Status:` line of their spec: the merge
// "Feature: <name>" made by `kit merge`, and `git revert` for an undo (`kit undo`): undone only once somebody looked at
// the live app. The `Status:` line counts
// only while the feature's work copy is open. Reads only, never changes the project.
// Usage: node features.mjs <real project> [--all] [--json]
// Node built-ins only.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHOWN = 10; // features listed per group without --all

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

// How a merge becomes live: '' (at once), 'push' (on GitHub) or 'manual' (`kit published`)
function publishMode(main) {
  const file = join(main, '.agentkit');
  const values = existsSync(file) ? [...readFileSync(file, 'utf8').matchAll(/^PUBLISH=([^#\n]*)/gm)].map((m) => m[1].trim()) : [];
  const mode = values.at(-1) ?? '';
  if (!['', 'push', 'manual'].includes(mode)) throw new Error(`PUBLISH=${mode} in .agentkit is not known: use push or manual`);
  return mode;
}

// Title, status and idea number (`Idea: W-17`, when there is one) of a spec, or null without a `Status:` line
function parseSpec(text, name) {
  const status = text.match(/^Status:[ \t]*(.*)$/m);
  if (!status) return null;
  const idea = text.match(/^Idea:[ \t]*\[?([A-Z][A-Z0-9]{0,3}-[1-9][0-9]{0,5})\]?[ \t]*$/m)?.[1];
  return { title: text.match(/^# (.+)$/m)?.[1].trim() || name, status: status[1].trim(), ...(idea && { idea }) };
}

function readSpec(dir, name) {
  const file = join(dir, 'specs', `${name}.md`);
  return existsSync(file) ? parseSpec(readFileSync(file, 'utf8'), name) : null;
}

// The spec as it was merged: an undo takes the file away with the rest of the feature
function readMergedSpec(main, name, hash) {
  try { return parseSpec(git(main, 'show', `${hash}:specs/${name}.md`), name); } catch { return null; }
}

// Its number as given to `kit start --idea`: known before the spec is written
function startedFrom(dir) {
  const file = join(dir, '.kit/idea');
  const idea = existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
  return /^[A-Z][A-Z0-9]{0,3}-[1-9][0-9]{0,5}$/.test(idea) ? { idea } : {};
}

const titleAndIdea = (name, spec) => ({ title: spec?.title ?? name, ...(spec?.idea && { idea: spec.idea }) });

// The last merge of each feature: { hash, undone, last } (`last`: the merge, or its last undo / redo;
// `order`: its place in git's history, for changes saved in the same second)
function readMerges(main, branch) {
  const byName = new Map();
  const effects = new Map(); // commit -> { merge, undoes }: what reverting this commit would turn around
  const log = git(main, 'log', '--reverse', '--topo-order', '--format=%H%x1f%P%x1f%cI%x1f%s%x1f%b%x1e', branch);
  for (const [order, entry] of log.split('\x1e').entries()) {
    const [hash, parents, date, subject, body] = entry.trimStart().split('\x1f');
    if (!hash) continue;
    const name = parents.includes(' ') && subject.match(/^Feature: (.+)$/)?.[1];
    if (name) {
      const merge = { hash, undone: false, last: { hash, date, order, parent: parents.split(' ')[0] } };
      byName.set(name, merge);
      effects.set(hash, { merge, undoes: false });
    }
    for (const [, target] of body.matchAll(/This reverts commit ([0-9a-f]{40})/g)) {
      const effect = effects.get(target);
      if (!effect) continue;
      effect.merge.undone = !effect.undoes;
      effect.merge.last = { hash, date, order, parent: parents.split(' ')[0] };
      effects.set(hash, { merge: effect.merge, undoes: !effect.undoes });
    }
  }
  return byName;
}

// The commits that are live, or null when a merge is live at once
function publishedCommits(main, mode, branch) {
  if (!mode) return null;
  const ref = mode === 'push' ? `refs/remotes/origin/${branch}` : 'refs/kit/published';
  try { git(main, 'rev-parse', '--verify', '-q', ref); } catch { return new Set(); } // never published
  return new Set(git(main, 'rev-list', ref).split('\n'));
}

function finished(merge, published) {
  const isLive = (hash) => !published || published.has(hash);
  if (merge.undone) {
    // Undone here, but the published version still has it
    if (isLive(merge.hash) && !isLive(merge.last.hash)) return { state: 'to-publish', undone: true };
    return { state: 'undone' };
  }
  return { state: isLive(merge.last.hash) ? 'live' : 'to-publish' };
}

// The agent approves plans and merges itself (`kit iterate`): what waits for the owner is blocked work.
// "plan ready" and "ready to merge" are in plans from before that.
const needsOwner = (why) => ({ state: 'waiting', waitingFor: 'blocked', blocked: why });

// What the kit noted about a feature (lib/iterate.mjs), or null
function readNotes(main, name) {
  try { return JSON.parse(readFileSync(join(main, '.kit/iterate', `${name}.json`), 'utf8')); } catch { return null; }
}
// Taken out or put back since its merge, and what `kit undo` / `kit redo` noted about exactly that. Cut short right after
// its git revert: it had noted before what it was going to do (`turning`)
export const isTurned = (merge) => merge.last.hash !== merge.hash;
export function turnOf(record, merge) {
  const noted = record?.turns?.findLast((t) => t.version === merge.last.hash);
  if (noted || !isTurned(merge)) return noted;
  const begun = record?.turning;
  return begun?.from === merge.last.parent && begun.undone === merge.undone ? { at: begun.at, version: merge.last.hash, undone: merge.undone, after: null, check: null } : undefined;
}
export const mergeCheck = (record, merge) => record?.runs?.findLast((r) => r.merged?.version === merge.hash)?.handover;
// Did this version have the script that puts the app live?
export const hasLiveStep = (main, version) => { try { return git(main, 'ls-tree', version, 'scripts/after-merge.sh').startsWith('100755'); } catch { return false; } };

// The code is back, and the live app? Undone only once somebody looked (`kit iterate handover` after `kit undo`).
// Until then the state is the one of an undo that is not published yet, so that no program takes it for undone.
function checkedUndo(main, name, merge, end, published) {
  const record = readNotes(main, name);
  const turn = turnOf(record, merge);
  const check = turn?.check;
  const toFinish = { state: 'to-publish', undone: true, unchecked: true };
  const unpublished = end.state === 'to-publish';
  if (check ? check.live === 'failed' : turn?.after) return { ...needsOwner(`out of the code, but the live app is not the earlier version${check?.note ? `: ${check.note}` : ''}`), undone: true, ...(unpublished && { unpublished }) };
  if (unpublished) return end;
  if (check) return check.live !== 'to-publish' ? end : check.unpublished ? toFinish : { state: 'to-publish', undone: true, byOwner: true };
  if (turn) return toFinish;
  // By hand (`git revert` without the kit): is a live app known, which that left as it was? Before the kit kept records nobody knows
  if (!record?.runs?.some((r) => r.merged?.version === merge.hash)) return end;
  const handover = mergeCheck(record, merge);
  if (hasLiveStep(main, merge.hash)) return toFinish;
  if (published && !published.has(merge.hash)) return end; // the live app never had it
  return handover ? (handover.live === 'none' ? end : toFinish) : { ...end, unchecked: true };
}

// What the check of the result said (`kit iterate handover`), for a merge that git alone shows as live or
// to publish. The restart failed or the check found a problem: not live. Still needs a restart by the owner: to
// publish. No check yet: said so.
// Put back after an undo: what counts is the check of that, not the one of the merge.
function checkedLive(main, name, state, mode, merge) {
  const record = readNotes(main, name);
  const turn = turnOf(record, merge);
  const run = isTurned(merge) ? record && { merged: { after: turn?.after }, handover: turn?.check } : record?.runs?.at(-1);
  if (!run?.merged) return {};
  const { handover, merged } = run;
  const unpublished = state === 'to-publish';
  // Put back in the code, and its live step did not run: not live
  if (turn && !unpublished && !turn.check && turn.after === null) return { state: 'to-publish', unchecked: true };
  if (handover ? handover.live === 'failed' : merged.after) return { ...needsOwner(`merged, but not working live${handover?.note ? `: ${handover.note}` : ''}`), notLive: true, ...(unpublished && { unpublished }) };
  if (unpublished) return {};
  // Said while its publishing step was still to come, and git shows that this was done since: live, nobody looked at it yet.
  // Said after that step: something else is left to the owner (a restart)
  const published = mode && handover?.live === 'to-publish' && handover.unpublished;
  if (handover?.live === 'to-publish' && !published) return { state: 'to-publish', byOwner: true };
  return handover && !published ? {} : { unchecked: true };
}

function openState(status = '') {
  const blocked = status.match(/^blocked\b[\s:-]*(.*)$/i);
  if (blocked) return needsOwner(blocked[1] || 'no reason given');
  if (/^plan ready\b/i.test(status)) return { state: 'waiting', waitingFor: 'plan' };
  if (/^ready to merge\b/i.test(status)) return { state: 'waiting', waitingFor: 'merge' };
  return { state: 'in-progress' };
}

function workCopies(main) {
  const root = join(main, '.claude/worktrees');
  return git(main, 'worktree', 'list', '--porcelain').split('\n')
    .filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length))
    .filter((dir) => dirname(dir) === root && existsSync(dir)); // not the one inside a work copy (`kit test --before`)
}

// Every feature that was merged, also when a work copy with its name is open again: name -> { merge, feature,
// neverLive: published by a separate step, and never was }
export function readMerged(main) {
  const branch = git(main, 'symbolic-ref', '--short', 'HEAD').trim();
  const publish = publishMode(main);
  const published = publishedCommits(main, publish, branch);
  return new Map([...readMerges(main, branch)].map(([name, merge]) => {
    const spec = readSpec(main, name) ?? (merge.undone ? readMergedSpec(main, name, merge.hash) : null);
    const end = finished(merge, published);
    const state = merge.undone ? checkedUndo(main, name, merge, end, published) : { ...end, ...checkedLive(main, name, end.state, publish, merge) };
    return [name, { merge, neverLive: Boolean(published) && !published.has(merge.hash), feature: { name, ...titleAndIdea(name, spec), ...state, since: merge.last.date } }];
  }));
}

export function readFeatures(folder) {
  const main = realpathSync(folder);
  const publish = publishMode(main);
  const features = new Map();
  const orders = new Map();

  for (const [name, { merge, feature }] of readMerged(main)) {
    features.set(name, feature);
    orders.set(name, merge.last.order);
  }
  const specs = existsSync(join(main, 'specs')) ? readdirSync(join(main, 'specs')).filter((f) => f.endsWith('.md')) : [];
  for (const name of specs.map((f) => f.slice(0, -3))) {
    const spec = features.has(name) ? null : readSpec(main, name);
    if (spec) features.set(name, { name, ...titleAndIdea(name, spec), state: 'unknown' });
  }
  for (const dir of workCopies(main)) {
    const name = basename(dir);
    const spec = readSpec(dir, name);
    features.set(name, { name, ...startedFrom(dir), ...titleAndIdea(name, spec), ...openState(spec?.status), since: git(dir, 'log', '-1', '--format=%cI').trim() });
  }
  const newestFirst = (a, b) => Date.parse(b.since ?? 0) - Date.parse(a.since ?? 0) || (orders.get(b.name) ?? 0) - (orders.get(a.name) ?? 0);
  const list = [...features.values()].sort(newestFirst);
  return { project: basename(main), publish: publish || 'merge', features: list };
}

const GROUPS = [
  ['blocked', 'Blocked, needs you'],
  ['waiting', 'Waiting for your yes'], ['in-progress', 'In progress'], ['to-publish', 'Merged, to publish'],
  ['undoing', 'Undo to finish: the live app may still have it'],
  ['live', 'Live'], ['undone', 'Undone'], ['unknown', 'Unknown (a plan without a merge in git)'],
];

function describe(f) {
  const undoing = f.byOwner ? 'until the step that is left to you' : f.unchecked ? 'the live app was not looked at yet' : 'the published version still has it';
  const note = f.blocked ? ` - ${f.blocked}` : f.waitingFor ? ` - waiting for your yes to the ${f.waitingFor}` : f.undone ? ` - out of the code; ${undoing}` : f.unchecked ? (f.state === 'to-publish' ? ' - in the code, the live app was not looked at yet' : ' - live result not checked yet') : '';
  return `  ${(f.since ?? '').slice(0, 10).padEnd(10)}  ${f.name}${f.title === f.name ? '' : ` (${f.title})`}${f.idea ? ` [${f.idea}]` : ''}${note}`;
}

export function asText({ features }, all = false) {
  if (!features.length) return 'No features yet.';
  const out = [];
  for (const [state, label] of GROUPS) {
    const group = features.filter((f) => (f.blocked ? 'blocked' : f.undone ? 'undoing' : f.state) === state);
    if (!group.length) continue;
    const shown = all ? group : group.slice(0, SHOWN);
    out.push(`${label} (${group.length})`, ...shown.map(describe));
    if (shown.length < group.length) out.push(`  ... and ${group.length - shown.length} older ones: kit features --all`);
    out.push('');
  }
  return out.join('\n').trimEnd();
}

// The owner can push to an address typed by hand: git here doesn't know it before it asks GitHub. Asked only while a
// merge waits for a push, every 5 minutes at most. No answer: what git knew stays.
const ASK_AGAIN = 5 * 60_000;
function askGitHub(main) {
  const asked = join(main, '.kit/asked-github');
  try { if (Date.now() - statSync(asked).mtimeMs < ASK_AGAIN) return false; } catch { /* never asked */ }
  try {
    mkdirSync(join(main, '.kit'), { recursive: true });
    writeFileSync(asked, '');
    const branch = git(main, 'symbolic-ref', '--short', 'HEAD').trim();
    execFileSync('git', ['-C', main, 'fetch', '-q', 'origin', branch], { stdio: 'ignore', timeout: 5000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    return true;
  } catch { return false; }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [main, ...options] = process.argv.slice(2);
  const wrong = options.find((o) => !['--all', '--json'].includes(o));
  try {
    if (!main || wrong) throw new Error('Usage: kit features [--all] [--json]');
    let result = readFeatures(main);
    if (result.publish === 'push' && result.features.some((f) => f.state === 'to-publish' && !f.byOwner && !f.unchecked) && askGitHub(main)) result = readFeatures(main);
    console.log(options.includes('--json') ? JSON.stringify(result, null, 2) : asText(result, options.includes('--all')));
  } catch (err) {
    console.error(`ERROR: ${err.stderr?.trim() || err.message}`);
    process.exit(1);
  }
}
