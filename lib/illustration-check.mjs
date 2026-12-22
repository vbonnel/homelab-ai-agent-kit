#!/usr/bin/env node
// kit docs illustrations check: the checklist of the illustration design system that a browser can do.
// Usage: kit docs illustrations check <page address>...
// For each illustration of each page, on a computer and a phone, light and dark. Pictures go to
// .kit/illustrations/. Prints "ILLUSTRATION OK" or "ILLUSTRATION FAILED: <why>" lines.
// Exit 1: something failed. Exit 3: no Playwright (or no browser) here.
import { mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIEWS, findPlaywrights, shotFileName, waitForServer } from './shots.mjs';

export const LIMITS = {
  phoneHeight: 900, // px, about one phone screen
  textSize: 12, // px, text inside a drawing
  touchHeight: 44, // px, buttons and sliders on a touch screen
  elements: 450, // elements of one illustration
  markup: 40, // KB of HTML of one illustration
  script: 12, // KB of JavaScript the page has more than the site's start page, per illustration
};

// What one illustration measures (runs in the page)
const measure = (frame) => {
  const shown = (el) => el.offsetParent !== null;
  const box = frame.querySelector(':scope > .ill');
  const scale = (t) => { const m = t.getScreenCTM(); return m ? Math.hypot(m.a, m.b) : 1; };
  const height = (el) => Math.round(el.getBoundingClientRect().height);
  return {
    title: frame.querySelector('.ill-bar strong')?.textContent?.trim() || '(no title)',
    ready: box?.hasAttribute('data-ready') ?? false,
    group: box?.getAttribute('role') === 'group' && !!box.getAttribute('aria-label'),
    height: height(frame),
    texts: [...frame.querySelectorAll('.ill svg text')].filter((t) => t.getBoundingClientRect().width).map((t) => parseFloat(getComputedStyle(t).fontSize) * scale(t)),
    controls: [...frame.querySelectorAll('.ill button, .ill input')].filter(shown).map(height),
    elements: frame.querySelectorAll('*').length,
    markup: Math.round(frame.outerHTML.length / 1024),
    unnamed: [...frame.querySelectorAll('.ill svg')].filter((s) => s.getAttribute('aria-hidden') !== 'true'
      && !(s.getAttribute('role') === 'img' && s.getAttribute('aria-label'))).length,
    status: frame.querySelectorAll('.ill [role=status]').length,
    unlabelled: [...frame.querySelectorAll('.ill input')].filter((i) => !i.labels?.length && !i.getAttribute('aria-label')).length,
  };
};

// At every choice and both ends of the slider: labels (only those shown) outside the frame or over each other
const crowded = (frame) => {
  const box = frame.querySelector(':scope > .ill');
  const found = new Set();
  const look = () => {
    const edge = box.getBoundingClientRect();
    const all = [...box.querySelectorAll('svg text')].map((t) => [t.textContent.trim(), t.getBoundingClientRect()]).filter(([, r]) => r.width);
    for (const [name, r] of all) if (r.left < edge.left - 1 || r.right > edge.right + 1) found.add(`"${name}" sticks out of the frame`);
    all.forEach(([name, a], i) => all.slice(i + 1).forEach(([other, b]) => {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left), down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (across > 2 && down > 5) found.add(`"${name}" is over "${other}"`); // line boxes may touch
    }));
  };
  const slider = box.querySelector('input[type=range]');
  const ends = () => {
    look();
    for (const value of slider ? [slider.min, slider.max] : []) {
      slider.value = value;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      look();
    }
  };
  ends();
  for (const choice of box.querySelectorAll('[data-choice]')) { choice.click(); ends(); }
  return [...found];
};

/** The problems of one measured illustration, in plain words. */
export function judge(m, view, limits = LIMITS) {
  const p = [];
  if (!m.ready) p.push('its script did not start');
  if (!m.group) p.push('the .ill element needs role="group" and an aria-label');
  if (m.unnamed) p.push(`${m.unnamed} picture(s) without role="img" and an aria-label`);
  if (m.status !== 1) p.push(`${m.status} result lines (role="status"), 1 expected`);
  if (m.unlabelled) p.push(`${m.unlabelled} slider(s) without a label`);
  if (m.crowded.length) p.push(`labels: ${m.crowded.join(', ')}`);
  const small = Math.min(...m.texts);
  if (m.texts.length && small < limits.textSize - 0.05) p.push(`text of ${small.toFixed(1)} px in the drawing (${limits.textSize} at least)`);
  if (m.elements > limits.elements) p.push(`${m.elements} elements (${limits.elements} at most)`);
  if (m.markup > limits.markup) p.push(`${m.markup} KB of HTML (${limits.markup} at most)`);
  if (view === 'phone') {
    if (m.height > limits.phoneHeight) p.push(`${m.height} px tall on a phone (${limits.phoneHeight} at most)`);
    const low = Math.min(...m.controls);
    if (m.controls.length && low < limits.touchHeight) p.push(`a button or slider ${low} px high on a touch screen (${limits.touchHeight} at least)`);
  }
  return p;
}

const firstLine = (s) => String(s ?? '').split('\n')[0].trim();

async function launch(root, stateDir) {
  for (const pw of await findPlaywrights(root, stateDir)) {
    try { return await pw.chromium.launch(); } catch {}
  }
  return null;
}

export async function checkIllustrations(urls, { root = process.cwd(), stateDir, log = console.log } = {}) {
  if (!urls.length || urls.some((u) => !/^https?:\/\//.test(u))) { log('Usage: kit docs illustrations check <page address>...'); return 2; }
  for (const o of new Set(urls.map((u) => new URL(u).origin))) {
    if (!(await waitForServer(o, 15000))) { log(`FAILED: nothing answers at ${o}`); return 1; }
  }
  const browser = await launch(root, stateDir);
  if (!browser) { log('NO BROWSER: run `kit shots setup` once in this container (it asks first).'); return 3; }
  const out = join(root, '.kit/illustrations');
  mkdirSync(out, { recursive: true });
  let failed = 0;
  const fail = (what, why) => { failed++; log(`ILLUSTRATION FAILED: ${what}: ${why}`); };

  const open = async (url, options, work) => {
    const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
    try {
      const page = await context.newPage();
      const errors = [];
      let script = 0;
      const reading = [];
      page.on('pageerror', (e) => errors.push(firstLine(e.message)));
      page.on('console', (m) => {
        // a request that failed also shows here: the response below names it better
        if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(firstLine(m.text()));
      });
      page.on('response', (r) => {
        if (r.status() >= 400 && !/\/favicon\.\w+$/.test(new URL(r.url()).pathname)) errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
        if (r.request().resourceType() === 'script') reading.push(r.body().then((b) => { script += b.length; }, () => {}));
      });
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
      await Promise.all(reading);
      return await work(page, errors, script);
    } finally { await context.close(); }
  };
  const phone = { viewport: VIEWS.phone, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

  // Size, names, errors and a picture: every view and theme
  const look = (url, view, theme) => open(url, view === 'phone' ? phone : { viewport: VIEWS.desktop }, async (page, errors) => {
    if (theme === 'light') await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    else await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    const where = `${new URL(url).pathname} (${view}, ${theme})`;
    const frames = await page.$$('kit-illustration');
    if (!frames.length) return fail(where, 'no illustration on this page');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 1) fail(where, `the page is ${wide} px wider than the screen`);
    const twice = await page.evaluate(() => {
      const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
      return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    });
    if (twice.length) fail(where, `the same id is used twice: ${twice.join(', ')}`);
    for (const [i, frame] of frames.entries()) {
      const m = await frame.evaluate(measure);
      await frame.scrollIntoViewIfNeeded();
      await frame.screenshot({ path: join(out, shotFileName(url, `${i + 1}-${theme}-${view}`)) });
      m.crowded = await frame.evaluate(crowded); // after the picture: it changes the settings
      const problems = judge(m, view);
      if (problems.length) fail(`${m.title} ${where}`, problems.join('; '));
      else log(`ILLUSTRATION OK: ${m.title} ${where}: ${m.height} px tall, ${m.elements} elements, ${m.markup} KB`);
    }
    if (errors.length) fail(where, `errors: ${errors.join('; ')}`);
  });

  // Behaviour, on a computer
  // (with normal motion: Play may be hidden from readers who asked for less)
  const use = (url) => open(url, { viewport: VIEWS.desktop, reducedMotion: 'no-preference' }, async (page, errors, script) => {
    const where = new URL(url).pathname;
    const frames = await page.$$('kit-illustration');
    for (const frame of frames) {
      const title = await frame.$eval('.ill-bar strong', (e) => e.textContent.trim());
      const html = () => frame.$eval(':scope > .ill', (e) => e.innerHTML);
      await frame.scrollIntoViewIfNeeded();
      const still = await html();
      await page.waitForTimeout(400);
      if (await html() !== still) fail(`${title} ${where}`, 'it moves before Play is pressed');
      const play = await frame.$('[data-play]');
      if (play) {
        await play.click();
        await page.waitForTimeout(700);
        const moved = await html();
        if (moved === still) fail(`${title} ${where}`, 'Play changes nothing');
        await play.click();
        const paused = await html();
        await page.waitForTimeout(250);
        if (await html() !== paused) fail(`${title} ${where}`, 'Pause does not stop it');
      }
      const slider = await frame.$('.ill input[type=range]');
      if (slider) {
        const before = await html();
        const value = await slider.evaluate((e) => e.value);
        await slider.focus();
        await page.keyboard.press(value === await slider.evaluate((e) => e.max) ? 'ArrowLeft' : 'ArrowRight');
        if (await html() === before) fail(`${title} ${where}`, 'the arrow keys on the slider change nothing');
      }
      const reset = await frame.$('[data-reset]');
      if (reset) {
        await reset.click();
        const picture = (e) => [...e.querySelectorAll('.ill-scene')].map((s) => s.getAttribute('aria-label')).join('|');
        const first = await frame.evaluate(picture);
        await page.waitForTimeout(100);
        if (await frame.evaluate(picture) !== first) fail(`${title} ${where}`, 'Reset does not stop it');
      }
      await (await frame.$('.ill-bar button')).click();
      if (await frame.getAttribute('data-expanded') === null) fail(`${title} ${where}`, 'Full screen does not open');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      if (await frame.getAttribute('data-expanded') !== null) fail(`${title} ${where}`, 'Escape does not close the full screen');
    }
    if (errors.length) fail(where, `errors while using it: ${errors.join('; ')}`);
    const base = await open(new URL('/', url).href, {}, async (p, e, s) => s).catch(() => 0);
    const each = frames.length ? Math.max(0, script - base) / 1024 / frames.length : 0;
    log(`SCRIPT: ${where}: ${each.toFixed(1)} KB of JavaScript per illustration`);
    if (each > LIMITS.script) fail(where, `${each.toFixed(1)} KB of JavaScript per illustration (${LIMITS.script} at most)`);
  });

  // Full screen: everything fits, at every choice and both ends of the slider, in a large and a low window
  const full = (url, viewport) => open(url, { viewport }, async (page) => {
    const where = `${new URL(url).pathname} (full screen, ${viewport.width} x ${viewport.height})`;
    for (const frame of await page.$$('kit-illustration')) {
      const title = await frame.$eval('.ill-bar strong', (e) => e.textContent.trim());
      const extra = await frame.evaluate(async (el) => {
        const next = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        el.querySelector('.ill-bar button').click();
        const dialog = el.shadowRoot.querySelector('dialog');
        const slider = el.querySelector('.ill input[type=range]');
        let most = 0;
        const look = async () => { await next(); most = Math.max(most, dialog.scrollHeight - dialog.clientHeight); };
        const ends = async () => {
          await look();
          for (const value of slider ? [slider.min, slider.max] : []) {
            slider.value = value;
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            await look();
          }
        };
        await ends();
        for (const choice of el.querySelectorAll('[data-choice]')) { choice.click(); await ends(); }
        dialog.close();
        return most;
      });
      if (extra > 0) fail(`${title} ${where}`, `${extra} px too tall: it has to scroll`);
      else log(`ILLUSTRATION OK: ${title} ${where}: fits without scrolling`);
    }
  });

  // Without JavaScript and on paper: the picture stays, the controls go
  const still = (url, how, options) => open(url, options, async (page) => {
    if (how === 'on paper') await page.emulateMedia({ media: 'print' });
    const bad = await page.$$eval('kit-illustration', (frames) => frames.filter((f) => {
      const shown = (e) => e.getClientRects().length > 0;
      const drawn = [...f.querySelectorAll('.ill-scene')].filter(shown);
      return !drawn.length || drawn.some((s) => s.getBoundingClientRect().height < 40) || [...f.querySelectorAll('button, input')].some(shown);
    }).map((f) => f.querySelector('.ill-bar strong').textContent.trim()));
    if (bad.length) fail(new URL(url).pathname, `${how}, no picture or controls still shown: ${bad.join(', ')}`);
    else log(`ILLUSTRATION OK: ${new URL(url).pathname}: ${how}, the pictures show without controls`);
  });

  try {
    for (const url of urls) {
      // each part has its own browser window: side by side, four at a time
      const parts = [
        ...['desktop', 'phone'].flatMap((v) => ['light', 'dark'].map((t) => () => look(url, v, t))),
        () => use(url),
        () => full(url, VIEWS.desktop),
        () => full(url, { width: 1024, height: 640 }),
        () => still(url, 'without JavaScript', { javaScriptEnabled: false }),
        () => still(url, 'on paper', {}),
      ];
      const work = async () => {
        for (let part = parts.shift(); part; part = parts.shift()) {
          try { await part(); } catch (e) { fail(new URL(url).pathname, firstLine(e.message)); }
        }
      };
      await Promise.all([work(), work(), work(), work()]);
    }
  } finally { await browser.close(); }
  log(failed ? `${failed} problem(s). Pictures: ${out}` : `ALL ILLUSTRATIONS OK. Look at the pictures too: ${out}`);
  return failed ? 1 : 0;
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
if (process.argv[1] && isMain()) {
  const stateDir = process.env.KIT_STATE_DIR || join(homedir(), '.local/state/agent-kit');
  checkIllustrations(process.argv.slice(2), { root: process.env.KIT_ROOT || process.cwd(), stateDir })
    .then((code) => process.exit(code), (e) => { console.log(`ERROR: ${e.message}`); process.exit(1); });
}
