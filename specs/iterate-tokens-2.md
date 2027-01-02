# The "to publish" label clears by itself once the work is published

Status: merging
Improves: iterate-tokens
Plan approved: by the agent, 2027-01-01
Size: small
Database change: no
New settings (.env keys): none
Permission: none needed
Restart needed after merge: no

## Request
"Why do I have this task I can't merge? Is it already published?" The label said "Merged, to publish" after the push. "Yes, fix this."

## Goal
A feature said to be "to publish" becomes live as soon as it is published, without an agent correcting its note.

## Not doing
- Asking GitHub each time the features are listed: only while a merge waits for a push, every 5 minutes at most.

## Changes
- `lib/features.mjs` `checkedLive()`: with `PUBLISH=push` or `manual`, a handover note "to publish" counts only until git shows the
  version as published; then the feature is live, not checked yet. A note written after the publishing step (the owner restarts
  something) still counts: `lib/iterate.mjs` `handover()` notes which one it is.
- `lib/features.mjs`, `kit features`: a push to an address typed by hand is seen too (`git fetch`).
- `.agentkit` (new): `PUBLISH=push` for the kit itself.

## Try it
1. After the next push of the kit, its last feature is no longer "Merged, to publish".

## Acceptance checks
- [x] The label clears by itself after a push and after `kit published`. proof: tests "published by a push...", "a separate publication...", "PUBLISH=push: a push to an address typed by hand..."
- [x] A restart left to the owner still shows "to publish". proof: tests "a restart that is the owner's...", "published by a push..."
- [x] `scripts/test.sh` passes. proof: `kit test`

## Review
- P1 | significant | fixed | qa | A push with an address typed by hand, the way the owner does it, did not clear the label | test "PUBLISH=push: a push to an address typed by hand..."
- P1 | significant | fixed | qa | A restart left to the owner after the publishing step was shown as live | test "published by a push..."
- P1 | minor | left | qa | A label that cleared by itself says "live result not checked yet" in `kit features` until somebody checks it | it is true, and the dashboard does not show it
- P1 | minor | wrong | qa | A settings file already in a machine's kit folder could stop its update | looked at every machine: none has one

## Undo
`git revert -m 1 <merge>`. No data to recover.

## Handover
**Decisions I need to make**: none, except pushing the kit to GitHub.
**How to try it**: push; the label clears.
**What was built**: the "to publish" label clears by itself once the work is published.
**What each pass improved**: one pass, see Review.
**Open issues and suggestions**: after a push to an address typed by hand, the label can take 5 minutes to clear.
