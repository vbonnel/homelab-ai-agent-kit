# What each review pass achieved, and what it used

Status: building
Improves: iterate
Plan approved: by the agent, 2027-01-01
Size: normal
Database change: no
New settings (.env keys): none
Permission: none needed
Restart needed after merge: no

## Request
"Can you make sure the iterate feature developed is not using an excessive amount of token? I want to make sure
that we are following best practices regarding token usage & token optimization in the agent kit, especially since
we might use various passes. If we are using several passes, always show what was achieved in every pass so that we
can see if that was a proper usage of tokens."

## Goal
Every finished feature says what each review pass found, who found it, whether it was worth it and its share of the
tokens. The review passes read less without checking less.

## Not doing
- A limit that stops a feature at some number of tokens: it would stop work half done.
- A cheaper model for the main agent or for `/code-review`: the code review found the most in the feature that was measured.
- Turning off the tools that Remote Control adds to a session: some sessions use them.

## Assumptions
- Measured on one real session with three features: the result reviews were 27 % of it, all
  helpers 31 %. Before `iterate`, a feature used about a quarter less. Not excessive; the waste was in two
  security helpers with every tool on the biggest model, in a whole diff read by every reviewer, in pictures
  looked at two or three times.
- Findings are written once, in the plan, in a form the kit can read. Counts given by hand are still accepted when they agree.
- Tokens come from the session files of Claude Code and Codex. Their format is internal: not readable means "not measured",
  never an error.
- Amounts are at list prices and say so. Codex: shares only.
- No team check for this plan: it comes from measurements already made, and the result is reviewed.

## Current situation
`lib/iterate.mjs` keeps counts given by hand (`--fixed`, `--remaining`); who found what is lost, and so is the cost. The
built-in `security-review` skill stops in a project without a remote, and the fallback was a general helper.

## Changes
- `lib/tokens.mjs` (new): `measure(sessions, steps)`, `sessionHere()`.
- `lib/pass-report.mjs` (new): reads the finding lines, the verdict, the lines for the owner, the numbers per reviewer.
- `lib/iterate.mjs`: notes the session; `end` reads the findings from the plan and refuses missing or contradictory ones;
  `end`, `status`, `handover` and the evidence page show them with the tokens; `stats` adds tokens and reviewers; a long
  change is split into code, tests and docs; the brief names `REVIEW.md`.
- `claude/agents/kit-security-reviewer.md` (new); the three others: `effort`, `maxTurns`, what to read.
- Skills `iterate` and `feature`, `spec-template.md`, `claude/CLAUDE.md`, `codex/AGENTS.md`, `README.md`, `kit doctor`.

## Tasks
1. Tokens from session files + tests with made-up files.
2. Findings, verdict, report + tests.
3. Split changes + test.
4. Security reviewer, skills, README + contract tests.

## Test plan
`tests/test-iterate-report.mjs` (new), the helper of the iterate tests writes finding lines, `tests/test-workflow.mjs` for
the texts. Session files are made up in a temp folder: the real ones are never read by a test.

## Try it
1. Finish any small feature with `/feature`. Part 4 of the answer names each pass, each problem with who found it, and
   the share of the tokens.
2. Run `kit iterate stats` in a project: it has a line for the tokens and one for each reviewer.

## Acceptance checks
- [ ] Every pass shows what it achieved.
- [ ] The passes read less without checking less.
- [ ] Nothing breaks when tokens can't be counted.
- [ ] `scripts/test.sh` passes

## Team check
None: see Assumptions.

## Review

## Undo
`git revert -m 1 <merge of "Feature: iterate-tokens">`, then `kit update` in each container. Records written meanwhile keep
fields that the older version ignores. No data to recover.

## Handover
**Decisions I need to make**: none, except pushing the kit to GitHub.
