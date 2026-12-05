#!/usr/bin/env node
// kit shots: desktop and phone screenshots of pages of an app started from a work copy, for the
// agent to look at and for the "Changes waiting" page (kit review). Uses Playwright: the
// project's own (playwright, playwright-core or @playwright/test in its node_modules) or the
// kit's copy installed by `kit shots setup` in $KIT_STATE_DIR/shots.
// Usage: kit shots [--phone|--desktop] [--name <name>] [--full] [--wait <ms>] [--out <dir>] <address>...
// Prints one "SHOT: <file>" line per picture. Exit 3: no Playwright (or no browser) found.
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
  const args = { urls: [], out: '.kit/shots', name: '', views: [], full: false, wait: 300 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--phone' || a === '--desktop') args.views.push(a.slice(2));
    else if (a === '--full') args.full = true;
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
  if (!args.out) args.out = '.kit/shots';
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

// Playwright from the project first, then the kit's own copy; null when there is none
export async function findPlaywright(root, stateDir) {
  const places = [join(root, 'package.json'), join(stateDir, 'shots', 'package.json')];
  for (const place of places) {
    const req = createRequire(place);
    for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
      let file;
      try { file = req.resolve(name); } catch { continue; }
      try {
        const mod = await import(pathToFileURL(file).href);
        const chromium = mod.chromium || mod.default?.chromium;
        if (chromium) return { chromium, from: file };
      } catch {}
    }
  }
  return null;
}

const SETUP = 'Run `kit shots setup` once in this container (it asks first: it installs playwright-core and Chromium for the kit).';

export async function takeShots(argv, { root = process.cwd(), stateDir, log = console.log } = {}) {
  let args;
  try { args = parseShotArgs(argv); } catch (e) { log(`ERROR: ${e.message}`); return 2; }
  const pw = await findPlaywright(root, stateDir);
  if (!pw) { log(`NO PLAYWRIGHT: no screenshot tool here. ${SETUP}`); return 3; }
  const out = resolve(root, args.out);
  mkdirSync(out, { recursive: true });
  let browser;
  try {
    browser = await pw.chromium.launch();
  } catch (e) {
    log(`NO BROWSER: Chromium did not start (${String(e.message).split('\n')[0]}). ${SETUP}`);
    return 3;
  }
  let failed = 0;
  try {
    for (const [i, url] of args.urls.entries()) {
      for (const view of args.views) {
        const phone = view === 'phone';
        const context = await browser.newContext({ viewport: VIEWS[view], deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
        try {
          const page = await context.newPage();
          await page.goto(url, { waitUntil: 'load', timeout: 30000 });
          // Most pages go quiet in a moment; one that keeps asking its server (polling) is taken anyway
          await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
          if (args.wait) await page.waitForTimeout(args.wait);
          const file = join(out, shotFileName(url, view, args.name, args.urls.length > 1 && args.name ? i + 1 : 0));
          await page.screenshot({ path: file, fullPage: args.full });
          log(`SHOT: ${file}`);
        } catch (e) {
          failed++;
          log(`FAILED: ${url} (${view}): ${String(e.message).split('\n')[0]}`);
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
