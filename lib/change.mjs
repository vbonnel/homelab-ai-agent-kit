// What a change touches, read from its files and lines. The agent that made the change also writes the plan, so the
// plan's word ("Database change: no") is not enough: `kit iterate` and `kit undo` ask here.
//   Stored data and new packages: the owner says yes before the merge.
//   Logins, the way the app goes live, the rules of the project: merged like the rest, and said first afterwards.
// Node built-ins only.
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';

const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

/** A file as it is in one version, '' when it is not there. */
export const fileAt = (dir, version, file) => { try { return git(dir, 'show', `${version}:${file}`); } catch { return ''; } };

// A Markdown file outside the docs can be what an agent or an app works with: that is code to review.
export const kindOf = (file) => (/(^|\/)(tests?|e2e|__tests__)\/|[._-](test|spec)\.\w+$/i.test(file) ? 'tests' : /^(docs\/.*|specs\/.*|[^/]+)\.mdx?$/i.test(file) ? 'docs' : 'code');

/** The files of a change, each with the lines that were added and removed: { path, status: A (new) | M | D (gone), added, removed }. */
export function readChange(dir, from, to) {
  const names = git(dir, 'diff', '--name-status', '--no-renames', '-z', from, to).split('\0');
  const files = new Map();
  for (let i = 0; i + 1 < names.length; i += 2) files.set(names[i + 1], { path: names[i + 1], status: names[i][0], added: [], removed: [] });
  let file = null;
  let inside = false; // after "@@": the lines themselves
  const diff = git(dir, 'diff', '--unified=0', '--no-renames', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', from, to, '--', '.', ':(exclude)*.lock', ':(exclude)*package-lock.json', ':(exclude)*.min.*', ':(exclude)*.map');
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) { file = null; inside = false; } else if (line.startsWith('@@')) inside = true;
    else if (!inside) file = files.get(line.match(/^(?:---|\+\+\+) [ab]\/(.*?)\t?$/)?.[1]) ?? file;
    else if (file && line[0] === '-') file.removed.push(line.slice(1));
    else if (file && line[0] === '+') file.added.push(line.slice(1));
  }
  return [...files.values()];
}

// ------------------------------------------------------------------------- stored data ---
const DATA_FILE = /(^|\/)(migrations?|alembic\/versions)(\/|\.\w+$)|\.(sql|prisma)$/i;
// SQL in capitals anywhere; in small letters only as a statement of its own. A button "Create view" is neither
const SQL = [
  /\b(CREATE|ALTER|DROP|TRUNCATE)\s+((UNIQUE|VIRTUAL|TEMP|TEMPORARY|MATERIALIZED)\s+)*(TABLE|INDEX|VIEW|TRIGGER)\b|\b(ADD|DROP|RENAME|ALTER)\s+COLUMN\b|\buser_version\s*=/,
  /(^|["'`;])\s*(create\s+(unique\s+|virtual\s+|temp(orary)?\s+)*(table|index|view|trigger)\s+(if\s+not\s+exists\b|\S+(\s*\(|\s+(as|on|using)\b))|alter\s+table\s+\S+\s+(add|drop|rename|alter|modify)\b|(drop|truncate)\s+(table|index|view|trigger)\s+(if\s+exists\b|[\w.$]+\s*([;"'`]|$)))/,
];

/** "Data files: server/store.ts, importers/" in AGENTS.md: what else changes the stored data of this project. */
export function dataFiles(agents) {
  const line = String(agents ?? '').match(/^[-*\s]*Data files:\**[ \t]*((?:.*,[ \t]*\n)*.*)$/im)?.[1] ?? '';
  const list = line.replace(/`/g, '').replace(/\([^)]*\)/g, ' ').split(/\.(?:\s|$)/)[0]; // without remarks, up to the end of the sentence
  return /^\s*((none|no)\b|<)/i.test(list) ? [] : list.split(/[,;]|\band\b/).map((part) => part.trim().split(/\s/)[0].replace(/^\.\//, '')).filter(Boolean);
}
function within(file, place) {
  if (!place.includes('*')) return file === place || file.startsWith(place.endsWith('/') ? place : `${place}/`);
  return new RegExp(`^${place.split(/(\*+)/).map((p) => (p === '*' ? '[^/]*' : p.startsWith('*') ? '.*' : p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`).test(file);
}

// ---------------------------------------------------------------------------- packages ---
// name -> version, from package.json or a requirements file
function packagesIn(file, text) {
  if (basename(file) === 'package.json') {
    try { const p = JSON.parse(text); return { ...p.optionalDependencies, ...p.devDependencies, ...p.dependencies }; } catch { return {}; }
  }
  const lines = text.split('\n').map((l) => l.trim());
  const named = lines.map((l) => (/^(-e\s|git\+|https?:)/.test(l) ? [l, l, ''] : l.match(/^([a-z0-9][\w.-]*)\s*([^#]*)/i))).filter(Boolean);
  return Object.fromEntries(named.map(([all, name, version]) => [name === all ? name : name.toLowerCase().replace(/[._]/g, '-'), version.trim()]));
}
// The docs website of the kit brings its own
const OWN_DOCS = ['astro', '@astrojs/starlight', 'sharp', 'pele'];

// -------------------------------------------------------------------- the rules, one by one ---
// What binds the agent: the safety part of AGENTS.md, its lines for the kit, and REVIEW.md. A new line break is no new rule
function rulesIn(dir, version) {
  const rules = (fileAt(dir, version, 'AGENTS.md').match(/^(Internet-facing|Data files):.*$/gim) ?? []).map((l) => l.trim());
  for (const [file, part] of [['AGENTS.md', /safety|security|never|real data/i], ['REVIEW.md', /./]]) {
    let level = 0; // of the heading whose rules count, also those below its smaller headings
    let code = false;
    for (const line of fileAt(dir, version, file).split('\n')) {
      if (/^\s*```/.test(line)) { code = !code; continue; }
      const heading = code ? null : line.match(/^(#+)\s/);
      if (heading) { if (!level || heading[1].length <= level) level = part.test(line) ? heading[1].length : 0; } else if (!level || code) continue;
      else if (/^\s*[-*] /.test(line)) rules.push(line.replace(/^\s*[-*]\s+/, '').trim());
      else if (/^\s+\S/.test(line) && rules.length) rules.push(`${rules.pop()} ${line.trim()}`);
    }
  }
  return rules;
}

// ---------------------------------------------------------------------------------- all ---
const LOGINS = /(^|[/._-])(auth([nz]|entication|enticate|orization)?|oauth2?|oidc|sso|log-?in|log-?out|sign-?in|sign-?up|passwords?|passkeys?|permissions?|acl|csrf|jwt)([/._-]|$)|(^|\/)(firestore|storage|database)\.rules$/i;
const LIVE = /(^|\/)(install|deploy|after-merge)[^/]*\.(sh|conf)$|\.(service|timer|socket)$|(^|\/)(docker-)?compose[^/]*\.ya?ml$|(^|\/)(Dockerfile|Caddyfile)[^/]*$|(^|\/)(nginx|caddy|cloudflared)[^/]*\.(conf|ya?ml|json)$/i;
const AGENT = /(^|\/)\.?(claude|codex)\/(settings[^/]*\.json|config\.toml|[^/]*\.rules)$/i;
const words = (file) => file.replace(/([a-z])([A-Z])/g, '$1-$2'); // accessJwt.ts: access, jwt

/**
 * What the change from one version to another touches, by topic (each a list of files, packages or rules).
 * `agents`: each AGENTS.md that counts. Never only the one of the change itself: it could take a file off the list.
 */
export function touches(dir, from, to, ...agents) {
  const own = agents.flatMap(dataFiles);
  const all = readChange(dir, from, to);
  const code = all.filter((f) => kindOf(f.path) === 'code');
  const files = (kind) => code.filter((f) => kind.test(words(f.path))).map((f) => f.path);
  const packages = all.filter((f) => /(^|\/)(package\.json|requirements([^/]*|\/[^/]*)\.txt)$/i.test(f.path)).flatMap((f) => {
    const [before, after] = [from, to].map((version) => packagesIn(f.path, fileAt(dir, version, f.path)));
    return Object.keys(after).filter((name) => before[name] !== after[name]).map((name) => ({ name, known: name in before, own: 'astro' in after && OWN_DOCS.includes(name) }));
  }).sort((a, b) => a.known - b.known);
  const after = rulesIn(dir, to);
  return {
    data: code.filter((f) => !/\.mdx?$/i.test(f.path) && (own.some((place) => within(f.path, place)) || DATA_FILE.test(f.path) || [...f.added, ...f.removed].some((l) => SQL.some((kind) => kind.test(l))))).map((f) => f.path),
    newPackages: [...new Set(packages.filter((p) => !p.known && !p.own).map((p) => p.name))],
    logins: files(LOGINS),
    live: files(LIVE),
    packages: [...new Set(packages.map((p) => `${p.name} (${p.known ? 'another version' : 'new'})`))],
    agent: files(AGENT),
    rules: rulesIn(dir, from).filter((rule) => !after.includes(rule)).map((rule) => `"${rule.length > 110 ? `${rule.slice(0, 109)}…` : rule}"`),
  };
}

export const some = (list, max = 3) => `${list.slice(0, max).join(', ')}${list.length > max ? ', ...' : ''}`;

const TOPICS = { data: 'Stored data', logins: 'Who can log in, or see what', live: 'How the app starts or goes live', packages: 'Packages', agent: 'What the agent may do without asking', rules: 'A rule of the project was changed or taken out' };
/** What to look at first, one line for each topic that is touched: [topic, text]. */
export const lookFirst = (touched) => Object.entries(TOPICS).filter(([topic]) => touched[topic].length).map(([topic, what]) => [topic, `${what}: ${some(touched[topic])}`]);
