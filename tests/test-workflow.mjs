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
