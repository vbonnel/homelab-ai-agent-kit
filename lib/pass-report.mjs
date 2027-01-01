// What each review pass found, what became of it, and what it used: the lines the owner gets with every
// finished feature, so that they can judge whether a pass was worth its tokens. Used by iterate.mjs.
// Pure functions, Node built-ins only.
export const REVIEWERS = ['code', 'qa', 'product', 'architect', 'security'];
const ITSELF = ['agent', 'tests', 'owner']; // found without a reviewer
const WEIGHTS = ['significant', 'minor'];
const OUTCOMES = ['fixed', 'left', 'wrong'];
const SHOWN = 6; // findings of one pass in the handover; all are in the plan and on the evidence page

/** One finding is one line under "## Review" in the plan. */
export const form = (n) => `- P${n} | significant or minor | fixed, left or wrong | who found it (${[...REVIEWERS, ...ITSELF].join(', ')}) | what was wrong, in the owner's words | the proof (left or wrong: why)`;

const cut = (text, max = 200) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The findings of pass `n` in the text of "## Review", and what is wrong with the way they are written. */
export function readFindings(review, n, reviewers = REVIEWERS) {
  const findings = [];
  const problems = [];
  for (const line of String(review ?? '').split('\n')) {
    const [, number, rest] = line.match(/^\s*[-*]\s+\**P(\d+)\**\s*\|(.*)$/i) ?? [];
    if (Number(number) !== n) continue;
    const parts = rest.replace(/\|\s*$/, '').split('|').map((p) => p.trim());
    const [weight, outcome, who, what] = [parts[0].toLowerCase(), (parts[1] ?? '').toLowerCase(), parts[2] ?? '', parts.slice(3, -1).join(' | ')];
    const by = [...new Set(who.toLowerCase().split(/\s*(?:,|\+|&|\band\b)\s*/).filter(Boolean))];
    const proof = parts.length > 4 ? parts.at(-1) : '';
    const unknown = by.find((w) => !reviewers.includes(w) && !ITSELF.includes(w));
    const problem = parts.length < 5 || !what || !proof ? 'a part is missing'
      : !WEIGHTS.includes(weight) ? `"${weight}" is not ${WEIGHTS.join(' or ')}`
        : !OUTCOMES.includes(outcome) ? `"${outcome}" is not ${OUTCOMES.join(', ')}`
          : !by.length ? 'nobody found it' : unknown ? `"${unknown}" did not review in this pass` : null;
    if (problem) problems.push(`${problem}: ${cut(line, 90)}`);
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

/** Was the pass worth it? By what it changed for the owner, not by how much it wrote. */
export function verdict({ state, findings = [], remaining = 0 }) {
  if (state === 'undone') return 'Not worth it: its fixes broke the tests and were taken back';
  const repaired = significant(findings).filter((f) => f.outcome === 'fixed').length;
  const left = remaining ? `; ${many(remaining, 'significant problem')} still there` : '';
  if (repaired) return `Worth it: ${many(repaired, 'significant problem')} repaired before you could meet ${repaired === 1 ? 'it' : 'them'}${left}`;
  if (remaining) return `Worth it: it found ${many(remaining, 'significant problem')}, still there`;
  if (findings.some((f) => f.outcome === 'fixed')) return 'Small improvements only: nothing significant was wrong';
  return 'Nothing to fix: it only confirmed the result';
}

const percent = (part, whole) => { const p = (100 * part) / whole; return p > 0 && p < 1 ? 'under 1 %' : `${Math.round(p)} %`; };
export const money = (tokens, amount = tokens.total) => (tokens.priced ? `about $${amount.toFixed(2)}` : null);

/** The lines under a pass. `step`: its part of `tokens`, both null when not measured. */
export function passLines(pass, tokens, step) {
  const findings = pass.findings ?? null; // null: a pass from before the kit noted them
  if (!findings) return [];
  const order = (f) => WEIGHTS.indexOf(f.weight) * 10 + OUTCOMES.indexOf(f.outcome);
  const sorted = [...findings].sort((a, b) => order(a) - order(b));
  const label = { fixed: 'Fixed', left: 'Left as it is', wrong: 'Claimed, not true' };
  const part = (who) => (step?.by[who] ? ` for ${percent(step.by[who], tokens.total)}` : '');
  const several = pass.reviewers?.length > 1; // "alone": nobody else saw it
  const reviewers = (pass.reviewers ?? []).map((who) => {
    const { found, alone, wrong } = share(findings, who);
    return `${who} ${found ? `found ${found}${several ? ` (${alone || 'none'} alone)` : ''}` : 'found nothing'}${wrong ? `, ${wrong} not true` : ''}${part(who)}`;
  });
  return [
    verdict(pass),
    ...sorted.slice(0, SHOWN).map((f) => `${label[f.outcome]}, ${f.weight}: ${f.what} (${f.by.join(', ')}; ${f.proof})`),
    ...(sorted.length > SHOWN ? [`And ${sorted.length - SHOWN} more, in the plan and on the evidence page`] : []),
    `By reviewer: ${reviewers.join('; ')}`,
    step ? `Tokens of this pass: ${[percent(step.total, tokens.total), money(tokens, step.total)].filter(Boolean).join(', ')}${step.by.agent ? ` (checking, fixing and testing: ${percent(step.by.agent, tokens.total)})` : ''}` : 'Tokens of this pass: not measured',
  ];
}

const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);
const helpers = (step) => (step ? step.total - (step.by.agent ?? 0) : 0);

/** One line for the whole feature. `usual`: the average amount of the others here, or null. */
export function featureLine(tokens, usual = null) {
  if (!tokens) return 'Tokens: not measured (no session file that can be read here)';
  const { total, steps } = tokens;
  const passes = sum(Object.entries(steps).filter(([s]) => s.startsWith('pass')).map(([, s]) => s.total));
  const plan = helpers(steps.build);
  const parts = [['plan and build', steps.build?.total, plan ? ` (helpers ${percent(plan, total)})` : ''], ['review passes', passes, ''], ['merge and handover', steps.rest?.total, '']];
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
    return { who, reviews: mine.length, found: add('found'), alone: add('alone'), significantAlone: add('significantAlone'), wrong: add('wrong'), averageCost: paid.length ? sum(paid) / paid.length : null };
  }).filter((r) => r.reviews);
}
