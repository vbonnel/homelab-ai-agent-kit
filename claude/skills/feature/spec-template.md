# <Title in plain words>

Status: planning
Idea: <only when the request starts with an idea number, e.g. [W-17]: W-17. Otherwise leave this line out>
Improves: <only for feedback on a finished feature: its name. Otherwise leave this line out>
Plan approved: <by the agent, date>
Size: small | normal
Database change: no | yes - <what changes, and how it is applied>
New settings (.env keys): none | KEY_NAME - <what it is for>
Permission: none needed | <what the owner allowed, in their words, and the date, e.g. 2027-01-31; or "AGENTS.md: <the rule that allows it, word for word>">
Restart needed after merge: no | yes - <which service>

## Request
<The owner's words, unchanged. No secret; in a public repository, no private name or address.>

## Goal
<What the owner wants, in 1-3 sentences. What will be different afterwards.>

## Not doing
<What is explicitly out of scope, to avoid over-building.>

## Assumptions
<Normal size only. What you decided that the request didn't say (1-5 lines), and what you chose
for the team check's DECISION lines.>

## Current situation
<Normal size only. The relevant files and how they work today.>

## Changes
<File by file. Be exact: file path, function/class, new behaviour, edge cases.>
- `path/to/file.py`: ...
- `specs/backlog.md`: tick `<name of the line>` <only when this feature builds a line of it>

## Tasks
<Normal size only. In order; each one small, with the test that proves it, e.g.
1. `server/x.ts` `nextWeek()` + unit test "nextWeek skips to Monday" (test first)
2. `web/src/Preview.tsx` switch + browser test "weekend first on phone and desktop">

## Test plan
<Which tests, what they check: unit (logic, written first), API, browser (desktop and phone, when
the project has browser tests), what existing tests already cover. How they avoid the real
database and outside services, and use their own ports (KIT_PORT_BASE), per AGENTS.md.>

## Try it
<For the owner, on the real app after the merge, 1-2 minutes. 1-5 steps, each saying what they
should see. At the end of a step: (auto: <test name>) when a test does it too, (not tried: <why>) when
it can't be done before the merge.>
1. <Open ..., do ..., you should see ...>

## Acceptance checks
<One for each thing asked. Ticked only with its proof next to it (a test name, a command and its
result, or a screenshot file): "- [x] running X with Y gives Z. proof: test 'x with y'".>
- [ ] <Something checkable: "running X with Y gives Z">
- [ ] `scripts/test.sh` passes

## Team check
<Normal size only, after the reviewers: what changed because of whom, in 2-6 lines, in the owner's words.>

## Review
<At the final check, one line for each finding, in this form (the kit reads it):
- P1 | significant or minor | fixed, left or wrong | who found it | what was wrong, in the owner's words | the proof (left or wrong: why)>

## Undo
<The way back: `kit undo <name>`, and what else: data that stays changed and how to recover it, a service to restart.>

## Handover
<Before the merge. The five parts for the owner: Decisions I need to make / How to try it / What was
built / What each pass improved / Open issues and suggestions. Not the merge's own result: the kit
adds it to the evidence page.>

## Homelab docs
<Only when `kit homelab-docs` names a session: `none` (most changes), or the message to send after
the merge.>

## Implementation notes
<Anything else: style to follow, traps to avoid, files not to touch.>
