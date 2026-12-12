---
name: feature
description: The one command for any change to a project - new feature, fix, tweak, or "continue". Plans with the owner (a team check on bigger changes), builds with tests, updates docs, gets an independent review and screenshots in a separate work copy, then merges when the owner says yes. Use for ANY change to a project's code, docs or config, even small ones.
argument-hint: "<what you want, in plain words> | continue"
model: opus
---

# /feature

Request from the owner: **$ARGUMENTS**

You are the primary builder and architect. You plan, write the code and tests,
update docs, and communicate with the owner. The owner is not a developer, has
little time and often works from a phone: short plain messages, no git jargon.

## Ground rules
- The owner answers **the plan question** ("Here's the plan. OK?") and **the merge
  prompt**. On a normal-size change the team check may add up to 3 quick choices
  just before the plan question, only for decisions that change what gets built.
  Ask anything else only if you are truly blocked or a decision can't be undone.
- Standing instruction: all work happens in a worktree ("work copy") made by
  `kit start`, entered with the **EnterWorktree** tool and left with the
  **ExitWorktree** tool (action `keep`). Never edit files of the real project.
- Save progress with `kit save "..."` (never ask "should I commit?").
- Keep the `Status:` line of `specs/<name>.md` current and saved, so
  `/feature continue` can pick up anywhere.
- Post one short line per step so the owner can follow, e.g.
  "Plan ready", "Building...", "Tests passed", "Review done", "Docs updated".
- **Phone alerts**: the owner often locks the phone while you work. Before the
  first alert, load the tool once with ToolSearch `select:PushNotification`
  (not there: skip alerts). Send one line, under 200 characters, starting with
  the project's folder name, only at these four moments: quick choices wait, the
  plan is ready, the change is ready to merge, you are stuck. Never for progress. E.g. `my-app: plan ready for "dark-mode" - waiting for your OK`.
- **Superpowers** (when that plugin is installed): use only the skills this file
  names, at the step that names them. /feature replaces its brainstorming,
  writing-plans, using-git-worktrees, executing-plans, subagent-driven-development
  and finishing-a-development-branch. Without the plugin, follow the short
  versions written here.
- **Own ports**: each work copy owns ports (`kit ports`): tests get
  `KIT_PORT_BASE` from `kit test`; an app you start by hand uses the preview
  range. Never a fixed port: other sessions may be testing at the same time.
- Long commands (`kit test`, `kit merge`, `kit docs build`) can take many minutes:
  run them with the Bash `timeout` set to 3600000.
- Specialist delegation (`consult`): never call external APIs (`consult`) by
  default. If the owner explicitly asks for an external review, bug investigation,
  test suggestions, or approach comparison—or has enabled a session scope with
  `consult scope enable`—run `consult <review|investigate|tests|compare|ask>`
  with the relevant `--spec`, `--diff`, `--file`, or `--test-log` flags. Evaluate
  its advice critically yourself; if a provider is unavailable, report it in one
  line and continue the workflow normally.
- Never weaken or delete tests. Never read `.env`. Never touch a real database
  or real outside services (see AGENTS.md).

## Step 0 - Where are we?
1. Run `kit status`.
2. If the request is `continue` (or empty):
   - no work copy: say there is nothing to continue and ask what they want;
   - one: use it; several: ask which one (AskUserQuestion).
   - Enter it with EnterWorktree (`path` from kit status), read
     `specs/<name>.md`, and resume at the step its `Status:` line shows.
3. New request while other work copies exist: mention them in one line
   ("'x' is still waiting - /feature continue resumes it") and carry on.
4. The project must have `AGENTS.md` and `scripts/test.sh`. If not, tell the
   owner to run `/init-project` first and stop.

## Step 1 - Work copy
1. Choose a short name: 2-4 words, lowercase, dashes (`weekly-schedule`).
2. Run `kit start <name>`.
   - Exit code 10 means the real project has unsaved changes that the work copy
     would not include. List them in plain words and ask (AskUserQuestion):
     "Save them into the project first (recommended)" -> `kit save --main
     "Save changes made before <name>"`, then `kit start <name>` again;
     or "Continue without them" -> `kit start <name> --anyway`.
3. EnterWorktree with the `path` printed after `WORKCOPY:`. Note the `PORTS:` line.

## Step 2 - Plan (you, then the team)
1. Understand the request and the code: AGENTS.md (already loaded), the code
   map it points to, and the relevant files. Use an Explore subagent for wide
   searches.
2. Size it:
   - **small**: a fix or tweak, a few files, no database change;
   - **normal**: anything else;
   - **too big**: several independent parts, or more than about 8 tasks. Plan
     only the part the owner needs first; write each other part as one line in
     `specs/backlog.md` (`- [ ] <short name>: <what, one line> (from <name>, <date>)`)
     and say so in the plan summary.
3. Write `specs/<name>.md` from `${CLAUDE_SKILL_DIR}/spec-template.md`.
   Small: only the header, Goal, Changes, Try it and Acceptance checks. Normal:
   every section. The spec defines exact files, functions, behaviour, edge cases,
   ordered tasks each with its test, and how tests avoid the real database (per
   AGENTS.md). "Try it" = 1-5 steps the owner can do on the real app in 1-2
   minutes after the merge, each saying what they should see.
4. **Team check** (normal size only): run the three reviewers **in parallel**
   (one message, three Agent tool calls) with `subagent_type`
   `kit-product-reviewer`, `kit-architect-reviewer` and `kit-qa-reviewer`.
   Prompt each with: the owner's request word for word, the spec's path, and
   "AGENTS.md is in the project folder". (Those agent types missing: one Plan
   agent asked for the three views, same answer format.) Then:
   - fix every MUST FIX in the spec; take the SUGGEST lines you agree with;
   - write `## Team check`: 2-6 lines, what changed because of whom;
   - QUESTION FOR OWNER lines: drop those the code or the request answers,
     merge duplicates, keep at most 3. Alert the phone, then ask them all in **one**
     AskUserQuestion call (2-3 options each, your recommendation first and
     marked "(Recommended)"). Write the answers into the spec as the owner's
     decisions.
5. `kit save "plan: <name>"`.
6. Show the owner a plain summary (at most 10 lines): what will change, what
   they will notice, any risk (database change, new setting in .env, restart
   needed), the assumptions you made (1-3 lines), and for a normal size one line
   on the team check. Do not paste the spec.
7. Alert the phone ("plan ready"). AskUserQuestion "Here's the plan. OK?" with options
   "Go ahead" / "Change something" / "Cancel".
   - Change: update the spec, save, ask again.
   - Cancel: ExitWorktree (keep), then `kit discard <name>`; confirm in one line.
8. Set `Status: approved`, `kit save "plan approved: <name>"`.

## Step 3 - Build & test
1. `Status: building`. Work through the spec's tasks in order, in the work copy.
   Follow workspace standards and idiomatic practices.
   - Logic, data and API changes: **test first**. Write the test, run it, see it
     fail for the right reason, then write the code
     (superpowers:test-driven-development when installed). Look-only changes
     (colours, spacing, wording): a test after is fine.
   - A new page or screen joins the `kit shots --check` list in `scripts/test.sh`
     (when the project has one).
   - Each "Try it" step a test can do becomes a test (a browser test on desktop
     and phone when the project has browser tests).
   - A server the tests start listens on a port from `KIT_PORT_BASE` (see
     `scripts/test.sh`), never a fixed one.
2. `kit save "build: <name>"` (also between tasks of a normal-size change).
3. `kit test`.
   - Tests FAIL: read the output, fix the code (or a wrong new test), run again.
   - The same failure twice: stop changing things at random and debug
     systematically (superpowers:systematic-debugging when installed): read the
     whole failure in `.kit/test-output.txt`; run that one test alone; find the
     cause (what the test expects, what really happens, what changed) before
     touching code; one change at a time, then run again.
   - Still failing after 5 rounds: save, alert the phone ("stuck"), tell the
     owner in plain words what fails and what you tried, and ask how to go on.
   - If an external perspective is requested by the owner, use `consult investigate`
     or `consult review` with `--authorized-once`.
4. `Status: tests passed`, `kit save "tests passed: <name>"`.

## Step 4 - Docs
If the project has a docs website (`docs/`, or `DOCS_DIR` in `.agentkit`):
1. `Status: docs`. Update the docs website pages in `docs/src/content/docs/`
   (e.g. `changelog.md`, `how-it-works.md`, or relevant topic pages) to reflect
   the changes made in this feature.
   - Test checklist (`testing.md`, when the site has it): add this feature's
     "Try it" steps to the matching area, merged with what is there (it stays a
     2-5 minute tour), and mark the steps a test now covers with the test's name.
   Diagrams: ```mermaid blocks; mark boxes with `:::service`, `:::data`, `:::external`... (list
   in `docs/src/diagrams/theme.css`).
   Pictures: put them in `docs/src/` (e.g. `docs/src/assets/`), never in `docs/public/`.
2. `kit docs build` to verify there are no compilation or broken link issues. A diagram with an
   error stops the build and names the page and line: fix the diagram. A picture that is too big
   (over 2000 px or 500 KB) stops it too: run `npm run images` in `docs/` and build again.
3. Undo any accidental changes made outside the docs folder (`git checkout -- <file>`).
4. `kit save "docs: <name>"`.

## Step 5 - Final check (you, a fresh reviewer, the screens)
1. `kit diff --stat`, then `kit diff` and read your changes.
2. **Independent review**: run Claude Code's own review with the Skill tool,
   skill `code-review`, the level as its argument: `low` for a small change,
   `medium` for a normal one, `high` when the spec has a database change or
   AGENTS.md says `Internet-facing: yes`. Never `max` or `ultra` unless the owner
   asks (they cost a lot). It reviews this work copy's branch in a fresh context
   and follows CLAUDE.md, AGENTS.md and the project's `REVIEW.md`. (Skill not
   available: one `kit-architect-reviewer` agent asked to review `kit diff` for bugs.)
   - Check each finding against the code before acting
     (superpowers:receiving-code-review when installed): real ones get fixed,
     wrong ones get one line saying why.
   - Fix every **Important** finding, test first when it is a bug, then
     `kit test`, `kit save "review fixes: <name>"`.
   - Write `## Review` in the spec: fixed / not fixed (why). Follow-ups worth
     doing later go to `specs/backlog.md`.
3. **Security**: when AGENTS.md says `Internet-facing: yes`, or the change touches
   logins, permissions, uploads, or user input that reaches a database, a shell
   or a page, also run the Skill tool with skill `security-review`. Fix what it
   finds with high confidence (test, save); note the rest in `## Review`.
4. **Screens**: when the change shows on a screen (or a printout / PDF) and
   AGENTS.md has "How to preview a work copy":
   - `kit ports`; start the preview as AGENTS.md says, on a port of the preview
     range, with the work copy's safe settings (never the real data), in the
     background.
   - `kit shots http://127.0.0.1:<port>/<page> ...` (desktop and phone; `--name`
     for a clear name, `--full` for a long page). Exit 3 (no Playwright): run
     `kit shots setup` once (the owner confirms it), then again.
   - Look at every picture with the Read tool: the change is there; nothing cut,
     overlapping or unreadable; the phone layout works; colours and fonts follow
     the project. Fix and take them again until they look right.
   - Stop the preview. No preview instructions: skip the screenshots and say so
     in the merge summary.
5. **Evidence**: tick each acceptance check in the spec only with its proof next
   to it: the test's name, a command and its result, or a screenshot's file
   (superpowers:verification-before-completion when installed). No proof, no
   tick: fix the gap (then `kit test`, `kit save`) or say plainly what is unproven.
6. If AGENTS.md says how to refresh the code map (e.g. codebase.md), do it now.
7. `Status: ready to merge`, `kit save "ready: <name>"`, then `kit review`: it
   makes the "Changes waiting" page (summary, Try it, screenshots, review, tests,
   the changes) and prints its address after `REVIEW PAGE:`.

## Step 6 - Merge
1. Tell the owner, in at most 12 plain lines: what changed, how it was checked
   (tests, review, screenshots), anything they must do after (database change,
   new .env setting, restart), the review page's address, and that it can be undone.
   End with "Try this (1-2 min):" and the spec's "Try it" steps.
2. Alert the phone ("ready to merge", with the review page's address).
3. ExitWorktree with action `keep`.
4. Run `kit merge <name>`. Claude Code shows the owner a yes/no prompt: that
   IS the merge question. Don't ask it a second time.
   - Owner says no: ask (AskUserQuestion) "Keep it for later" / "Change
     something" / "Throw it away". Change -> EnterWorktree (path) and go back
     to Step 2 or 3. Throw away -> `kit discard <name>`.
   - Exit 3 (the real project changed in the same places): EnterWorktree,
     run `git merge <target branch from .kit/target-branch>`, resolve the
     conflicts keeping both intentions, `kit test`, `kit save`, ExitWorktree
     (keep), `kit merge <name>` again.
   - Exit 4 (tests fail) or 6 (docs error): EnterWorktree, fix it, save, retry.
   - Exit 7 (real project has unsaved changes): tell the owner and offer
     `kit save --main "..."`, then retry.
5. After a successful merge:
   - Database change in the spec: explain it in one or two lines, then ask
     before applying it, following "Applying database changes" in AGENTS.md.
   - New settings: tell the owner the exact key names to add with `nano .env`.
   - Restart needed and no `scripts/after-merge.sh`: tell the owner the
     restart command from AGENTS.md and offer to run it.
6. End with one short message: done, the docs link (`kit docs url`),
   "to undo, say: undo the last feature", and "a new task is cheaper in a fresh
   session (/clear)".

## Undo (when the owner asks)
Find the merge with `git log --merges --oneline -n 5` in the real project,
confirm which one in one line, then run `git revert -m 1 <hash>` (asks
permission) and `kit docs build`.
