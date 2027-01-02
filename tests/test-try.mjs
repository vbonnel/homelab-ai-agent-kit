// kit try: the "Try it" steps of the plan, done in the app before the merge, and what the owner reads about it.
// Throwaway projects, a stand-in for the browser, small web servers on this machine, no network.
// Run: node --test tests/
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { screenFiles, trySteps, usedIn, usedLines } from '../lib/try.mjs';
import { project as anyProject, read } from './helpers/iterate-project.mjs';

// A page of the app is JSON: what it says, its fields, and its buttons (another page, a request, or a script error)
const PAGES = {
  '/': { text: ['Notes', 'call the plumber'], fields: { Search: '' }, buttons: { Empty: { to: '/empty' }, Crash: { error: 'list is not defined' }, Fail: { ask: 'POST /broken' }, Save: { ask: 'POST /save' }, Print: { popup: '/broken' } } },
  '/empty': { text: ['Nothing found'], buttons: { Back: { to: '/' } } },
};
const BROWSER = `const fs = require('fs');
const ELEMENTS = { img: { tagName: 'text', textContent: '120 L' }, listitem: { tagName: 'LI', value: 0, innerText: 'two eggs' }, combobox: { tagName: 'SELECT', value: 'w', selectedOptions: [{ text: '1 week' }] } };
// The browser's own way to the network: no guard on Node's fetch changes it
const send = (url, { method = 'GET' } = {}) => new Promise((ok, no) => require('http').request(url, { method }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok({ status: r.statusCode, url: String(url), headers: new Map(Object.entries(r.headers)), text: async () => t })); }).on('error', no).end());
exports.chromium = { launch: async ({ args = [] } = {}) => ({ close: async () => {}, newContext: async (opts) => {
  // As measured with Chromium: a route sees the first address only. A redirect passes it by, and only the rules of the start hold
  const rules = (args.find((a) => a.startsWith('--host-resolver-rules=')) || '').split('=').slice(1).join('=').split(',').map((r) => r.trim().split(' '));
  const unknown = (url) => { const { hostname, host } = new URL(url); return (rules.find(([, p]) => p && [hostname, host].some((h) => new RegExp('^' + p.replace(/[.[]/g, '\\\\$&').replace(/\\*/g, '.*') + '$').test(h))) || [])[2] === '~NOTFOUND'; };
  const routes = []; const onAll = {};
  const request = { fetch: async (url, { method = 'GET' } = {}) => { const res = await send(new URL(url, opts.baseURL), { method }); return { status: () => res.status }; }, post: (url, o) => request.fetch(url, { ...o, method: 'POST' }), delete: (url, o) => request.fetch(url, { ...o, method: 'DELETE' }) };
  return { close: async () => {}, route: async (match, handle) => { routes.push([match, handle]); }, on: (what, f) => { (onAll[what] = onAll[what] || []).push(f); }, request, newPage: async () => {
    const on = {}; const emit = (what, x, { popup } = {}) => [...((!popup && on[what]) || []), ...(onAll[what] || [])].forEach((f) => f(x));
    let cur = { text: [] }; let address; let wait = 30000;
    const ask = async (method, url, more = {}) => {
      const fails = (why) => { emit('requestfailed', { url: () => url, method: () => method, failure: () => ({ errorText: why }) }, more); throw new Error(why + ' at ' + url); };
      if (!more.redirected) for (const [match, handle] of routes) if (match(new URL(url))) {
        let cut = false;
        await handle({ request: () => ({ method: () => method, url: () => url }), abort: async () => { cut = true; }, continue: async () => {} });
        if (cut) fails('net::ERR_FAILED');
      }
      if (unknown(url)) fails('net::ERR_NAME_NOT_RESOLVED');
      const res = await send(url, { method }); emit('response', { url: () => url, status: () => res.status, request: () => ({ method: () => method }) }, more);
      const to = res.headers.get('location'); return to ? ask(method, new URL(to, url).href, { ...more, redirected: true }) : res;
    };
    const goto = async (url) => { const res = await ask('GET', new URL(url, address).href); address = res.url; cur = JSON.parse(await res.text()); return { status: () => res.status }; };
    const thing = (name, there, more = {}) => {
      const self = { locator: () => self, first: () => self, evaluate: async (fn) => fn({ innerText: name, ...more.element?.() }),
        waitFor: async ({ state = 'visible', timeout = wait } = {}) => { const until = Date.now() + timeout; while (there() !== (state === 'visible')) { if (Date.now() > until) throw new Error('locator.waitFor: Timeout ' + timeout + 'ms exceeded.\\nCall log:\\n  - waiting for ' + name); await new Promise((ok) => setTimeout(ok, 20)); } },
        ...Object.fromEntries(Object.entries(more).filter(([k]) => k !== 'element').map(([k, f]) => [k, async (...a) => { await self.waitFor(); return f(...a); }])) };
      return self;
    };
    return {
      request, on: (what, f) => { (on[what] = on[what] || []).push(f); }, setDefaultTimeout: (ms) => { wait = ms; }, setDefaultNavigationTimeout: () => {},
      goto, url: () => address, waitForLoadState: async () => {}, waitForTimeout: (ms) => new Promise((ok) => setTimeout(ok, ms)),
      locator: () => ({ ariaSnapshot: async () => ['- link "Home"', ...Object.keys(cur.buttons || {}).map((b) => '  - button "' + b + '"'), '- searchbox "Search"', '- text: Notes'].join('\\n') }),
      screenshot: async ({ path }) => fs.writeFileSync(path, (opts.isMobile ? 'phone: ' : 'desktop: ') + cur.text.join(', ')),
      getByText: (text) => thing('getByText(' + text + ')', () => cur.text.some((t) => (text.test ? text.test(t) : t.includes(text)))),
      getByLabel: (name) => thing('getByLabel(' + name + ')', () => name in (cur.fields || {}), { fill: (v) => { cur.fields[name] = v; }, element: () => ({ tagName: 'INPUT', value: cur.fields[name] }) }),
      getByRole: (role, { name }) => (role !== 'button' ? thing(name, () => true, { element: () => ({ ...ELEMENTS[role], innerText: ELEMENTS[role].innerText }) }) : thing("getByRole('" + role + "', { name: '" + name + "' })", () => name in (cur.buttons || {}), { click: async () => {
        const { to, ask: asks, error, popup } = cur.buttons[name];
        if (to) await goto(to); if (error) { const e = new Error(error); (on.pageerror || []).forEach((f) => f(e)); (onAll.weberror || []).forEach((f) => f({ error: () => e })); }
        if (asks) await ask(asks.split(' ')[0], new URL(asks.split(' ')[1], address).href).catch(() => {});
        if (popup) await ask('GET', new URL(popup, address).href, { popup: true }).catch(() => {});
      }, element: () => ({ tagName: 'BUTTON', value: '', innerText: name }) })),
    };
  } };
} }) };
`;
// Each test has its own ports, below those that Linux gives to outgoing connections: a work copy gets the first 100 that are free
let block = 12000;
function project(options) {
  const p = anyProject({ ports: String(block), ...options }); block += 300;
  p.env.KIT_TRY_WAIT = '100';
  const pkg = join(p.root, 'state/shots/node_modules/playwright-core'); mkdirSync(pkg, { recursive: true });
  writeFileSync(join(pkg, 'package.json'), '{"name":"playwright-core","main":"index.js"}'); writeFileSync(join(pkg, 'index.js'), BROWSER);
  writeFileSync(join(p.root, 'state/shots/package.json'), '{}');
  return p;
}
// The app of the work copy (or another one), in a process of its own; `asked` is what was sent to it
async function app(t, p, port = p.port, pages = PAGES) {
  const log = join(p.root, `asked-${port}`); writeFileSync(log, '');
  const child = spawn(process.execPath, ['-e', `const pages = ${JSON.stringify(pages)}; require('http').createServer((q, r) => { require('fs').appendFileSync(${JSON.stringify(log)}, q.method + ' ' + q.url + '\\n'); const page = pages[q.url] || {}; if (page.redirect) { r.writeHead(307, { location: page.redirect }); return r.end(); } r.statusCode = q.url === '/broken' ? 500 : 200; r.end(JSON.stringify(page)); }).listen(${port}, '127.0.0.1', () => console.log('up'))`], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => child.kill());
  await new Promise((ok, no) => { child.stdout.once('data', ok); child.once('exit', () => no(new Error(`port ${port} is taken`))); });
  return () => readFileSync(log, 'utf8');
}
const write = (root, files) => { for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); } };
const TRY_IT = '1. Open the app: "Notes".\n2. Press **Empty**: "Nothing found".';
const STEPS = `export default {
  1: async ({ see }) => { await see('Notes'); },
  2: async ({ page, see, gone }) => { await page.getByRole('button', { name: 'Empty' }).click(); await see('Nothing found'); await gone('Notes'); },
};
`;
// A feature with these files, saved, and its tests pass; its app runs on p.port
const built = (p, name, files = { 'web/page.html': '<p>new</p>\n' }, parts = { 'Try it': TRY_IT }) => { p.must(['start', name]); p.port = Number(readFileSync(join(p.wt(name), '.kit/ports'), 'utf8').match(/^KIT_PORT_BASE=(\d+)$/m)[1]) + 50; p.spec(name, parts); write(p.wt(name), files); p.must(['save', 'built'], name); p.must(['test'], name); };
const steps = (p, name, text = STEPS) => write(p.wt(name), { '.kit/try.mjs': text });
const at = (p, path = '/') => `http://127.0.0.1:${p.port}${path}`;
const end = ['iterate', 'end', '--reviewers', 'code,qa', '--fixed', '0', '--remaining', '0'];
const plan = (p, name, tryIt) => { p.spec(name, { 'Try it': tryIt }); p.must(['save', 'the plan'], name); };
const picture = (p, name, file) => readFileSync(join(p.wt(name), '.kit/shots', file), 'utf8');

// --------------------------------------------------------------------------- the plan's steps ---

test('the steps of the plan: a list, each with the test that does it or why nobody can', () => {
  const list = trySteps(`Free, on the live machine:

1. Click **Style**, pick
   **Green**: the card is green. (auto: Style (Colour and Background): closed)
2) Open "Onions" (auto, in the grocery list)
3. The mail arrives. (not tried: mails are sent (really) only live)

That is all.`);
  assert.deepEqual(list.map((s) => [s.n, s.auto, s.untried]), [[1, 'Style (Colour and Background): closed', ''], [2, 'in the grocery list', ''], [3, '', 'mails are sent (really) only live']]);
  assert.match(list[0].text, /^Click \*\*Style\*\*, pick \*\*Green\*\*: the card is green\.$/);
  assert.equal(list[2].text, 'The mail arrives.');
  assert.deepEqual(trySteps('- Open it.\n- Close it.').map((s) => s.n), [1, 2]);
  // Words that only look like a remark; a list in the list; the owner's own numbers
  const words = trySteps('1. Rename it (auto-save is on): it stays.\n2. Open it (automatic).\n3. Press it (not tried on Safari).\n4. Close it (auto)');
  assert.deepEqual(words.map((s) => [s.auto, s.untried]), [['', ''], ['', ''], ['', ''], ['a test', '']]); assert.match(words[0].text, /\(auto-save is on\)/);
  assert.deepEqual(trySteps('1. Open it\n   - you see "Notes"\n   1. or nothing\n\t- or more\n2. Close it').map((s) => [s.n, s.text]), [[1, 'Open it - you see "Notes" 1. or nothing - or more'], [2, 'Close it']]);
  assert.deepEqual(trySteps('0. Sign in.\n1. Open it.').map((s) => s.n), [0, 1]); assert.deepEqual(trySteps('1. Open it.\n1. Close it.').map((s) => s.n), [1, 2]);
  for (const none of ['', undefined, 'Nothing to do: the next feature shows it.']) assert.deepEqual(trySteps(none), []);
});

test('what shows on a screen: pages and styles, not tests, servers or documents', () => {
  assert.deepEqual(screenFiles(['web/src/App.tsx', 'public/app.js', 'templates/list.py.html', 'site/main.css', 'docs/src/components/Box.astro', 'server/store.ts', 'tests/page.html', 'README.md', 'docs/src/content/docs/a.md', 'scripts/run.py', 'roles/web/templates/nginx.conf.j2', 'mail/hello.html.j2', 'web/vite.config.ts', 'web/src/env.d.ts']).sort(),
    ['mail/hello.html.j2', 'web/src/App.tsx', 'public/app.js', 'templates/list.py.html', 'site/main.css', 'docs/src/components/Box.astro'].sort());
});

// ----------------------------------------------------------------------------- kit try itself ---

test('kit try makes a file with the steps of the plan to fill in, and says where the app has to run', async (t) => {
  const p = project(); built(p, 'search', undefined, { 'Try it': `${TRY_IT} (auto: "empty")` });
  const out = p.must(['try'], 'search');
  assert.match(out, new RegExp(`\\.kit/try\\.mjs[\\s\\S]*How to preview a work copy[\\s\\S]*kit try http://127\\.0\\.0\\.1:${p.port}/`));
  const file = readFileSync(join(p.wt('search'), '.kit/try.mjs'), 'utf8');
  assert.match(file, /\/\/ 1\. Open the app: "Notes"\.\n {2}1: async \(\{ page, phone, see, gone \}\) => \{/);
  assert.match(file, /\/\/ 2\. Press \*\*Empty\*\*: "Nothing found"\.\n {2}\/\/ \(a test does it/);
  await app(t, p);
  p.no(['try', at(p)], 'search', /not written yet|give .* a name/i);
  steps(p, 'search');
  p.kit(['try'], 'search');
  assert.equal(readFileSync(join(p.wt('search'), '.kit/try.mjs'), 'utf8'), STEPS, 'what the agent wrote stays');
  assert.match(p.kit(['try']).all, /inside a work copy/);
});

test('each step is done on a computer and on a phone, with a picture after it', async (t) => {
  const p = project(); built(p, 'search'); await app(t, p);
  write(p.wt('search'), { '.kit/shots/try-9-phone.png': 'of an earlier try' });
  steps(p, 'search', STEPS.replace('};\n', `  'only there': async ({ page, phone, see }) => { if (!phone) return 'only on the phone'; await page.getByRole('button', { name: 'Back' }).click(); await page.getByLabel('Search').fill('milk'); await see(page.getByLabel('Search'), 'milk'); },\n};\n`));
  const out = p.must(['try', at(p)], 'search');
  assert.match(out, /^OK +step 1, computer: try-1-desktop\.png$/m);
  assert.match(out, /^OK +step 2, phone: try-2-phone\.png$/m);
  assert.match(out, /^-- +"only there", computer: only on the phone$/m);
  assert.match(out, /^OK +"only there", phone: try-only-there-phone\.png$/m);
  assert.match(out, /look at each picture in \/\S+\/search\/\.kit\/shots\//i);
  assert.equal(picture(p, 'search', 'try-1-desktop.png'), 'desktop: Notes, call the plumber');
  assert.equal(picture(p, 'search', 'try-2-phone.png'), 'phone: Nothing found', 'as it is after the step');
  assert.ok(!existsSync(join(p.wt('search'), '.kit/shots/try-9-phone.png')));
  // What a thing says: a field its value, a list its choice, a drawing and the rest their text. A pattern works like a text
  steps(p, 'search', STEPS.replace("await see('Notes');", ["/plumb/", ...[['img', '120 L'], ['listitem', 'eggs'], ['combobox', '1 week'], ['button', 'Empty']].map(([role, text]) => `page.getByRole('${role}', { name: 'Empty' }), '${text}'`)].map((what) => `await see(${what});`).join(' ')).replace('1: async ({ see })', '1: async ({ page, see })'));
  p.must(['try', at(p)], 'search');
});

test('a step that does not work, a broken page, a server error or a step that looks at nothing: failed, with the reason', async (t) => {
  const p = project(); built(p, 'search'); await app(t, p);
  const click = (name) => `await page.getByRole('button', { name: '${name}' }).click();`;
  for (const [body, why] of [
    [`${click('Serch')} await see('Nothing');`, /FAILED +step 1, computer: .*Timeout 100ms exceeded[\s\S]*waiting for getByRole\('button', \{ name: 'Serch' \}\)/],
    ["await see('Paid');", /FAILED +step 1, computer:[\s\S]*waiting for getByText\(Paid\)/],
    ["await gone('Notes');", /FAILED +step 1, computer:[\s\S]*getByText\(Notes\)/],
    ["await see(page.getByLabel('Search'), 'milk');", /FAILED +step 1, computer: .*"milk"/],
    [`${click('Crash')} await see('Notes');`, /FAILED +step 1, computer: page error: list is not defined/],
    [`${click('Fail')} await see('Notes');`, /FAILED +step 1, computer: HTTP 500: POST \/broken/],
    [`${click('Print')} await see('Notes');`, /FAILED +step 1, computer: HTTP 500: GET \/broken/],
    [click('Save'), /FAILED +step 1, computer: it looked at nothing/],
    ["return 'not today';", /step 1 .*was not done anywhere/i],
  ]) {
    steps(p, 'search', STEPS.replace("await see('Notes');", body).replace('1: async ({ see })', '1: async ({ page, see, gone })'));
    const { all } = p.no(['try', at(p)], 'search', why);
    if (!/FAILED/.test(all)) continue;
    assert.doesNotMatch(all, /step 2, computer/, 'the next steps start from there: not tried');
    assert.match(all, /^ +on the screen: button "Empty", button "Crash", button "Fail", button "Save", button "Print", searchbox "Search", link "Home"$/m, 'the names to use, links last');
    assert.match(all, /^FAILED {2}step 1, phone: the same$/m);
  }
  for (const [text, why] of [
    [STEPS.replace(/^ {2}2:.*\n/m, ''), /step 2/], [STEPS.replace('};\n', "  7: async ({ see }) => { await see('Notes'); },\n};\n"), /step 7 .*not in the plan/],
    ['export default {', /try\.mjs/], ['export default {};\n', /step 1/], ['export const a = 1;\n', /try\.mjs/],
  ]) { steps(p, 'search', text); p.no(['try', at(p)], 'search', why); }
});

test('only the app of this work copy: a live one is never touched', async (t) => {
  const p = project(); built(p, 'search'); steps(p, 'search');
  const live = p.port + 150;
  const asked = await app(t, p, live);
  for (const address of [`http://127.0.0.1:${live}/`, 'http://192.0.2.1:8080/', 'https://example.com/', 'nonsense']) p.no(['try', address], 'search', /only the app of this work copy|not an address/i);
  const api = await app(t, p, p.port + 1);
  await app(t, p, p.port, { '/': { text: ['Notes'], buttons: { Empty: { to: '/empty' }, Api: { ask: `POST http://127.0.0.1:${p.port + 1}/save` }, Live: { ask: `POST http://127.0.0.1:${live}/save` }, Away: { ask: 'POST https://example.invalid/pay' } } }, '/empty': PAGES['/empty'] });
  steps(p, 'search', STEPS.replace("await see('Notes');", `for (const name of ['Api', 'Live', 'Away']) await page.getByRole('button', { name }).click(); await page.goto('http://127.0.0.1:${live}/').catch(() => {}); await see('Notes');`).replace('1: async ({ see })', '1: async ({ page, see })'));
  const out = p.must(['try', at(p)], 'search');
  assert.match(out, new RegExp(`cut off: POST http://127\\.0\\.0\\.1:${live}/save`));
  assert.match(out, /cut off: POST https:\/\/example\.invalid\/pay/);
  assert.match(out, new RegExp(`cut off: GET http://127\\.0\\.0\\.1:${live}/`));
  assert.equal(asked(), '', 'nothing arrived there');
  assert.match(api(), /^POST \/save$/m, 'a second port of this work copy is its app too');
  // A redirect passes the page's requests by, and a step can ask by itself
  const mine = await app(t, p, p.port + 2, { '/': { text: ['Notes'], buttons: { Empty: { to: '/empty' }, Sent: { ask: 'POST /away' } } }, '/empty': PAGES['/empty'], '/away': { redirect: `http://127.0.0.1:${live}/save` } });
  steps(p, 'search', STEPS.replace("await see('Notes');", `await page.getByRole('button', { name: 'Sent' }).click(); await page.request.post('/seed'); await fetch('http://127.0.0.1:${p.port + 2}/also', { method: 'POST' });
    for (const ask of [() => page.request.post('http://127.0.0.1:${live}/save'), () => page.request.delete('http://nobody.internal:8080/1'), () => page.request.post('https://example.invalid/pay'), () => fetch('http://nobody:8080/'), () => fetch('http://nobody.home.arpa:8080/'), () => fetch('http://127.0.0.1:${live}/save', { method: 'POST' }), () => fetch(new Request('http://127.0.0.1:${live}/save', { method: 'POST' }))]) await ask().then(() => { throw new Error('it went there'); }, (e) => { if (!/cut off/.test(e.message)) throw e; });
    await see('Notes');`).replace('1: async ({ see })', '1: async ({ page, see })'));
  assert.match(p.must(['try', `http://127.0.0.1:${p.port + 2}/`], 'search'), new RegExp(`cut off: POST http://127\\.0\\.0\\.1:${live}/save`), 'the redirect');
  assert.equal(asked(), '', 'nothing arrived there'); for (const own of ['away', 'seed', 'also']) assert.match(mine(), new RegExp(`^POST /${own}$`, 'm'));
  // Without ports of its own, nobody can tell its app from a live one
  rmSync(join(p.wt('search'), '.kit/ports')); p.no(['try', `http://127.0.0.1:${live}/`], 'search', /no ports of its own/); assert.equal(asked(), '');
});

test('no app, or no browser: said so, and how to go on', () => {
  const p = project(); built(p, 'search'); steps(p, 'search');
  p.env.KIT_TRY_START = '300';
  p.no(['try', at(p)], 'search', /nothing answers at/);
  rmSync(join(p.root, 'state/shots'), { recursive: true });
  const { status, all } = p.kit(['try', at(p)], 'search');
  assert.equal(status, 3); assert.match(all, /kit shots setup[\s\S]*\(not tried: /);
});

// ------------------------------------------------------------------------- before the merge ---

test('nothing is reviewed or merged before the app was used, in the version that is merged', async (t) => {
  const p = project(); built(p, 'search'); await app(t, p);
  p.no(['iterate', 'begin', '1'], 'search', /nobody has used the app[\s\S]*kit try/);
  steps(p, 'search', STEPS.replace("'Nothing found'", "'Something'")); p.no(['try', at(p)], 'search', /FAILED/);
  p.no(['iterate', 'begin', '1'], 'search', /step 2 did not work/);
  steps(p, 'search'); p.must(['try', at(p)], 'search');
  const brief = readFileSync(p.must(['iterate', 'begin', '1'], 'search').match(/^BRIEF: (.*)$/m)[1], 'utf8');
  assert.match(brief, /## The app, used by the agent[\s\S]*step 1[\s\S]*try-1-desktop\.png[\s\S]*step 2[\s\S]*try\.mjs/);
  // Another step in the plan is not the one that was tried; a remark on it changes nothing
  plan(p, 'search', TRY_IT.replace('Press', 'Press twice')); p.must(['test'], 'search'); p.must(end, 'search'); p.no(['iterate', 'approve'], 'search', /step 2 was not tried yet: "Press twice/);
  plan(p, 'search', `${TRY_IT} (auto: "empty")`); p.must(['iterate', 'answered', 'go on'], 'search'); p.must(['iterate', 'begin', '1'], 'search');
  const used = usedIn({ texts: { 1: 'Open it.', 2: 'Close it.' }, steps: { 1: { desktop: { ok: true } }, 2: { desktop: { ok: true } } } });
  assert.deepEqual(usedLines(trySteps('1. Open it.\n2. Close it twice.'), used), ['Used in the app before the merge: step 1, on a computer', 'Nobody has tried step 2 yet']);
  // Tests and documents are not the app, a repair is
  write(p.wt('search'), { 'tests/more.txt': 'x\n', 'docs/page.md': 'x\n' }); p.must(['save', 'around it'], 'search'); p.must(['test'], 'search'); p.must(end, 'search');
  write(p.wt('search'), { 'web/page.html': '<p>repaired</p>\n' }); p.must(['save', 'a repair'], 'search'); p.must(['test'], 'search');
  p.no(['iterate', 'approve'], 'search', /changed since it was tried \(web\/page\.html\)[\s\S]*kit try/);
  p.must(['iterate', 'answered', 'go on'], 'search'); p.must(['try', at(p)], 'search'); p.must(['iterate', 'begin', '1'], 'search'); p.must(end, 'search');
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.match(p.must(['iterate', 'handover', 'search', '--live', 'none']), /^ {2}Used in the app before the merge: steps 1 and 2, on a computer and a phone$/m);
});

test('a step that a test does, or that nobody can try here, says so, and the owner reads it', async (t) => {
  const p = project();
  built(p, 'mail', undefined, { 'Try it': '0. Open the app: "Notes".\n1. Press **Empty**: "Nothing found". (auto: "empty")\n2. The mail arrives. (not tried: mails are sent only live)' }); await app(t, p); // numbered as the owner sees it
  p.no(['iterate', 'begin', '1'], 'mail', /nobody has used the app/);
  steps(p, 'mail', `export default { 0: async ({ see }) => { await see('Notes'); }, 'twice': async ({ see }) => { await see('Notes'); } };\n`);
  p.must(['try', at(p)], 'mail');
  const brief = readFileSync(p.must(['iterate', 'begin', '1'], 'mail').match(/^BRIEF: (.*)$/m)[1], 'utf8');
  assert.match(brief, /^- step 0: Open the app: "Notes"\. try-0-desktop\.png try-0-phone\.png$/m); assert.match(brief, /^- step 2, tried by nobody: mails are sent only live$/m);
  p.must(end, 'mail'); p.must(['iterate', 'approve'], 'mail'); p.must(['merge', 'mail']);
  const facts = p.must(['iterate', 'handover', 'mail', '--live', 'none']);
  assert.match(facts, /^ {2}Used in the app before the merge: step 0, and also "twice", on a computer and a phone$/m);
  assert.match(facts, /^ {2}Done by a test: step 1$/m);
  assert.match(facts, /^ {2}Nobody has tried step 2 yet: mails are sent only live$/m);
  // All of it done by tests: on a screen, one step is still done by hand. Nothing to open here: one reason is enough
  built(p, 'tested', { 'web/other.html': 'x\n' }, { 'Try it': '1. Open the app: "Notes". (auto: "notes")' });
  p.no(['iterate', 'begin', '1'], 'tested', /nobody has used the app/);
  steps(p, 'tested', 'export default {};\n'); p.no(['try', at(p)], 'tested', /nothing in it/);
  plan(p, 'tested', '1. Open the app: "Notes". (auto: "notes")\n2. On the robot, it waves. (not tried: it runs only there)'); p.must(['iterate', 'begin', '1'], 'tested');
});

test('a change on a screen needs steps to try; one without a screen or steps is asked for nothing', () => {
  const p = project();
  built(p, 'page', undefined, {}); p.no(['iterate', 'begin', '1'], 'page', /shows on a screen \(web\/page\.html\)[\s\S]*## Try it/);
  plan(p, 'page', 'Nothing to do.'); p.no(['iterate', 'begin', '1'], 'page', /## Try it/);
  built(p, 'server', { 'server.py': 'x = 1\n' }, { 'Try it': 'Nothing to do.' }); p.must(['iterate', 'begin', '1'], 'server'); p.must(end, 'server'); p.must(['iterate', 'approve'], 'server'); p.must(['merge', 'server']);
  assert.doesNotMatch(p.must(['iterate', 'handover', 'server', '--live', 'none']), /Used in|Nobody|Done by a test/);
  built(p, 'timer', { 'timer.py': 'x = 1\n' }, { 'Try it': '1. Run it: "done". (auto: "timer")' });
  const before = { version: p.git('-C', p.wt('timer'), 'rev-parse', 'HEAD'), texts: { 1: 'Run it: "done".' }, steps: { 1: { desktop: { ok: true } } } }; write(p.wt('timer'), { '.kit/try-result': JSON.stringify(before) });
  p.change('timer', 'timer.py', 'x = 2\n'); p.must(['test'], 'timer'); p.must(['iterate', 'begin', '1'], 'timer'); p.must(end, 'timer'); p.must(['iterate', 'approve'], 'timer'); p.must(['merge', 'timer']);
  const facts = p.must(['iterate', 'handover', 'timer', '--live', 'none']);
  assert.doesNotMatch(facts, /Used in/, 'that was another version'); assert.match(facts, /Done by a test: step 1$/m);
});

test('settings, skills, reviewer, Codex, help and README know kit try', () => {
  const { allow, deny } = JSON.parse(read('claude/settings.json')).permissions;
  for (const c of ['Bash(kit try)', 'Bash(kit try *)']) assert.ok(allow.includes(c), c);
  assert.ok(deny.includes('Edit(**/.kit/try-result)'));
  for (const file of ['claude/skills/feature/SKILL.md', 'claude/skills/iterate/SKILL.md', 'codex/AGENTS.md', 'README.md', 'bin/kit']) assert.match(read(file), /kit try/, file);
  assert.match(read('claude/skills/feature/spec-template.md'), /\(not tried: <why>\)/);
  assert.match(read('claude/agents/kit-qa-reviewer.md'), /try\.mjs/);
});
