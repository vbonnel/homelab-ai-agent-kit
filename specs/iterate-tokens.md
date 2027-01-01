# What each review pass achieved, and what it used

Status: review pass 1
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
- [x] Every pass shows what it achieved: what was wrong, who found it, fixed or not, worth it or not, its share of the
  tokens; in the handover, on the evidence page, in `kit iterate status`. proof: tests "each pass says what was wrong...", "a
  second pass says what became of the problem it ran for", "tokens: counted from the session files..."; tried on a real session
  with three features, whose total was the same as counted by hand
- [x] The passes read less without checking less. proof: tests "a long change is split..." (what runs or instructs stays in the part
  every reviewer reads), "every reviewer agent can only read, and has a limit"; the security review is kept, with an agent that
  starts at a quarter of the size
- [x] Nothing breaks when tokens can't be counted. proof: test "session files that are missing or unreadable never stop anything"
- [x] `scripts/test.sh` passes. proof: `kit test`, all files

## Team check
None: see Assumptions.

## Review
- P1 | significant | fixed | qa | A problem repaired in pass 2 was still told as broken under pass 1 | test "a second pass says what became of the problem it ran for"
- P1 | significant | fixed | code, qa | A problem written slightly out of form was dropped without a word, and the feature could be merged with it | test "the words of a verdict, and how a line is read"
- P1 | significant | fixed | code | When one session worked on two features, one got the tokens of the other | test "tokens: two features in one session..."
- P1 | significant | fixed | qa, code | Instructions for agents and code in the docs folder went in the part that most reviewers don't read | test "a long change is split..."
- P1 | significant | fixed | code | The cost of the check of the plan included other helpers | test "tokens: counted from the session files..."
- P1 | minor | fixed | qa | Blocked work did not say where the passes' results come from | `kit iterate status` has the same lines; test "tokens: two features in one session..."
- P1 | minor | fixed | qa | The words were short names that only an agent knows ("qa", "alone") | test "each pass says what was wrong..."
- P1 | minor | fixed | qa | A reviewer stopped by its limit could be told as "found nothing" | the iterate skill says what to do; test "the passes: one line per finding..."
- P1 | minor | fixed | code | For Codex the work before the first command was not counted | test "tokens of a Codex session..."
- P1 | minor | fixed | code | Automatic notices counted as a message of the owner | test "tokens: a notice of a background task..."
- P1 | minor | fixed | code | A copied session counted twice, and older models had the price of the newest | test "tokens: each kind has its own weight..."
- P1 | minor | fixed | code | A finding on two lines, or with "||" in its proof, was cut | test "the words of a verdict, and how a line is read"
- P1 | minor | left | qa | For Codex there is no share for each reviewer, and one started with `codex exec` is not counted | its files don't say who a helper is; the README says so

## Undo
`git revert -m 1 <merge of "Feature: iterate-tokens">`, then `kit update` in each container. Records written meanwhile keep
fields that the older version ignores. No data to recover.

## Handover
**Decisions I need to make**: none, except pushing the kit to GitHub.
**How to try it**: finish any small feature; part 4 of the answer names each pass, each problem and its share of the tokens.
**What was built**: each pass says what it found, who found it, whether it was worth it, and what it used. Reviewers read less.
**What each pass improved**: one pass, see Review.
**Open issues and suggestions**: for Codex, shares only, its helpers together.
