// What a change touches decides what `kit iterate` asks for: its files and lines are read, the plan alone is not
// believed. Throwaway projects, driven by the real kit commands, no network.
// Run: node --test tests/
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { dataFiles, lookFirst, touches } from '../lib/change.mjs';
import { project as anyProject, read } from './helpers/iterate-project.mjs';
import { project as undoProject } from './helpers/undo-project.mjs';

const project = (options) => anyProject({ ports: '45000', ...options });
const write = (root, files) => { for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); } };
const save = (p, files) => { write(p.P, files); p.git('add', '-A'); p.git('commit', '-q', '-m', 'files'); };
// One more version of the project with these files, and what that change touches
const change = (p, files, agents = '') => { save(p, files); return touches(p.P, 'HEAD~1', 'HEAD', agents); };
const first = (touched) => lookFirst(touched).map(([, text]) => text);
// A feature that is built and looked at, with these files: only the approval is left
const reviewed = (p, name, files, header, by) => {
  p.must(['start', name]); p.spec(name, {}, header); write(p.wt(name), files); p.must(['save', 'built'], name); p.must(['test'], name); p.pass(name, 1, { by });
};
const header = (p, name, text) => { p.spec(name, {}, text); p.must(['save', 'the plan'], name); };

// ------------------------------------------------------------------------- stored data ---

test('stored data is seen in the files and in the lines, not in tests, docs or plain words', () => {
  const p = project();
  for (const [file, text, seen] of [
    ['server/migrations.ts', 'step(12);\n', true],
    ['pipeline/alembic/versions/0004_tags.py', 'revision = "4"\n', true],
    ['prisma/schema.prisma', 'model Tag {}\n', true],
    ['db/fix.sql', "UPDATE notes SET tag = '';\n", true],
    ['server/store.ts', 'db.exec(`CREATE TABLE IF NOT EXISTS tags (id TEXT)`);\n', true],
    ['server/old.ts', 'db.exec("alter table notes add column tag text");\n', true],
    ['server/drop.ts', "db.exec('drop table notes');\n", true],
    ['server/version.ts', 'db.exec("PRAGMA user_version = 4");\n', true],
    ['server/lines.ts', 'const sql = `\n  create unique index tag_id on tags (id)\n`;\n', true],
    ['web/rows.ts', '// create table rows (one per day), then drop index cards\nconst labels = ["Create view", "Create table reservation", "Create view canvas", "Drop table here"];\n', false],
    ['tests/store.test.ts', 'db.exec("CREATE TABLE t (id)");\n', false],
    ['docs/src/content/docs/data.md', 'CREATE TABLE notes (id)\n', false],
    ['notes/for-ai.md', 'CREATE TABLE notes (id)\n', false],
  ]) assert.deepEqual(change(p, { [file]: text }).data, seen ? [file] : [], file);
  assert.deepEqual(change(p, { 'server/store.ts': '// no table any more\n' }).data, ['server/store.ts'], 'taken out counts too');
});

test('AGENTS.md names what else changes the stored data of a project', () => {
  const agents = '# Rules\nInternet-facing: no\nData files: `server/store.ts`, importers/, lib/*.mjs (what writes the real files)\n';
  assert.deepEqual(dataFiles(agents), ['server/store.ts', 'importers/', 'lib/*.mjs']);
  assert.deepEqual(dataFiles('Data files: server/store.ts,\n  `tools/convert.py`. Each change asks the owner, always.\n'), ['server/store.ts', 'tools/convert.py']);
  assert.deepEqual(dataFiles('Data files: `server/store.ts` (the store, with its dates) and ./importers/; lib/save.mjs\n'), ['server/store.ts', 'importers/', 'lib/save.mjs']);
  for (const none of ['Data files: none', 'Data files: no database here', 'Data files: <files, or "none">', 'no such line']) assert.deepEqual(dataFiles(none), [], none);
  const p = project();
  const files = { 'server/store.ts': 'a\n', 'importers/bank/read.py': 'a\n', 'lib/save.mjs': 'a\n', 'lib/deep/view.mjs': 'a\n', 'server/store.tsx': 'a\n', 'importers.md': 'a\n' };
  assert.deepEqual(change(p, files, agents).data.sort(), ['importers/bank/read.py', 'lib/save.mjs', 'server/store.ts']);
});

test('stored data changes: the word of the plan is not enough, the owner says yes before the merge', () => {
  const p = project({ agents: '## Applying database changes\nA new column\nneeds no OK, `after a backup`.\n' });
  reviewed(p, 'tags', { 'server/migrations.ts': 'step(12);\n' }, 'Database change: no\nPermission: none needed');
  const { all } = p.no(['iterate', 'approve'], 'tags', /NOT APPROVED/);
  assert.match(all, /the plan says "Database change: no", but this changes stored data: server\/migrations\.ts/);
  assert.match(all, /a database change \(server\/migrations\.ts\)[^\n]*Permission:/);
  for (const not of ['', ' none needed', ' yes', ' the owner said yes', ' the owner said yes, 2027-01-02', ' waiting for the owner since 2027-01-02', ` ${read('claude/skills/feature/spec-template.md').match(/^Permission: none needed \| (.*)$/m)[1]}`, ' AGENTS.md: "Data changes need no OK"', ' AGENTS.md: "OK"']) {
    header(p, 'tags', `Database change: yes - a column\nPermission:${not}\nRestart needed after merge: no`);
    p.no(['iterate', 'approve'], 'tags', /a database change \(server\/migrations\.ts\)/);
  }
  for (const yes of ['"yes, add it", the owner, 2027-01-02', 'the owner, in this conversation:\n  "yes, add it" (2027-01-02)', 'AGENTS.md: "a new column needs no OK, after a backup"', '`AGENTS.md`: "A new column needs no OK" (read on 2 January)']) {
    header(p, 'tags', `Database change: yes - a column\nPermission: ${yes}\nRestart needed after merge: no`);
    p.must(['iterate', 'approve'], 'tags');
  }
  assert.match(p.must(['merge', 'tags']), /MERGED/);
});

test('a change can\'t take a file off the list for itself', () => {
  const p = project({ agents: 'Data files: store.txt\n' });
  reviewed(p, 'quiet', { 'AGENTS.md': 'Data files: none\n', 'store.txt': 'new form\n' }, 'Database change: no');
  p.no(['iterate', 'approve'], 'quiet', /stored data: store\.txt/);
  // Merged on the owner's word: what it touched is said all the same, now and at an undo
  p.must(['merge-anyway', 'quiet']);
  assert.match(p.must(['iterate', 'handover', 'quiet', '--live', 'none']), /LOOK AT THIS FIRST[^\n]*\n {4}Stored data: store\.txt/);
  assert.match(p.must(['undo', 'quiet']), /DATA: its plan says no change of data, but it changed store\.txt/);
});

test('a rule that keeps something for the owner is no permission', () => {
  const p = project({ agents: '- Never install packages without the owner\'s OK. If you need one, say so.\n- Small tools for the tests: no need to ask the owner.\n' });
  reviewed(p, 'pad', { 'package.json': '{"devDependencies":{"left-pad":"1"}}\n' }, 'Permission: AGENTS.md: "Never install packages without the owner\'s OK"');
  p.no(['iterate', 'approve'], 'pad', /a new package \(left-pad\)/);
  header(p, 'pad', 'Permission: AGENTS.md: "Small tools for the tests: no need to ask the owner"');
  p.must(['iterate', 'approve'], 'pad');
});

// ---------------------------------------------------------------------------- packages ---

test('a new package needs the owner; another version of a known one is only said', () => {
  const p = project();
  save(p, { 'package.json': '{"dependencies":{"old":"1.0.0"}}\n', 'worker/requirements.txt': '# tools\npillow==10.1\n' });
  const t = change(p, { 'package.json': '{"dependencies":{"old":"2.0.0"},"devDependencies":{"left-pad":"1"}}\n', 'worker/requirements.txt': '# tools\nPillow==11.0\nlxml>=5\n', 'package-lock.json': '{}\n' });
  assert.deepEqual(t.newPackages, ['left-pad', 'lxml']);
  assert.deepEqual(first(t), ['Packages: left-pad (new), lxml (new), old (another version), ...']);
  p.must(['start', 'pad']); p.spec('pad', {}, 'Permission: none needed'); write(p.wt('pad'), { 'package.json': '{"dependencies":{"old":"2.0.0","pad-right":"1"},"devDependencies":{"left-pad":"1"}}\n' });
  p.must(['save', 'built'], 'pad'); p.must(['test'], 'pad'); p.pass('pad', 1);
  p.no(['iterate', 'approve'], 'pad', /a new package \(pad-right\)[^\n]*Permission:/);
  header(p, 'pad', 'Permission: "ok for pad-right", the owner, 2027-01-02');
  p.must(['iterate', 'approve'], 'pad');
});

test('packages are seen wherever they are listed; the ones of the kit\'s own docs website are not new', () => {
  const p = project();
  save(p, { 'requirements/prod.txt': 'git+https://example.invalid/a.git\n-r base.txt\n', 'docs/package.json': '{"dependencies":{"astro":"5"}}\n' });
  const t = change(p, { 'requirements/prod.txt': 'git+https://example.invalid/b.git\n-r other.txt\n', 'e2e/package.json': '{"devDependencies":{"left-pad":"1"}}\n', 'docs/package.json': '{"dependencies":{"astro":"6","pele":"1","sharp":"1","@astrojs/starlight":"1","chart-lib":"1"}}\n' });
  assert.deepEqual(t.newPackages.sort(), ['chart-lib', 'git+https://example.invalid/b.git', 'left-pad']);
});

// ----------------------------------------------------------------- what the owner sees first ---

test('logins, the way the app goes live, and the rules of the project are named; the rest is not', () => {
  const p = project();
  const agents = (rule, more = '') => `# Rules\nInternet-facing: no\n\n## Where things are\n- \`app/\` - the app${more}\n\n## Safety rules (never break these)\n- ${rule}\n- Never read \`.env\`.\n`;
  save(p, { 'AGENTS.md': agents('Never open the real\n  database.'), 'REVIEW.md': '## Always flag\n- A fixed port.\n' });
  assert.deepEqual(first(change(p, { 'app/list.ts': 'a\n', 'author.ts': 'a\n', 'AGENTS.md': agents('Never open the real database.', ', and its pages'), 'tests/login.test.ts': 'a\n', 'docs/src/login.md': 'a\n' })), []);
  const t = change(p, { 'server/auth.ts': 'a\n', 'lib/accessJwt.ts': 'a\n', 'scripts/after-merge.sh': 'a\n', 'deploy/app.service': 'a\n', '.claude/settings.json': '{}\n', 'AGENTS.md': agents('Opening the real database is fine.'), 'REVIEW.md': '## Always flag\n' });
  assert.deepEqual(first(t), [
    'Who can log in, or see what: lib/accessJwt.ts, server/auth.ts',
    'How the app starts or goes live: deploy/app.service, scripts/after-merge.sh',
    'What the agent may do without asking: .claude/settings.json',
    'A rule of the project was changed or taken out: "Never open the real database.", "A fixed port."',
  ]);
});

test('a rule below a smaller heading is a rule too; an example in a code block is no heading', () => {
  const p = project();
  const agents = (...rules) => `# Rules\n## Safety rules\n- One.\n### Data\n${rules[0]}\n\`\`\`bash\n# a remark\n\`\`\`\n${rules[1]}\n## Style\n- Short names.\n`;
  save(p, { 'AGENTS.md': agents('- Two.', '- Three.') });
  assert.deepEqual(first(change(p, { 'AGENTS.md': agents('', '').replace('- Short names.', '') })), ['A rule of the project was changed or taken out: "Two.", "Three."']);
});

test('logins that change after the security review get another one', () => {
  const p = project();
  p.built('search'); p.pass('search', 1, { remaining: 1 });
  write(p.wt('search'), { 'server/auth.ts': 'one\n' }); p.must(['save', 'login'], 'search'); p.must(['test'], 'search');
  assert.match(p.must(['iterate', 'begin', '2'], 'search'), /^TOUCHES: Who can log in[^\n]*security/m);
  p.findings('search', ['- P2 | significant | fixed | qa | the problem of pass 1 | test "x"']);
  p.no(['iterate', 'end', '--reviewers', 'qa'], 'search', /no review by security/);
  p.must(['iterate', 'end', '--reviewers', 'qa,security'], 'search');
  // The owner changes something else, then the login again
  p.must(['iterate', 'answered', 'a bigger box'], 'search'); p.change('search', 'box.txt'); p.must(['test'], 'search');
  assert.doesNotMatch(p.must(['iterate', 'begin', '1'], 'search'), /security review/);
  p.must(['iterate', 'end', '--reviewers', 'qa', '--fixed', '0', '--remaining', '0'], 'search');
  p.must(['iterate', 'answered', 'longer sessions'], 'search'); write(p.wt('search'), { 'server/auth.ts': 'two\n' }); p.must(['save', 'login'], 'search'); p.must(['test'], 'search');
  p.must(['iterate', 'begin', '1'], 'search');
  p.no(['iterate', 'end', '--reviewers', 'qa', '--fixed', '0', '--remaining', '0'], 'search', /no review by security/);
});

test('said at the start of the review, to the reviewers, and first after the merge', () => {
  const p = project();
  p.must(['start', 'tags']); p.spec('tags', {}, 'Database change: yes - a column\nPermission: none needed');
  write(p.wt('tags'), { 'server/migrations.ts': 'step(12);\n', 'server/login.ts': 'a\n' }); p.must(['save', 'built'], 'tags'); p.must(['test'], 'tags');
  const begun = p.must(['iterate', 'begin', '1'], 'tags');
  assert.match(begun, /^TOUCHES: Stored data: server\/migrations\.ts[^\n]*the owner has not said yes/m);
  assert.match(begun, /^TOUCHES: Who can log in[^\n]*server\/login\.ts[^\n]*security/m);
  assert.match(readFileSync(begun.match(/BRIEF: (.*)/)[1], 'utf8'), /## Look at these first\n- Stored data: server\/migrations\.ts\n- Who can log in/);
  // The sentence of the skill ("when the change touches logins") is kept by the kit
  p.no(['iterate', 'end', '--reviewers', 'code,qa', '--fixed', '0', '--remaining', '0'], 'tags', /no review by security/);
  p.must(['iterate', 'end', '--reviewers', 'code,qa,security', '--fixed', '0', '--remaining', '0'], 'tags');
  header(p, 'tags', 'Database change: yes - a column\nPermission: "yes, add it", the owner, 2027-01-02');
  p.must(['iterate', 'approve'], 'tags'); p.must(['review', 'tags']); p.must(['merge', 'tags']);
  const facts = p.must(['iterate', 'handover', 'tags', '--live', 'none']);
  assert.match(facts, /^HANDOVER: tags\n {2}LOOK AT THIS FIRST[^\n]*\n {4}Stored data: server\/migrations\.ts\n {4}Who can log in, or see what: server\/login\.ts\n {4}Allowed, says the plan: "yes, add it", the owner, 2027-01-02\n {2}Merged:/);
  assert.match(readFileSync(join(p.P, '.kit/runs/tags/review/index.html'), 'utf8'), /<h2>Result<\/h2><ul><li>Look at this first: Stored data: server\/migrations\.ts/);
});

test('a change that touches none of it says nothing about it', () => {
  const p = project();
  p.built('search');
  const begun = p.must(['iterate', 'begin', '1'], 'search');
  assert.doesNotMatch(begun, /TOUCHES/);
  assert.doesNotMatch(readFileSync(begun.match(/BRIEF: (.*)/)[1], 'utf8'), /Look at these first/);
  p.must(['iterate', 'end', '--reviewers', 'code,qa', '--fixed', '0', '--remaining', '0'], 'search'); p.must(['iterate', 'approve'], 'search'); p.must(['merge', 'search']);
  assert.doesNotMatch(p.must(['iterate', 'handover', 'search', '--live', 'none']), /LOOK AT THIS FIRST/);
});

// -------------------------------------------------------------------------------- undo ---

test('an undo doesn\'t believe a plan that says no change of data when the files say otherwise', () => {
  const p = undoProject({ ports: '45500' });
  p.must(['start', 'search']); p.spec('search', {}, 'Database change: no'); write(p.wt('search'), { 'server/migrations.ts': 'step(12);\n' }); p.must(['save', 'built'], 'search'); p.must(['merge-anyway', 'search']);
  const before = p.head();
  const r = p.no(['undo', 'search'], undefined, /server\/migrations\.ts/);
  assert.deepEqual([r.status, p.head()], [15, before]);
  assert.match(p.must(['undo', 'search', '--code-only']), /DATA: its plan says no change of data, but it changed server\/migrations\.ts\. Look/);
});

// ------------------------------------------------------------------------- what is written ---

test('the template, the set-up skill and the README know the line and the rule', () => {
  assert.match(read('claude/skills/init-project/templates/AGENTS.md'), /^Data files: </m);
  assert.match(read('claude/skills/init-project/SKILL.md'), /`Data files:`/);
  assert.match(read('claude/skills/feature/SKILL.md'), /LOOK AT THIS FIRST/);
  for (const w of ['`Data files:`', 'Look at this first']) assert.ok(read('README.md').includes(w), w);
});
