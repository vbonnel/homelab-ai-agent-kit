// A throwaway project for the tests of `kit iterate`, driven by the real kit commands, no network.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const KIT = join(KIT_DIR, 'bin/kit');
export const read = (...p) => readFileSync(join(KIT_DIR, ...p), 'utf8');

const SPEC = {
  Request: 'A search box that filters the list. Say so when nothing matches.',
  Goal: 'The list can be searched.',
  'Acceptance checks': '- [x] Typing filters the list. proof: test "filters"\n- [x] Nothing found shows a message.\n  proof: test "empty"',
  Review: 'Pass conclusions go here.',
  Undo: 'git revert, no data to recover.',
  Handover: '**Decisions I need to make**: None.',
};

// `ports`: one block per test file, they run at the same time. Tests pass unless a file `broken` is in the checkout
// `session`: the id of the Claude session that runs the commands; its files are in root/claude, never the real ones
export function project({ ports, agentkit, agents, session, testSh = 'test ! -e broken' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'kit-iter-'));
  const P = join(root, 'proj');
  mkdirSync(join(P, 'scripts'), { recursive: true });
  const env = {
    ...process.env, KIT_CONF: join(root, 'no-config'), KIT_STATE_DIR: join(root, 'state'), KIT_PORT_FIRST: ports, KIT_PORT_LAST: String(Number(ports) + 400), REAL: P, RUNS: join(root, 'runs'),
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  };
  delete env.KIT_PORT_BASE; delete env.CLAUDE_CODE_SESSION_ID; delete env.CODEX_THREAD_ID;
  Object.assign(env, { CLAUDE_CONFIG_DIR: join(root, 'claude'), CODEX_HOME: join(root, 'codex') }, session && { CLAUDE_CODE_SESSION_ID: session });
  writeFileSync(join(P, 'scripts/test.sh'), `#!/usr/bin/env bash\n${testSh}\n`);
  writeFileSync(join(P, '.gitignore'), '.env\n');
  writeFileSync(join(P, 'app.txt'), 'hello\n');
  if (agentkit) writeFileSync(join(P, '.agentkit'), agentkit);
  if (agents) writeFileSync(join(P, 'AGENTS.md'), agents);
  const git = (...args) => execFileSync('git', ['-C', P, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'first');
  const wt = (name) => join(P, '.claude/worktrees', name);
  const kit = (args, name) => { const r = spawnSync('bash', [KIT, ...args], { cwd: name ? wt(name) : P, env, encoding: 'utf8' }); return { status: r.status, all: r.stdout + r.stderr }; };
  const must = (args, name) => { const r = kit(args, name); assert.equal(r.status, 0, `kit ${args.join(' ')}\n${r.all}`); return r.all; };
  const no = (args, name, why) => { const r = kit(args, name); assert.notEqual(r.status, 0, `kit ${args.join(' ')} should be refused\n${r.all}`); assert.match(r.all, why); return r; };
  const spec = (name, parts = {}, header = '') => {
    mkdirSync(join(wt(name), 'specs'), { recursive: true });
    writeFileSync(join(wt(name), `specs/${name}.md`), `# Title of ${name}\n\nStatus: building\n${header}\n${Object.entries({ ...SPEC, ...parts }).map(([h, text]) => `## ${h}\n${text}\n`).join('\n')}`);
  };
  const change = (name, file = `${name}.txt`, text = `${name}\n`) => { writeFileSync(join(wt(name), file), text); must(['save', `change ${file}`], name); };
  // A finished feature whose tests pass: ready for pass 1
  const built = (name, { start = [name], ...parts } = {}, header) => { must(['start', ...start]); spec(name, parts, header); change(name); must(['test'], name); };
  // What a pass found, as the plan has it: one line each
  const findings = (name, lines) => {
    const file = join(wt(name), `specs/${name}.md`);
    writeFileSync(file, readFileSync(file, 'utf8').replace('## Review\n', () => `## Review\n${lines.join('\n')}\n`));
    must(['save', 'findings'], name);
  };
  const pass = (name, n, { fixed = 0, remaining = 0, by = 'code,qa' } = {}) => {
    const number = must(['iterate', 'begin', String(n)], name).match(/- P(\d+) \|/)[1];
    const line = (outcome) => (_, i) => `- P${number} | significant | ${outcome} | ${by} | ${outcome} problem ${i + 1} of pass ${number} | test "${outcome}-${i + 1}"`;
    findings(name, [...Array.from({ length: fixed }, line('fixed')), ...Array.from({ length: remaining }, line('left'))]);
    return must(['iterate', 'end', '--reviewers', by, '--fixed', String(fixed), '--remaining', String(remaining), `note of pass ${n}`], name);
  };
  const approved = (name, parts, header) => { built(name, parts, header); pass(name, 1); must(['iterate', 'approve'], name); };
  const merged = (name) => { approved(name); return must(['merge', name]); };
  const record = (name) => JSON.parse(readFileSync(join(P, '.kit/iterate', `${name}.json`), 'utf8'));
  const features = () => JSON.parse(must(['features', '--json'])).features;
  const feature = (name) => features().find((f) => f.name === name);
  const merges = () => git('log', '--format=%s', '--grep=^Feature: ').split('\n').filter(Boolean);
  const onMain = (file, text) => { writeFileSync(join(P, file), text); git('add', file); git('commit', '-q', '-m', `main: ${file}`); };
  const afterMerge = (body) => { mkdirSync(join(P, 'scripts'), { recursive: true }); writeFileSync(join(P, 'scripts/after-merge.sh'), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(P, 'scripts/after-merge.sh'), 0o755); git('add', '-A'); git('commit', '-q', '-m', 'after-merge'); };
  return { root, P, env, git, wt, kit, must, no, spec, change, built, findings, pass, approved, merged, record, feature, merges, onMain, afterMerge };
}
