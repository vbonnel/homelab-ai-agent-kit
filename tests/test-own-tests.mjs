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

test('the throwaway projects of the tests are gone after the run, and a failing test still fails it', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kit-own-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['scripts', 'tests', 'tmp']) mkdirSync(join(root, dir));
  copyFileSync(SCRIPT, join(root, 'scripts/test.sh'));
  const { NODE_TEST_CONTEXT, ...env } = process.env; // this is a run of its own
  for (const [ends, status] of [['', 0], ["throw new Error('broken');", 1]]) {
    writeFileSync(join(root, 'tests/test-small.mjs'), SMALL(ends));
    const run = spawnSync('bash', ['scripts/test.sh'], { cwd: root, env: { ...env, TMPDIR: join(root, 'tmp') }, encoding: 'utf8' });
    assert.match(run.stdout, /made \S+kit-small-/, run.stderr); assert.equal(run.status, status, run.stdout);
    assert.deepEqual(readdirSync(join(root, 'tmp')), [], 'in some containers /tmp is memory');
  }
});
