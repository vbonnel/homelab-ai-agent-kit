# Two features that finish together stay safe

Status: ready to merge
Size: small
Database change: no
New settings (.env keys): none
Restart needed after merge: no

## Goal
`kit merge` tests a feature on top of the live version, then merges. Nothing checked that the live version was still
the same after the tests, so two features could go live together untested. A failed restart after a merge was only a
small warning. (Homelab audit of 2026-12-28, step 7; the owner's go-ahead for this step: 2026-12-29.)

## Changes
- `bin/kit` `cmd_merge`: a lock per project (`.git/kit-merge.lock`, `flock`): a second merge waits, `KIT_MERGE_WAIT`
  seconds (1800), then exit 11. The version that was tested is the one merged; when the project or the work copy
  changed meanwhile, test again, 3 times at most, then exit 12. Unsaved changes that appear during the tests: exit 7.
  `scripts/after-merge.sh` fails: "MERGED, BUT NOT LIVE", exit 13.
- `claude/skills/feature/SKILL.md`, `README.md`: what the new codes mean.
- `tests/test-merge.mjs`: new.

## Try it
1. Nothing to do: merges look the same. With two at once, the second says it waits.

## Acceptance checks
- [x] Two merges at once that only work apart: one is merged, the other refused by its tests
- [x] The tests of `tests/test-merge.mjs` fail on the old `kit` and pass on the new one
- [x] `scripts/test.sh` passes
