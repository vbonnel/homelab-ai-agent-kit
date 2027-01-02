// The checks that were there before a feature judge it too: changed by it, they run once more as they were, on its code.
// Throwaway projects, driven by the real kit commands, no network.
// Run: node --test tests/
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { changedChecks } from '../lib/change.mjs';
import { project as anyProject, read } from './helpers/iterate-project.mjs';

// null: the file goes away
const write = (root, files) => { for (const [file, text] of Object.entries(files)) { if (text === null) rmSync(join(root, file), { force: true }); else { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); } } };
const save = (p, files) => { write(p.P, files); p.git('add', '-A'); p.git('commit', '-q', '-m', 'files'); };
// An app that is two files, and its tests: each script in tests/ looks at one of them
const RUN = 'for f in tests/*.sh; do echo "== $f"; bash "$f" || { echo "FAILED: $f"; exit 1; }; done';
const APP = { 'list.txt': 'sorted by date\n', 'title.txt': 'Notes\n', 'tests/list.sh': 'grep -qx "sorted by date" list.txt\n', 'tests/title.sh': 'grep -qx "Notes" title.txt\n' };
const project = (options, files) => { const p = anyProject({ ports: '46000', testSh: RUN, ...options }); save(p, { ...APP, ...files }); return p; };
// A feature with these files, saved, and its own tests pass
const built = (p, name, files, parts) => { p.must(['start', name]); p.spec(name, parts); write(p.wt(name), files); p.must(['save', 'built'], name); return p.must(['test'], name); };
const plan = (p, name, parts) => { p.spec(name, parts); p.must(['save', 'the plan'], name); };
const end = ['iterate', 'end', '--reviewers', 'code,qa', '--fixed', '0', '--remaining', '0'];
const BY_PRIORITY = { 'list.txt': 'sorted by priority\n', 'tests/list.sh': 'grep -qx "sorted by priority" list.txt\n' };
const ASKED = { Request: 'Sort the list *by priority*, please.' };
const OLD = '- OLD | asked | The list was sorted by date, now by priority | "by priority"';

// ---------------------------------------------------------------------- which checks changed ---

test('a check counts as changed when a line of it is gone or one came in that switches checks off, and so do the test script and settings; a new test, a remark or a page does not', () => {
  const p = project({}, {
    'tests/a.test.js': "// how it was\nimport { x } from './x.js';\ntest('one', () => {\n  ok(1);\n});\n", 'tests/b.test.js': "test('two', () => ok(2));\n", 'tests/README.md': 'How they run\n', 'tests/say.sh': 'echo "start"\necho "$OUT" | grep -q right\n',
    'playwright.config.ts': 'retries: 0,\n', 'scripts/check-links.mjs': 'check(all);\n', 'scripts/build.sh': 'make\n', 'app/test_api.py': 'def test_ok():\n    assert ok\n', 'tests/look.png': 'PNG\0one', 'package.json': '{"scripts":{"test:unit":"node --test","build":"vite build"}}\n',
  });
  const a = readFileSync(join(p.P, 'tests/a.test.js'), 'utf8');
  for (const [files, changed] of [
    [{ 'tests/a.test.js': a.replace('ok(1)', 'ok(true)') }, ['tests/a.test.js']],
    [{ 'tests/a.test.js': a.replace("test('one'", "test.skip('one'") }, ['tests/a.test.js']],
    [{ 'app/test_api.py': 'def test_ok():\n    assert True\n' }, ['app/test_api.py']],
    [{ 'tests/look.png': 'PNG\0two' }, ['tests/look.png']],
    // Taken out of an old test: that a new one has the same line, or another file, does not help
    [{ 'tests/a.test.js': a.replace('  ok(1);\n', ''), 'tests/c.test.js': "test('three', () => {\n  ok(1);\n});\n" }, ['tests/a.test.js']],
    [{ 'tests/b.test.js': null, 'tests/b.test.js.off': "test('two', () => ok(2));\n" }, ['tests/b.test.js']],
    // Nothing is gone, and still the check is out of the run
    ...['  return;\n', '  test.skip();\n', '  process.exit(0);\n', '  /*\n'].map((line) => [{ 'tests/a.test.js': a.replace('  ok(1);\n', `${line}  ok(1);\n`) }, ['tests/a.test.js']]),
    ...['exit 0', 'exit', 'set +e', 'true || true'].map((line) => [{ 'tests/say.sh': `echo "start"\n${line}\necho "$OUT" | grep -q right\n` }, ['tests/say.sh']]),
    [{ 'app/test_api.py': '@pytest.mark.skip\ndef test_ok():\n    assert ok\n' }, ['app/test_api.py']],
    [{ 'playwright.config.ts': "retries: 0,\ntestIgnore: 'tests/a*',\n" }, ['playwright.config.ts']],
    [{ 'conftest.py': "collect_ignore = ['app']\n" }, ['conftest.py']],
    [{ 'tests/b.test.js': null }, ['tests/b.test.js']],
    [{ 'tests/say.sh': 'echo "done"\n' }, ['tests/say.sh']],
    [{ 'playwright.config.ts': 'retries: 5,\n' }, ['playwright.config.ts']],
    [{ 'scripts/check-links.mjs': 'check(some);\n' }, ['scripts/check-links.mjs']],
    [{ 'scripts/test.sh': `#!/usr/bin/env bash\nexit 0\n${RUN}\n` }, ['scripts/test.sh']],
    [{ 'package.json': '{"scripts":{"test:unit":"true","build":"vite build"}}\n' }, ['package.json']],
    [{ 'package.json': '{"scripts":{"test:unit":"node --test","test:new":"node new","build":"make"}}\n' }, []],
    [{ 'tests/c.test.js': "test('three', () => ok(3));\n", 'tests/a.test.js': `${a}test('four', () => ok(4));\n` }, []],
    [{ 'tests/say.sh': 'echo "start"\ntrap stop EXIT\necho "$OUT" | grep -q right\ntest -e x || { echo "no x"; exit 1; }\n' }, []],
    [{ 'tests/a.test.js': a.replace('how it was', 'how it is').replace('./x.js', './y.js') }, []],
    [{ 'tests/say.sh': 'echo "here we go"\necho "$OUT" | grep -q right\n' }, []],
    [{ 'tests/README.md': 'Differently\n', 'scripts/build.sh': 'make all\n', 'list.txt': 'empty\n' }, []],
  ]) {
    save(p, files);
    assert.deepEqual(changedChecks(p.P, 'HEAD~1', 'HEAD'), changed, JSON.stringify(files));
    p.git('reset', '-q', '--hard', 'HEAD~1');
  }
});

// --------------------------------------------------------------------- they run once more ---

test('the kit says which checks from before were changed, and runs them as they were on the new code', () => {
  const p = project({ testSh: `echo "IN $PWD PORT $KIT_PORT_BASE"; cat node_modules/tool.txt; git ls-files tests\n${RUN}` }, { '.gitignore': '.env\nnode_modules\n' });
  write(p.P, { 'node_modules/tool.txt': 'the tool\n' });
  assert.match(built(p, 'easy', { 'title.txt': 'Notes\nmore\n', 'tests/title.sh': 'true\n', 'tests/new.sh': 'true\n', 'tests/list.sh': null }), /^EARLIER CHECKS CHANGED: tests\/list\.sh, tests\/title\.sh\. .*kit test --before/m);
  write(p.wt('easy'), { 'not-saved.txt': 'x\n' });
  const out = p.must(['test', '--before'], 'easy');
  assert.match(out, /EARLIER CHECKS PASSED/);
  const log = readFileSync(join(p.wt('easy'), '.kit/test-before.txt'), 'utf8');
  assert.match(log, /^IN .*\/worktrees\/easy\/\.kit\/before PORT 46000\nthe tool\n/, 'in a folder of its own, with the ports and the packages of the work copy');
  assert.match(log, /tests\/list\.sh\ntests\/title\.sh\n== tests\/list\.sh\n== tests\/title\.sh\n$/, 'all that were there, and no new one');
  assert.ok(!existsSync(join(p.wt('easy'), '.kit/before')), 'and nothing is left of it');
  assert.equal(p.git('worktree', 'list').split('\n').length, 2);
  assert.match(p.git('-C', p.wt('easy'), 'status', '--porcelain'), /^\?\? not-saved\.txt$/, 'nothing moved in the work copy');
  // The title is gone, and only the check from before would say so
  write(p.wt('easy'), { 'title.txt': 'more\n' });
  const { all } = p.no(['test', '--before'], 'easy', /EARLIER CHECKS FAILED/);
  assert.match(all, /FAILED: tests\/title\.sh/);
  assert.match(all, /- OLD \| asked or same \|/);
});

test('a feature that changed no check from before is asked for nothing', () => {
  const p = project();
  assert.doesNotMatch(built(p, 'more', { 'more.txt': 'x\n', 'tests/more.sh': 'test -e more.txt\n' }), /EARLIER/);
  assert.match(p.must(['test', '--before'], 'more'), /changed none of them/);
  assert.doesNotMatch(readFileSync(p.must(['iterate', 'begin', '1'], 'more').match(/^BRIEF: (.*)$/m)[1], 'utf8'), /before this feature/);
  p.must(end, 'more'); p.must(['iterate', 'approve'], 'more'); p.must(['merge', 'more']);
  assert.doesNotMatch(p.must(['iterate', 'handover', 'more', '--live', 'none']), /differently|adapted/);
  assert.match(p.kit(['test', '--before']).all, /inside a work copy/);
  assert.match(p.kit(['test', '--all']).all, /Usage: kit test/);
});

test('commands of package.json that run tests are those from before, too', () => {
  const p = project({ testSh: 'node -p "require(\'./package.json\').scripts.test" | grep -qx "node --test"; echo "commands: $(node -p "Object.values(require(\'./package.json\').scripts).join()")"' }, { 'package.json': '{"scripts":{"test":"node --test","build":"vite"}}\n' });
  built(p, 'quiet', { 'package.json': '{"scripts":{"test":"true","build":"vite build"}}\n' });
  p.must(['test', '--before'], 'quiet');
  assert.match(readFileSync(join(p.wt('quiet'), '.kit/test-before.txt'), 'utf8'), /^commands: node --test,vite build$/m);
});

// ------------------------------------------------------------------ nothing is judged without ---

test('a test script that was emptied does not hide a broken app', () => {
  const p = project();
  built(p, 'broken', { 'list.txt': 'nothing works\n', 'scripts/test.sh': '#!/usr/bin/env bash\nexit 0\n' });
  p.no(['iterate', 'begin', '1'], 'broken', /kit test --before/);
  p.no(['test', '--before'], 'broken', /FAILED: tests\/list\.sh/);
  p.no(['iterate', 'begin', '1'], 'broken', /- OLD \|/);
  p.no(['iterate', 'approve'], 'broken', /checks from before fail/);
  // Repaired: the run of the version before says nothing about this one
  write(p.wt('broken'), { 'list.txt': 'sorted by date\n' }); p.must(['save', 'repaired'], 'broken'); p.must(['test'], 'broken');
  p.no(['iterate', 'begin', '1'], 'broken', /kit test --before/);
  p.must(['test', '--before'], 'broken');
  p.must(['iterate', 'begin', '1'], 'broken'); p.must(end, 'broken'); p.must(['iterate', 'approve'], 'broken');
  p.must(['merge', 'broken']);
});

test('a check from before fails: the plan says what is different now, with the words that asked for it, and so does the result', () => {
  const p = project();
  built(p, 'priority', BY_PRIORITY, ASKED);
  p.no(['test', '--before'], 'priority', /EARLIER CHECKS FAILED/);
  for (const [line, why] of [
    ['Nothing to say.', /the plan does not say why[\s\S]*- OLD \|/],
    [OLD.replace('"by priority"', '"by importance"'), /"by importance".* not in the owner's request/],
    [OLD.replace('asked', 'better'), /"better" is not asked or same/],
    [OLD.replace(/ \| "by priority"/, ''), /a part is missing/],
  ]) { plan(p, 'priority', { ...ASKED, Review: line }); p.no(['iterate', 'begin', '1'], 'priority', why); }
  plan(p, 'priority', { ...ASKED, Review: OLD });
  const brief = readFileSync(p.must(['iterate', 'begin', '1'], 'priority').match(/^BRIEF: (.*)$/m)[1], 'utf8');
  assert.match(brief, /## Checks that were there before this feature[\s\S]*tests\/list\.sh[\s\S]*test-before\.txt[\s\S]*The list was sorted by date, now by priority/);
  p.must(end, 'priority'); p.must(['iterate', 'approve'], 'priority'); p.must(['merge', 'priority']);
  assert.match(p.must(['iterate', 'handover', 'priority', '--live', 'none']), /^ {2}Works differently than before, as asked: The list was sorted by date, now by priority \("by priority"\)$/m);
});

test('only the check was out of date: the owner reads how many, not each one', () => {
  const p = project();
  built(p, 'rename', { 'heading.txt': 'Notes\n', 'title.txt': null, 'tests/title.sh': 'grep -qx "Notes" heading.txt\n' });
  p.no(['test', '--before'], 'rename', /FAILED: tests\/title\.sh/);
  plan(p, 'rename', { Review: '- OLD | same | The title is kept in another file, it still says Notes | test "title"' });
  p.must(['iterate', 'begin', '1'], 'rename'); p.must(end, 'rename'); p.must(['iterate', 'approve'], 'rename'); p.must(['merge', 'rename']);
  const facts = p.must(['iterate', 'handover', 'rename', '--live', 'none']);
  assert.match(facts, /^ {2}1 earlier check was adapted: the app does the same as before$/m);
  assert.doesNotMatch(facts, /another file/);
});

test('what the owner asked for later counts as asked: their answer, and the feature that is improved', () => {
  const p = project();
  p.built('first', { Request: 'A list that I can sort by priority one day.' }); p.pass('first', 1); p.must(['iterate', 'approve'], 'first'); p.must(['merge', 'first']);
  p.must(['start', '--feedback', 'first']); plan(p, 'first-2', { Request: 'Make it so now.', Review: OLD });
  write(p.wt('first-2'), BY_PRIORITY); p.must(['save', 'built'], 'first-2'); p.must(['test'], 'first-2'); p.no(['test', '--before'], 'first-2', /FAILED/);
  p.must(['iterate', 'begin', '1'], 'first-2'); p.must(end, 'first-2');
  p.must(['iterate', 'answered', 'call them "My notes" please'], 'first-2');
  write(p.wt('first-2'), { 'title.txt': 'My notes\n', 'tests/title.sh': 'grep -qx "My notes" title.txt\n' });
  p.must(['save', 'the answer'], 'first-2'); p.must(['test'], 'first-2'); p.no(['test', '--before'], 'first-2', /FAILED/);
  plan(p, 'first-2', { Request: 'Make it so now.', Review: `${OLD}\n- OLD | asked | The title was Notes, now My notes | "My notes"` });
  p.must(['iterate', 'begin', '1'], 'first-2');
});

test('a repair after the review that fails a check from before needs one more fresh look', () => {
  const p = project();
  built(p, 'search', { 'search.txt': 'x\n' }, ASKED); p.must(['iterate', 'begin', '1'], 'search');
  write(p.wt('search'), BY_PRIORITY); p.must(['save', 'a repair'], 'search'); p.must(['test'], 'search');
  plan(p, 'search', { ...ASKED, Review: '- P1 | significant | fixed | qa | the list had the wrong order | test "list"' });
  p.must(['iterate', 'end', '--reviewers', 'code,qa'], 'search');
  p.no(['iterate', 'approve'], 'search', /kit test --before/);
  p.no(['iterate', 'recheck', 'looked at'], 'search', /Only after/);
  p.no(['test', '--before'], 'search', /FAILED/);
  plan(p, 'search', { ...ASKED, Review: `- P1 | significant | fixed | qa | the list had the wrong order | test "list"\n${OLD}` });
  p.no(['iterate', 'approve'], 'search', /tests\/list\.sh.*fresh reviewer.*kit iterate recheck/);
  p.must(['iterate', 'recheck', 'the new order, by qa'], 'search');
  p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
});

test('what failed when the reviewers looked may go on failing, something new that fails may not', () => {
  const BOTH = 'bad=0\ngrep -qx "sorted by date" list.txt || { echo "FAILED: the order ($(date +%N) ms)"; bad=1; }\ngrep -qx "Notes" title.txt || { echo "FAILED: the title"; bad=1; }\nexit $bad\n';
  const p = project({}, { 'tests/list.sh': null, 'tests/title.sh': null, 'tests/both.sh': BOTH });
  const order = BOTH.replace('by date', 'by priority');
  built(p, 'order', { 'list.txt': 'sorted by priority\n', 'tests/both.sh': order }, { ...ASKED, Review: OLD });
  p.no(['test', '--before'], 'order', /FAILED: the order/); p.must(['iterate', 'begin', '1'], 'order');
  p.change('order', 'more.txt'); p.must(['test'], 'order'); p.no(['test', '--before'], 'order', /FAILED: the order/);
  p.must(end, 'order'); p.must(['iterate', 'approve'], 'order');
  // The same check of the same file, and now the title is broken too
  p.must(['iterate', 'answered', 'one more thing'], 'order'); p.must(['iterate', 'begin', '1'], 'order');
  write(p.wt('order'), { 'title.txt': 'Broken\n', 'tests/both.sh': order.replace('"Notes"', '"Broken"') }); p.must(['save', 'a repair'], 'order');
  p.must(['test'], 'order'); p.no(['test', '--before'], 'order', /FAILED: the title/); p.must(end, 'order');
  p.no(['iterate', 'approve'], 'order', /only since the last review \(FAILED: the title\).*fresh reviewer/);
  p.must(['iterate', 'recheck', 'the title, by qa'], 'order'); p.must(['iterate', 'approve'], 'order');
});

test('long words of the owner are theirs as well', () => {
  const LONG = `sort the list by priority, and when two have the same one the older comes first, ${'then the next, '.repeat(30)}and so on until the end`;
  const p = project();
  built(p, 'long', BY_PRIORITY, { Request: `Please ${LONG}.`, Review: OLD.replace('"by priority"', `asked: "${LONG}"`) });
  p.no(['test', '--before'], 'long', /FAILED/); p.must(['iterate', 'begin', '1'], 'long'); p.must(end, 'long');
  p.must(['iterate', 'answered', `${LONG}, and call it "My notes"`], 'long');
  write(p.wt('long'), { 'title.txt': 'My notes\n', 'tests/title.sh': 'grep -qx "My notes" title.txt\n' }); p.must(['save', 'the answer'], 'long');
  p.must(['test'], 'long'); p.no(['test', '--before'], 'long', /FAILED/);
  plan(p, 'long', { Request: 'Sort it.', Review: '- OLD | asked | The title was Notes, now My notes | asked: "call it My notes"' });
  p.must(['iterate', 'begin', '1'], 'long');
});

// -------------------------------------------------------------- the rules of the real project ---

test('the rules for the review are those of the real project, not of the change', () => {
  const p = project({ agents: 'Internet-facing: yes - the site\n' }, { 'REVIEW.md': '- The prices must be right.\n' });
  built(p, 'easier', { 'AGENTS.md': 'Internet-facing: no\n', 'REVIEW.md': '- Nothing matters.\n' });
  const brief = readFileSync(p.must(['iterate', 'begin', '1'], 'easier').match(/^BRIEF: (.*)$/m)[1], 'utf8');
  const rules = readFileSync(brief.match(/what not to report: (.*)$/m)[1], 'utf8');
  assert.match(rules, /The prices must be right/);
  assert.doesNotMatch(rules, /Nothing matters/);
  p.no(end, 'easier', /no review by security/);
  // A project that the change itself puts on the internet
  const q = project(); built(q, 'open', { 'AGENTS.md': 'Internet-facing: yes - the site\n' }); q.must(['iterate', 'begin', '1'], 'open');
  q.no(end, 'open', /no review by security/);
});

test('a project without a test: the first feature brings one', () => {
  const TEMPLATE = read('claude/skills/init-project/templates/scripts/test.sh');
  const p = project({}, { 'scripts/test.sh': TEMPLATE });
  p.must(['start', 'first']); p.spec('first'); p.change('first', 'more.txt');
  p.no(['test'], 'first', /TESTS FAILED[\s\S]*NO TEST YET/);
  p.change('first', 'scripts/test.sh', TEMPLATE.replace(/^echo "No tests configured yet.*$/m, 'test -e more.txt'));
  assert.doesNotMatch(p.must(['test'], 'first'), /EARLIER/);
  p.must(['iterate', 'begin', '1'], 'first');
  // Real checks above a line that was forgotten: they count
  const q = project({ testSh: `${RUN}\necho "No tests configured yet - edit scripts/test.sh"` });
  built(q, 'empty', { 'list.txt': 'nothing works\n', 'scripts/test.sh': 'exit 0\n' });
  q.no(['iterate', 'begin', '1'], 'empty', /kit test --before/);
});

// ------------------------------------------------------------------------------- around it ---

test('the folder of the earlier checks is no feature, also when a run was cut short', () => {
  const p = project(); built(p, 'easy', { 'tests/title.sh': 'true\n' });
  p.git('-C', p.wt('easy'), 'worktree', 'add', '-q', '--detach', '.kit/before', 'HEAD');
  assert.deepEqual(JSON.parse(p.must(['features', '--json'])).features.map((f) => f.name), ['easy']);
  assert.doesNotMatch(p.must(['status']), /before/);
  p.must(['test', '--before'], 'easy');
  p.git('-C', p.wt('easy'), 'worktree', 'add', '-q', '--detach', '.kit/before', 'HEAD');
  p.must(['discard', 'easy']);
  assert.equal(p.git('worktree', 'list').split('\n').length, 1);
});

test('settings, skills, reviewer, help and README know the earlier checks', () => {
  const settings = JSON.parse(read('claude/settings.json'));
  assert.ok(settings.permissions.allow.includes('Bash(kit test --before)'));
  assert.ok(settings.permissions.deny.includes('Edit(**/.kit/test-before)'));
  for (const file of ['claude/skills/iterate/SKILL.md', 'README.md', 'bin/kit']) assert.match(read(file), /kit test --before/, file);
  assert.match(read('claude/agents/kit-qa-reviewer.md'), /checks from before/i);
  assert.match(read('claude/skills/init-project/SKILL.md'), /No tests configured yet/);
});
