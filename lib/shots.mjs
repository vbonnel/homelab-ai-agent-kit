#!/usr/bin/env node
// kit shots: desktop and phone screenshots of pages of an app started from a work copy, for the
// agent to look at and for the review page (kit review). Uses Playwright: the
// project's own (playwright, playwright-core or @playwright/test in its node_modules) or the
// kit's copy installed by `kit shots setup` in $KIT_STATE_DIR/shots.
// Usage: kit shots [--check] [--phone|--desktop] [--name <name>] [--full] [--wait <ms>] [--out <dir>] <address>...
// Prints one "SHOT: <file>" line per picture. Exit 3: no Playwright (or no browser) found.
// --check (a smoke test for scripts/test.sh): also fails (exit 1) on an HTTP error, a script error, a
// console error, a failed request to the app, or a page wider than the phone screen; pictures go to
// .kit/smoke/ (not on the review page) and each page prints "CHECK OK" or "CHECK FAILED: <why>".
import { mkdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const VIEWS = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
};

export function parseShotArgs(argv) {
  const args = { urls: [], out: '', name: '', views: [], full: false, wait: 300, check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--phone' || a === '--desktop') args.views.push(a.slice(2));
    else if (a === '--full') args.full = true;
    else if (a === '--check') args.check = true;
    else if (a === '--name') args.name = String(argv[++i] ?? '');
    else if (a === '--out') args.out = String(argv[++i] ?? '');
    else if (a === '--wait') args.wait = Number(argv[++i]);
    else if (a.startsWith('--')) throw new Error(`Unknown option: ${a}`);
    else args.urls.push(a);
  }
  if (!args.urls.length) throw new Error('Give the address of a page, e.g. kit shots http://127.0.0.1:20150/');
  for (const u of args.urls) {
    let ok = false;
    try { ok = /^https?:$/.test(new URL(u).protocol); } catch {}
    if (!ok) throw new Error(`Not an http(s) address: ${u}`);
  }
  if (!args.views.length) args.views = ['desktop', 'phone'];
  if (!Number.isFinite(args.wait) || args.wait < 0) args.wait = 300;
  if (!args.out) args.out = args.check ? '.kit/smoke' : '.kit/shots';
  return args;
}

// "<name or page path>[-<n>]-<view>.png", e.g. week-2026-12-07-phone.png (home-... for /)
export function shotFileName(url, view, name = '', index = 0) {
  let slug = String(name || '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
  if (!slug) {
    let path = '/';
    try { path = new URL(url).pathname; } catch {}
    slug = path.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'home';
  }
  return `${slug}${index ? `-${index}` : ''}-${view}.png`;
}

// A number for each address when two of them would get the same file name (same page, another
// query; or one --name for several addresses), else 0
export function shotIndexes(urls, name = '') {
  const slugs = urls.map((u) => shotFileName(u, 'x', name));
  return slugs.map((s, i) => (slugs.filter((o) => o === s).length > 1 ? i + 1 : 0));
}

// Every Playwright found, the project's first, then the kit's own copy (kit shots setup)
export async function findPlaywrights(root, stateDir) {
  const found = [];
  for (const place of [join(root, 'package.json'), join(stateDir, 'shots', 'package.json')]) {
    const req = createRequire(place);
    for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
      let file;
      try { file = req.resolve(name); } catch { continue; }
      // the lookup climbs parent folders: one already found (e.g. the project's) is not tried twice
      if (found.some((f) => f.from === file)) continue;
      try {
        const mod = await import(pathToFileURL(file).href);
        const chromium = mod.chromium || mod.default?.chromium;
        if (chromium) { found.push({ chromium, from: file }); break; }
      } catch {}
    }
  }
  return found;
}

export async function findPlaywright(root, stateDir) {
  return (await findPlaywrights(root, stateDir))[0] || null;
}

// Wait until something answers at the address's origin (any HTTP status): the app may still be starting
export async function waitForServer(url, ms) {
  const until = Date.now() + ms;
  for (;;) {
    try {
      await fetch(new URL(url).origin + '/', { redirect: 'manual', signal: AbortSignal.timeout(2000) });
      return true;
    } catch {}
    if (Date.now() >= until) return false;
    await new Promise((ok) => setTimeout(ok, 250));
  }
}

const firstLine = (s) => String(s ?? '').split('\n')[0].trim();
const sameOrigin = (a, b) => { try { return new URL(a).origin === new URL(b).origin; } catch { return false; } };
const pathOf = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };

// Listen for what goes wrong on a page (only for --check)
function watchPage(page, url) {
  const problems = [];
  page.on('pageerror', (e) => problems.push(`page error: ${firstLine(e?.message ?? e)}`));
  page.on('console', (m) => {
    // a request that failed also shows as a console error: the response check below names it better
    if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) problems.push(`console error: ${firstLine(m.text())}`);
  });
  page.on('response', (r) => {
    const u = r.url();
    if (r.status() >= 400 && sameOrigin(u, url) && new URL(u).href !== new URL(url).href && !/\/favicon\.ico$/.test(new URL(u).pathname)) {
      problems.push(`HTTP ${r.status()}: ${pathOf(u)}`);
    }
  });
  page.on('requestfailed', (r) => {
    if (sameOrigin(r.url(), url)) problems.push(`request failed: ${pathOf(r.url())}`);
  });
  return problems;
}

export const NO_SHOTS = 'Run `kit shots setup` once in this container (it asks first: it installs playwright-core and Chromium for the kit).';

export async function takeShots(argv, { root = process.cwd(), stateDir, log = console.log, serverWait = 30000 } = {}) {
  let args;
  try { args = parseShotArgs(argv); } catch (e) { log(`ERROR: ${e.message}`); return 2; }
  const found = await findPlaywrights(root, stateDir);
  if (!found.length) { log(`NO PLAYWRIGHT: no screenshot tool here. ${NO_SHOTS}`); return 3; }
  const origins = [...new Set(args.urls.map((u) => new URL(u).origin))];
  for (const o of origins) {
    if (!(await waitForServer(o, serverWait))) { log(`FAILED: nothing answers at ${o} (waited ${Math.round(serverWait / 1000)} s): is the app started?`); return 1; }
  }
  const out = resolve(root, args.out);
  mkdirSync(out, { recursive: true });
  // The project's Playwright may have no browser installed: then the kit's copy is tried
  let browser;
  const why = [];
  for (const pw of found) {
    try { browser = await pw.chromium.launch(); break; } catch (e) { why.push(firstLine(e.message)); }
  }
  if (!browser) { log(`NO BROWSER: Chromium did not start (${why.join('; ')}). ${NO_SHOTS}`); return 3; }
  const indexes = shotIndexes(args.urls, args.name);
  let failed = 0;
  try {
    for (const [i, url] of args.urls.entries()) {
      for (const view of args.views) {
        const phone = view === 'phone';
        const context = await browser.newContext({ viewport: VIEWS[view], deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
        try {
          const page = await context.newPage();
          const problems = args.check ? watchPage(page, url) : null;
          const res = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
          // Most pages go quiet in a moment; one that keeps asking its server (polling) is taken anyway
          await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
          if (args.wait) await page.waitForTimeout(args.wait);
          const file = join(out, shotFileName(url, view, args.name, indexes[i]));
          await page.screenshot({ path: file, fullPage: args.full });
          log(`SHOT: ${file}`);
          if (problems) {
            if (!res) problems.unshift('no answer');
            else if (res.status() >= 400) problems.unshift(`HTTP ${res.status()}`);
            if (phone) {
              const width = await page.evaluate(() => document.documentElement.scrollWidth);
              if (width > VIEWS.phone.width + 1) problems.push(`wider than the phone screen (${width} px for ${VIEWS.phone.width}): something sticks out at the side`);
            }
            if (problems.length) { failed++; log(`CHECK FAILED: ${url} (${view}): ${problems.join('; ')}`); }
            else log(`CHECK OK: ${url} (${view})`);
          }
        } catch (e) {
          failed++;
          log(`FAILED: ${url} (${view}): ${firstLine(e.message)}`);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  return failed ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; }
};
if (process.argv[1] && isMain()) {
  const stateDir = process.env.KIT_STATE_DIR || join(homedir(), '.local/state/agent-kit');
  takeShots(process.argv.slice(2), { root: process.env.KIT_ROOT || process.cwd(), stateDir })
    .then((code) => process.exit(code), (e) => { console.log(`ERROR: ${e.message}`); process.exit(1); });
}
