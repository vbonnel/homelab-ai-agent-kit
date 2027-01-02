# The kit's tests clean up after themselves

Status: building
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
- `tests/test-own-tests.mjs` (new, seen to fail first).

## Try it
Nothing to open.

## Acceptance checks
- [ ] A run leaves nothing behind, also when a test fails; a failing test still fails the run.
- [ ] `scripts/test.sh` passes

## Review

## Undo
`kit undo tests-leave-nothing`. No data to recover.
