// What each review pass found, what became of it, and what it used: the lines the owner gets with every
// finished feature, so that they can judge whether a pass was worth its tokens. Used by iterate.mjs.
// Pure functions, Node built-ins only.
export const REVIEWERS = ['code', 'qa', 'product', 'architect', 'security'];
const ITSELF = ['agent', 'tests', 'owner']; // found without a reviewer
const WEIGHTS = ['significant', 'minor'];
const OUTCOMES = ['fixed', 'left', 'wrong'];
// What the owner reads instead of the short names
const NAMES = { code: 'code review', qa: 'tester', agent: 'the agent itself', tests: 'the tests', owner: 'you' };
const named = (who) => NAMES[who] ?? who;
const SHOWN = 6; // findings of one pass in the handover; all are in the plan and on the evidence page

/** One finding is one line under "## Review" in the plan. */
export const form = (n) => `- P${n} | significant or minor | fixed, left or wrong | who found it (${[...REVIEWERS, ...ITSELF].join(', ')}) | what was wrong, in the owner's words | the proof (left or wrong: why)`;

const cut = (text, max = 200) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The lines of "## Review"; a long one can go on below, indented
function entriesOf(review) {
  const entries = [];
  for (const line of String(review ?? '').split('\n')) {
    if (/^\s{2,}\S/.test(line) && !/^\s*[-*]\s/.test(line) && entries.length && entries.at(-1)) entries.push(`${entries.pop()} ${line.trim()}`);
    else entries.push(line.trim());
  }
  return entries;
}
const partsOf = (text) => text.replace(/\|\s*$/, '').split(/(?<!\|)\|(?!\|)/).map((p) => p.trim());

/** A check from before that rightly fails on the new code is one line there, too. */
export const oldForm = '- OLD | asked or same | what it wanted, and what happens now, in the owner\'s words | asked: "the words of their request"; same (only the check was out of date): the test that shows it now';

/** Those lines: { asked, what, why }, and what is wrong with the way they are written. */
export function readOld(review) {
  const lines = [];
  const problems = [];
  for (const entry of entriesOf(review)) {
    const text = entry.match(/^[-*]\s+[*_`]*OLD\b[*_`]*\s*\|?(.*)$/i)?.[1];
    if (text === undefined) continue;
    const parts = partsOf(text);
    const kind = parts[0].toLowerCase();
    if (parts.length < 3 || parts.includes('')) problems.push(`not in the form, or a part is missing: ${cut(entry, 90)}`);
    else if (!['asked', 'same'].includes(kind)) problems.push(`"${kind}" is not asked or same: ${cut(entry, 90)}`);
    else lines.push({ asked: kind === 'asked', what: cut(parts.slice(1, -1).join(' | ')), why: parts.at(-1) }); // all of it: these words are looked for in the request
  }
  return { lines, problems };
}

/** The same for the owner: what works differently now, one by one, and how many checks were only out of date. */
export function oldLines({ lines }) {
  const same = lines.filter((l) => !l.asked).length;
  return [...lines.filter((l) => l.asked).map((l) => `Works differently than before, as asked: ${l.what} (${cut(l.why, 120)})`), ...(same ? [`${many(same, 'earlier check')} ${same === 1 ? 'was' : 'were'} adapted: the app does the same as before`] : [])];
}

/** The findings of pass `n` in the text of "## Review", and what is wrong with the way they are written. */
export function readFindings(review, n, reviewers = REVIEWERS) {
  const findings = [];
  const problems = [];
  for (const entry of entriesOf(review)) {
    // Whatever starts like a finding has to be one: a line that is nearly right must not get lost
    const number = Number(entry.match(/^[\s>|*_`-]*(?:\d+[.)]\s*)?(?:\[[ xX]\]\s*)?[*_`]*P(\d)\b/i)?.[1] ?? 0);
    if (!number || number < n) continue;
    const parts = partsOf(entry.match(/^[-*]\s+\**P\d+\**\s*\|(.*)$/i)?.[1] ?? '');
    const [weight, outcome, who, what] = [parts[0].toLowerCase(), (parts[1] ?? '').toLowerCase(), parts[2] ?? '', parts.slice(3, -1).join(' | ')];
    const by = [...new Set(who.toLowerCase().split(/\s*(?:,|\+|&|\band\b)\s*/).filter(Boolean))];
    const proof = parts.length > 4 ? parts.at(-1) : '';
    const unknown = by.find((w) => !reviewers.includes(w) && !ITSELF.includes(w));
    const problem = number > n ? `pass ${number} has not begun`
      : parts.length < 5 || !what || !proof ? 'not in the form, or a part is missing'
        : !WEIGHTS.includes(weight) ? `"${weight}" is not ${WEIGHTS.join(' or ')}`
          : !OUTCOMES.includes(outcome) ? `"${outcome}" is not ${OUTCOMES.join(', ')}`
            : !by.length ? 'nobody found it' : unknown ? `"${unknown}" did not review in this pass` : null;
    if (problem) problems.push(`${problem}: ${cut(entry, 90)}`);
    else findings.push({ weight, outcome, by, what: cut(what), proof: cut(proof, 120) });
  }
  return { findings, problems };
}

const real = (findings) => findings.filter((f) => f.outcome !== 'wrong');
const significant = (findings) => findings.filter((f) => f.weight === 'significant');
export const counts = (findings) => ({ fixed: findings.filter((f) => f.outcome === 'fixed').length, remaining: significant(findings).filter((f) => f.outcome === 'left').length });

/** What one reviewer brought: confirmed findings, those nobody else had, and claims that were not true. */
export function share(findings, who) {
  const mine = real(findings).filter((f) => f.by.includes(who));
  const alone = mine.filter((f) => f.by.length === 1);
  return { found: mine.length, alone: alone.length, significantAlone: significant(alone).length, wrong: findings.filter((f) => f.outcome === 'wrong' && f.by.includes(who)).length };
}

/** Was the pass worth it? By what it changed for the owner, not by how much it wrote. `handed`: a later pass took over what it left. */
export function verdict({ state, findings = [], remaining = 0, handed = false }) {
  if (state === 'undone') return 'Not worth it: its fixes broke the tests and were taken back';
  const repaired = significant(findings).filter((f) => f.outcome === 'fixed').length;
  const fate = handed ? 'for the next pass to repair' : 'still there';
  if (repaired) return `Worth it: ${many(repaired, 'significant problem')} repaired before you could meet ${repaired === 1 ? 'it' : 'them'}${remaining ? `; ${remaining} more, ${fate}` : ''}`;
  if (remaining) return `Worth it: it found ${many(remaining, 'significant problem')}, ${fate}`;
  if (findings.some((f) => f.outcome === 'fixed')) return 'Small improvements only: nothing significant was wrong';
  return 'Nothing to fix: it only confirmed the result';
}

export const percent = (part, whole) => { const p = (100 * part) / whole; return p > 0 && p < 1 ? 'under 1 %' : `${Math.round(p)} %`; };
export const money = (tokens, amount = tokens.total) => (tokens.priced ? `about $${amount.toFixed(2)}` : null);

const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);

/** The lines under a pass. `step`: its part of `tokens`, both null when not measured. */
export function passLines(pass, tokens, step) {
  const findings = pass.findings ?? null; // null: a pass from before the kit noted them
  if (!findings) return [];
  const order = (f) => WEIGHTS.indexOf(f.weight) * 10 + OUTCOMES.indexOf(f.outcome);
  const sorted = [...findings].sort((a, b) => order(a) - order(b));
  const label = (f) => ({ fixed: 'Fixed', left: pass.handed && f.weight === 'significant' ? 'Left for the next pass' : 'Left as it is', wrong: 'Claimed, not true' })[f.outcome];
  const several = pass.reviewers?.length > 1;
  const reviewers = (pass.reviewers ?? []).map((who) => {
    const { found, alone, wrong } = share(findings, who);
    return [`${named(who)}: ${found || 'nothing'} found${found && several ? `, ${alone || 'none'} of them seen by nobody else` : ''}`, wrong && `${wrong} not true`, step?.by[who] && percent(step.by[who], tokens.total)].filter(Boolean).join(', ');
  });
  const fixing = step?.by.agent ?? 0;
  return [
    verdict(pass),
    ...sorted.slice(0, SHOWN).map((f) => `${label(f)}, ${f.weight}: ${f.what} (found by ${f.by.map(named).join(', ')}; ${f.proof})`),
    ...(sorted.length > SHOWN ? [`And ${sorted.length - SHOWN} more, in the plan and on the evidence page`] : []),
    `What each reviewer brought${step ? ', and its share of the tokens' : ''}: ${reviewers.join('; ')}`,
    step ? `Tokens of this pass: ${percent(step.total, tokens.total)} of the feature${tokens.priced ? `, ${money(tokens, step.total)}` : ''} (reviewers ${percent(step.total - fixing, tokens.total)}, checking and fixing ${percent(fixing, tokens.total)})` : 'Tokens of this pass: not measured',
  ];
}

/** The part of a step that its reviewers used: in the build, that is the check of the plan. */
export const reviewersOf = (step) => sum(REVIEWERS.map((who) => step?.by[who] ?? 0));

/** One line for the whole feature. `usual`: the average amount of the others here, or null. */
export function featureLine(tokens, usual = null) {
  if (!tokens) return 'Tokens of the whole feature: not measured (no session file that can be read here)';
  const { total, steps } = tokens;
  const passes = sum(Object.entries(steps).filter(([s]) => s.startsWith('pass')).map(([, s]) => s.total));
  const plan = reviewersOf(steps.build);
  const parts = [['plan and build', steps.build?.total, plan ? ` (the check of the plan: ${percent(plan, total)})` : ''], ['review passes', passes, ''], ['merge and handover', steps.rest?.total, '']];
  const amount = money(tokens);
  return `Tokens of the whole feature: ${amount ? `${amount} at list prices${usual ? `, usual here ${money(tokens, usual)}` : ''} (a subscription is not billed this way): ` : ''}${parts.filter(([, n]) => n).map(([name, n, more]) => `${name} ${percent(n, total)}${more}`).join(', ')}`;
}

/** Over many passes: what each reviewer brings for what it uses. `passes`: [{ pass, tokens, step }] */
export function reviewerStats(passes) {
  return REVIEWERS.map((who) => {
    const mine = passes.filter(({ pass }) => pass.findings && pass.reviewers?.includes(who));
    const all = mine.map(({ pass }) => share(pass.findings, who));
    const add = (key) => sum(all.map((s) => s[key]));
    const paid = mine.filter(({ tokens, step }) => tokens?.priced && step?.by[who]).map(({ step }) => step.by[who]);
    return { who, name: named(who), reviews: mine.length, found: add('found'), alone: add('alone'), significantAlone: add('significantAlone'), wrong: add('wrong'), averageCost: paid.length ? sum(paid) / paid.length : null };
  }).filter((r) => r.reviews);
}
