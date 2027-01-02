# The kit's tests clean up after themselves

Status: ready to merge
Plan approved: by the agent, 2027-01-02
Size: small
Database change: no
New settings (.env keys): none
Permission: none needed
Restart needed after merge: no

## Request
"yes do all that. but do the 3 fixes yourself instead of making them as ideas" (the owner, 2027-01-01). Found while doing them: the
second one runs the tests more often, and each run left hundreds of throwaway projects in /tmp. Where /tmp is memory, that adds up.

## Goal
A test run of the kit leaves nothing behind.

## Changes
- `scripts/test.sh`: the throwaway projects go into one folder (`TMPDIR`) that is removed at the end, also when a test fails.
  To look at the folder of a failing test: `node --test tests/<file>`, which removes nothing.
- `tests/test-own-tests.mjs` (new, 2 tests, each seen to fail first).

## Try it
Nothing to open.

## Acceptance checks
- [x] A run leaves nothing behind, also when a test fails; a failing test still fails the run, and a good one stays good.
  proof: tests "the throwaway projects of the tests are gone after the run…" and "a good run stays good…"; one whole run left 174 folders
  with the earlier script, 0 with this one
- [x] `scripts/test.sh` passes. proof: `kit test`, and `kit test --before` with the earlier script

## Review
- P1 | minor | fixed | qa | When the clean-up itself failed, a good test run counted as failed: a merge could be refused for no reason | test "a good run stays good when its folder can't be removed"
- P1 | minor | fixed | qa | On a Mac, the new test did not notice a missing clean-up | the clean-up taken out on purpose: the test fails, there too

## Handover
**Decisions I need to make**: None.
**How to try it**: nothing to do, it only concerns the kit's own tests.
**What was built**: a test run of the kit removes its throwaway projects when it ends. Before, each run left about 170 of them in /tmp,
which is memory in some containers.
**What each pass improved**: see the facts of the kit.
**Open issues and suggestions**: the folders of earlier runs stay until the next restart of the container; a run stopped by force still leaves its own.

## Undo
`kit undo tests-leave-nothing`. No data to recover.
