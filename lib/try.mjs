#!/usr/bin/env node
// kit try: the "Try it" steps of the plan, done in the running app of a work copy before the merge, in a real browser, first
// on a computer, then on a phone, with a picture after each step. The steps are a small file the agent writes: .kit/try.mjs.
// `kit iterate` reads the result (.kit/try-result): which steps were done in this version, and which nobody has tried.
// Usage: kit try              makes that file from the plan, to fill in
//        kit try <address>    does the steps; only on the ports of this work copy
// Exit 1: a step does not work. 2: not possible like that. 3: no Playwright (or no browser) here.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { kindOf } from './change.mjs';
import { specSections } from './review-page.mjs';
import { findPlaywrights, NO_SHOTS, VIEWS, waitForServer } from './shots.mjs';

// ----------------------------------------------------------------- the steps of the plan ---
// "(auto: Style (Colour and Background): closed)" in a step: what it says, up to its own closing bracket. "(auto-save)" is none
function remark(text, word) {
  const start = text.match(new RegExp(`\\(${word}(?:[:,]\\s*|(?=\\)))`, 'i'));
  if (!start) return null;
  let depth = 1;
  let end = start.index + start[0].length;
  while (end < text.length && depth) { depth += { '(': 1, ')': -1 }[text[end]] ?? 0; end++; }
  return { all: text.slice(start.index, end), says: text.slice(start.index + start[0].length, depth ? end : end - 1).trim() };
}

/** The list under "## Try it", in order: { n: its number there, text, auto: the test that does it, untried: why nobody can before the merge }. */
export function trySteps(markdown) {
  const items = [];
  let open = false; // the line goes on with the step above
  for (const line of String(markdown ?? '').split('\n')) {
    const [, indent, number, text] = line.match(/^( *)(?:(\d+)[.)]|[-*])\s+(.+)$/) ?? [];
    if (text && indent.length <= (items.length ? items[0].indent + 1 : 3)) { items.push({ indent: indent.length, number, text: text.trim() }); open = true; } // a list in the list belongs to its step
    else if (!line.trim()) open = false;
    else if (items.length && (open || /^\s/.test(line))) items.at(-1).text += ` ${line.trim()}`;
  }
  const asWritten = items.every((i) => i.number) && new Set(items.map((i) => Number(i.number))).size === items.length;
  return items.map(({ number, text }, i) => {
    const [auto, untried] = [remark(text, 'auto'), remark(text, 'not tried')];
    return { n: asWritten ? Number(number) : i + 1, text: [auto, untried].reduce((t, r) => (r ? t.replace(r.all, '') : t), text).replace(/\s+/g, ' ').trim(), auto: auto ? auto.says || 'a test' : '', untried: untried?.says ?? '' };
  });
}

/** The changed files that show on a screen. Pages in Markdown don't count: a project's own documents change each time. */
export const screenFiles = (files) => files.filter((f) => kindOf(f) === 'code' && (/\.(html?|css|s[ac]ss|less|[jt]sx|vue|svelte|astro|ejs|hbs|njk)(\.(j2|jinja2?|erb))?$/i.test(f) || /(^|\/)(public|static|www|web|client|frontend)\/.*(?<!\.(config|d))\.[cm]?[jt]s$/i.test(f)));

// -------------------------------------------------------------------- the file to fill in ---
const wrapped = (text, indent) => text.match(/.{1,110}(\s|$)/g).map((l) => `${indent}// ${l.trim()}`).join('\n');
const skeleton = (steps) => `// The owner's "Try it" steps, done in the running app: kit try <address>. First on a computer, then on a phone. The page stays
// open from step to step, and the phone starts with the data the computer left.
//   page               Playwright's page: await page.getByRole('button', { name: 'Search' }).click()
//   see(what[, text])  it must be on the screen: a text, or page.getByRole(...); with this text or value in it
//   gone(what)         it must not be there (any more)
//   phone              true on the phone. A step for one of the two only: return 'only on the phone'
//   Other pages and test data: await page.goto('/list'), await page.request.post('/api/notes', { data: { text: 'milk' } })
// Do what the owner does, with the words they see. Each step ends by looking at what came of it.
export default {
${steps.map((s) => `${wrapped(`${s.n}. ${s.text}`, '  ')}${s.auto ? '\n  // (a test does it too: you may take it out here)' : ''}${s.untried ? '\n  // (the plan says it can\'t be tried here: take it out)' : ''}
  ${s.n}: async ({ page, phone, see, gone }) => {
    throw new Error('not written yet');
  },`).join('\n')}
  // One of your own: what the owner may do differently. Twice, nothing typed, back, reload... Or take it out.
  '<what you do differently>': async ({ page, phone, see, gone }) => {
    throw new Error('not written yet');
  },
};
`;

// ------------------------------------------------------------------------------ doing them ---
const readText = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
const NAMES = { desktop: 'computer', phone: 'phone' };
const label = (key) => (/^\d+$/.test(key) ? `step ${key}` : `"${key}"`);
const HOME = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)|\.(local|lan|home|home\.arpa|internal)$|^[^.]+$/i; // this machine and the home network
const CUT = 'only the app of this work copy may be touched';
// What the browser can't find, from its start: all of the home network but the app. A redirect or a live connection passes the page's requests by
const away = (base) => `--host-resolver-rules=${[
  ...Array.from({ length: 100 }, (_, i) => ['127.0.0.1', 'localhost'].map((h) => `MAP ${h}:${base + i} ${h}`)).flat(),
  ...['localhost', '*.localhost', '127.*', '0.0.0.0', '10.*', '192.168.*', ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*`), '[*', '*.local', '*.lan', '*.home', '*.home.arpa', '*.internal'].map((h) => `MAP ${h} ~NOTFOUND`),
].join(', ')}`;
const short = (text, lines = 8) => String(text).replace(/\x1b\[[\d;]*m/g, '').replace(/net::ERR_NAME_NOT_RESOLVED/g, `$& (cut off? ${CUT})`).split('\n').filter((l) => l.trim()).slice(0, lines).map((l) => l.slice(0, 200)).join('\n          ');

// Reads .kit/try.mjs, and says what is missing in it
async function stepsIn(file, steps) {
  let made;
  try { made = (await import(pathToFileURL(file).href)).default; } catch (e) { return { problem: `.kit/try.mjs: ${short(e.message, 3)}` }; }
  if (!made || typeof made !== 'object') return { problem: '.kit/try.mjs has no "export default { 1: async ({ page, see }) => { ... } }"' };
  const keys = Object.keys(made);
  const missing = steps.filter((s) => !s.auto && !s.untried && typeof made[s.n] !== 'function');
  const unknown = keys.find((k) => /^\d+$/.test(k) && !steps.some((s) => String(s.n) === k));
  if (missing.length) return { problem: `.kit/try.mjs has no function for step ${missing[0].n} ("${missing[0].text.slice(0, 80)}"). A test does it: "(auto: <test>)" in the plan. It can't be tried here: "(not tried: <why>)"` };
  if (!keys.length) return { problem: 'there is nothing in it (.kit/try.mjs): do at least one step yourself, also when tests do them all' };
  if (unknown) return { problem: `step ${unknown} of .kit/try.mjs is not in the plan: give it a name instead of a number` };
  if (keys.some((k) => k.includes('<'))) return { problem: 'the last function in .kit/try.mjs: give it a name that says what it does, or take it out' };
  return { made };
}

// The internet is only read, the rest of the home network is cut off
const cutOff = (method, url) => `cut off: ${method} ${String(url).slice(0, 120)} (${CUT})`;
const mayAsk = (isOwn, method, url) => { if (!isOwn(url) && (HOME.test(url.hostname) || method !== 'GET')) throw new Error(cutOff(method, url)); };
// What a step asks by itself, without the page. A change is not sent on to another address
const guarded = (ask, may, base, stay) => async (what, options = {}) => {
  const of = (key) => (typeof what[key] === 'function' ? what[key]() : what[key]); // an address, or a request: Playwright's or Node's
  const method = String(options.method ?? of('method') ?? 'GET').toUpperCase();
  may(method, new URL(of('url') ?? what, base));
  return ask(what, method === 'GET' ? options : { ...options, ...stay });
};

// What goes wrong while a step is done, in the page or in one it opens
async function watch(context, { origin }, isOwn) {
  const seen = { problems: [], notes: [] };
  const own = (url) => { try { return isOwn(new URL(url)); } catch { return false; } };
  const name = (url) => url.replace(origin, '');
  context.on('weberror', (e) => seen.problems.push(`page error: ${short(e.error()?.message ?? e.error(), 1)}`));
  context.on('response', (r) => { if (own(r.url()) && r.status() >= 500) seen.problems.push(`HTTP ${r.status()}: ${r.request().method()} ${name(r.url())}`); });
  context.on('requestfailed', (r) => {
    const why = r.failure()?.errorText;
    if (!own(r.url())) { if (why === 'net::ERR_NAME_NOT_RESOLVED') seen.notes.push(cutOff(r.method(), r.url())); } // the app sent it there
    else if (why !== 'net::ERR_ABORTED') seen.problems.push(`no answer: ${name(r.url())} (${why})`);
  });
  context.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) seen.notes.push(`in the console: ${short(m.text(), 1)}`); });
  await context.route((url) => /^https?:$/.test(url.protocol) && !isOwn(url), (route) => {
    try { mayAsk(isOwn, route.request().method(), new URL(route.request().url())); return route.continue(); } catch (e) { seen.notes.push(e.message); return route.abort(); }
  });
  context.request.fetch = guarded(context.request.fetch.bind(context.request), (...a) => mayAsk(isOwn, ...a), origin, { maxRedirects: 0 });
  return seen;
}

function looking(page, wait) {
  const shown = (what) => (typeof what === 'string' || what instanceof RegExp ? page.getByText(what) : what).locator('visible=true').first();
  const looks = { count: 0 };
  const see = async (what, text) => {
    looks.count++;
    await shown(what).waitFor({ state: 'visible', timeout: wait });
    for (const until = Date.now() + wait; text !== undefined; await page.waitForTimeout(50)) {
      const is = await shown(what).evaluate((el) => (/^(input|textarea)$/i.test(el.tagName) ? el.value : el.selectedOptions?.[0]?.text ?? el.innerText ?? el.textContent ?? ''));
      if (is.includes(text)) return;
      if (Date.now() > until) throw new Error(`"${text}" is not in it, but: "${is.slice(0, 120)}"`);
    }
  };
  const gone = async (what) => { looks.count++; await shown(what).waitFor({ state: 'hidden', timeout: wait }); };
  return { looks, see, gone };
}
// The names a step can use, as Playwright's getByRole knows them: what can be pressed or filled in first, then the links
async function onScreen(page) {
  const tree = await page.locator('body').ariaSnapshot({ timeout: 2000 }).catch(() => '');
  const names = [...new Set([...tree.matchAll(/- ((button|link|textbox|searchbox|combobox|checkbox|radio|switch|slider|spinbutton|menuitem\w*|tab|option) "[^"]+")/g)].map((m) => (m[1].length > 60 ? `${m[1].slice(0, 59)}…"` : m[1])))];
  const links = names.filter((n) => n.startsWith('link'));
  return [...names.filter((n) => !links.includes(n)), ...links].slice(0, 24).join(', ');
}
const inTime = (work, ms) => { let timer; return Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`not done after ${ms / 1000} seconds`)), ms); })]).finally(() => clearTimeout(timer)); };

export async function tryApp(args, { copy, version, base, stateDir, log = console.log, wait = Number(process.env.KIT_TRY_WAIT) || 5000, start = Number(process.env.KIT_TRY_START) || 30000 }) {
  const name = basename(copy);
  if (!base) { log('This work copy has no ports of its own (an older kit made it): its app can\'t be told from a live one. In the plan, at each step: "(not tried: <why>)". The next work copy has them.'); return 2; }
  const steps = trySteps(specSections(readText(join(copy, 'specs', `${name}.md`))).tryIt);
  if (!steps.length) { log(`Nothing to try: specs/${name}.md has no list of steps under "## Try it".`); return 2; }
  const [file, result, pictures] = ['try.mjs', 'try-result', 'shots'].map((f) => join(copy, '.kit', f));
  const isNew = !existsSync(file);
  mkdirSync(pictures, { recursive: true });
  if (isNew) writeFileSync(file, skeleton(steps));
  if (isNew || !args.length) {
    log(`${isNew ? 'TO FILL IN' : 'THE STEPS'}: ${file} (${steps.length} of the plan). Then start the app as AGENTS.md says ("How to preview a work copy"), and: kit try http://127.0.0.1:${base + 50}/`);
    return isNew && args.length ? 2 : 0;
  }
  let url;
  try { url = new URL(args[0]); } catch { log(`Not an address: ${args[0]}`); return 2; }
  // Each work copy has a block of 100 ports: an app may use two of them
  const isOwn = ({ hostname, port }) => ['127.0.0.1', 'localhost'].includes(hostname) && port >= base && port <= base + 99;
  if (url.protocol !== 'http:' || !isOwn(url)) {
    log(`Only the app of this work copy, never a live one: http://127.0.0.1:${base + 50} to ${base + 99} (kit ports).`); return 2;
  }
  globalThis.fetch = guarded(globalThis.fetch, (...a) => mayAsk(isOwn, ...a), url, { redirect: 'manual' });
  const { made, problem } = await stepsIn(file, steps);
  if (problem) { log(`NOT YET: ${problem}.`); return 2; }

  rmSync(result, { force: true });
  for (const f of readdirSync(pictures)) if (/^try-.*\.png$/.test(f)) rmSync(join(pictures, f));
  const none = `${NO_SHOTS} No browser can be had here: "(not tried: <why>)" at the steps of the plan.`;
  const found = await findPlaywrights(copy, stateDir);
  if (!found.length) { log(`NO PLAYWRIGHT: ${none}`); return 3; }
  if (!(await waitForServer(url.href, start))) { log(`FAILED: nothing answers at ${url.origin}: is the app started?`); return 1; }
  let browser;
  const why = [];
  for (const { chromium } of found) { try { browser = await chromium.launch({ args: [away(base)] }); break; } catch (e) { why.push(short(e.message, 1)); } }
  if (!browser) { log(`NO BROWSER: Chromium did not start (${why.join('; ')}). ${none}`); return 3; }

  const done = Object.fromEntries(Object.keys(made).map((key) => [key, {}]));
  const told = new Set();
  try {
    for (const view of Object.keys(VIEWS)) {
      const phone = view === 'phone';
      const context = await browser.newContext({ baseURL: url.origin, viewport: VIEWS[view], deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
      const seen = await watch(context, url, isOwn);
      const page = await context.newPage();
      page.setDefaultTimeout(wait);
      page.setDefaultNavigationTimeout(30000);
      const { looks, see, gone } = looking(page, wait);
      let opened = page.goto(url.href, { waitUntil: 'load' }).then(() => page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}));
      for (const [key, step] of Object.entries(made)) {
        const who = `${label(key)}, ${NAMES[view]}`;
        const before = looks.count;
        let failed = '';
        let says;
        try { await opened; says = await inTime(step({ page, phone, see, gone }), 60000); } catch (e) { failed = short(e?.message ?? e); }
        opened = null;
        if (!failed && typeof says === 'string') { done[key][view] = { not: says }; log(`--      ${who}: ${says}`); continue; }
        await page.waitForTimeout(Math.min(300, wait)); // what the step set off comes to rest
        failed ||= seen.problems[0] ?? (looks.count === before ? 'it looked at nothing: end the step with see(...) or gone(...)' : '');
        const picture = `try-${key.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 50)}-${view}.png`;
        const taken = await page.screenshot({ path: join(pictures, picture), timeout: 10000 }).then(() => picture, () => 'no picture: the page did not stand still');
        done[key][view] = { ok: !failed, picture: taken, ...(failed && { failed }) };
        const names = failed && !told.has(key + failed) ? await onScreen(page) : '';
        log(!failed ? `OK      ${who}: ${taken}` : told.has(key + failed) ? `FAILED  ${who}: the same` : `FAILED  ${who}: ${failed}\n          as it was then: ${taken}${names && `\n          on the screen: ${names}`}`);
        told.add(key + failed);
        for (const n of [...new Set(seen.notes.splice(0))].slice(0, 5)) log(`        ${n}`);
        if (failed) break; // the next steps start from here
      }
      await context.close();
    }
  } finally { await browser.close(); }
  const all = Object.entries(done);
  writeFileSync(result, `${JSON.stringify({ version, at: new Date().toISOString(), address: url.href, texts: Object.fromEntries(steps.map((s) => [s.n, s.text])), steps: done })}\n`);
  const bad = all.filter(([, views]) => Object.values(views).some((v) => v.failed)).map(([key]) => key);
  const nowhere = all.filter(([, views]) => !Object.values(views).some((v) => v.ok || v.failed)).map(([key]) => key);
  if (bad.length) { log(`NOT YET: ${bad.map(label).join(', ')} did not work (pictures: ${pictures}/). Repair the app (or the step, when the app is right), build and start it again, then the same command.`); return 1; }
  if (nowhere.length) { log(`NOT YET: ${nowhere.map(label).join(', ')} was not done anywhere.`); return 1; }
  log(`TRIED: every step works. Now look at each picture in ${pictures}/: is it what the owner should see, and does it look right?`);
  return 0;
}

// --------------------------------------------------------------------- for `kit iterate` ---
/** The result of `kit try` in this work copy: { version, texts: { number: the step in the plan then }, steps: { key: { desktop, phone } } }, or null. */
export const tryResult = (copy) => { try { return JSON.parse(readText(join(copy, '.kit/try-result'))); } catch { return null; } };
const works = (views) => Object.values(views).some((v) => v.ok) && !Object.values(views).some((v) => v.failed);

/** What is missing before the app was used: one text, or null. `changed`: app files that changed since the result; `shown`: changed files that show on a screen. */
export function notUsed(steps, { result, changed, shown }) {
  if (!steps.length) return shown.length ? `this change shows on a screen (${shown.slice(0, 3).join(', ')}), and the plan has no list of steps under "## Try it": write them, then do them in the app (kit try)` : null;
  const byHand = steps.filter((s) => !s.auto && !s.untried);
  if (!byHand.length && (!shown.length || steps.some((s) => s.untried))) return null;
  if (!result) return `nobody has used the app yet${byHand.length ? '' : ', only tests have'}: do the steps of "## Try it" in it (kit try). In the plan, at a step: a test does it "(auto: <test>)"; it can't be tried here "(not tried: <why>)", and the owner reads that`;
  if (changed.length) return `the app changed since it was tried (${changed.slice(0, 3).join(', ')}): build and start it again, then: kit try ${result.address}`;
  const bad = Object.entries(result.steps).find(([, views]) => !works(views))?.[0];
  if (bad) return `${label(bad)} did not work when it was tried (kit try)`;
  const open = byHand.find((s) => !result.steps[s.n] || result.texts?.[s.n] !== s.text);
  return open ? `step ${open.n} was not tried yet: "${open.text.slice(0, 80)}" (kit try)` : null;
}

/** What is kept of it for the handover: each step with its text, because the plan can still change. */
export const usedIn = (result) => (result ? { steps: Object.fromEntries(Object.keys(result.steps).filter((k) => works(result.steps[k])).map((k) => [k, result.texts?.[k] ?? ''])), views: Object.keys(VIEWS).filter((v) => Object.values(result.steps).some((s) => s[v]?.ok)) } : null);

const list = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : `${words[0]}`);
const numbers = (steps) => `step${steps.length > 1 ? 's' : ''} ${list(steps.map((s) => s.n))}`;
/** For the owner: what was used before the merge, what a test does, and what nobody has tried yet. */
export function usedLines(steps, used) {
  const done = steps.filter((s) => used?.steps[s.n] === s.text);
  const also = Object.keys(used?.steps ?? {}).filter((k) => !/^\d+$/.test(k)).map((k) => `"${k}"`);
  const rest = steps.filter((s) => !done.includes(s));
  const auto = rest.filter((s) => s.auto);
  return [
    ...(done.length || also.length ? [`Used in the app before the merge: ${[done.length && numbers(done), also.length && `${done.length ? 'and also ' : ''}${list(also)}`].filter(Boolean).join(', ')}, on a ${list(used.views.map((v) => NAMES[v]))}`.replace(/ and phone$/, ' and a phone')] : []),
    ...(auto.length ? [`Done by a test: ${numbers(auto)}`] : []),
    ...rest.filter((s) => !s.auto).map((s) => `Nobody has tried step ${s.n} yet${s.untried ? `: ${s.untried}` : ''}`),
  ];
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [copy, version, base, ...args] = process.argv.slice(2);
  tryApp(args, { copy, version, base: Number(base) || 0, stateDir: process.env.KIT_STATE_DIR }).then((code) => process.exit(code), (e) => { console.log(`ERROR: ${e.message}`); process.exit(1); });
}
