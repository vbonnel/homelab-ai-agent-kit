// scripts/test.sh, the test run of the kit itself: it says when a test fails, and leaves nothing behind.
// A throwaway folder with a copy of it and one small test. Run: node --test tests/
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const SCRIPT = resolve(import.meta.dirname, '../scripts/test.sh');
const SMALL = (ends) => `import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
test('small', () => { console.log('made ' + mkdtempSync(tmpdir() + '/kit-small-')); ${ends} });
`;

// Runs the script on one small test: its exit status, and what is left in the temporary folder
function runs(t) {
  const root = mkdtempSync(join(tmpdir(), 'kit-own-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['scripts', 'tests', 'tmp', 'bin']) mkdirSync(join(root, dir));
  copyFileSync(SCRIPT, join(root, 'scripts/test.sh'));
  const { NODE_TEST_CONTEXT, ...env } = process.env; // this is a run of its own
  const run = (ends) => {
    writeFileSync(join(root, 'tests/test-small.mjs'), SMALL(ends));
    const { status, stdout, stderr } = spawnSync('bash', ['scripts/test.sh'],
      { cwd: root, env: { ...env, TMPDIR: join(root, 'tmp'), PATH: `${join(root, 'bin')}:${env.PATH}` }, encoding: 'utf8' });
    assert.match(stdout, /made \S+kit-small-/, stderr);
    return { status, left: readdirSync(join(root, 'tmp')).length };
  };
  return { root, run };
}

test('the throwaway projects of the tests are gone after the run, and a failing test still fails it', (t) => {
  const { run } = runs(t);
  assert.deepEqual(run(''), { status: 0, left: 0 }, 'in some containers /tmp is memory');
  assert.deepEqual(run("throw new Error('broken');"), { status: 1, left: 0 });
});

test("a good run stays good when its folder can't be removed", (t) => {
  const { root, run } = runs(t);
  writeFileSync(join(root, 'bin/rm'), '#!/bin/sh\necho "rm: Directory not empty" >&2\nexit 1\n', { mode: 0o755 });
  assert.deepEqual(run(''), { status: 0, left: 1 });
});
