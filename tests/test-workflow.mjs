#!/usr/bin/env node
// Tests for the /feature workflow helpers: own ports per work copy (kit start / test / ports),
// the "Changes waiting" review page (kit review, docs server), screenshots (kit shots) and the
// skill, agent and template contract the /feature steps rely on.
// Run with: node --test tests/test-workflow.mjs
// Temp folders and throwaway git repos only: no network, no browser, no real ports outside 31000-31999.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
  const m = p.kit(['merge', 'two']);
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
  assert.match(readFileSync(join(p.P, '.kit/review/index.html'), 'utf8'), /href="weekend-first\/"/);

  assert.equal(p.kit(['discard', 'weekend-first']).status, 0);
  assert.equal(existsSync(join(p.P, '.kit/review/weekend-first')), false);
  assert.ok(existsSync(join(p.P, '.kit/runs/weekend-first/review/index.html')));
  assert.doesNotMatch(readFileSync(join(p.P, '.kit/review/index.html'), 'utf8'), /weekend-first/);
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

test('kit shots: without Playwright it says how to set it up (exit 3)', () => {
  const p = project();
  const r = p.kit(['shots', 'http://127.0.0.1:31580/']);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /kit shots setup/);
});

// ------------------------------------------------------------------- reviewer agents ---

const AGENTS = ['kit-product-reviewer', 'kit-architect-reviewer', 'kit-qa-reviewer'];

test('reviewer agents: read-only, Sonnet, short answers in the agreed format', () => {
  for (const name of AGENTS) {
    const text = read('claude/agents', `${name}.md`);
    const front = (text.match(/^---\n([\s\S]*?)\n---\n/) || [])[1] || '';
    assert.match(front, new RegExp(`^name: ${name}$`, 'm'), name);
    assert.match(front, /^description: .{40,}$/m, name);
    assert.match(front, /^tools: Read, Grep, Glob$/m, name);
    assert.match(front, /^model: sonnet$/m, name);
    for (const word of ['MUST FIX:', 'QUESTION FOR OWNER:', 'OPTIONS:', 'SUGGEST:', '15 lines']) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
  }
});

test('install.sh links the reviewer agents, uninstall removes them, kit doctor checks them', () => {
  const sh = read('install.sh');
  assert.match(sh, /"\$KIT_DIR"\/claude\/agents\/\*\.md/);
  assert.match(sh, /ln -sfn "\$a" "\$target"/);
  assert.match(sh, /removed agent/);
  assert.match(read('bin/kit'), /reviewer agents linked/);
});

// ------------------------------------------------------------------- /feature contract ---

test('/feature: team check, superpowers steps, screens, independent review, evidence, alerts', () => {
  const s = read('claude/skills/feature/SKILL.md');
  const words = [
    ...AGENTS, 'Skill tool', '`code-review`', '`security-review`', 'select:PushNotification', 'kit shots', 'kit review',
    'kit ports', 'superpowers:systematic-debugging', 'superpowers:test-driven-development',
    'superpowers:verification-before-completion', 'superpowers:receiving-code-review', 'specs/backlog.md',
    'REVIEW.md', 'testing.md', 'Try it', 'Internet-facing: yes', 'How to preview a work copy',
  ];
  for (const word of words) assert.ok(s.includes(word), word);
  assert.match(s, /`low`[\s\S]{0,80}`medium`[\s\S]{0,120}`high`/);
  assert.match(s, /never `max` or `ultra`/i);
  assert.doesNotMatch(s, /two questions/i);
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
  for (const w of ['REVIEW.md', 'testing.md', 'KIT_PORT_BASE', 'How to preview a work copy', 'Internet-facing', 'Playwright']) {
    assert.ok(skill.includes(w), w);
  }
});

test('kit help and the README list the new commands', () => {
  const help = spawnSync('bash', [KIT, 'help'], { encoding: 'utf8' }).stdout;
  for (const c of ['kit ports', 'kit review', 'kit shots']) assert.ok(help.includes(c), `help: ${c}`);
  const readme = read('README.md');
  for (const c of ['kit ports', 'kit review', 'kit shots setup', 'kit-qa-reviewer', 'REVIEW.md', '/_kit/review/', 'superpowers']) {
    assert.ok(readme.includes(c), `README: ${c}`);
  }
});
