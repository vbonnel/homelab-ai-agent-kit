# The kit is one project again, not one per machine

Status: merging
Improves: iterate-tokens-2
Plan approved: by the agent, 2027-01-01
Size: small
Database change: no
New settings (.env keys): none
Permission: none needed
Restart needed after merge: no

## Request
"I can see the agent kit everywhere like it was different projects. Why? There should be only one project!"

## Goal
A machine that only uses the kit shows its own projects, not the kit.

## Cause
iterate-tokens-2 added an `.agentkit` to the kit's repository. Every machine has a copy of the kit, and tools that look for
projects take every folder with an `.agentkit`.

## Changes
- `.agentkit` leaves the repository and is in `.gitignore`: the machine where the kit is developed keeps its own, with
  `PUBLISH=push`.
- A test refuses an `.agentkit` in the repository.
- Right after the merge, before the handover: the merge deletes the file on the machine where the kit is developed, so it is
  written there again (`PUBLISH=push`), now as a local one.

## Try it
1. After the update of the machines, the kit is listed once.

## Acceptance checks
- [x] The repository has no `.agentkit`, and a local one is ignored. proof: test "the kit brings no .agentkit to the machines..."
- [x] The update removes the file from a machine's copy. proof: tried with a copy of the version before, then `git pull --ff-only`
- [x] The "to publish" label still clears by itself. proof: tests "PUBLISH=push..." and "published by a push..."

## Review
- P1 | significant | fixed | qa | The merge deletes the settings file where the kit is developed, and writing it again was in no plan: this fix would be called live before its push | a step in "Changes", done right after the merge
- P1 | minor | wrong | qa | A project first seen while the kit was listed next to it could keep another name | no project was new in that time, every one has its name from before
- P1 | minor | wrong | qa | A machine that is off could keep the kit listed until it is read again | the only one that is off was never listed with the kit

## Undo
`git revert -m 1 <merge>`. No data to recover.

## Handover
**Decisions I need to make**: none, except pushing the kit to GitHub.
**How to try it**: see "Try it".
**What was built**: the kit is listed once again.
**What each pass improved**: see Review.
**Open issues and suggestions**: none.
