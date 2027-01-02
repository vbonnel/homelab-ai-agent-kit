#!/usr/bin/env node
// `kit iterate`: the review passes of a feature, the agent's own approval, and the owner's feedback.
// The skill (claude/skills/iterate) says what to do; this file keeps count and refuses what the rules
// forbid, so a resumed session can't run a third pass or merge on old evidence. `kit merge` asks it
// (`gate`) before it merges anything.
// One record per feature: <real project>/.kit/iterate/<name>.json. Never in git, no chat text: dates,
// counts, versions, short notes and how many tokens each step used. What people read is in the spec.
// Usage: node iterate.mjs <real project> <this checkout> <command> ...   (see `kit iterate help`)
// Node built-ins only.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedChecks, fileAt, kindOf, lookFirst, putBackChecks, some, touches } from './change.mjs';
import { hasLiveStep, isTurned, mergeCheck, readFeatures, readMerged, turnOf } from './features.mjs';
import { notUsed, tryResult, trySteps, usedIn, usedLines, screenFiles } from './try.mjs';
import { counts, featureLine, form, money, oldForm, oldLines, passLines, percent, readFindings, readOld, REVIEWERS, reviewersOf, reviewerStats } from './pass-report.mjs';
import { addResult, addTurn, specSections } from './review-page.mjs';
import { measure, sessionHere } from './tokens.mjs';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '../bin/kit');
const PASSES = 2;
const RECHECKS = 3;
const LIVE = ['ok', 'failed', 'to-publish', 'none'];
const COMPARED = 10; // features compared before and after
const SPLIT = 24_000; // characters of changes above which tests and docs get a file of their own
const USUAL = 3; // features measured before the kit says what is usual
const OUTSIDE_SPECS = ['--', '.', ':(exclude)specs'];

class Refused extends Error {}
const refuse = (message, code = 1) => { throw Object.assign(new Refused(message), { code }); };
const say = (...lines) => console.log(lines.join('\n'));
const now = () => new Date().toISOString();
const note = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
const short = (hash) => String(hash ?? '').slice(0, 9);
const readText = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (dir, ...args) => { try { return git(dir, ...args); } catch { return null; } };
const kitSave = (copy, message) => execFileSync('bash', [KIT, 'save', message], { cwd: copy, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// ------------------------------------------------------------------------ the record ---
const folder = (main) => join(main, '.kit/iterate');
const copyOf = (main, name) => join(main, '.claude/worktrees', name);

// All of them; `readable`: leave out a damaged one
function records(main, readable = false) {
  const names = (existsSync(folder(main)) ? readdirSync(folder(main)) : []).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  return names.flatMap((name) => { try { return [readRecord(main, name)]; } catch (err) { if (readable) return []; throw err; } });
}

export function readRecord(main, name) {
  if (!/^[a-z0-9-]+$/.test(name ?? '')) refuse(`Not the name of a feature: "${name ?? ''}". See: kit features`);
  const file = join(folder(main), `${name}.json`);
  if (!existsSync(file)) return { name, for: null, runs: [], rounds: [] };
  // A damaged record is an error: read as empty, it would give the feature its passes again
  try { return { name, runs: [], rounds: [], ...JSON.parse(readFileSync(file, 'utf8')) }; } catch { return refuse(`The record ${file} can't be read. Repair it or put it aside first.`); }
}

function writeRecord(main, record) {
  mkdirSync(folder(main), { recursive: true });
  const file = join(folder(main), `${record.name}.json`);
  writeFileSync(`${file}.${process.pid}`, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(`${file}.${process.pid}`, file);
}

// `focused`: one pass only, after the owner said something (feedback on the result, or the answer to a blocker)
const newRun = (start, focused = false) => ({ at: now(), start, focused, passes: [], rechecks: [], blocks: [], merges: [], reviewed: null, decision: null, merged: null, handover: null });

// The session at work is noted, and when: its file says how many tokens each step used (lib/tokens.mjs)
function seen(run) {
  for (const id of sessionHere()) {
    run.sessions ??= [];
    const known = run.sessions.find((s) => s.id === id);
    if (known) known.at.push(now());
    else run.sessions.push({ id, at: [now()] });
  }
  return run;
}

// The record and its current run; a work copy made before this kit version gets its run here
function open(main, name) {
  const record = readRecord(main, name);
  if (!record.runs.length) record.runs.push(newRun(readText(join(copyOf(main, name), '.kit/start-commit')).trim()));
  return { main, name, copy: copyOf(main, name), record, run: seen(record.runs.at(-1)) };
}

// ---------------------------------------------------------------------- what is true now ---
const head = (copy) => git(copy, 'rev-parse', 'HEAD');
const changedSince = (copy, version) => {
  const names = version ? tryGit(copy, 'diff', '--name-only', version, 'HEAD', ...OUTSIDE_SPECS) : null;
  return names === null ? ['(unknown)'] : names.split('\n').filter(Boolean);
};

// `kit test` notes the files it tested, as a git tree: saving them afterwards changes nothing.
// Notes in specs/ don't count; `kit merge` runs the tests once more on exactly what it merges.
function testProblem(copy) {
  const [tree, code] = readText(join(copy, '.kit/test-result')).trim().split(' ');
  if (!tree) return 'the tests have not run here yet (kit test)';
  if (code !== '0') return 'the last kit test failed';
  const changed = changedSince(copy, tree);
  return changed.length ? `changed since the last kit test: ${changed.slice(0, 5).join(', ')}` : null;
}
const unsaved = (copy) => (git(copy, 'status', '--porcelain') ? 'there are unsaved edits (kit save)' : null);

const readSpec = (copy, name) => specSections(readText(join(copy, 'specs', `${name}.md`)));
// "Permission: ..." in the header of a plan, with the lines that go on below it
const headerLine = (header, key) => header.match(new RegExp(`^${key}:[ \\t]*(.*(?:\\n(?!\\s*$|[A-Z][\\w ().-]*:|#).*)*)`, 'm'))?.[1].replace(/\s+/g, ' ').trim() ?? '';

// What this feature touches, since the version of the real project it is built on. AGENTS.md is the one of the real project
const targetOf = (copy) => readText(join(copy, '.kit/target-branch')).trim() || 'main';
const baseOf = ({ copy, run }) => tryGit(copy, 'merge-base', 'HEAD', targetOf(copy)) ?? run.start;
const ruleBook = (copy, file) => fileAt(copy, targetOf(copy), file);
const touched = (ctx) => touches(ctx.copy, baseOf(ctx), 'HEAD', ruleBook(ctx.copy, 'AGENTS.md'));

// What one text takes from another word for word: all of it, or the part it has between quotes
const plain = (text) => text.toLowerCase().replace(/[`*_"'“”‘’«»\\]/g, '').replace(/\s+/g, ' ').replace(/[.…\s]+$/, '').trim();
const quotedFrom = (source, text, least) => [text, text.match(/["“«](.+)["”»]/)?.[1] ?? ''].map(plain).filter((t) => t.length >= least && plain(source).includes(t));

// Did the owner allow it? Their words in quotes with the date, or the rule of AGENTS.md that allows it, word for word
const KEPT = /\b(never|only the owner|(?<!(need|have|having) to )(?<!(not|dont|without) )ask (the owner|first|before)|(without|needs?) the owners?)\b/; // a rule that keeps it for them
function allowed({ copy }, header) {
  const said = headerLine(header, 'Permission');
  if (/^(none|not?)\b|[<>|]/i.test(said)) return false; // also the template's own words
  const rule = said.match(/^[`*]*AGENTS\.md[`*]*[:,\s]+(.*)$/i)?.[1];
  if (rule === undefined) return /\b20\d\d-\d\d-\d\d\b/.test(said) && /["“«][^"”»]+["”»]/.test(said);
  return quotedFrom(ruleBook(copy, 'AGENTS.md'), rule, 12).some((text) => !KEPT.test(text));
}

// The checks from before that this feature changed, and how they did on its code as they were (`kit test --before`)
function earlierChecks(ctx) {
  const files = changedChecks(ctx.copy, baseOf(ctx), 'HEAD');
  const [tree, code] = readText(join(ctx.copy, '.kit/test-before')).trim().split(' ');
  const ran = Boolean(tree) && !changedSince(ctx.copy, tree).length;
  return { files, ran, failed: files.length > 0 && ran && code !== '0' };
}
const RIGHTLY = `Broken by this feature: repair the code, not the check. It is right that one fails: a line for it in the plan, under "## Review", for the reviewers and the owner:\n  ${oldForm}`;

// What is missing before these checks have judged this version
function earlierProblems(ctx, spec) {
  const { files, ran, failed } = earlierChecks(ctx);
  if (!files.length) return [];
  if (!ran) return [`checks from before were changed (${some(files)}): as they were, they have to run on this version too (kit test --before)`];
  if (!failed) return [];
  const { lines, problems } = readOld(spec.review);
  if (!lines.length && !problems.length) return [`the checks from before fail on this code (.kit/test-before.txt), and the plan does not say why. ${RIGHTLY}`];
  const said = [spec.request || spec.goal, ...ctx.record.runs.map((r) => r.said ?? r.answer ?? ''), ctx.record.for ? readSpec(ctx.main, ctx.record.for).request : ''].join('\n');
  const invented = lines.filter((l) => l.asked && !quotedFrom(said, l.why, 6).length);
  return [...problems, ...invented.map((l) => `${l.why.slice(0, 120)} is not in the owner's request ("${l.what.slice(0, 60)}"): quote their words, or it was not asked for`)];
}
// What failed in that run, line by line, without what differs each time: colours, folders, times
function failures({ copy }) {
  const lines = readText(join(copy, '.kit/test-before.txt')).split('\n').map((l) => l.replace(/\x1b\[[\d;]*m|(\/[\w.@-]+)+\/|\d+/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const failed = lines.filter((l) => /[✖✗✘]|\bnot ok\b|\bfail(ed|ures?|s)?\b|error\b/i.test(l));
  return [...new Set(failed.length ? failed : lines.slice(-5))].slice(0, 99).map((l) => l.slice(0, 120));
}
// Those that no fresh reviewer has seen fail yet
function notLookedAt(ctx) {
  const seen = sinceStart(ctx.record).flatMap((r) => [...r.passes, ...r.rechecks]).flatMap((look) => look.old ?? []);
  return earlierChecks(ctx).failed ? failures(ctx).filter((f) => !seen.includes(f)) : [];
}

// What of the app changed since it was used (`kit try`). Tests and documents don't count
const changedApp = (copy, result) => (result ? changedSince(copy, result.version).filter((f) => f === '(unknown)' || kindOf(f) === 'code') : []);
function useProblems(ctx, spec) {
  const result = tryResult(ctx.copy);
  return [notUsed(trySteps(spec.tryIt), { result, changed: changedApp(ctx.copy, result), shown: screenFiles(changedSince(ctx.copy, baseOf(ctx))) })].filter(Boolean);
}

// For `kit test`: the checks from before that were changed. With a folder: a checkout of this version there, with
// these checks as they were
function earlier(main, here, [version, dir]) {
  if (version === '--form') return say(RIGHTLY);
  const ctx = insideCopy(main, here);
  const base = baseOf(ctx);
  const files = changedChecks(here, base, version);
  if (files.length && dir) {
    git(here, 'worktree', 'add', '-q', '--detach', dir, 'HEAD');
    git(dir, 'read-tree', '-u', '--reset', version); // what is not saved yet, too
    putBackChecks(dir, base, version);
  }
  return files.length ? say(some(files, 6)) : null;
}

// "- [x] text", with the lines that go on below it
export function acceptanceChecks(markdown) {
  const checks = [];
  for (const line of String(markdown ?? '').split('\n')) {
    const item = line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (item) checks.push({ done: item[1] !== ' ', text: item[2].trim() });
    else if (checks.length && line.trim()) checks.at(-1).text += ` ${line.trim()}`;
  }
  return checks;
}

function insideCopy(main, here) {
  if (dirname(here) !== join(main, '.claude/worktrees')) refuse('Run this inside the work copy.');
  return open(main, basename(here));
}
function needReady({ copy }) {
  const problem = unsaved(copy) ?? testProblem(copy);
  if (problem) refuse(`Not now: ${problem}.`);
}

// --name value, --name=value -> options; the rest -> words
function parse(args, known) {
  const options = {};
  const words = [];
  for (let i = 0; i < args.length; i += 1) {
    const [, key, value] = args[i].match(/^--([a-z-]+)(?:=(.*))?$/s) ?? [];
    if (!key) { words.push(args[i]); continue; }
    if (!known.includes(key)) refuse(`Unknown option --${key}.`);
    options[key] = value ?? args[(i += 1)];
    if (options[key] === undefined) refuse(`--${key} needs a value.`);
  }
  return { options, text: words.join(' ') };
}
const count = (options, key) => (/^\d{1,3}$/.test(options[key] ?? '') ? Number(options[key]) : refuse(`Give --${key} <number>.`));

// ---------------------------------------------------------------------------- passes ---
const limit = (run) => (run.focused ? 1 : PASSES);

function nextStep({ run, name }) {
  const last = run.passes.at(-1);
  if (run.merged) return run.handover ? 'done: the owner has the result' : `${run.merged.after ? 'scripts/after-merge.sh failed, the app may be down: ' : ''}check the live result, then: kit iterate handover ${name} --live ${LIVE.join('|')} "<how it was checked>"`;
  if (run.decision) return `kit review, leave the work copy, then: kit merge ${name}`;
  if (!last) return 'kit iterate begin 1, once the feature is complete and kit test passes';
  if (last.state === 'open') return `finish pass ${last.n}, then: kit iterate end --reviewers ... "<note>"   (the fix breaks the tests and can't be repaired: kit iterate undo --reviewers ... --remaining N)`;
  if (last.remaining === 0) return 'kit iterate approve';
  if (run.passes.length < limit(run)) return `kit iterate begin ${last.n + 1}: something significant remains`;
  if (!run.blocks.length) return 'no pass is left and something significant remains: kit iterate block "<what remains>"';
  return 'the owner has to answer first, then: kit iterate answered "<what they said>"';
}

// The number of a pass in the plan and in .kit/pass-N: it goes on counting after an answer of the owner
const numberOf = (run, pass) => (run.before ?? 0) + pass.n;

// Every reviewer pays for each line it reads, at each of its steps: a long change is split by what each one needs
function writeChanges(dir, stat, diff) {
  const files = { code: 'changes.diff', tests: 'changes-tests.diff', docs: 'changes-docs.diff' };
  const use = { code: 'read it first', tests: 'for QA, or to check one proof', docs: 'for product, or to check one page' };
  const parts = { code: '', tests: '', docs: '' };
  const split = diff.length > SPLIT;
  for (const block of diff.split(/^(?=diff --git )/m)) parts[split ? kindOf(block.match(/^diff --git "?a\/.+? "?b\/(.+?)"?$/m)?.[1] ?? '') : 'code'] += block;
  for (const kind of ['tests', 'docs']) if (!parts[kind]) rmSync(join(dir, files[kind]), { force: true });
  const made = Object.keys(files).filter((kind) => kind === 'code' || parts[kind]);
  for (const kind of made) writeFileSync(join(dir, files[kind]), `${kind === 'code' ? `${stat}\n\n` : ''}${parts[kind]}\n`);
  return made.map((kind) => ({ label: { code: 'CHANGES', tests: 'TESTS', docs: 'DOCS' }[kind], file: join(dir, files[kind]), about: `${Math.ceil(parts[kind].length / 1000)}k characters${split ? `, ${use[kind]}` : ''}` }));
}

// What a fresh reviewer gets: files, because the reviewer agents only read
// What the agent did in the app, for the reviewers: each step with its pictures
function usedPart(copy, spec) {
  const steps = trySteps(spec.tryIt);
  const { steps: made = {}, texts = {} } = tryResult(copy) ?? {};
  const done = Object.entries(made);
  const pictures = (views) => Object.values(views).map((v) => v.picture).filter(Boolean).join(' ');
  return done.length ? [`## The app, used by the agent\nPictures in ${join(copy, '.kit/shots')}/\n${done.map(([key, views]) => `- ${/^\d+$/.test(key) ? `step ${key}: ${texts[key] ?? ''}` : `also: ${key}`} ${pictures(views)}`).join('\n')}\n${steps.filter((s) => s.untried).map((s) => `- step ${s.n}, tried by nobody: ${s.untried}\n`).join('')}How each step was done: ${join(copy, '.kit/try.mjs')}\n`] : [];
}

function writeBrief(ctx, pass) {
  const { main, name, copy, record, run } = ctx;
  const dir = join(copy, `.kit/pass-${numberOf(run, pass)}`);
  mkdirSync(dir, { recursive: true });
  const base = baseOf(ctx);
  const spec = readSpec(copy, name);
  const t = touched(ctx);
  const original = record.for ? readSpec(main, record.for) : null;
  const before = earlierChecks(ctx);
  const rules = ruleBook(copy, 'REVIEW.md');
  if (rules) writeFileSync(join(dir, 'REVIEW.md'), rules);
  const part = (title, text) => `## ${title}\n${text || '(not written in the plan)'}\n`;
  const earlier = run.passes.filter((p) => p.n < pass.n);
  const changes = writeChanges(dir, git(copy, 'diff', '--stat', `${base}..HEAD`), git(copy, 'diff', `${base}..HEAD`, '--', '.', `:(exclude)specs/${name}.md`, ':(exclude)*.lock', ':(exclude)package-lock.json', ':(exclude)*.min.*'));
  writeFileSync(join(dir, 'brief.md'), [
    `# Review pass ${pass.n}: ${spec.title || name}\n`,
    part('The owner asked', spec.request || spec.goal),
    ...(original ? [part(`It improves: ${original.title || record.for}`, original.request || original.goal)] : []),
    part('Goal', spec.goal), part('Not doing', spec.notDoing),
    part('Acceptance checks, with the proof given so far', spec.acceptance),
    part('Last test run', readText(join(copy, '.kit/test-output.txt')).trimEnd().split('\n').slice(-12).join('\n')),
    ...(lookFirst(t).length ? [part('Look at these first', lookFirst(t).map(([, text]) => `- ${text}`).join('\n'))] : []),
    part('The changes', changes.map((c) => `- ${c.label}: ${c.file} (${c.about})`).join('\n')),
    ...usedPart(copy, spec),
    ...(before.files.length ? [part('Checks that were there before this feature, and that it changed', [
      `${before.files.join(', ')}. As they were, on the new code: ${before.failed ? `they FAIL, see ${join(copy, '.kit/test-before.txt')} (a run stops at the first part that fails). The plan says why that is right:` : 'they pass.'}`,
      ...(before.failed ? [...readOld(spec.review).lines.map((l) => `- ${l.asked ? 'asked' : 'same'}: ${l.what} (${l.why})`), 'For each one that fails: is it in these lines, did the owner really ask for it, and for "same", does the app still do the same? If not, it is significant.'] : []),
    ].join('\n'))] : []),
    ...(rules ? [`What matters in this project, and what not to report: ${join(dir, 'REVIEW.md')}\n`] : []),
    ...(earlier.length ? [`Write down your own findings first. Only then read what the earlier pass concluded: ${join(dir, 'earlier.md')}\n`] : []),
  ].join('\n'));
  if (earlier.length) writeFileSync(join(dir, 'earlier.md'), `${earlier.map(describePass).join('\n')}\n\n${spec.review}\n`);
  const yes = allowed(ctx, spec.header) ? '' : ' - the owner has not said yes, and it is needed before the merge: ask now ("Blocked")';
  const needs = { data: yes, packages: t.newPackages.length ? yes : '', logins: unseenLogins(ctx, t).length ? ' - this pass needs the security review too' : '' };
  say(`BRIEF: ${join(dir, 'brief.md')}`, ...changes.map((c) => `${c.label}: ${c.file} (${c.about})`), ...lookFirst(t).map(([topic, text]) => `TOUCHES: ${text}${needs[topic] ?? ''}`), `In the plan, under "## Review", one line for each finding of this pass:\n  ${form(numberOf(run, pass))}`);
}

const describePass = (p) => `Pass ${p.n}${p.state === 'undone' ? ' (undone)' : p.state === 'open' ? ' (open)' : ''}: `
  + (p.state === 'open' ? `began from ${short(p.checkpoint)}` : `${p.fixed} fixed, ${p.remaining} significant left${p.reviewers?.length ? `, reviewed by ${p.reviewers.join(', ')}` : ''}${p.note ? `. ${p.note}` : ''}`);

function begin(ctx, args) {
  const { record, run, copy, main } = ctx;
  const n = Number(args[0]);
  if (!Number.isInteger(n) || n < 1) refuse('Usage: kit iterate begin 1 | 2');
  const last = run.passes.at(-1);
  if (last?.state === 'open') {
    if (last.n !== n) refuse(`Pass ${last.n} is still open. Next: ${nextStep(ctx)}`);
    say(`PASS ${n} IS OPEN ALREADY: go on with it (checkpoint ${short(last.checkpoint)}).`);
    writeBrief(ctx, last);
    return;
  }
  if (n <= run.passes.length) refuse(`Pass ${n} is done. Next: ${nextStep(ctx)}`);
  if (n > limit(run)) refuse(run.focused ? 'What the owner asked for gets one focused pass.' : 'Never a third pass.');
  if (n > run.passes.length + 1) refuse('Pass 1 comes first.');
  if (last && last.remaining === 0) refuse('Pass 1 left nothing significant: no pass 2. Next: kit iterate approve');
  needReady(ctx);
  const spec = readSpec(copy, ctx.name);
  const missing = [...earlierProblems(ctx, spec), ...useProblems(ctx, spec)];
  if (missing.length) refuse(`Not now: ${missing.join('\n  ')}`);
  const before = earlierChecks(ctx);
  const pass = { n, at: now(), state: 'open', checkpoint: head(copy), ...(before.failed && { old: failures(ctx) }) };
  run.passes.push(pass);
  run.decision = null;
  writeRecord(main, record);
  say(`PASS ${n} OPEN: checkpoint ${short(pass.checkpoint)}`);
  writeBrief(ctx, pass);
}

function openPass({ run }) {
  const last = run.passes.at(-1);
  return last?.state === 'open' ? last : refuse('No pass is open. Start one with: kit iterate begin <1|2>');
}

// The login files that no security review has seen as they are now
function unseenLogins({ copy, record }, { logins }) {
  const seen = sinceStart(record).flatMap((r) => r.passes).findLast((p) => p.reviewers?.includes('security'))?.version;
  const changed = logins.length && seen ? changedSince(copy, seen) : logins;
  return changed.includes('(unknown)') ? logins : logins.filter((f) => changed.includes(f));
}

// Who reviewed in this pass; refused while a required review is missing, also when the pass is undone
function reviewedBy(ctx, pass, options) {
  const reviewers = [...new Set((options.reviewers ?? '').split(',').map((r) => r.trim()).filter(Boolean))];
  const unknown = reviewers.find((r) => !REVIEWERS.includes(r));
  if (unknown) refuse(`Unknown reviewer "${unknown}". Known: ${REVIEWERS.join(', ')}.`);
  const required = [];
  if (pass.n === 1 && !ctx.run.focused) required.push('code', 'qa');
  const open = [ruleBook(ctx.copy, 'AGENTS.md'), readText(join(ctx.copy, 'AGENTS.md'))].some((rules) => /^Internet-facing:\s*yes\b/im.test(rules));
  if ((pass.n === 1 && open) || unseenLogins(ctx, touched(ctx)).length) required.push('security');
  const missing = required.filter((r) => !reviewers.includes(r));
  if (missing.length || !reviewers.length) refuse(`Pass ${pass.n} is not complete: no review by ${missing.join(', ') || 'anyone'}. Name who reviewed with --reviewers.`);
  return reviewers;
}

// What the pass found, from the plan: the owner sees it, so the counts come from there and nowhere else
function findingsOf({ name, copy, run }, pass, reviewers, options) {
  const n = numberOf(run, pass);
  const { findings, problems } = readFindings(readSpec(copy, name).review, n, reviewers);
  const wanted = `One line for each finding, under "## Review" in specs/${name}.md:\n  ${form(n)}`;
  if (problems.length) refuse(`Not readable:\n${problems.map((p) => `  - ${p}`).join('\n')}\n${wanted}`);
  const result = counts(findings);
  const given = Object.fromEntries(['fixed', 'remaining'].filter((key) => key in options).map((key) => [key, count(options, key)]));
  if (!findings.length && Object.keys(given).length < 2) refuse(`The plan names no finding of pass ${pass.n}. ${wanted}\nNobody found anything: kit iterate end --reviewers ... --fixed 0 --remaining 0`);
  const off = Object.keys(given).find((key) => given[key] !== result[key]);
  if (off) refuse(`--${off} ${given[off]}, but the plan names ${result[off]}. ${wanted}`);
  if (run.passes.some((p) => p.n < pass.n && p.remaining > 0) && !findings.some((f) => f.weight === 'significant')) refuse(`Pass ${pass.n} ran for something significant: say in a P${n} line what became of it.`);
  return { findings, ...result };
}

// ---------------------------------------------------------------------------- tokens ---
// Since the last start of the work, with the answers of the owner on the way
const sinceStart = (record) => record.runs.slice(record.runs.findLastIndex((r) => !r.answer));

// The tokens of each step, or what was noted before when they can't be read now. Never an error.
function countTokens(main, record) {
  const runs = sinceStart(record);
  const steps = runs.flatMap((r) => [{ at: r.at, step: 'build' }, ...r.passes.flatMap((p) => [{ at: p.at, step: `pass ${numberOf(r, p)}` }, ...(p.endedAt ? [{ at: p.endedAt, step: 'rest' }] : [])])]);
  // The same session may have worked on other features in between: their tokens are not this one's
  const others = records(main, true).filter((r) => r.name !== record.name).flatMap((r) => r.runs);
  const touches = [...others, ...record.runs].flatMap((r) => (r.sessions ?? []).flatMap((s) => s.at.map((at) => ({ session: s.id, at, mine: runs.includes(r), closed: at >= (r.handover?.at ?? r.discarded ?? '9') }))));
  const last = runs.at(-1);
  last.tokens = measure(touches, steps, { until: last.handover?.at }) ?? last.tokens ?? null;
  return last.tokens;
}

// A pass with what it found and used. `tokens`: of the feature
const reportPass = (run, pass, tokens) => [describePass(pass), ...passLines({ ...pass, handed: run.passes.some((p) => p.n > pass.n) }, tokens, tokens?.steps[`pass ${numberOf(run, pass)}`] ?? null).map((l) => `  ${l}`)];

// What the checks achieved, for the owner: the check of the plan, each pass, why there was no second one, the tokens.
// `dir`: where the plan is, the work copy or (after the merge) the real project
function achieved(record, dir, tokens, usual = null) {
  const runs = sinceStart(record);
  const last = runs.at(-1);
  const plan = reviewersOf(tokens?.steps.build);
  const check = readSpec(dir, record.name).teamCheck.split('\n').map((l) => note(l.replace(/^\s*[-*]\s+/, ''))).filter((l) => l && !/^<.*>$/.test(l));
  const one = runs.length === 1 && last.passes.length === 1 && last.passes[0].state !== 'open';
  return [
    ...(check.length ? [`Check of the plan, before anything was built${plan ? ` (${percent(plan, tokens.total)} of the tokens)` : ''}:`, ...check.slice(0, 6).map((l) => `  ${l}`)] : []),
    ...runs.flatMap((r) => [...(r.answer ? [`The owner said: ${r.answer}`] : []), ...r.passes.flatMap((p) => reportPass(r, p, tokens))]),
    ...(one && last.focused ? ['Pass 2: none, what the owner asked for gets one focused pass'] : one && last.passes[0].remaining === 0 ? ['Pass 2: skipped, nothing significant was left'] : []),
    ...last.rechecks.map((r) => `Checked again: ${r.note}`),
    featureLine(tokens, usual),
  ];
}

function end(ctx, args) {
  const pass = openPass(ctx);
  const { options, text } = parse(args, ['reviewers', 'fixed', 'remaining']);
  const reviewers = reviewedBy(ctx, pass, options);
  for (const key of ['fixed', 'remaining']) if (key in options) count(options, key);
  needReady(ctx);
  Object.assign(pass, { ...findingsOf(ctx, pass, reviewers, options), state: 'done', endedAt: now(), reviewers, note: note(text), version: head(ctx.copy) });
  ctx.run.reviewed = pass.version;
  const tokens = countTokens(ctx.main, ctx.record);
  writeRecord(ctx.main, ctx.record);
  say(...reportPass(ctx.run, pass, tokens), ...(tokens ? ['  (shares of what the feature used so far)'] : []), `Next: ${nextStep(ctx)}`);
}

// Takes back what the open pass changed, and only that. Its work is saved first and keeps a name in
// git (refs/kit/undone/). A reset, not a new version with the old files: that one would also take back
// what the pass brought in from the real project. The notes in the plan stay.
function undo(ctx, args) {
  const pass = openPass(ctx);
  const { copy, name } = ctx;
  const { options, text } = parse(args, ['reviewers', 'remaining']);
  const reviewers = reviewedBy(ctx, pass, options);
  const remaining = count(options, 'remaining');
  const findings = readFindings(readSpec(copy, name).review, numberOf(ctx.run, pass)).findings.map((f) => (f.outcome === 'fixed' ? { ...f, outcome: 'left', proof: 'its fix was taken back' } : f));
  kitSave(copy, `pass ${pass.n}, before its undo: ${name}`);
  const lost = head(copy);
  git(copy, 'update-ref', `refs/kit/undone/${name}-pass-${pass.n}-${short(lost)}`, lost);
  git(copy, 'reset', '-q', '--hard', pass.checkpoint);
  const spec = join(copy, 'specs', `${name}.md`);
  const before = readText(spec).split('\n');
  const notes = tryGit(copy, 'show', `${lost}:specs/${name}.md`);
  // What this pass proved has to be proved again: its tests may be gone
  if (notes !== null) writeFileSync(spec, `${notes.split('\n').map((line) => (before.includes(line) ? line : line.replace(/^(\s*[-*]\s+\[)[xX]\]/, '$1 ]'))).join('\n')}\n`);
  kitSave(copy, `undo pass ${pass.n}: ${name}`);
  Object.assign(pass, { state: 'undone', endedAt: now(), reviewers, findings, fixed: 0, remaining, note: note(text), undone: lost, version: head(copy) });
  ctx.run.reviewed = pass.version;
  countTokens(ctx.main, ctx.record);
  writeRecord(ctx.main, ctx.record);
  say(`PASS ${pass.n} UNDONE: the files are those of ${short(pass.checkpoint)} again (its work is kept in version ${short(lost)}).`, `Next: kit test, then ${nextStep(ctx)}`);
}

// The merge failed on a conflict (3), the tests (4) or the docs (6): the repair was looked at. Nothing
// else may change after the last pass.
function recheck(ctx, args) {
  const { run, copy } = ctx;
  const last = run.passes.at(-1);
  if (!last || last.state === 'open' || last.remaining > 0) refuse(`Not now. Next: ${nextStep(ctx)}`);
  const attempt = run.merges.at(-1);
  const before = earlierChecks(ctx);
  if (!notLookedAt(ctx).length && (![3, 4, 6].includes(attempt?.code) || attempt.at <= (run.rechecks.at(-1)?.at ?? ''))) {
    refuse('Only after a merge that failed on a conflict, the tests or the docs. Anything else that changed after the last pass: take it back, and keep the idea as a suggestion. The owner asked for it: kit iterate answered "<what they said>"');
  }
  if (run.rechecks.length >= RECHECKS) refuse(`Checked again ${RECHECKS} times already: kit iterate block "<what keeps failing>"`);
  const what = note(parse(args, []).text);
  if (!what) refuse('Say what was checked again: kit iterate recheck "<what, and by whom>"');
  needReady(ctx);
  run.reviewed = head(copy);
  run.rechecks.push({ at: now(), note: what, version: run.reviewed, ...(before.failed && { old: failures(ctx) }) });
  run.decision = null;
  writeRecord(ctx.main, ctx.record);
  say(`CHECKED AGAIN: version ${short(run.reviewed)}`, 'Next: kit iterate approve');
}

// -------------------------------------------------------------------------- approval ---
const written = (text) => Boolean(text?.trim()) && !/^<[\s\S]*>$/.test(text.trim()); // not the template's own "<...>"

// What is the owner's to allow: seen in the files that changed, or said by the plan
function ownersYes(ctx, { header }) {
  const t = touched(ctx);
  const plan = headerLine(header, 'Database change');
  const yes = /^yes\b/i.test(plan);
  const needed = [(yes || t.data.length) && `a database change (${some(t.data) || 'the plan says so'})`, t.newPackages.length && `a new package (${some(t.newPackages)})`].filter(Boolean);
  return [
    !yes && t.data.length && `the plan says "Database change: ${note(plan).slice(0, 60)}", but this changes stored data: ${some(t.data)}. Say what changes: "yes - ..."`,
    needed.length && !allowed(ctx, header) && `${needed.join(' and ')}: the owner has not said yes. Ask them ("Blocked"), then write their words in quotes and the date (2027-01-31) after "Permission:" in the plan. Allowed by a rule of AGENTS.md: "Permission: AGENTS.md: <the rule, word for word>"`,
  ];
}

function approvalProblems(ctx) {
  const { name, copy, run } = ctx;
  const last = run.passes.at(-1);
  const spec = readSpec(copy, name);
  const checks = acceptanceChecks(spec.acceptance);
  const late = last && last.state !== 'open' ? changedSince(copy, run.reviewed) : [];
  const unseen = notLookedAt(ctx);
  return [
    unsaved(copy),
    !last && 'no review pass yet (kit iterate begin 1)',
    last?.state === 'open' && `pass ${last.n} is still open`,
    last?.remaining > 0 && `${last.remaining} significant issue(s) left after pass ${last.n}`,
    late.length && `changed since the review: ${late.slice(0, 5).join(', ')} (take it back; the repair after a failed merge: kit iterate recheck; asked by the owner: kit iterate answered)`,
    ...ownersYes(ctx, spec),
    testProblem(copy),
    ...earlierProblems(ctx, spec),
    ...useProblems(ctx, spec),
    unseen.length && `checks from before fail only since the last review (${some(unseen)}): one fresh reviewer looks at that and at what the plan says about it, then: kit iterate recheck "<what, and by whom>"`,
    /^blocked\b/i.test(spec.status) && 'the plan still says it is blocked (Status)',
    !checks.length && `no acceptance checks in specs/${name}.md`,
    ...checks.filter((c) => !c.done).map((c) => `not proved: ${c.text.slice(0, 100)}`),
    ...checks.filter((c) => c.done && !/\bproof:\s*\S/i.test(c.text)).map((c) => `ticked without "proof: ...": ${c.text.slice(0, 100)}`),
    !written(spec.undo) && 'the plan does not say how to undo it (## Undo)',
    !written(spec.handover) && 'the plan has no summary for the owner (## Handover)',
  ].filter(Boolean);
}

function approve(ctx) {
  const problems = approvalProblems(ctx);
  if (problems.length) refuse(`NOT APPROVED:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  const { run, copy } = ctx;
  run.decision = { at: now(), version: head(copy), reviewed: run.reviewed, passes: run.passes.length, combined: [] };
  const tried = tryResult(copy);
  run.used = changedApp(copy, tried).length ? null : usedIn(tried);
  writeRecord(ctx.main, ctx.record);
  say(`APPROVED by the agent: version ${short(run.decision.version)}`, `Next: ${nextStep(ctx)}`);
}

function block(ctx, args) {
  const reason = note(parse(args, []).text);
  if (!reason) refuse('Say what is missing: kit iterate block "<the information or permission>"');
  if (tryGit(ctx.copy, 'ls-files', '-u')) refuse('A conflict is half resolved here: finish it, or put it aside (git merge --abort), then block.');
  ctx.run.decision = null;
  ctx.run.blocks.push({ at: now(), reason });
  countTokens(ctx.main, ctx.record);
  writeRecord(ctx.main, ctx.record);
  const file = join(ctx.copy, 'specs', `${ctx.name}.md`);
  const text = readText(file) || `# ${ctx.name}\n\nStatus:\n`; // blocked before the plan is written
  mkdirSync(dirname(file), { recursive: true });
  const line = `Status: blocked - ${reason}`;
  writeFileSync(file, /^Status:.*$/m.test(text) ? text.replace(/^Status:.*$/m, () => line) : text.replace(/\n|$/, () => `\n\n${line}\n`));
  kitSave(ctx.copy, `blocked: ${ctx.name}`);
  say(`BLOCKED: ${reason}`, 'Nothing is merged and the work copy stays. Going on: set Status back to the step you are at.');
}

// Before the merge, the owner answered a blocker or changed the request, and the passes are over: what they
// said gets one focused pass. It is not a revision round: no finished feature was handed over.
function answered({ main, name, record, run }, args) {
  const said = parse(args, []).text;
  const what = note(said);
  if (!what) refuse('Say what the owner answered: kit iterate answered "<in a few words>"');
  const last = run.passes.at(-1);
  if (!last || last.state === 'open' || (last.remaining > 0 && run.passes.length < limit(run))) refuse(`Not needed: a pass is left. Next: ${nextStep({ run, name })}`);
  if (last.remaining > 0 && !run.blocks.length) refuse(`Something significant remains, and the owner was not told. Next: ${nextStep({ run, name })}`);
  record.runs.push({ ...newRun(run.start, true), answer: what, ...(said.length > what.length && { said }), before: (run.before ?? 0) + run.passes.length });
  writeRecord(main, record);
  say('One focused pass for what the owner said.', 'Next: make the change, kit test, kit iterate begin 1');
}

// --------------------------------------------------------- what the other kit commands use ---
// May this version be merged? The approved one, or the approved one with the merges of the real
// project that `kit merge` made itself.
function gate(main, name, tested) {
  const ctx = open(main, name);
  const version = tested || head(ctx.copy);
  const { decision } = ctx.run;
  if (decision && (decision.version === version || decision.combined.includes(version))) return;
  const why = decision ? `it was approved as ${short(decision.version)} and has changed since (now ${short(version)})` : 'no approval is recorded for it';
  refuse(`Not merged: ${why}.\nNext, in the work copy: ${decision ? 'kit iterate approve (it says what is missing)' : nextStep(ctx)}\nOnly when the owner says to merge it as it is: kit merge-anyway ${name}`);
}

function keepNote(main, name, [kind, value]) {
  const { record, run } = open(main, name);
  if (kind === 'combined') {
    // Only on top of the approved version: what was saved in between is not approved
    const before = tryGit(main, 'rev-parse', `${value}^1`);
    if (run.decision && [run.decision.version, ...run.decision.combined].includes(before)) { run.decision.combined.push(value); run.reviewed = value; }
  }
  else if (kind === 'anyway') run.anyway = now();
  else if (kind === 'attempt') run.merges.push({ at: now(), code: Number(value) });
  else if (kind === 'merged') run.merged = { at: now(), version: value };
  else if (kind === 'after') run.merged = { ...run.merged, after: Number(value) };
  else if (kind === 'discarded') { run.discarded = now(); seen(run); }
  else refuse(`Unknown note ${kind}`);
  writeRecord(main, record);
}

// A new work copy starts a new run, also under a name used before
function started(main, name, root) {
  const record = readRecord(main, name);
  record.runs.push(seen(newRun(git(main, 'rev-parse', 'HEAD'), Boolean(root))));
  record.for = root || null;
  writeRecord(main, record);
}

// The version of its last merge (not undone since), for a session that resumes after it
const isMerged = (feature) => (['live', 'to-publish'].includes(feature?.state) && !feature.undone) || feature?.notLive === true;
const isUndone = (feature) => feature?.state === 'undone' || feature?.undone === true;
function merged(main, name) {
  const version = readRecord(main, name).runs.at(-1)?.merged?.version;
  if (version && isMerged(readFeatures(main).features.find((f) => f.name === name))) say(short(version));
}

const family = (root) => [root.name, ...root.rounds.map((r) => r.copy)];
const ownerRounds = (record) => record.rounds.filter((r) => !r.repair).length;

// The owner answered a handover: one more round, in a work copy of its own. Prints its name and idea.
// The repair of a result that does not work live is made the same way, and is not a round of the owner.
function feedback(main, name) {
  const features = readFeatures(main).features;
  const root = readRecord(main, name).for ?? name;
  const record = readRecord(main, root);
  if (!isMerged(features.find((f) => f.name === root))) refuse(`'${root}' is not merged: make the change in its own work copy, or start a new feature.`);
  const broken = family(record).some((n) => features.find((f) => f.name === n)?.notLive);
  const last = record.rounds.at(-1);
  // A round that is still being built (or was thrown away) is the same batch: counted already
  const same = last && !readRecord(main, last.copy).runs.at(-1)?.merged;
  if (!same || !existsSync(copyOf(main, last.copy))) {
    const taken = (copy) => existsSync(copyOf(main, copy)) || existsSync(join(main, 'specs', `${copy}.md`)) || tryGit(main, 'rev-parse', '--verify', '-q', `refs/heads/feature/${copy}`) !== null;
    let n = 2;
    const named = () => `${root.slice(0, 36).replace(/-+$/, '')}-${n}`;
    while (taken(named())) n += 1;
    if (same) last.copy = named();
    else record.rounds.push({ n: record.rounds.length + 1, at: now(), copy: named(), ...(broken && { repair: true }) });
    writeRecord(main, record);
  }
  say(`${record.rounds.at(-1).copy} ${root} ${features.find((f) => f.name === root)?.idea ?? ''}`.trim());
}

// -------------------------------------------------------------------------- handover ---
const WEEK = 7 * 86400e3;
// Merged in the last week and never handed over: the session was cut in between (shown by `kit status`).
// The same for a feature taken out or put back whose live app nobody looked at
function pending(main) {
  const all = readMerged(main);
  for (const [name, { merge, feature }] of all) {
    const turn = turnOf(readNotes(main, name), merge);
    if (Date.now() - Date.parse(feature.since) > WEEK || !(toLookAt(feature, turn, merge))) continue;
    say(`- ${name}`, `    ${merge.undone ? 'out of the code' : 'put back in the code'}, but the live app was not looked at yet: look, then kit iterate handover ${name}`, `    (its live step once more: kit ${merge.undone ? 'undo' : 'redo'} ${name})`);
  }
  const waiting = records(main, true).filter((r) => r.runs.at(-1)?.merged && !r.runs.at(-1).handover && all.has(r.name) && !isTurned(all.get(r.name).merge) && Date.now() - Date.parse(r.runs.at(-1).merged.at) < WEEK);
  const features = waiting.length ? readFeatures(main).features : [];
  for (const { name } of waiting) if (isMerged(features.find((f) => f.name === name))) say(`- ${name}`, '    merged, not handed over yet: check the live result, then kit iterate handover', `    (kit iterate status ${name})`);
}

// The average amount of the other features here, once there are enough to compare with
const measured = (main) => records(main, true).map((r) => ({ name: r.name, tokens: r.runs.at(-1)?.handover && r.runs.at(-1).tokens })).filter((r) => r.tokens?.priced);
function usual(main, name) {
  const others = measured(main).filter((r) => r.name !== name);
  return others.length < USUAL ? null : others.reduce((sum, r) => sum + r.tokens.total, 0) / others.length;
}

// What a merge touched, by the rules from before it and by those of today
const mergeTouched = (main, version) => touches(main, `${version}^1`, version, ...[`${version}^1`, 'HEAD'].map((v) => fileAt(main, v, 'AGENTS.md')));

// What the owner sees before anything else: from the merge itself, not from what was written about it
function firstLook(main, name, version) {
  const t = mergeTouched(main, version);
  const said = note(headerLine(readSpec(main, name).header, 'Permission'));
  return [...lookFirst(t).map(([, text]) => text), ...(t.data.length || t.newPackages.length ? [`Allowed, says the plan: ${said || 'nothing is written'}`] : [])];
}

function handover(main, args) {
  const { options, text } = parse(args.slice(1), ['live']);
  const name = args[0] ?? '';
  const record = readRecord(main, name);
  const found = readMerged(main).get(name);
  if (found && isTurned(found.merge)) return lookedAt(main, record, found, options, text);
  const run = record.runs.at(-1);
  if (!run?.merged) refuse(`'${name}' has no recorded merge: nothing to hand over. Blocked work: kit iterate block "..."`);
  if (!LIVE.includes(options.live)) refuse(`Usage: kit iterate handover <name> --live ${LIVE.join('|')} "<how it was checked>"`);
  const how = note(text);
  const features = readFeatures(main).features;
  const feature = features.find((f) => f.name === name);
  if (((feature?.state === 'to-publish' && !feature.byOwner) || feature?.unpublished) && !['to-publish', 'failed'].includes(options.live)) refuse('This project is published by a separate step, which has not happened: --live to-publish');
  if (run.merged.after && !['ok', 'failed'].includes(options.live)) refuse('scripts/after-merge.sh failed: --live failed, or ok once you saw that it works.');
  if (['ok', 'failed'].includes(options.live) && !how) refuse('Say how the live result was checked, e.g. "GET / answers 200 and shows the new button".');
  run.handover = { at: run.handover?.at ?? now(), live: options.live, note: how };
  // Said before the publishing step: once git shows that step as done, this no longer counts (lib/features.mjs)
  if (options.live === 'to-publish' && feature?.state === 'to-publish' && !feature.byOwner) run.handover.unpublished = true;
  seen(run);
  const tokens = countTokens(main, record);
  writeRecord(main, record);
  // It works now: so does what it repaired
  const repaired = [];
  for (const other of record.for && options.live !== 'failed' ? family(readRecord(main, record.for)) : []) {
    if (other === name || !features.find((f) => f.name === other)?.notLive) continue;
    const old = readRecord(main, other);
    const turn = turnOf(old, readMerged(main).get(other).merge);
    if (turn) turn.check = { at: now(), live: options.live, note: `repaired by ${name}` };
    else old.runs.at(-1).handover = { at: old.runs.at(-1).handover?.at ?? now(), live: options.live, note: `repaired by ${name}` };
    writeRecord(main, old);
    repaired.push(other);
  }
  const { version, at } = run.merged;
  const live = { ok: `live, checked: ${how}`, failed: `NOT WORKING LIVE: ${how}`, 'to-publish': 'Merged, to publish: not live before its own publishing step', none: `nothing runs from it${how ? `: ${how}` : ''}` }[options.live];
  const first = firstLook(main, name, version);
  const plan = readSpec(main, name);
  const facts = [
    `Merged: version ${short(version)}, ${at.slice(0, 16).replace('T', ' ')} UTC${run.anyway ? ' (on the owner\'s word, without the agent\'s approval)' : ''}`,
    `Live: ${live}`, ...repaired.map((n) => `Repaired: ${n}`), ...usedLines(trySteps(plan.tryIt), run.used), ...oldLines(readOld(plan.review)), ...achieved(record, main, tokens, usual(main, name)),
    `Undo: git revert -m 1 ${short(version)}, and the live app with it: kit undo ${name}`,
  ];
  addResult(join(main, '.kit/runs', name, 'review'), [...first.map((f) => `Look at this first: ${f}`), ...facts]);
  say(`HANDOVER: ${name}`, ...(first.length ? ['  LOOK AT THIS FIRST (above the five parts, in the owner\'s words):', ...first.map((f) => `    ${f}`)] : []), ...facts.map((f) => `  ${f}`), `  Undo in the plan: specs/${name}.md, "Undo" (data to recover, if any)`);
}

// --------------------------------------------------------------------- undo and put back ---
// `kit undo` and `kit redo` (bin/kit) do the work; here is what they have to do, what they note, and what is said.
// One entry for each time a feature was taken out or put back, by its version:
// record.turns: { at, version, undone, after: exit code of the live step (null: not run), check: what the look said }
// record.turning: { at, from, undone }: noted before the code is changed, for a run that is cut short there
const readNotes = (main, name) => { try { return readRecord(main, name); } catch { return null; } };

const toLookAt = (feature, turn, merge) => isTurned(merge) && Boolean((feature.undone && feature.unchecked) || (turn && !turn.check));
// The entry of the version that took it out or put it back; made here when that was not done, or not finished, by the kit
function turnEntry(record, merge) {
  const turn = turnOf(record, merge) ?? { at: now(), version: merge.last.hash, undone: merge.undone, after: null, check: null };
  record.turns ??= [];
  if (!record.turns.includes(turn)) record.turns.push(turn);
  delete record.turning;
  return turn;
}

// A line of the plan as it was merged ("Database change: yes - ..."): the undo takes the file itself away
const planOf = (main, name, merge) => tryGit(main, 'show', `${merge.hash}:specs/${name}.md`) ?? '';
function planLine(main, name, merge, key) {
  const value = headerLine(planOf(main, name, merge).split(/^## /m)[0], key);
  return { yes: /^yes\b/i.test(value), no: /^no\b(?! *\|)/i.test(value), text: note(value.replace(/^yes\b[\s:-]*/i, '')) || 'the plan does not say what' };
}
function dataLine(main, name, merge) {
  const data = planLine(main, name, merge, 'Database change');
  const files = some(mergeTouched(main, merge.hash).data);
  if (data.yes) return merge.undone ? `STAYS CHANGED: ${data.text}. No data was touched: tell the owner.` : `DATA: the feature needs this change, which was not applied again: ${data.text}`;
  if (files) return `DATA: its plan says ${data.no ? 'no change of data' : 'nothing clear about data'}, but it changed ${files}. Look at its changes before you tell the owner.`;
  return data.no ? 'DATA: no change of data in its plan.' : 'DATA: its plan does not say whether it changed data. Look at its changes before you tell the owner.';
}

// The rounds of one feature (`x`, `x-2`, ...) that are in the code, or out of it, other than this one
function otherRounds(main, name, merges, undone) {
  const root = readRecord(main, name).for ?? name;
  // A name can be there twice: a round that was taken out, and the next one that took its name
  const names = [...new Set(family(readRecord(main, root)))].filter((n) => merges.has(n));
  const here = names.indexOf(name);
  const which = (list) => list.filter((n) => merges.get(n).merge.undone === undone);
  return { earlier: which(names.slice(0, here)), later: which(names.slice(here + 1)) };
}

// First line, for bin/kit: "revert <arguments>", "finish <version>" (the code is done, the live app not) or "done"
function turning(main, action, name, how = '') {
  const merges = readMerged(main);
  const taken = action === 'undo';
  if (!name) return refuse(lastOnes(main, merges, taken));
  const record = readRecord(main, name);
  const found = merges.get(name);
  if (!found) refuse(`'${name}' is not a feature that was merged. Nothing was changed. See: kit features --all`);
  const { merge } = found;
  const finish = merge.undone === taken;
  if (finish && !taken && !isTurned(merge)) refuse(`'${name}' is not taken out: nothing to put back.`);
  if (finish) {
    if (['ok', 'none'].includes(turnOf(record, merge)?.check?.live)) return say('done');
  } else {
    const { earlier, later } = otherRounds(main, name, merges, !taken);
    if (taken && later.length) refuse(`'${name}' was improved since, and that is still in: newest first. Nothing was changed.\nFirst: kit undo ${later.at(-1)}`);
    if (!taken && earlier.length) refuse(`'${name}' improves what is not in: oldest first. Nothing was changed.\nFirst: kit redo ${earlier[0]}`);
  }
  const data = planLine(main, name, merge, 'Database change');
  const script = ['HEAD', merge.hash, `${merge.hash}^1`].some((version) => hasLiveStep(main, version));
  // Only a clear no lets the script run unread: the owner's data counts more than one more step
  const files = script && !how ? some(mergeTouched(main, merge.hash).data) : '';
  if ((!data.no || files) && script && !how) {
    refuse(`STOP: ${data.yes ? `'${name}' changed data (${data.text})` : files ? `'${name}' changed stored data (${files}), and its plan does not say so` : `the plan of '${name}' does not say clearly that it changed no data`}, and scripts/after-merge.sh runs when it is ${taken ? 'taken out' : 'put back'}. Nothing was changed.
Read that script first, as it is before and after the feature:
  it changes no data:      kit ${action} ${name} --script-safe
  it does, or may do so:   kit ${action} ${name} --code-only   (the script does not run: put the app live as AGENTS.md says, without that step)`, 15);
  }
  return say(finish ? `finish ${merge.last.hash}` : taken ? `revert -m 1 ${merge.hash}` : `revert ${merge.last.hash}`);
}

// No name given: nothing is taken out on a guess, an undo that was cut short and asked again would take a second one
function lastOnes(main, merges, taken) {
  const newest = [...merges.values()].sort((a, b) => b.merge.last.order - a.merge.last.order);
  const open = newest.filter(({ feature }) => feature.undone && !feature.byOwner && (feature.unchecked || feature.blocked)).map(({ feature }) => `Not finished yet: kit undo ${feature.name}   (out of the code, not seen live)`);
  const last = newest.filter(({ merge }) => merge.undone !== taken).sort((a, b) => (taken ? 0 : b.merge.last.order - a.merge.last.order))[0];
  if (!last) return [...open, taken ? 'No feature to take out.' : 'No feature to put back.'].join('\n');
  const { name } = last.feature;
  const { earlier } = taken ? otherRounds(main, name, merges, false) : { earlier: [] };
  return [...open, `The last feature${taken ? '' : ' that was taken out'}: kit ${taken ? 'undo' : 'redo'} ${name}${earlier.length ? `   (it improves ${earlier[0]}; to take the whole feature out, then: ${earlier.toReversed().map((n) => `kit undo ${n}`).join(', ')})` : ''}`, 'Nothing was changed: give the name.'].join('\n');
}

// Noted before the code is changed (`begin`) and before the live step runs: cut short there, it is an undo to finish
function noteTurn(main, name, version, action) {
  const record = readRecord(main, name);
  if (version === 'begin') {
    record.turning = { at: now(), from: git(main, 'rev-parse', 'HEAD'), undone: action === 'undo' };
    return writeRecord(main, record);
  }
  delete record.turning;
  record.turns = [...(record.turns ?? []).filter((t) => t.version !== version), { at: now(), version, undone: action === 'undo', after: null, check: null }];
  return writeRecord(main, record);
}

// The live step ran (its exit code), was not there ("none") or was left out ("skipped"). Exit 13: not live
function turned(main, name, result) {
  const record = readRecord(main, name);
  const { merge, neverLive } = readMerged(main).get(name);
  const turn = turnEntry(record, merge);
  // There just before, and not now: the feature had brought it
  const gone = result === 'none' && merge.undone && hasLiveStep(main, `${merge.last.hash}^1`);
  turn.after = gone ? 127 : /^\d+$/.test(result) ? Number(result) : null;
  // No live step, and no live app that ever had it: that is known without a look
  const noApp = mergeCheck(record, merge)?.live === 'none';
  const nothing = merge.undone && result === 'none' && !gone && !hasLiveStep(main, merge.hash) && (noApp || neverLive);
  if (nothing) turn.check = { at: now(), live: 'none', note: noApp ? 'nothing runs from this project' : 'it was never published' };
  writeRecord(main, record);
  const merges = readMerged(main);
  const { feature } = merges.get(name);
  const [action, wanted, risk] = merge.undone ? ['undo', 'the earlier version', 'still have the feature'] : ['redo', 'the feature', 'still be without it'];
  const waits = feature.unpublished || (feature.state === 'to-publish' && !feature.byOwner && !feature.unchecked);
  const restart = planLine(main, name, merge, 'Restart needed after merge');
  const { earlier } = otherRounds(main, name, merges, false);
  say(
    `CODE: '${name}' is ${merge.undone ? 'out of' : 'back in'} the real project (version ${short(merge.last.hash)}; the history keeps everything).`,
    ...(gone ? [`NOT LIVE: scripts/after-merge.sh came with the feature and is gone with it: nothing put ${wanted} live.`, `The app may ${risk}: check it now, and put it right as AGENTS.md says.`]
      : turn.after ? [`NOT LIVE: scripts/after-merge.sh failed (code ${turn.after}, see above).`, `The app may ${risk}, or not run at all: check it now. Once the cause is gone: kit ${action} ${name} runs that step again.`]
      : result === 'skipped' ? [`LIVE STEP: left out. Nothing put ${wanted} live: do it as AGENTS.md says, without what changes data.`]
      : result === 'none' ? [nothing ? 'LIVE STEP: none needed, the live app never had it or nothing runs from this project.' : `LIVE STEP: there is no scripts/after-merge.sh, so nothing put ${wanted} live: restart the app as AGENTS.md says, when that is yours to do.`]
      : ['LIVE STEP: scripts/after-merge.sh ran.']),
    ...(merge.undone && !gone && tryGit(main, 'diff', '--quiet', `${merge.hash}^1`, merge.hash, '--', 'scripts/after-merge.sh') === null ? ['LOOK TWICE: the feature also changed scripts/after-merge.sh. What only its version put live can still be there.'] : []),
    ...(waits ? [`NOT LIVE YET: this project is published by a separate step, which is the owner's. Until then the live app may ${risk}.`] : []),
    dataLine(main, name, merge), ...(restart.yes ? [`RESTART: its plan says: ${restart.text}`] : []),
    ...(merge.undone && earlier.length ? [`STILL IN: ${earlier.join(', ')}, which '${name}' improved. The owner wants the whole feature out: kit undo ${earlier.at(-1)}`] : []),
    nothing ? 'NEXT: nothing to look at live. Tell the owner.'
      : turn.after ? `NEXT: look at the live app. Put right now: kit ${action} ${name} again. Else: kit iterate handover ${name} --live failed "<what you saw>"`
      : waits ? `NEXT: kit iterate handover ${name} --live to-publish. After that step: look at the live app, and the same with ok or failed "<what you saw>"`
      : `NEXT: look at the live app, then: kit iterate handover ${name} --live ${LIVE.join('|')} "<what you saw>"`,
  );
  if (turn.after) process.exitCode = 13;
}

// `kit iterate handover` of a feature that was taken out or put back: what the look at the live app said
function lookedAt(main, record, { merge, feature }, { live }, text) {
  const { name } = feature;
  if (!LIVE.includes(live)) refuse(`Usage: kit iterate handover <name> --live ${LIVE.join('|')} "<what you saw>"`);
  const how = note(text);
  const waits = feature.unpublished || (feature.state === 'to-publish' && !feature.byOwner && !feature.unchecked);
  if (waits && !['to-publish', 'failed'].includes(live)) refuse('This project is published by a separate step, which has not happened: --live to-publish');
  const turn = turnEntry(record, merge); // also when it was done by hand (`git revert`)
  if (turn.after && !['ok', 'failed'].includes(live)) refuse('scripts/after-merge.sh failed: --live failed, or ok once you saw that the live app is right.');
  if (live === 'none' && (hasLiveStep(main, merge.hash) || hasLiveStep(main, 'HEAD'))) refuse('This project has a live app (scripts/after-merge.sh): look at it, then --live ok or failed.');
  if (['ok', 'failed'].includes(live) && !how) refuse('Say how the live app was checked, e.g. "GET / answers 200 and the button is gone".');
  turn.check = { at: now(), live, note: how, ...(live === 'to-publish' && waits && { unpublished: true }) };
  writeRecord(main, record);
  const title = (merge.undone ? { ok: 'UNDONE', none: 'UNDONE', failed: 'NOT UNDONE LIVE', 'to-publish': 'NOT UNDONE LIVE YET' } : { ok: 'BACK LIVE', none: 'PUT BACK', failed: 'NOT BACK LIVE', 'to-publish': 'NOT BACK LIVE YET' })[live];
  const facts = [
    `Code: ${merge.undone ? 'out' : 'back in'}, version ${short(merge.last.hash)}, ${merge.last.date.slice(0, 10)}`,
    `Live: ${{ ok: `${merge.undone ? 'the earlier version' : 'the feature'} is live again, checked: ${how}`, failed: `NOT WORKING LIVE: ${how}`, 'to-publish': `the live app may still be as before, until ${waits ? 'its own publishing step' : 'the step left to the owner'}${how ? `: ${how}` : ''}`, none: `nothing runs from it${how ? `: ${how}` : ''}` }[live]}`,
    dataLine(main, name, merge), `${merge.undone ? 'To have it back' : 'To take it out again'}: kit ${merge.undone ? 'redo' : 'undo'} ${name}`,
  ];
  addTurn(join(main, '.kit/runs', name, 'review'), `${merge.undone ? 'Taken out' : 'Put back'} after this result`, facts);
  say(`${title}: ${name}`, ...facts.map((f) => `  ${f}`));
  const plan = merge.undone ? note(specSections(planOf(main, name, merge)).undo) : '';
  if (written(plan)) say(`  Its plan said about the undo: ${plan}`);
}

// ----------------------------------------------------------------------------- stats ---

export function readStats(main) {
  const all = records(main, true); // a damaged record: unknown
  const byName = new Map(all.map((r) => [r.name, r]));
  const features = readFeatures(main).features.filter((f) => isMerged(f) || isUndone(f));
  const counted = features.filter((f) => byName.get(f.name)?.runs.some((r) => r.merged) && !byName.get(f.name).for)
    .map((f) => ({ name: f.name, state: f.state, ...(f.undone && { undone: true }), since: f.since, rounds: ownerRounds(byName.get(f.name)) }));
  const unknown = features.filter((f) => !byName.get(f.name)?.runs.some((r) => r.merged));
  const runs = all.flatMap((r) => r.runs);
  const after = counted.slice(0, COMPARED);
  const reviewed = all.filter((r) => r.runs.length).flatMap((r) => sinceStart(r).flatMap((one) => one.passes.map((pass) => { const tokens = sinceStart(r).at(-1).tokens; return { pass, tokens, step: tokens?.steps[`pass ${numberOf(one, pass)}`] }; })));
  const costs = measured(main).map((r) => r.tokens);
  const average = (numbers) => (numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null);
  const kept = after.filter((f) => f.rounds === 0 && !isUndone(f)).length;
  return {
    features: counted,
    before: { features: Math.min(unknown.length, COMPARED), averageRounds: null, withoutRevision: null },
    after: { features: after.length, averageRounds: after.length ? after.reduce((sum, f) => sum + f.rounds, 0) / after.length : null, withoutRevision: after.length ? kept / after.length : null },
    unknown: unknown.length,
    passes: { first: runs.filter((r) => r.passes.length >= 1).length, second: runs.filter((r) => r.passes.length >= 2).length, undone: runs.flatMap((r) => r.passes).filter((p) => p.state === 'undone').length },
    blockers: runs.reduce((sum, r) => sum + r.blocks.length, 0),
    merges: { done: runs.filter((r) => r.merged).length, notLive: features.filter((f) => f.notLive).length, refused: runs.flatMap((r) => r.merges).filter((m) => m.code && m.code !== 13).length },
    tokens: { features: costs.length, averageCost: average(costs.map((t) => t.total)), reviewShare: average(costs.map((t) => Object.entries(t.steps).filter(([s]) => s.startsWith('pass')).reduce((sum, [, s]) => sum + s.total, 0) / t.total)) },
    reviewers: reviewerStats(reviewed),
  };
}

function stats(main, args) {
  const s = readStats(main);
  if (args.includes('--json')) return say(JSON.stringify(s, null, 2));
  const figures = (g) => (g.averageRounds === null ? 'unknown (no record)' : `${g.averageRounds.toFixed(1)} revision rounds on average, ${Math.round(g.withoutRevision * 100)} % without a revision so far`);
  return say(
    `Before (last ${s.before.features} features without a record): ${s.before.features ? figures(s.before) : 'none'}`,
    `After  (last ${s.after.features} features with one): ${s.after.features ? figures(s.after) : 'none yet'}`,
    `Passes: ${s.passes.first} first, ${s.passes.second} second, ${s.passes.undone} undone. Blockers: ${s.blockers}.`,
    `Merges: ${s.merges.done} done (${s.merges.notLive} not working live), ${s.merges.refused} attempts stopped.`,
    s.tokens.features ? `Tokens (${s.tokens.features} measured, at list prices; a subscription is not billed this way): ${money({ priced: true, total: s.tokens.averageCost })} per feature, ${Math.round(s.tokens.reviewShare * 100)} % of it for the review passes.` : 'Tokens: none measured yet.',
    ...(s.reviewers.length ? ['What each reviewer brought (confirmed findings):'] : []),
    ...s.reviewers.map((r) => `  ${r.name}: ${r.reviews} review(s), ${r.found} found, ${r.alone} seen by nobody else (${r.significantAlone} significant), ${r.wrong} not true${r.averageCost === null ? '' : `, ${money({ priced: true, total: r.averageCost })} each`}`),
    ...s.features.slice(0, COMPARED).map((f) => `  ${f.since.slice(0, 10)}  ${f.name}: ${f.rounds} round(s)${f.state === 'undone' ? ', undone' : f.undone ? ', undo to finish' : ''}`),
  );
}

function status(main, here, args) {
  const name = args[0] ?? (dirname(here) === join(main, '.claude/worktrees') ? basename(here) : refuse('Usage: kit iterate status <name> (or run it inside a work copy)'));
  if (!existsSync(copyOf(main, name)) && !readRecord(main, name).runs.length) refuse(`Nothing is recorded for '${name}'.`);
  const ctx = open(main, name);
  const found = existsSync(ctx.copy) ? null : readMerged(main).get(name);
  const turnedTo = found && isTurned(found.merge) ? [found.merge.undone ? 'out of the code' : 'back in the code', toLookAt(found.feature, turnOf(ctx.record, found.merge), found.merge)] : null;
  say(
    `${name}${ctx.record.for ? ` (feedback on ${ctx.record.for})` : ''}: ${ctx.run.passes.length} of ${limit(ctx.run)} passes, ${ownerRounds(ctx.record)} round(s) of feedback`,
    ...achieved(ctx.record, existsSync(ctx.copy) ? ctx.copy : main, ctx.run.tokens ?? null).map((l) => `  ${l}`), ...ctx.run.blocks.slice(-1).map((b) => `  Last blocker: ${b.reason}`),
    ...(ctx.run.merged ? [`  Merged: version ${short(ctx.run.merged.version)}`] : []), ...(turnedTo ? [`  Since then: ${turnedTo[0]}${found.feature.blocked ? `, ${found.feature.blocked}` : ''}`] : []),
    `Next: ${turnedTo ? (turnedTo[1] ? `look at the live app, then: kit iterate handover ${name} --live ${LIVE.join('|')} "<what you saw>"` : 'done: see kit features') : nextStep(ctx)}`,
  );
}

const HELP = `kit iterate - review passes, the agent's approval and the owner's feedback (used by the iterate skill)
  kit iterate [status [<name>]]       where the feature stands, and the next step
  kit iterate begin <1|2>             open a pass: checkpoint, and the files for a fresh reviewer
  kit iterate end --reviewers code,qa[,product,architect,security] ["note"]
                                      the findings are read from the plan; nobody found anything: --fixed 0 --remaining 0
  kit iterate undo --reviewers ... --remaining N ["why"]   take back the open pass alone
  kit iterate recheck "what"          the merge failed (conflict, tests, docs): the repair was looked at
  kit iterate approve                 record the approval of this version, or say what is missing
  kit iterate block "what is missing" stop: nothing is merged, the owner is needed
  kit iterate answered "what they said"    before the merge, passes over: one focused pass for the owner's answer
  kit iterate handover <name> --live ok|failed|to-publish|none ["how"]   after the merge: the facts for the owner
                                      after kit undo or kit redo: what the look at the live app said
  kit iterate stats [--json]          revision rounds, passes, blockers, merges, tokens, what each reviewer brought`;

export function run(main, here, command = 'status', args = []) {
  const inCopy = { begin, end, undo, recheck, approve, block, answered };
  if (Object.hasOwn(inCopy, command)) return inCopy[command](insideCopy(main, here), args);
  const anywhere = {
    help: () => say(HELP), status: () => status(main, here, args), handover: () => handover(main, args), stats: () => stats(main, args),
    turning: () => turning(main, ...args), 'note-turn': () => noteTurn(main, ...args), turned: () => turned(main, ...args),
    earlier: () => earlier(main, here, args), gate: () => gate(main, ...args), started: () => started(main, ...args), note: () => keepNote(main, args[0], args.slice(1)), merged: () => merged(main, args[0]), feedback: () => feedback(main, args[0]), pending: () => pending(main),
  };
  return (Object.hasOwn(anywhere, command) ? anywhere[command] : () => refuse(`Unknown: ${command}\n${HELP}`))();
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [main, here, ...rest] = process.argv.slice(2);
  try { run(realpathSync(main), realpathSync(here), ...(rest.length ? [rest[0], rest.slice(1)] : [])); } catch (err) {
    console.error(err instanceof Refused ? err.message : `ERROR: ${err.stderr?.trim() || err.message}`);
    process.exit(err instanceof Refused ? err.code : 1);
  }
}
