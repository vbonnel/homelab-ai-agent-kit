#!/usr/bin/env node
// Tests for the /feature workflow helpers: own ports per work copy (kit start / test / ports),
// the "Changes waiting" review page (kit review, docs server), screenshots (kit shots) and the
// skill, agent and template contract the /feature steps rely on.
// Run with: node --test tests/test-workflow.mjs
// Temp folders and throwaway git repos only: no network, no browser, no real ports outside 31000-31999.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KIT = join(KIT_DIR, 'bin/kit');
const read = (...p) => readFileSync(join(KIT_DIR, ...p), 'utf8');

// A throwaway project with one saved version, its own port registry and a test.sh that prints
// the port base it was given.
function project() {
  const root = mkdtempSync(join(tmpdir(), 'kit-wf-'));
  const P = join(root, 'proj');
  mkdirSync(join(P, 'scripts'), { recursive: true });
  const env = {
    ...process.env, KIT_CONF: join(root, 'no-config'), KIT_STATE_DIR: join(root, 'state'),
    KIT_PORT_FIRST: '31000', KIT_PORT_LAST: '31900',
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  };
  delete env.KIT_PORT_BASE;
  writeFileSync(join(P, 'scripts/test.sh'), '#!/usr/bin/env bash\necho "BASE=${KIT_PORT_BASE:-none}"\n');
  writeFileSync(join(P, '.gitignore'), '.env\n');
  writeFileSync(join(P, 'app.txt'), 'hello\n');
  const git = (...args) => execFileSync('git', ['-C', P, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  const kit = (args, cwd = P) => spawnSync('bash', [KIT, ...args], { cwd, env, encoding: 'utf8' });
  const wt = (name) => join(P, '.claude/worktrees', name);
  const registry = join(env.KIT_STATE_DIR, 'ports');
  return { root, P, env, git, kit, wt, registry };
}

const baseOf = (dir) => (readFileSync(join(dir, '.kit/ports'), 'utf8').match(/^KIT_PORT_BASE=(\d+)$/m) || [])[1];

// ------------------------------------------------------------------------- ports ---

test('ports: two work copies get their own blocks, kit ports and kit test show them', () => {
  const p = project();
  const a = p.kit(['start', 'one']);
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stdout, /^PORTS: 31000-31099/m);
  const b = p.kit(['start', 'two']);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(baseOf(p.wt('one')), '31000');
  assert.equal(baseOf(p.wt('two')), '31100');
  assert.equal(readFileSync(join(p.registry, '31000'), 'utf8').trim(), p.wt('one'));

  const ports = p.kit(['ports'], p.wt('one'));
  assert.equal(ports.status, 0, ports.stderr);
  assert.match(ports.stdout, /^KIT_PORT_BASE=31000$/m);
  assert.match(ports.stdout, /previews: 31050-31099/);

  const t = p.kit(['test'], p.wt('two'));
  assert.equal(t.status, 0, t.stdout + t.stderr);
  assert.match(t.stdout, /BASE=31100/);
  const main = p.kit(['test']);
  assert.match(main.stdout, /BASE=none/);
  assert.match(p.kit(['status']).stdout, /ports:\s+31000-31099/);
});

test('ports: discard and merge give the block back', () => {
  const p = project();
  p.kit(['start', 'one']);
  p.kit(['start', 'two']);
  const d = p.kit(['discard', 'one']);
  assert.equal(d.status, 0, d.stderr);
  assert.equal(existsSync(join(p.registry, '31000')), false);
  p.kit(['start', 'three']);
  assert.equal(baseOf(p.wt('three')), '31000');

  writeFileSync(join(p.wt('two'), 'app.txt'), 'changed\n');
  assert.equal(p.kit(['save', 'change'], p.wt('two')).status, 0);
  const m = p.kit(['merge-anyway', 'two']);
  assert.equal(m.status, 0, m.stdout + m.stderr);
  assert.equal(existsSync(join(p.registry, '31100')), false);
});

test('ports: a stale entry is reused, a busy block is skipped', async () => {
  const p = project();
  mkdirSync(p.registry, { recursive: true });
  writeFileSync(join(p.registry, '31000'), '/nowhere/gone-work-copy\n');
  const server = createServer();
  await new Promise((ok) => server.listen(31110, '127.0.0.1', ok));
  try {
    p.kit(['start', 'one']);
    p.kit(['start', 'two']);
    assert.equal(baseOf(p.wt('one')), '31000', 'stale entry reused');
    assert.equal(baseOf(p.wt('two')), '31200', 'block 31100 has a listening port');
  } finally {
    server.close();
  }
});

test('ports: an entry still being written (empty) is never taken', () => {
  const p = project();
  mkdirSync(p.registry, { recursive: true });
  writeFileSync(join(p.registry, '31000'), '');
  p.kit(['start', 'one']);
  assert.equal(baseOf(p.wt('one')), '31100');
  assert.equal(readFileSync(join(p.registry, '31000'), 'utf8'), '');
});

test('ports: an empty entry left by an interrupted start is reused after a minute', () => {
  const p = project();
  mkdirSync(p.registry, { recursive: true });
  const f = join(p.registry, '31000');
  writeFileSync(f, '');
  const old = new Date(Date.now() - 5 * 60 * 1000);
  utimesSync(f, old, old);
  p.kit(['start', 'one']);
  assert.equal(baseOf(p.wt('one')), '31000');
  assert.equal(readFileSync(f, 'utf8').trim(), p.wt('one'));
});

test('ports: kit ports in the real project says it has none', () => {
  const p = project();
  const r = p.kit(['ports']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /KIT_PORT_BASE=/);
});

test('ports: the test.sh template uses KIT_PORT_BASE', () => {
  const t = read('claude/skills/init-project/templates/scripts/test.sh');
  assert.match(t, /\$\{KIT_PORT_BASE:-\d+\}/);
});

// ------------------------------------------------------------------- review page ---

const review = () => import('../lib/review-page.mjs');

const SPEC = `# Weekend first: page order

Status: ready to merge
Size: small

## Goal
A switch puts the **weekend** first.

## Try it (for the owner, 1-2 minutes, on the real app after the merge)
1. Open Preview.
2. Pick \`Weekend first\`: the weekend is page 1.

## Review
- Fixed: one Important finding.
`;

test('review page: spec sections, steps, shots, escaping', async () => {
  const { specSections, renderReviewPage, mdLite, escapeHtml } = await review();
  const s = specSections(SPEC);
  assert.equal(s.title, 'Weekend first: page order');
  assert.equal(s.status, 'ready to merge');
  assert.match(s.goal, /weekend/);
  assert.match(s.tryIt, /Open Preview/);
  assert.equal(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  assert.match(mdLite('1. Open\n2. Pick `x`'), /<ol>\s*<li>Open<\/li>\s*<li>Pick <code>x<\/code><\/li>\s*<\/ol>/);
  const html = renderReviewPage({
    name: 'weekend-first', spec: s, stat: ' a.ts | 2 +-', tests: 'All tests passed.',
    diff: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+<script>alert(1)</script>\n',
    shots: ['preview-desktop.png', 'preview-phone.png'], when: '2026-12-05 10:00',
  });
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /<strong>weekend<\/strong>/);
  assert.match(html, /<li>Open Preview.<\/li>/);
  assert.match(html, /<img src="preview-phone.png"/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /<details[^>]*><summary>a\.ts/);
});

test('review page: a small spec without steps, a huge diff is cut', async () => {
  const { specSections, renderReviewPage, DIFF_LIMIT } = await review();
  assert.equal(DIFF_LIMIT, 300 * 1024);
  const s = specSections('# Tiny fix\n\nStatus: building\n\n## Goal\nFix it.\n');
  const big = 'diff --git a/b.txt b/b.txt\n' + '+x'.repeat(200 * 1024) + '\n';
  const html = renderReviewPage({ name: 'tiny', spec: s, stat: '', diff: big, shots: [], tests: '', when: 'now' });
  assert.match(html, /No steps written yet\./);
  assert.match(html, /not shown \(over 300 KB\)/);
  assert.ok(html.length < 330 * 1024);
});

test('kit review: writes the page and the waiting list; discard keeps it with the run logs', () => {
  const p = project();
  p.kit(['start', 'weekend-first']);
  const W = p.wt('weekend-first');
  mkdirSync(join(W, 'specs'), { recursive: true });
  writeFileSync(join(W, 'specs/weekend-first.md'), SPEC);
  writeFileSync(join(W, 'app.txt'), 'hello <b>weekend</b>\n');
  assert.equal(p.kit(['save', 'build'], W).status, 0);
  mkdirSync(join(W, '.kit/shots'), { recursive: true });
  writeFileSync(join(W, '.kit/shots/preview-phone.png'), 'png');
  const r = p.kit(['review'], W);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^REVIEW PAGE: /m);
  const page = readFileSync(join(p.P, '.kit/review/weekend-first/index.html'), 'utf8');
  assert.match(page, /Weekend first: page order/);
  assert.match(page, /hello &lt;b&gt;weekend&lt;\/b&gt;/);
  assert.ok(existsSync(join(p.P, '.kit/review/weekend-first/preview-phone.png')));
  assert.match(readFileSync(join(p.P, '.kit/review/index.html'), 'utf8'), /href="weekend-first\/index\.html"/);
  assert.match(page, /href="\.\.\/index\.html"/, 'the way back works when opened as a file');

  assert.equal(p.kit(['discard', 'weekend-first']).status, 0);
  assert.equal(existsSync(join(p.P, '.kit/review/weekend-first')), false);
  assert.ok(existsSync(join(p.P, '.kit/runs/weekend-first/review/index.html')));
  assert.doesNotMatch(readFileSync(join(p.P, '.kit/review/index.html'), 'utf8'), /weekend-first/);
});

test('kit merge: the page leaves the waiting list and stays with the run logs', () => {
  const p = project();
  p.kit(['start', 'dark-mode']);
  const W = p.wt('dark-mode');
  writeFileSync(join(W, 'app.txt'), 'dark\n');
  assert.equal(p.kit(['save', 'build'], W).status, 0);
  assert.equal(p.kit(['review'], W).status, 0);
  assert.ok(existsSync(join(p.P, '.kit/review/dark-mode/index.html')));
  const m = p.kit(['merge-anyway', 'dark-mode']);
  assert.equal(m.status, 0, m.stdout + m.stderr);
  assert.equal(existsSync(join(p.P, '.kit/review/dark-mode')), false);
  assert.ok(existsSync(join(p.P, '.kit/runs/dark-mode/review/index.html')));
});

const kitAsync = (p, args, cwd = p.P) => new Promise((done) => {
  execFile('bash', [KIT, ...args], { cwd, env: p.env, encoding: 'utf8' },
    (err, stdout, stderr) => done({ status: err ? err.code : 0, stdout, stderr }));
});

test('kit review: the docs website address only when it serves review pages, else the file', async () => {
  const { startDocsServer } = await import('../lib/docs-serve.mjs');
  const p = project();
  mkdirSync(join(p.P, 'docs/dist'), { recursive: true });
  writeFileSync(join(p.P, 'docs/package.json'), '{}\n');
  writeFileSync(join(p.P, 'docs/dist/index.html'), '<p>docs</p>');
  writeFileSync(join(p.P, '.agentkit'), 'DOCS_PORT=31572\n');
  p.git('add', '-A');
  p.git('commit', '-q', '-m', 'docs');
  p.kit(['start', 'x']);
  const W = p.wt('x');
  let r = await kitAsync(p, ['review'], W);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^REVIEW PAGE: \/.*\/\.kit\/review\/x\/index\.html$/m, 'no docs server answers: the file');
  const server = startDocsServer(join(p.P, 'docs/dist'), 31572, { host: '127.0.0.1' });
  await new Promise((ok) => server.on('listening', ok));
  try {
    r = await kitAsync(p, ['review'], W);
    assert.match(r.stdout, /^REVIEW PAGE: http:\/\/[^ ]+:31572\/_kit\/review\/x\/$/m, r.stdout + r.stderr);
  } finally {
    server.close();
  }
});

test('docs server: serves .kit/review at /_kit/review/, nothing else of the project', async () => {
  const { startDocsServer } = await import('../lib/docs-serve.mjs');
  const p = project();
  mkdirSync(join(p.P, 'docs/dist'), { recursive: true });
  writeFileSync(join(p.P, 'docs/dist/index.html'), '<p>docs</p>');
  mkdirSync(join(p.P, '.kit/review/x'), { recursive: true });
  writeFileSync(join(p.P, '.kit/review/index.html'), '<p>waiting list</p>');
  writeFileSync(join(p.P, '.kit/review/x/index.html'), '<p>page x</p>');
  writeFileSync(join(p.P, '.kit/secret.txt'), 'no');
  const server = startDocsServer(join(p.P, 'docs/dist'), 31570, { host: '127.0.0.1' });
  await new Promise((ok) => server.on('listening', ok));
  const get = (path) => fetch(`http://127.0.0.1:31570${path}`, { redirect: 'manual' });
  try {
    assert.match(await (await get('/')).text(), /docs/);
    assert.match(await (await get('/_kit/review/')).text(), /waiting list/);
    const x = await get('/_kit/review/x/');
    assert.equal(x.status, 200);
    assert.match(await x.text(), /page x/);
    const noSlash = await get('/_kit/review/x');
    assert.equal(noSlash.status, 301);
    assert.equal(noSlash.headers.get('location'), '/_kit/review/x/');
    assert.equal((await get('/_kit/review/../secret.txt')).status, 404);
    assert.equal((await get('/_kit/review/%2e%2e/secret.txt')).status, 404);
    assert.equal((await get('/_kit/review/nope/')).status, 404);
  } finally {
    server.close();
  }
});

// ------------------------------------------------------------------- screenshots ---

const shotsLib = () => import('../lib/shots.mjs');

test('shots: arguments, views and file names', async () => {
  const { parseShotArgs, shotFileName, VIEWS } = await shotsLib();
  const d = parseShotArgs(['http://127.0.0.1:20150/']);
  assert.deepEqual(d.urls, ['http://127.0.0.1:20150/']);
  assert.equal(d.out, '.kit/shots');
  assert.deepEqual(d.views, ['desktop', 'phone']);
  assert.equal(d.full, false);
  const p = parseShotArgs(['--phone', '--name', 'preview', '--full', '--wait', '500', '--out', 'x', 'http://a/b']);
  assert.deepEqual(p.views, ['phone']);
  assert.equal(p.name, 'preview');
  assert.equal(p.full, true);
  assert.equal(p.wait, 500);
  assert.equal(p.out, 'x');
  assert.deepEqual(parseShotArgs(['--desktop', 'http://a/']).views, ['desktop']);
  assert.deepEqual(VIEWS.desktop, { width: 1440, height: 900 });
  assert.deepEqual(VIEWS.phone, { width: 390, height: 844 });
  assert.equal(shotFileName('http://127.0.0.1:20150/', 'phone'), 'home-phone.png');
  assert.equal(shotFileName('http://127.0.0.1:20150/week/2026-12-07?x=1', 'desktop'), 'week-2026-12-07-desktop.png');
  assert.equal(shotFileName('http://h/any', 'phone', 'preview'), 'preview-phone.png');
  assert.equal(shotFileName('http://h/any', 'phone', 'preview', 2), 'preview-2-phone.png');
  assert.throws(() => parseShotArgs([]), /address/);
  assert.throws(() => parseShotArgs(['ftp://x/']), /http/);
});

test('shots: the same page twice (another query) gets numbered files; different pages keep plain names', async () => {
  const { shotIndexes, parseShotArgs } = await shotsLib();
  assert.deepEqual(shotIndexes(['http://h/?week=1', 'http://h/?week=2'], ''), [1, 2]);
  assert.deepEqual(shotIndexes(['http://h/', 'http://h/settings'], ''), [0, 0]);
  assert.deepEqual(shotIndexes(['http://h/a', 'http://h/b'], 'preview'), [1, 2]);
  assert.deepEqual(shotIndexes(['http://h/a'], 'preview'), [0]);
  const c = parseShotArgs(['--check', 'http://h/']);
  assert.equal(c.check, true);
  assert.equal(c.out, '.kit/smoke', 'checks keep their pictures out of the review page');
  assert.equal(parseShotArgs(['--check', '--out', 'x', 'http://h/']).out, 'x');
  assert.equal(parseShotArgs(['http://h/']).check, false);
});

// A fake Playwright module: `launch` fails when broken; each page answers as FAKE_PAGES says
function fakePlaywright(dir, pkg, { broken = false } = {}) {
  const d = join(dir, 'node_modules', pkg);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'package.json'), JSON.stringify({ name: pkg, main: 'index.js' }));
  writeFileSync(join(d, 'index.js'), `const fs = require('fs');
const BROKEN = ${broken};
const arg = (e) => e.on === 'pageerror' ? new Error(e.text)
  : e.on === 'console' ? { type: () => e.type || 'error', text: () => e.text }
  : e.on === 'requestfailed' ? { url: () => e.url, failure: () => ({ errorText: 'net::ERR_FAILED' }) }
  : { url: () => e.url, status: () => e.status };
exports.chromium = { launch: async () => {
  if (BROKEN) throw new Error("Executable doesn't exist at /nowhere/chrome\\nmore");
  return { close: async () => {}, newContext: async (opts) => ({ close: async () => {}, newPage: async () => {
    const on = {}; let cur = {};
    return {
      on: (ev, fn) => { (on[ev] = on[ev] || []).push(fn); },
      goto: async (url) => {
        const pages = JSON.parse(process.env.FAKE_PAGES || '{}');
        cur = pages[new URL(url).pathname] || {};
        for (const e of cur.events || []) for (const fn of on[e.on] || []) fn(arg({ ...e, url: e.url && new URL(e.url, url).href }));
        return { status: () => cur.status || 200 };
      },
      waitForLoadState: async () => {}, waitForTimeout: async () => {},
      evaluate: async () => (opts.isMobile ? (cur.phoneWidth || 390) : 1440),
      screenshot: async ({ path }) => fs.writeFileSync(path, 'png:' + (opts.isMobile ? 'phone' : 'desktop')),
    };
  } }) };
} };
`);
}

async function webServer(t, delayMs = 0) {
  const s = createHttpServer((req, res) => res.end('ok'));
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const port = s.address().port;
  let timer;
  if (delayMs) { s.close(); timer = setTimeout(() => s.listen(port, '127.0.0.1'), delayMs); }
  t.after(() => { clearTimeout(timer); s.closeAllConnections(); s.close(); });
  return `http://127.0.0.1:${port}`;
}

test('shots: a project Playwright whose browser does not start falls back to the kit copy', async (t) => {
  const { takeShots } = await shotsLib();
  const root = mkdtempSync(join(tmpdir(), 'kit-shots-'));
  const stateDir = join(root, 'state');
  fakePlaywright(root, 'playwright', { broken: true });
  writeFileSync(join(root, 'package.json'), '{}');
  fakePlaywright(join(stateDir, 'shots'), 'playwright-core');
  writeFileSync(join(stateDir, 'shots/package.json'), '{}');
  const url = await webServer(t);
  const lines = [];
  const code = await takeShots([`${url}/`], { root, stateDir, log: (l) => lines.push(l) });
  assert.equal(code, 0, lines.join('\n'));
  assert.equal(readFileSync(join(root, '.kit/shots/home-phone.png'), 'utf8'), 'png:phone');
  assert.equal(readFileSync(join(root, '.kit/shots/home-desktop.png'), 'utf8'), 'png:desktop');
  // Only the project's broken one: no browser, exit 3 and the setup hint
  const lonely = mkdtempSync(join(tmpdir(), 'kit-shots-'));
  fakePlaywright(lonely, 'playwright', { broken: true });
  writeFileSync(join(lonely, 'package.json'), '{}');
  const out = [];
  assert.equal(await takeShots([`${url}/`], { root: lonely, stateDir: join(lonely, 'none'), log: (l) => out.push(l) }), 3);
  assert.match(out.join('\n'), /NO BROWSER[\s\S]*kit shots setup/);
});

test('shots --check: HTTP errors, crashes, console errors, failed requests and too-wide phone pages fail', async (t) => {
  const { takeShots } = await shotsLib();
  const root = mkdtempSync(join(tmpdir(), 'kit-shots-'));
  writeFileSync(join(root, 'package.json'), '{}');
  fakePlaywright(root, 'playwright');
  const url = await webServer(t);
  process.env.FAKE_PAGES = JSON.stringify({
    '/broken': { status: 500 },
    '/crash': { events: [{ on: 'pageerror', text: 'boom is not defined' }] },
    '/noisy': { events: [{ on: 'console', text: 'Uncaught TypeError: x' }, { on: 'console', type: 'warning', text: 'just a warning' }] },
    '/wide': { phoneWidth: 612 },
    '/img': { events: [{ on: 'response', url: '/missing.png', status: 404 }, { on: 'response', url: '/favicon.ico', status: 404 },
      { on: 'response', url: 'https://elsewhere.example/x.js', status: 500 }, { on: 'requestfailed', url: '/api/week' }] },
  });
  t.after(() => { delete process.env.FAKE_PAGES; });
  const lines = [];
  const pages = ['/', '/broken', '/crash', '/noisy', '/wide', '/img'].map((p) => url + p);
  const code = await takeShots(['--check', ...pages], { root, stateDir: join(root, 'state'), log: (l) => lines.push(l) });
  const out = lines.join('\n');
  assert.equal(code, 1, out);
  assert.match(out, new RegExp(`^CHECK OK: ${url}/ \\(desktop\\)$`, 'm'));
  assert.match(out, new RegExp(`^CHECK OK: ${url}/ \\(phone\\)$`, 'm'));
  assert.match(out, /^CHECK FAILED: \S+\/broken \(desktop\): HTTP 500/m);
  assert.match(out, /^CHECK FAILED: \S+\/crash \(phone\): page error: boom is not defined/m);
  assert.match(out, /^CHECK FAILED: \S+\/noisy \(desktop\): console error: Uncaught TypeError: x$/m);
  assert.match(out, /^CHECK FAILED: \S+\/wide \(phone\): wider than the phone screen \(612 px for 390\)/m);
  assert.match(out, /^CHECK OK: \S+\/wide \(desktop\)$/m);
  assert.match(out, /^CHECK FAILED: \S+\/img \(desktop\): HTTP 404: \/missing\.png; request failed: \/api\/week$/m);
  assert.doesNotMatch(out, /favicon|elsewhere|just a warning/);
  assert.ok(existsSync(join(root, '.kit/smoke/home-phone.png')));
  assert.equal(existsSync(join(root, '.kit/shots')), false);
});

test('shots: waits for an app that is still starting; says so when nothing answers', async (t) => {
  const { takeShots } = await shotsLib();
  const root = mkdtempSync(join(tmpdir(), 'kit-shots-'));
  writeFileSync(join(root, 'package.json'), '{}');
  fakePlaywright(root, 'playwright');
  const late = await webServer(t, 800);
  const lines = [];
  assert.equal(await takeShots(['--phone', `${late}/`], { root, stateDir: join(root, 's'), log: (l) => lines.push(l), serverWait: 10000 }), 0, lines.join('\n'));
  const free = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
  const none = [];
  assert.equal(await takeShots([`http://127.0.0.1:${free}/`], { root, stateDir: join(root, 's'), log: (l) => none.push(l), serverWait: 1200 }), 1);
  assert.match(none.join('\n'), new RegExp(`^FAILED: nothing answers at http://127\\.0\\.0\\.1:${free}`, 'm'));
});

test('kit shots: without Playwright it says how to set it up (exit 3)', () => {
  const p = project();
  const r = p.kit(['shots', 'http://127.0.0.1:31580/']);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /kit shots setup/);
});

// ------------------------------------------------------------------- reviewer agents ---

const AGENTS = ['kit-product-reviewer', 'kit-architect-reviewer', 'kit-qa-reviewer'];

test('every reviewer agent can only read, and has a limit: what it costs does not depend on the session', () => {
  for (const name of [...AGENTS, 'kit-security-reviewer']) {
    const front = read('claude/agents', `${name}.md`).split('\n---\n')[0];
    for (const line of [/^tools: Read, Grep, Glob$/m, /^model: sonnet$/m, /^effort: medium$/m, /^maxTurns: 30$/m]) assert.match(front, line, name);
  }
  const text = read('claude/agents/kit-security-reviewer.md');
  for (const word of ['SIGNIFICANT:', 'MINOR:', 'LOOKED AT:', '20 lines', 'never open a `.env` file']) assert.ok(text.includes(word), word);
});

test('the passes: one line per finding, who ran and why, and the owner always gets what each pass achieved', async () => {
  const { form, readFindings } = await import('../lib/pass-report.mjs');
  const iterate = read('claude/skills/iterate/SKILL.md');
  const example = iterate.match(/`(- P1 \|[^`]+)`/)[1];
  assert.deepEqual(readFindings(example, 1).problems, [], 'the example in the skill is readable');
  assert.ok(read('claude/skills/feature/spec-template.md').includes(form(1).split(' (code')[0]), 'the plan\'s template says the same form');
  for (const word of ['one line per finding', 'none "to be sure"', 'kit iterate stats', 'kit-security-reviewer', 'look at those only', 'not a fresh look', 'did\n     not review']) assert.ok(iterate.includes(word), word);
  const part4 = read('claude/skills/feature/SKILL.md').split('**What each pass improved**')[1].split('5. **Open issues')[0];
  for (const word of ['always', 'check of the plan', 'what each reviewer brought', 'the tokens of this pass', 'kit iterate status', 'why pass 2 ran or was skipped', 'tokens of the whole feature', 'Never leave out a pass']) assert.ok(part4.includes(word), word);
});

test('reviewer agents: read-only, Sonnet, short answers in the agreed format', () => {
  for (const name of AGENTS) {
    const text = read('claude/agents', `${name}.md`);
    const front = (text.match(/^---\n([\s\S]*?)\n---\n/) || [])[1] || '';
    assert.match(front, new RegExp(`^name: ${name}$`, 'm'), name);
    assert.match(front, /^description: .{40,}$/m, name);
    assert.match(front, /^tools: Read, Grep, Glob$/m, name);
    assert.match(front, /^model: sonnet$/m, name);
    for (const word of ['MUST FIX:', 'DECISION:', 'OPTIONS:', 'SUGGEST:', '15 lines', 'review the result', 'SIGNIFICANT:', 'CHECKS:']) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
  }
});

test('install.sh links the reviewer agents, uninstall removes them, kit doctor checks them', () => {
  const sh = read('install.sh');
  assert.match(sh, /"\$KIT_DIR"\/claude\/agents\/\*\.md/);
  assert.match(sh, /ln -sfn "\$a" "\$target"/);
  assert.match(sh, /removed agent/);
  const doctor = read('bin/kit').split('\n').find((l) => l.includes('reviewer agents linked'));
  for (const name of [...AGENTS, 'kit-security-reviewer']) assert.ok(doctor.includes(`${name}.md`), name);
});

// ------------------------------------------------------------------- /feature contract ---

test('/feature: team check, superpowers steps, screens, independent review, evidence, alerts', () => {
  const s = read('claude/skills/feature/SKILL.md');
  const words = [
    ...AGENTS, 'kit-security-reviewer', 'Skill tool', '`code-review`', 'select:PushNotification', 'kit shots', 'kit review',
    'kit ports', 'superpowers:systematic-debugging', 'superpowers:test-driven-development',
    'superpowers:verification-before-completion', 'superpowers:receiving-code-review', 'specs/backlog.md',
    'REVIEW.md', 'testing.md', 'Try it', 'Internet-facing: yes', 'How to preview a work copy',
  ];
  for (const word of words) assert.ok(s.includes(word), word);
  assert.match(s, /`low`[\s\S]{0,80}`medium`[\s\S]{0,120}`high`/);
  assert.match(s, /never `max` or `ultra`/i);
  assert.doesNotMatch(s, /two questions/i);
});

test('/feature: a backlog line that gets built gives its name and is ticked before the merge', () => {
  const s = read('claude/skills/feature/SKILL.md');
  const step = (n) => s.split(/^## Step /m).find((part) => part.startsWith(`${n} `)).replace(/\s+/g, ' ');
  assert.match(step(1), /`specs\/backlog\.md`.*other words.*short name.*Run `kit start <name>`/, 'the name comes from the line, before the work copy');
  assert.match(step(4), /next ideas/);
  assert.match(step(5), /Do 5 below \(backlog\)\. Save, `kit test`\..*\*\*iterate\*\* skill.*5\. \*\*Backlog\*\*.*`- \[x\]`.*Only a part.*new short name/, 'ticked in the work copy, before the passes');
  assert.match(read('claude/skills/feature/spec-template.md'), /`specs\/backlog\.md`: tick/);
  assert.match(read('codex/AGENTS.md').replace(/\s+/g, ' '), /`specs\/backlog\.md`.*`- \[x\]`.*new short name.*next ideas/);
});

test('spec template: assumptions, tasks, test plan, try-it steps, team check, review', () => {
  const t = read('claude/skills/feature/spec-template.md');
  for (const h of ['## Assumptions', '## Tasks', '## Test plan', '## Try it', '## Team check', '## Review']) assert.ok(t.includes(h), h);
});

test('global rules: /feature is the process, superpowers used at its steps, own ports', () => {
  const c = read('claude/CLAUDE.md');
  for (const word of ['superpowers', 'brainstorming', 'using-git-worktrees', 'finishing-a-development-branch', 'kit ports']) {
    assert.ok(c.includes(word), word);
  }
});

test('settings: the new kit commands and reviews are allowed, shots setup asks first', () => {
  const s = JSON.parse(read('claude/settings.json'));
  for (const rule of ['Bash(kit ports)', 'Bash(kit review)', 'Bash(kit review *)', 'Bash(kit shots *)', 'Skill(code-review)', 'Skill(security-review)']) {
    assert.ok(s.permissions.allow.includes(rule), rule);
  }
  assert.ok(s.permissions.ask.includes('Bash(kit shots setup*)'));
});

// ------------------------------------------------------------------- /init-project ---

test('init-project: REVIEW.md, preview and internet-facing lines, test checklist page', () => {
  const T = 'claude/skills/init-project/templates';
  assert.match(read(T, 'REVIEW.md'), /^# REVIEW\.md/m);
  const a = read(T, 'AGENTS.md');
  assert.match(a, /^Internet-facing: /m);
  assert.match(a, /^## How to preview a work copy$/m);
  assert.match(read('templates/docs/pages/testing.md'), /^title: Test checklist$/m);
  assert.match(read('templates/docs/astro.config.mjs'), /\{ label: 'Test checklist', link: '\/testing\/' \}/);
  const skill = read('claude/skills/init-project/SKILL.md');
  assert.match(read(T, 'scripts/test.sh'), /kit shots --check/);
  for (const w of ['REVIEW.md', 'testing.md', 'KIT_PORT_BASE', 'How to preview a work copy', 'Internet-facing', 'Playwright', 'kit shots --check']) {
    assert.ok(skill.includes(w), w);
  }
});

test('kit help and the README list the new commands', () => {
  const help = spawnSync('bash', [KIT, 'help'], { encoding: 'utf8' }).stdout;
  for (const c of ['kit ports', 'kit review', 'kit shots']) assert.ok(help.includes(c), `help: ${c}`);
  assert.ok(help.includes('(`kit features` shows it)'), 'the help names that command, it does not run it');
  const readme = read('README.md');
  for (const c of ['kit ports', 'kit review', 'kit shots setup', 'kit shots --check', 'kit-qa-reviewer', 'REVIEW.md', '/_kit/review/', 'superpowers']) {
    assert.ok(readme.includes(c), `README: ${c}`);
  }
});

// ------------------------------------------------------------------- token diet ---

test('settings: context window, no claude.ai connectors, unused skills off, kit skills kept', () => {
  const s = JSON.parse(read('claude/settings.json'));
  assert.equal(s.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '300000');
  assert.equal(s.env.ENABLE_CLAUDEAI_MCP_SERVERS, 'false');
  for (const k of ['anthropic-skills:docx', 'anthropic-skills:computer-use', 'superpowers:brainstorming', 'superpowers:writing-plans']) {
    assert.equal(s.skillOverrides[k], 'off', k);
  }
  for (const k of ['feature', 'consult', 'init-project', 'code-review', 'security-review', 'anthropic-skills:pdf',
    'superpowers:test-driven-development', 'superpowers:systematic-debugging', 'superpowers:receiving-code-review',
    'superpowers:verification-before-completion']) {
    assert.equal(s.skillOverrides[k], undefined, `${k} must stay on`);
  }
});

test('merge-settings: skillOverrides set only where unset, --remove undoes only the kit values', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-merge-'));
  const kitPath = join(dir, 'kit.json');
  const userPath = join(dir, 'settings.json');
  writeFileSync(kitPath, JSON.stringify({ env: { A: '1' }, skillOverrides: { x: 'off', y: 'off' }, permissions: { allow: ['Bash(kit test)'] } }));
  writeFileSync(userPath, JSON.stringify({ skillOverrides: { y: 'on' }, env: { A: 'mine' } }));
  const merge = (...a) => execFileSync('node', [join(KIT_DIR, 'lib/merge-settings.mjs'), kitPath, userPath, ...a], { encoding: 'utf8' });
  merge();
  let u = JSON.parse(readFileSync(userPath, 'utf8'));
  assert.deepEqual(u.skillOverrides, { y: 'on', x: 'off' });
  assert.equal(u.env.A, 'mine');
  assert.ok(u.permissions.allow.includes('Bash(kit test)'));
  merge();   // a second run changes nothing
  assert.deepEqual(JSON.parse(readFileSync(userPath, 'utf8')).skillOverrides, { y: 'on', x: 'off' });
  merge('--remove');
  u = JSON.parse(readFileSync(userPath, 'utf8'));
  assert.deepEqual(u.skillOverrides, { y: 'on' });
  assert.equal(u.env.A, 'mine');
});

test('global rules: consult safety kept in short form, context rules, fresh session after a merge', () => {
  const c = read('claude/CLAUDE.md');
  for (const w of ['never by default', '--authorized-once', 'consult scope enable', 'Never pass `.env` or secrets', 'kit test',
    '## Keep the context small', 'pdftotext', 'subagent', '/clear']) {
    assert.ok(c.includes(w), w);
  }
  assert.ok(read('claude/skills/consult/SKILL.md').includes('`consult compare`'));
  assert.ok(read('claude/skills/feature/SKILL.md').includes('fresh\n   session (/clear)'));
});
