#!/usr/bin/env node
// Tests for the message /feature sends to the session that keeps the homelab docs: the setting
// (install.sh), `kit homelab-docs`, the review page and the words the skill relies on.
// Run with: node --test tests/test-homelab-docs.mjs
// Temp folders only: no network, no message is sent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(KIT_DIR, ...p), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

function ask({ config = '', agentkit } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'kit-hd-'));
  writeFileSync(join(root, 'config'), config);
  const P = join(root, 'proj');
  mkdirSync(P);
  execFileSync('git', ['init', '-q', '-b', 'main', P]);
  if (agentkit) writeFileSync(join(P, '.agentkit'), agentkit);
  const r = spawnSync('bash', [join(KIT_DIR, 'bin/kit'), 'homelab-docs'], { cwd: P, env: { ...process.env, KIT_CONF: join(root, 'config') }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test('kit homelab-docs: none when the setting is missing or empty', () => {
  assert.match(ask(), /^HOMELAB DOCS: none/);
  assert.match(ask({ config: 'HOMELAB_DOCS_SESSION=\n' }), /^HOMELAB DOCS: none/);
});

test('kit homelab-docs: the session name, with its spaces', () => {
  assert.match(ask({ config: 'HOMELAB_DOCS_SESSION="My box docs"\n' }), /^HOMELAB DOCS SESSION: My box docs$/m);
});

test('kit homelab-docs says when a merge is live', () => {
  const config = 'HOMELAB_DOCS_SESSION="docs"\n';
  assert.match(ask({ config }), /^LIVE: at the merge$/m);
  assert.match(ask({ config, agentkit: 'PUBLISH=push\n' }), /^LIVE: not at the merge, once pushed/m);
  assert.match(ask({ config, agentkit: 'PUBLISH=manual # deploy\n' }), /^LIVE: not at the merge, after the owner's deploy script/m);
});

test('install.sh --quick adds the empty setting once, and keeps a name set by hand', () => {
  for (const [given, expected] of [
    [null, 'HOMELAB_DOCS_SESSION='],
    ['DOCS_PORT=4321\n', 'HOMELAB_DOCS_SESSION='],
    ['DOCS_PORT=4321\nHOMELAB_DOCS_SESSION="My box docs"\n', 'HOMELAB_DOCS_SESSION="My box docs"'],
  ]) {
    const home = mkdtempSync(join(tmpdir(), 'kit-hd-home-'));
    const file = join(home, '.config/agent-kit/config');
    mkdirSync(dirname(file), { recursive: true });
    if (given !== null) writeFileSync(file, given);
    for (let i = 0; i < 2; i++) execFileSync('bash', [join(KIT_DIR, 'install.sh'), '--quick', '--no-system'], { env: { ...process.env, HOME: home }, stdio: 'pipe' });
    const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('HOMELAB_DOCS_SESSION'));
    assert.deepEqual(lines, [expected], `from ${JSON.stringify(given)}`);
  }
});

test('review page: shows the message the merge will send, and nothing when there is none', async () => {
  const { renderReviewPage, specSections } = await import(join(KIT_DIR, 'lib/review-page.mjs'));
  const page = (section) => renderReviewPage({ name: 'new-port', spec: specSections(`# New port\n\nStatus: ready to merge\n\n## Goal\nMove.\n${section}`) });
  const html = page('\n## Homelab docs\nHomelab docs update. The app moved from port 1 to <b>2</b>.\n');
  assert.match(html, /After the merge, the homelab docs are told/);
  assert.match(html, /moved from port 1 to &lt;b&gt;2&lt;\/b&gt;/);
  for (const none of ['', '\n## Homelab docs\nnone\n', '\n## Homelab docs\nNone.\n']) assert.doesNotMatch(page(none), /homelab docs are told/);
});

test('/feature: most changes send nothing; a message is written before the merge and sent once after it', () => {
  const s = flat(read('claude/skills/feature/SKILL.md'));
  const step4 = s.slice(s.indexOf('## Step 4'), s.indexOf('## Step 5'));
  const step6 = s.slice(s.indexOf('## Step 6'), s.indexOf('## Undo'));
  for (const w of ['`kit homelab-docs`', '`## Homelab docs`', 'That is most changes', '`Homelab docs update.`', 'port', 'backup', 'never a password']) assert.ok(step4.includes(w), `step 4: ${w}`);
  for (const w of ['After the merge I tell the homelab docs', '`ListAgents`', 'select:SendMessage', 'offline', 'send it once', 'code block', "don't answer it"]) assert.ok(step6.includes(w), `step 6: ${w}`);
  assert.ok(step6.indexOf('After the merge I tell') < step6.indexOf('Run `kit merge <name>`'), 'the owner reads it before saying yes');
  assert.ok(step6.indexOf('Run `kit merge <name>`') < step6.indexOf('select:SendMessage'), 'sent only after the merge');
  assert.match(s.slice(s.indexOf('## Undo')), /Homelab docs update\. Undone/);
});

test('Codex gives the text to the owner; template, settings, help and README know the command', () => {
  assert.match(flat(read('codex/AGENTS.md')), /`kit homelab-docs`.*Homelab docs update\..*paste/);
  assert.ok(read('claude/skills/feature/spec-template.md').includes('## Homelab docs'));
  assert.ok(JSON.parse(read('claude/settings.json')).permissions.allow.includes('Bash(kit homelab-docs)'));
  const help = spawnSync('bash', [join(KIT_DIR, 'bin/kit'), 'help'], { encoding: 'utf8' }).stdout;
  assert.ok(help.includes('kit homelab-docs'));
  for (const w of ['kit homelab-docs', 'HOMELAB_DOCS_SESSION=']) assert.ok(read('README.md').includes(w), w);
});
