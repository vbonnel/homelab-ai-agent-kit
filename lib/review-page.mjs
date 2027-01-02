#!/usr/bin/env node
// The review page of a work copy: the summary for the owner and the evidence behind the agent's
// decision to merge. Made by `kit review`, served by the docs website at /_kit/review/<name>/, also
// after the merge (from .kit/runs/<name>/review/), then with the result on top.
// One self-contained HTML page per work copy (summary, steps to try, screenshots, review, tests,
// the changes) and a list of the ones not merged yet, in <real project>/.kit/review/.
// Usage: node review-page.mjs build <work copy> <name> <real project>
//        node review-page.mjs index <real project>
// Node built-ins only.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIFF_LIMIT = 300 * 1024; // characters of the changes shown on the page
const PICTURE = /\.(png|jpe?g|webp)$/i;

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Inline Markdown: `code`, **bold**, [text](http...) -> HTML (everything else stays text)
function inline(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
}

// A small Markdown subset (paragraphs, - lists, 1. lists, - [ ] checks, ### headings), enough
// for the spec's sections. Anything else shows as text.
export function mdLite(markdown) {
  const out = [];
  let list = null; // 'ul' | 'ol'
  let para = [];
  const flushPara = () => { if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`); para = []; };
  const closeList = () => { if (list) out.push(`</${list}>`); list = null; };
  for (const raw of String(markdown ?? '').split('\n')) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*]\s+(\[[ xX]\]\s+)?(.*)$/);
    const number = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^#{3,6}\s+(.*)$/);
    if (bullet || number) {
      flushPara();
      const kind = bullet ? 'ul' : 'ol';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      const box = bullet && bullet[1] ? (/[xX]/.test(bullet[1]) ? '☑ ' : '☐ ') : '';
      out.push(`<li>${box}${inline(bullet ? bullet[2] : number[1])}</li>`);
    } else if (heading) {
      flushPara(); closeList(); out.push(`<h4>${inline(heading[1])}</h4>`);
    } else if (!line.trim()) {
      flushPara(); closeList();
    } else if (list && /^\s{2,}\S/.test(raw)) {
      out[out.length - 1] = out[out.length - 1].replace(/<\/li>$/, ` ${inline(line.trim())}</li>`);
    } else {
      closeList(); para.push(line.trim());
    }
  }
  flushPara(); closeList();
  return out.join('\n');
}

// The parts of a spec the page and `kit iterate` use: title, Status line, and its sections ('' when
// there is none, as in older specs; Homelab docs: '' when it says none)
export function specSections(markdown) {
  const text = String(markdown ?? '');
  const title = (text.match(/^#\s+(.+)$/m) || [])[1]?.trim() || '';
  const status = (text.match(/^Status:\s*(.+)$/m) || [])[1]?.trim() || '';
  const sections = {};
  let current = null;
  for (const line of text.split('\n')) {
    const h = line.match(/^##\s+(.+)$/);
    if (h) { current = h[1].trim().toLowerCase(); sections[current] = []; continue; }
    if (current) sections[current].push(line);
  }
  const find = (start) => {
    const key = Object.keys(sections).find((k) => k.startsWith(start));
    return key ? sections[key].join('\n').trim() : '';
  };
  return { title, status, header: text.split(/^## /m)[0], goal: find('goal'), request: find('request'), notDoing: find('not doing'), acceptance: find('acceptance checks'), tryIt: find('try it'), teamCheck: find('team check'), review: find('review'), undo: find('undo'), handover: find('handover'), homelabDocs: find('homelab docs').replace(/^none\b.*$/is, '') };
}

// The changes, one folding block per file, cut at DIFF_LIMIT characters
export function renderDiff(diff) {
  let text = String(diff ?? '');
  let cut = false;
  if (text.length > DIFF_LIMIT) { text = text.slice(0, DIFF_LIMIT); cut = true; }
  const files = text.split(/^(?=diff --git )/m).filter((f) => f.trim());
  const blocks = files.map((f) => {
    const name = (f.match(/^diff --git a\/(.+?) b\//) || [])[1] || 'changes';
    let add = 0; let del = 0;
    const lines = f.split('\n').map((l) => {
      let cls = '';
      if (l.startsWith('+') && !l.startsWith('+++')) { add++; cls = 'add'; } else if (l.startsWith('-') && !l.startsWith('---')) { del++; cls = 'del'; } else if (l.startsWith('@@')) cls = 'hunk';
      return cls ? `<span class="${cls}">${escapeHtml(l)}</span>` : escapeHtml(l);
    });
    return `<details class="file"><summary>${escapeHtml(name)} <small>+${add} −${del}</small></summary><pre>${lines.join('\n')}</pre></details>`;
  });
  if (cut) blocks.push('<p class="note">The rest of the changes is not shown (over 300 KB): see <code>kit diff</code>.</p>');
  return blocks.join('\n') || '<p class="note">No saved changes yet.</p>';
}

const STYLE = `
:root { color-scheme: light dark; --bg: #fff; --fg: #1d2125; --muted: #626f86; --line: #dcdfe4; --add: #dcfff1; --del: #ffeceb; --hunk: #e9f2ff; --accent: #0c66e4; }
@media (prefers-color-scheme: dark) { :root { --bg: #1d2125; --fg: #dee4ea; --muted: #9fadbc; --line: #384148; --add: #1c3329; --del: #42221f; --hunk: #1c2b41; --accent: #579dff; } }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 980px; padding: 16px; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--fg); }
h1 { font-size: 1.5rem; margin: 0 0 4px; } h2 { font-size: 1.15rem; margin: 28px 0 8px; border-bottom: 1px solid var(--line); padding-bottom: 4px; }
.meta { color: var(--muted); font-size: .9rem; } a { color: var(--accent); }
.shots { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
.shots figure { margin: 0; } .shots img { width: 100%; border: 1px solid var(--line); border-radius: 6px; }
.shots figcaption { color: var(--muted); font-size: .85rem; }
pre { overflow-x: auto; font: 12.5px/1.45 ui-monospace, Menlo, monospace; padding: 8px; border: 1px solid var(--line); border-radius: 6px; }
.add { background: var(--add); display: block; } .del { background: var(--del); display: block; } .hunk { background: var(--hunk); display: block; }
details.file { margin: 6px 0; } summary { cursor: pointer; font-family: ui-monospace, Menlo, monospace; font-size: .9rem; }
.note { color: var(--muted); font-style: italic; } code { font-family: ui-monospace, Menlo, monospace; font-size: .9em; }
li { margin: 2px 0; }
`;

function page(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title><style>${STYLE}</style></head>
<body>
${body}
</body></html>
`;
}

// info: { name, spec: specSections(...), stat, diff, shots: [file names], tests, when }
export function renderReviewPage({ name, spec = {}, stat = '', diff = '', shots = [], tests = '', when = '' }) {
  const title = spec.title || name;
  const pictures = shots.length
    ? `<div class="shots">${shots.map((f) => `<figure><a href="${escapeHtml(f)}"><img src="${escapeHtml(f)}" alt="${escapeHtml(f)}" loading="lazy"></a><figcaption>${escapeHtml(f)}</figcaption></figure>`).join('')}</div>`
    : '<p class="note">No screenshots for this change.</p>';
  const body = `${RESULT}<p class="meta"><a href="../index.html">Changes not merged yet</a></p>
<h1>${escapeHtml(title)}</h1>
<p class="meta">Work copy <code>${escapeHtml(name)}</code>${spec.status ? ` · ${escapeHtml(spec.status)}` : ''}${when ? ` · page made ${escapeHtml(when)}` : ''}</p>
${spec.handover ? `<h2>Summary</h2>\n${mdLite(spec.handover)}\n` : ''}<h2>What changes</h2>
${spec.goal ? mdLite(spec.goal) : '<p class="note">No goal written yet.</p>'}
<h2>Try it</h2>
${spec.tryIt ? mdLite(spec.tryIt) : '<p class="note">No steps written yet.</p>'}
<h2>Screenshots</h2>
${pictures}
<h2>Review</h2>
${spec.review ? mdLite(spec.review) : '<p class="note">No review notes yet.</p>'}
${spec.undo ? `<h2>Undo</h2>\n${mdLite(spec.undo)}\n` : ''}${spec.homelabDocs ? `<h2>After the merge, the homelab docs are told</h2>\n${mdLite(spec.homelabDocs)}` : ''}
<h2>Tests</h2>
${tests ? `<pre>${escapeHtml(tests)}</pre>` : '<p class="note">No test run recorded.</p>'}
<h2>The changes</h2>
${stat ? `<pre>${escapeHtml(stat)}</pre>` : ''}
${renderDiff(diff)}`;
  return page(`Change: ${title}`, body);
}

// After the merge: what happened, on top of the page (again when it is called again)
const RESULT = '<!--kit:result-->';
const TURN = '<!--kit:turn-->';
export function addResult(dir, facts) {
  const file = join(dir, 'index.html');
  if (!existsSync(file)) return;
  const block = `${RESULT}<h2>Result</h2><ul>${facts.map((f) => `<li>${inline(f)}</li>`).join('')}</ul>${RESULT}`;
  const [before, ...rest] = readFileSync(file, 'utf8').split(RESULT);
  writeFileSync(file, `${before}${block}${rest.at(-1) ?? ''}`);
}

// Taken out or put back later: said above the result of the merge, which stays as it was noted then
export function addTurn(dir, title, facts) {
  const file = join(dir, 'index.html');
  if (!existsSync(file)) return;
  const block = `${TURN}<h2>${inline(title)}</h2><ul>${facts.map((f) => `<li>${inline(f)}</li>`).join('')}</ul>${TURN}`;
  const html = readFileSync(file, 'utf8');
  const [before, , after] = html.includes(TURN) ? html.split(TURN) : [html.slice(0, Math.max(html.indexOf(RESULT), 0)), '', html.slice(Math.max(html.indexOf(RESULT), 0))];
  writeFileSync(file, `${before}${block}${after}`);
}

// entries: [{ name, title, status, when }]
export function renderIndex(entries) {
  const rows = entries.length
    ? `<ul>${entries.map((e) => `<li><a href="${escapeHtml(e.name)}/index.html">${escapeHtml(e.title || e.name)}</a> <span class="meta">· ${escapeHtml(e.status || '')} · ${escapeHtml(e.when || '')}</span></li>`).join('\n')}</ul>`
    : '<p class="note">No change is waiting.</p>';
  return page('Changes waiting', `<h1>Changes waiting</h1>\n<p class="meta">Changes with a review page that are not merged yet, newest first: about to be merged by the agent, or blocked. A merged one keeps its page at its own address.</p>\n${rows}`);
}

// ------------------------------------------------------------------------ CLI ---
const git = (dir, ...args) => {
  try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }); } catch { return ''; }
};
const stamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const readText = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };

export function writeIndex(main) {
  const dir = join(main, '.kit/review');
  mkdirSync(dir, { recursive: true });
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => { try { return { name: d.name, ...JSON.parse(readFileSync(join(dir, d.name, 'meta.json'), 'utf8')) }; } catch { return { name: d.name }; } })
    .sort((a, b) => String(b.when || '').localeCompare(String(a.when || '')));
  writeFileSync(join(dir, 'index.html'), renderIndex(entries));
  return entries;
}

export function buildReview(workCopy, name, main) {
  const spec = specSections(readText(join(workCopy, 'specs', `${name}.md`)));
  const target = readText(join(workCopy, '.kit/target-branch')).trim() || 'main';
  const base = git(workCopy, 'merge-base', 'HEAD', target).trim() || readText(join(workCopy, '.kit/start-commit')).trim();
  const range = base ? `${base}..HEAD` : 'HEAD';
  const stat = git(workCopy, 'diff', '--stat', range).trimEnd();
  const diff = git(workCopy, 'diff', range, '--', '.', ':(exclude)*.lock', ':(exclude)package-lock.json');
  const tests = readText(join(workCopy, '.kit/test-output.txt')).trimEnd().split('\n').slice(-12).join('\n');
  const out = join(main, '.kit/review', name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const shotsDir = join(workCopy, '.kit/shots');
  const shots = existsSync(shotsDir) ? readdirSync(shotsDir).filter((f) => PICTURE.test(f)).sort() : [];
  for (const f of shots) copyFileSync(join(shotsDir, f), join(out, f));
  const when = stamp();
  writeFileSync(join(out, 'index.html'), renderReviewPage({ name, spec, stat, diff, shots, tests, when }));
  writeFileSync(join(out, 'meta.json'), JSON.stringify({ title: spec.title || name, status: spec.status, when }) + '\n');
  writeIndex(main);
  return join(out, 'index.html');
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; }
};
if (process.argv[1] && isMain()) {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === 'build' && a && b && c) console.log(buildReview(a, b, c));
  else if (cmd === 'index' && a) writeIndex(a);
  else { console.error('Usage: review-page.mjs build <work copy> <name> <real project> | index <real project>'); process.exit(2); }
}
