# Modern workflow: team check, independent review, owner test loop, own ports, phone alerts

Status: ready to merge
Size: normal
Database change: no
New settings (.env keys): none. New per-container state: `~/.local/state/agent-kit/` (port
registry, the screenshot tool). New `kit` commands: `kit ports`, `kit shots`, `kit review`.
Restart needed after merge: the docs website services (new `/_kit/review/` route), on their next
restart; nothing else.

> **For agentic workers:** implement task by task, in order (`superpowers:executing-plans`).
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a short request typed on the phone gets a team's analysis before the plan question, an
independent review before the merge question, screenshots and "try this" steps the owner can check
from the phone, its own ports (so several sessions can test at once), and a phone alert at each
point where the owner is needed.

**Architecture:** `/feature` stays the one process. It gains a team check (three read-only reviewer
subagents shipped by the kit), calls Claude Code's own `/code-review` and `/security-review` at the
final check, uses three superpowers skills at fixed steps when they are installed, and sends
`PushNotification` alerts. `kit` gains a per-container port registry, a screenshot command
(Playwright, from the project or a kit-owned copy) and a review page served by the docs server.

**Tech stack:** bash (`bin/kit`, `install.sh`), Node 24 ESM without dependencies (`lib/*.mjs`),
`node --test`, Markdown skills and agents.

**Spec:** this file (approach chosen by the owner on 2026-12-05: keep `/feature`, bring
superpowers' pieces into it; Must-have items 1-4 and Should-have 6 of the review that day).

## Goal
- Normal-size requests: three reviewers (product, architect, QA) read the draft spec in parallel;
  real decisions come to the owner as up to 3 tap-to-answer choices; the spec gains assumptions,
  ordered tasks and a test plan. Too-big requests are split into `specs/backlog.md`.
- Final check: Claude Code's `/code-review` (fresh context, `REVIEW.md`), `/security-review` for
  internet-facing projects or risky changes; findings fixed or listed.
- Owner test loop: "Try it" steps in each spec and in the merge summary; a "Test checklist" docs page
  per project; screenshots (desktop and phone) the agent looks at; a "Changes waiting" page at
  `<docs>/_kit/review/<name>/` with the summary, steps, screenshots, review and diff.
- Each work copy owns a block of 100 ports (`KIT_PORT_BASE`), given to `scripts/test.sh` by
  `kit test`, so two sessions can test at the same time.
- Phone alerts (`PushNotification`) at: plan ready, questions waiting, ready to merge, stuck.

## Not doing
- No superpowers install or removal: the kit uses its skills when present, works without them.
- No GitHub, CI server or pull requests (kit projects stay local).
- No change to `consult`, the docs website features or the merge/undo rules.
- No project is changed by this feature (each one adopts it with `/feature`).

## Global constraints
- Owner-facing words stay plain ("work copy", "save", "merge"); no git jargon in messages.
- `lib/*.mjs`: Node built-ins only, no npm packages in the kit itself.
- Ports: registry in `${KIT_STATE_DIR:-$HOME/.local/state/agent-kit}/ports/<base>` (file holds the
  work-copy path); blocks of 100 from `${KIT_PORT_FIRST:-20000}` to `${KIT_PORT_LAST:-29900}`;
  tests use `BASE+0..49`, previews `BASE+50..99`.
- Screenshots: desktop 1440x900, phone 390x844; files `<slug>-desktop.png` / `<slug>-phone.png`
  in `.kit/shots/`; exit code 3 when no Playwright is found.
- Review page: `<real project>/.kit/review/<name>/index.html` and `<real project>/.kit/review/index.html`;
  served at `/_kit/review/`; diff shown up to 300 KB.
- Reviewer agents: `kit-product-reviewer`, `kit-architect-reviewer`, `kit-qa-reviewer`; tools
  `Read, Grep, Glob` only; `model: sonnet` (spares the plan's usage limits); answer in 15 lines or fewer.
- `/code-review` level: small `low`, normal `medium`, database change or internet-facing `high`;
  never `max` or `ultra` unless the owner asks.
- Nothing private in the kit (public repository): no addresses, names or container numbers.

## Review focus
- Two `kit start` at the same moment: the claim is atomic (`set -C`), the second gets the next block.
- A port of a block already used by another program: that block is skipped.
- A work copy deleted by hand: its registry entry is stale and is reused.
- A diff holding `<script>` or a huge diff: escaped, and cut at 300 KB with a note.
- `/_kit/review/../..` requests: refused (404), only `.kit/review/` is served.

## Tasks

### Task 1: Own ports per work copy
**Files:** `bin/kit` (start, test, status, merge, discard, new `ports`, help);
`claude/skills/init-project/templates/scripts/test.sh`; test `tests/test-workflow.mjs`.
**Produces:** `.kit/ports` (`KIT_PORT_BASE=<n>`) in each work copy; `kit test` exports
`KIT_PORT_BASE`; `kit ports` prints `KIT_PORT_BASE=<n>` and the test/preview ranges.
- [x] Tests (temp repo, `KIT_STATE_DIR` and `KIT_PORT_FIRST=31000` in env): two starts get 31000 and
      31100; `kit ports` in the first prints `KIT_PORT_BASE=31000`; `kit test` sees 31000; discard
      frees it (next start gets 31000); a stale registry entry is reused; a listening port in a
      block skips it.
- [x] Run: `node --test tests/test-workflow.mjs` - FAIL.
- [x] Implement `port_alloc <path>` / `port_free <path>` in `bin/kit` (`set -C` claim, `ss -ltnH`
      check when `ss` exists), wire them into start/merge/discard, export in `cmd_test`, show in
      status; template test.sh uses `BASE="${KIT_PORT_BASE:-18000}"`.
- [x] Run tests - PASS. `kit save "build: modern-workflow - ports"`.

### Task 2: Changes-waiting review page
**Files:** create `lib/review-page.mjs`; modify `bin/kit` (`review`, merge/discard cleanup),
`lib/docs-serve.mjs`; test `tests/test-workflow.mjs`.
**Produces:** `renderReviewPage(info) -> string`, `renderIndex(entries) -> string`,
`mdLite(markdown) -> string`, `escapeHtml(text) -> string`, `specSections(markdown) -> {title, status, goal, tryIt, review}`;
CLI `node lib/review-page.mjs build <workcopy> <name> <real project>` and `... index <real project>`.
- [x] Tests: escaping (`<script>` stays text), Try-it list, shots as `<img>`, missing sections
      ("No steps written yet."), 300 KB cut; `kit review` in a work copy writes both pages and
      copies the shots; `kit discard` removes the page and keeps it in `.kit/runs/<name>/review/`;
      docs server: `/_kit/review/<name>/` 200, `/_kit/review/` 200, traversal 404.
- [x] Run - FAIL. Implement. Run - PASS. Save.

### Task 3: Screenshots
**Files:** create `lib/shots.mjs`; modify `bin/kit` (`shots`, `shots setup`); test `tests/test-workflow.mjs`.
**Produces:** `parseShotArgs(argv) -> {urls, out, name, views, full, wait}`,
`shotFileName(url, view, name?) -> string`, `findPlaywright(root, stateDir) -> module|null`.
- [x] Tests: defaults (both views, `.kit/shots`), `--phone`, `--name`, file names
      (`/` -> `home-phone.png`, `/week/2026-12-07?x=1` -> `week-2026-12-07-desktop.png`); no
      Playwright -> exit 3 and the words `kit shots setup`.
- [x] Run - FAIL. Implement (`chromium.launch()`, `page.goto(url, {waitUntil: 'networkidle'})`,
      optional wait, `screenshot({fullPage})`, prints `SHOT: <path>`). Run - PASS. Save.

### Task 4: Reviewer agents
**Files:** create `claude/agents/kit-product-reviewer.md`, `kit-architect-reviewer.md`,
`kit-qa-reviewer.md`; modify `install.sh` (link each into `~/.claude/agents/`, uninstall),
`bin/kit` (doctor); test `tests/test-workflow.mjs`.
- [x] Tests: each file's `name` matches its file name, `tools: Read, Grep, Glob`, `model: sonnet`,
      output format names `MUST FIX`, `QUESTION FOR OWNER`, `SUGGEST`; install.sh links `claude/agents`.
- [x] Run - FAIL. Write the agents and the install/uninstall/doctor lines. Run - PASS. Save.

### Task 5: `/feature`, spec template, global rules, permissions
**Files:** `claude/skills/feature/SKILL.md`, `claude/skills/feature/spec-template.md`,
`claude/CLAUDE.md`, `claude/settings.json`; test `tests/test-workflow.mjs`.
- [x] Tests (content contract): the skill names the three agents, `code-review`, `security-review`,
      `PushNotification`, `kit shots`, `kit review`, `kit ports`, `systematic-debugging`,
      `test-driven-development`, `verification-before-completion`, `specs/backlog.md`; the template
      has `## Try it`, `## Tasks`, `## Test plan`, `## Team check`, `## Review`; settings allow
      `kit ports`, `kit review`, `kit shots *` and ask for `kit shots setup`.
- [x] Run - FAIL. Rewrite the steps (team check, TDD and debugging rules, screens, independent review,
      evidence, review page, alerts); CLAUDE.md: process skills and ports. Run - PASS. Save.

### Task 6: `/init-project` and templates
**Files:** `claude/skills/init-project/SKILL.md`, templates `AGENTS.md`, new `REVIEW.md`,
`scripts/test.sh`; `templates/docs/pages/testing.md`, `templates/docs/astro.config.mjs` (sidebar).
- [x] Tests: `REVIEW.md` template exists; AGENTS.md template has `Internet-facing:` and
      `## How to preview a work copy`; docs template has `pages/testing.md` and `/testing/` in the sidebar.
- [x] Run - FAIL. Write them. Run - PASS (all kit tests). Save.

### Task 7: README, Codex rules, help
**Files:** `README.md`, `codex/AGENTS.md`, `bin/kit` (`cmd_help`).
- [x] Describe the new steps, commands and settings; Codex: ports, review page, test checklist. Save.

### Task 8: Final check
- [x] `kit test` (all suites); `kit diff`; scan the diff for private data (addresses, names, tokens).
- [x] Status ready to merge; `kit merge modern-workflow`.

## Try it
1. In a project container, `/feature` a small change: the plan comes as before (no team check).
2. `/feature` a bigger change: you get up to 3 quick choices, then the plan; your phone buzzes.
3. At "ready to merge", open the link it gives (`.../_kit/review/<name>/`): summary, steps to try,
   phone and desktop screenshots, the review, the changes.

## Acceptance checks
- [x] `scripts/test.sh` passes (all kit suites): `kit test` -> 105 tests, 105 pass.
- [x] Two work copies get different `KIT_PORT_BASE` values; `kit test` passes them on: test
      "ports: two work copies get their own blocks, kit ports and kit test show them".
- [x] `kit review` writes the page; the docs server serves it; merge/discard remove it: tests
      "kit review: writes the page...", "docs server: serves .kit/review...".
- [x] `kit shots` without Playwright says how to set it up (exit 3): test "kit shots: without
      Playwright..."; with a project's own Playwright, desktop and phone pictures of a real app
      were taken and looked at (run by hand in a project container).
- [x] No private data in the diff: scanned for addresses, names and tokens; two examples made generic.

## Review
After the merge into the sandbox, Claude Code's `/code-review` (level `medium`) reviewed the whole
change from the Mac: its findings and fixes are in `specs/review-followups.md`.
Final check by the builder before that (the kit sandbox has no Claude Code login). Fixed, each with a test first where testable:
- A registry entry still being written (empty) could be taken as stale by a second `kit start`
  at the same moment: now never taken (test "ports: an entry still being written...").
- `kit shots` waited for the network to go quiet and failed on pages that keep polling: now
  takes the picture after the page loads and at most 5 s of quiet (checked with a real browser).
Not fixed then (see review-followups): old pictures in `.kit/shots/`; the docs website services
needed a restart to serve `/_kit/review/` (now `kit review` does it).
