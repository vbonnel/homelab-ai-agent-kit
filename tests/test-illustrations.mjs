#!/usr/bin/env node
// Tests for the interactive illustrations: shared parts, design system page, `kit docs illustrations`.
// Run with: node --test tests/test-illustrations.mjs
// Temp folders only: no network, no npm install, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIT_ILLUSTRATIONS, MARKER, addIllustrations, newIllustration, upgradeDocs } from '../lib/docs-upgrade.mjs';
import { LIMITS, checkIllustrations, judge } from '../lib/illustration-check.mjs';
import { paints, redraw, scene } from '../templates/docs/src/illustrations/scene.ts';
import { choices, playback, say } from '../templates/docs/src/illustrations/player.ts';
import { pick, wordsFor } from '../templates/docs/src/illustrations/words.ts';
import * as starter from '../templates/docs/src/illustrations/examples/starter.ts';
import * as tank from '../templates/docs/src/illustrations/examples/tank.ts';
import * as lever from '../templates/docs/src/illustrations/examples/lever.ts';

const KIT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(KIT_DIR, 'templates/docs');
const PARTS = join(TEMPLATE, 'src/illustrations');
const PAGE = readFileSync(join(TEMPLATE, 'src/content/docs/illustrations.mdx'), 'utf8');
const TOKENS = readFileSync(join(PARTS, 'tokens.css'), 'utf8');
const ALL = [...KIT_ILLUSTRATIONS.files, ...KIT_ILLUSTRATIONS.page];
const read = (...p) => readFileSync(join(...p), 'utf8');

function site(t, { theme = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-illustrations-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'package.json'), '{}');
  writeFileSync(join(dir, 'astro.config.mjs'), 'export default {};\n');
  if (theme) {
    mkdirSync(join(dir, 'src/diagrams'), { recursive: true });
    writeFileSync(join(dir, 'src/diagrams/theme.css'), ':root {}\n');
  }
  return dir;
}

// --- 3D ----------------------------------------------------------------------------------
function bounds(faces) {
  const n = faces.flatMap((f) => f.d.split(/[MLZ ]/).filter(Boolean).map(Number));
  assert.ok(n.length && n.every(Number.isFinite), 'every coordinate is a number');
  const x = n.filter((_, i) => i % 2 === 0), y = n.filter((_, i) => i % 2);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
}
const fits = (faces, what) => {
  const [a, b, c, d] = bounds(faces);
  assert.ok(a >= 0 && b >= 0 && c <= 200 && d <= 126, `${what} stays in the drawing: ${[a, b, c, d]}`);
};

test('scenes of the examples stay in the drawing at every setting', () => {
  for (let n = 1; n <= starter.most; n++) fits(starter.picture(n), `starter ${n}`);
  for (let l = 0; l <= tank.capacity; l += 5) for (const p of [false, true]) fits(tank.picture(l, p), `tank ${l}`);
});

test('scene: up is up, right is right, far is higher and drawn first', () => {
  const { at, depth } = scene();
  assert.deepEqual(at([0, 0, 0]), [100, 81]);
  assert.ok(at([0, 0, 10])[1] < 81);
  assert.ok(at([10, 0, 0])[0] > 100);
  assert.ok(at([0, 10, 0])[1] < 81);
  assert.ok(depth(0, 10) > depth(0, 0) && depth(-10, 0) > depth(10, 0));
});

test('scene: a box shows 3 faces, a tube its visible side and top, a cone no top', () => {
  const s = scene();
  s.box(0, 0, 0, 10, 10, 10, paints.blue);
  assert.deepEqual(s.faces.map((f) => f.fill), [paints.blue[1], paints.blue[2], paints.blue[0]]);
  s.tube(0, 0, 0, 5, 10, paints.steel);
  assert.equal(s.faces.length, 3 + 5);
  s.tube(0, 0, 0, 5, 10, paints.steel, 0);
  assert.equal(s.faces.length, 3 + 5 + 4);
});

test('redraw reuses the paths, and adds or removes only the difference', () => {
  const path = () => ({ a: {}, getAttribute(n) { return this.a[n] ?? null; }, setAttribute(n, v) { this.a[n] = String(v); }, removeAttribute(n) { delete this.a[n]; } });
  const group = { children: [], get childElementCount() { return this.children.length; },
    get lastElementChild() { return { remove: () => this.children.pop() }; }, appendChild(p) { this.children.push(p); return p; } };
  globalThis.document = { createElementNS: path };
  const svg = { querySelector: () => group };
  redraw(svg, starter.picture(3));
  const first = group.children[0];
  redraw(svg, starter.picture(5));
  assert.equal(group.children.length, starter.picture(5).length);
  redraw(svg, starter.picture(1));
  assert.equal(group.children.length, starter.picture(1).length);
  assert.equal(group.children[0], first);
  delete globalThis.document;
});

test('the examples say the right thing', () => {
  assert.equal(starter.words(1), '1 block: 10 cm tall.');
  assert.equal(starter.words(3), '3 blocks: 30 cm tall.');
  assert.equal(tank.words(40, 5), '40 L in the tank. Full in 12 min.');
  assert.equal(tank.words(40, 10), '40 L in the tank. Full in 6 min.');
  assert.equal(tank.words(100, 10), 'The tank is full: 100 L.');
  assert.equal(lever.words(2), 'Pushing 2 m from the pivot, 20 kg balances 40 kg.');
  assert.equal(lever.words(3), 'Pushing 3 m from the pivot, 13.3 kg balances 40 kg.');
});

// --- player ------------------------------------------------------------------------------
function stage() {
  const frames = [], seen = [];
  const listeners = {};
  const button = { dataset: { play: 'Simulate', pause: 'Pause', resume: 'Resume' }, textContent: '', addEventListener: (_, f) => { button.click = f; } };
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  globalThis.cancelAnimationFrame = () => { frames.length = 0; };
  globalThis.document = { hidden: false, addEventListener: (n, f) => { listeners[n] = f; } };
  globalThis.IntersectionObserver = class { constructor(f) { seen.push(f); } observe() {} disconnect() {} };
  const life = new AbortController();
  const steps = [];
  let left = 5, restarts = 0;
  const player = playback({ querySelector: () => button }, life.signal, {
    advance: (dt) => { steps.push(dt); return --left > 0; },
    restart: () => { restarts++; left = 5; },
  });
  return {
    player, button, steps, life, restarts: () => restarts, waiting: () => frames.length,
    frame: (now) => { const f = frames.splice(0); f.forEach((g) => g(now)); },
    see: (v) => seen.forEach((f) => f([{ isIntersecting: v }])),
    hide: (v) => { document.hidden = v; listeners.visibilitychange(); },
  };
}

test('playback: still until Play, pauses, resumes without catching up, ends ready to start again', () => {
  const s = stage();
  s.see(true);
  assert.equal(s.waiting(), 0, 'nothing moves by itself');
  assert.equal(s.button.textContent, 'Simulate');
  s.button.click();
  assert.equal(s.button.textContent, 'Pause');
  s.frame(1000); s.frame(1100);
  assert.deepEqual(s.steps, [0, 0.1]);
  s.button.click();
  assert.equal(s.button.textContent, 'Resume');
  assert.equal(s.waiting(), 0);
  s.button.click();
  s.frame(9000);
  assert.equal(s.steps.at(-1), 0, 'the pause does not count');
  s.frame(9100); s.frame(9200);
  assert.equal(s.button.textContent, 'Simulate', 'the end');
  assert.equal(s.waiting(), 0);
  assert.equal(s.restarts(), 1);
  s.button.click();
  assert.equal(s.restarts(), 2);
});

test('playback: stops off screen, in a hidden tab, after Reset and when the page part is removed', () => {
  const s = stage();
  s.button.click();
  assert.equal(s.waiting(), 0, 'off screen');
  s.see(true); assert.equal(s.waiting(), 1);
  s.see(false); assert.equal(s.waiting(), 0);
  s.see(true); s.hide(true); assert.equal(s.waiting(), 0);
  s.hide(false); assert.equal(s.waiting(), 1);
  s.player.hold(); assert.equal(s.waiting(), 0); assert.equal(s.button.textContent, 'Resume');
  s.player.hold(true); assert.equal(s.button.textContent, 'Simulate');
  s.button.click(); s.player.stop(); assert.equal(s.waiting(), 0); assert.equal(s.button.textContent, 'Simulate');
  s.button.click(); s.life.abort(); assert.equal(s.waiting(), 0);
});

test('choices: one at a time; say: writes only a change; words: by language', () => {
  const button = (v) => ({ dataset: { choice: v }, p: '', setAttribute(_, x) { this.p = x; }, addEventListener(_, f) { this.click = f; } });
  const list = [button('a'), button('b')];
  const picked = [];
  choices({ querySelectorAll: () => list }, new AbortController().signal, (v) => picked.push(v));
  list[1].click();
  assert.deepEqual([list[0].p, list[1].p, picked], ['false', 'true', ['b']]);
  let writes = 0;
  const line = { t: '', get textContent() { return this.t; }, set textContent(v) { writes++; this.t = v; } };
  say({ querySelector: () => line }, 'x'); say({ querySelector: () => line }, 'x');
  assert.equal(writes, 1);
  assert.deepEqual([pick('fr-CA'), pick('en'), pick(undefined), wordsFor('fr').play], ['fr', 'en', 'en', 'Simuler']);
});

// --- the page and the code say the same ----------------------------------------------------
test('the page has the exact value of every colour and line weight of tokens.css', () => {
  const values = [...TOKENS.matchAll(/--ill-([\w-]+): ([^;]+);/g)];
  assert.ok(values.length > 35);
  for (const name of Object.keys(paints)) {
    const tones = [1, 2, 3].map((n) => '`' + values.find(([, v]) => v === `${name}-${n}`)[2] + '`').join(' | ');
    assert.ok(PAGE.includes(`| \`${name}\` | ${tones} |`), `paint ${name}: ${tones}`);
  }
  for (const [, name, value] of values.filter(([, n]) => !/-[123]$/.test(n) && !n.startsWith('line-'))) {
    assert.ok(new RegExp(`\`--ill-${name}\` \\| \`${value}\``).test(PAGE), `${name}: ${value}`);
  }
  for (const [, , value] of values.filter(([, n]) => n.startsWith('line-'))) assert.ok(PAGE.includes('`' + value + '`'), `line ${value}`);
});

test('the page has the limits the checker uses', () => {
  for (const text of [`${LIMITS.script} KB before compression`, `${LIMITS.markup} KB, ${LIMITS.elements} elements`,
    `${LIMITS.phoneHeight} px, about one screen`, `**${LIMITS.touchHeight} px**`, `Never under ${LIMITS.textSize} px`]) {
    assert.ok(PAGE.includes(text), text);
  }
});

test('the page has a version, a change log and no private address; every file has the kit marker', () => {
  const version = PAGE.match(/\*\*Version (\d+\.\d+)\*\* \((\d{4}-\d\d-\d\d)\)/);
  assert.ok(version && PAGE.includes(`| ${version[1]} | ${version[2]} |`), 'the version on top is in the table of changes');
  for (const rel of ALL) {
    const text = read(TEMPLATE, rel);
    assert.ok(text.includes(MARKER), rel);
    assert.doesNotMatch(text, /\b(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+(\.\d+)?\b/, rel);
  }
});

test('every shared file is in the list `kit docs illustrations` copies', () => {
  const found = readdirSync(PARTS, { recursive: true }).map(String).filter((f) => /\.\w+$/.test(f)).map((f) => `src/illustrations/${f}`);
  assert.deepEqual(ALL.filter((f) => f.startsWith('src/illustrations/')).sort(), found.sort());
});

test('illustrations use only variables for colours (Materials: one metal and one heat gradient)', () => {
  for (const f of ['Tank.astro', 'Lever.astro', 'Starter.astro', 'tank.ts', 'lever.ts', 'starter.ts']) {
    assert.doesNotMatch(read(PARTS, 'examples', f), /#[0-9a-f]{3,8}\b/i, f);
  }
  assert.doesNotMatch(read(PARTS, 'scene.ts') + read(PARTS, 'illustration.css'), /#[0-9a-f]{6}\b/i);
});

// --- adding them to a website --------------------------------------------------------------
test('addIllustrations: adds, does nothing twice, updates marked files, keeps the site\'s own', (t) => {
  const D = site(t);
  const r = addIllustrations(D);
  assert.equal(r.problem, '');
  assert.equal(r.changed.length, KIT_ILLUSTRATIONS.files.length);
  assert.ok(!existsSync(join(D, KIT_ILLUSTRATIONS.page[0])), 'the page only on request');
  assert.deepEqual(addIllustrations(D).changed, []);
  writeFileSync(join(D, KIT_ILLUSTRATIONS.files[0]), `/* ${MARKER}. old */`);
  writeFileSync(join(D, KIT_ILLUSTRATIONS.files[1]), '/* mine */');
  const again = addIllustrations(D);
  assert.deepEqual(again.changed, [`updated ${KIT_ILLUSTRATIONS.files[0]} to the kit's version`]);
  assert.equal(again.kept.length, 1);
  assert.equal(read(D, KIT_ILLUSTRATIONS.files[1]), '/* mine */');
  assert.equal(addIllustrations(D, { page: true }).changed.length, KIT_ILLUSTRATIONS.page.length);
});

test('addIllustrations: refuses a website without the kit\'s colours, or no website', (t) => {
  const D = site(t, { theme: false });
  assert.match(addIllustrations(D).problem, /kit docs upgrade/);
  assert.ok(!existsSync(join(D, 'src/illustrations')));
  assert.match(addIllustrations(join(D, 'nowhere')).problem, /astro\.config/);
});

test('upgradeDocs: illustration files only where they are', (t) => {
  const D = mkdtempSync(join(tmpdir(), 'kit-illustrations-'));
  t.after(() => rmSync(D, { recursive: true, force: true }));
  mkdirSync(join(D, 'src'), { recursive: true });
  writeFileSync(join(D, 'package.json'), read(TEMPLATE, 'package.json'));
  writeFileSync(join(D, 'astro.config.mjs'), read(TEMPLATE, 'astro.config.mjs'));
  assert.equal(upgradeDocs(D, TEMPLATE).problem, '');
  assert.ok(!existsSync(join(D, 'src/illustrations')), 'not asked for');
  addIllustrations(D);
  writeFileSync(join(D, KIT_ILLUSTRATIONS.files[3]), `// ${MARKER}. old`);
  const r = upgradeDocs(D, TEMPLATE);
  assert.deepEqual(r.changed, [`updated ${KIT_ILLUSTRATIONS.files[3]} to the kit's version`]);
  assert.ok(!existsSync(join(D, KIT_ILLUSTRATIONS.page[0])));
});

test('newIllustration: the starter under the site\'s own names, its imports exist, nothing replaced', (t) => {
  const D = site(t);
  assert.match(newIllustration(D, 'WaterFilter').problem, /kit docs illustrations first/);
  addIllustrations(D);
  for (const bad of ['', 'water', 'Water-Filter', '../Up', undefined]) assert.match(newIllustration(D, bad).problem, /name like/);
  const r = newIllustration(D, 'WaterFilter');
  assert.deepEqual(r.files, ['src/components/illustrations/WaterFilter.astro', 'src/components/illustrations/water-filter.ts']);
  for (const f of r.files) {
    const text = read(D, f);
    assert.doesNotMatch(text, /managed file|starter/i, f);
    for (const [, from] of text.matchAll(/from '(\.[^']+)'/g)) {
      const file = join(D, dirname(f), from);
      assert.ok(existsSync(file) || existsSync(file + '.ts'), `${f} imports ${from}`);
    }
  }
  assert.ok(read(D, r.files[0]).includes("illustration('water-filter-illustration'"));
  assert.match(newIllustration(D, 'WaterFilter').problem, /already exists/);
});

test('kit docs illustrations: the command, from a project', (t) => {
  const P = mkdtempSync(join(tmpdir(), 'kit-illustrations-'));
  t.after(() => rmSync(P, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', P]);
  const kit = (...a) => spawnSync(join(KIT_DIR, 'bin/kit'), ['docs', 'illustrations', ...a], { cwd: P, encoding: 'utf8' });
  assert.match(kit('guide').stdout, /illustrations\.mdx\n$/);
  assert.ok(existsSync(kit('guide').stdout.trim()));
  assert.equal(kit().status, 2, 'no docs website');
  mkdirSync(join(P, 'docs/src/diagrams'), { recursive: true });
  writeFileSync(join(P, 'docs/package.json'), '{}');
  writeFileSync(join(P, 'docs/astro.config.mjs'), '');
  writeFileSync(join(P, 'docs/src/diagrams/theme.css'), '');
  assert.equal(kit().status, 0);
  assert.equal(kit('new', 'Pump').status, 0);
  assert.ok(existsSync(join(P, 'docs/src/components/illustrations/pump.ts')));
  assert.notEqual(kit('new', 'pump').status, 0);
  assert.match(kit('--page').stdout, /sidebar/);
  assert.notEqual(kit('nonsense').status, 0);
});

// --- the checker ----------------------------------------------------------------------------
test('judge: names each problem, and nothing for a good one', () => {
  const good = { ready: true, group: true, unnamed: 0, status: 1, unlabelled: 0, crowded: [], texts: [12.7], elements: 40, markup: 5, height: 600, controls: [44, 44] };
  assert.deepEqual(judge(good, 'phone'), []);
  assert.deepEqual(judge({ ...good, texts: [], controls: [] }, 'phone'), []);
  const bad = { ready: false, group: false, unnamed: 1, status: 0, unlabelled: 1, crowded: ['"Load" sticks out of the frame'], texts: [9.7, 13], elements: 999, markup: 99, height: 1500, controls: [32, 44] };
  assert.equal(judge(bad, 'phone').length, 11);
  assert.equal(judge(bad, 'desktop').length, 9, 'height and touch size: phone only');
});

test('checkIllustrations: needs an address', async () => {
  const lines = [];
  assert.equal(await checkIllustrations([], { log: (l) => lines.push(l) }), 2);
  assert.match(lines[0], /Usage/);
});
