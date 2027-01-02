# The "to publish" label clears by itself once the work is published

Status: building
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
- Asking GitHub each time the features are listed: what git knows here is enough.

## Changes
- `lib/features.mjs` `checkedLive()`: with `PUBLISH=push` or `manual`, a handover note "to publish" counts only until git shows the
  version as published; then the feature is live, not checked yet. Without that setting (the owner restarts something) nothing changes.
- `.agentkit` (new): `PUBLISH=push` for the kit itself.

## Try it
1. After the next push of the kit, its last feature is no longer "Merged, to publish".

## Acceptance checks
- [x] The label clears by itself after a push and after `kit published`. proof: tests "published by a push...", "a separate publication..."
- [x] A restart left to the owner still shows "to publish". proof: test with "the owner restarts it" in tests/test-iterate-merge.mjs
- [x] `scripts/test.sh` passes. proof: `kit test`

## Review

## Undo
`git revert -m 1 <merge>`. No data to recover.

## Handover
**Decisions I need to make**: none, except pushing the kit to GitHub.
**How to try it**: push; the label clears.
**What was built**: the "to publish" label clears by itself once the work is published.
**What each pass improved**: one pass, see Review.
**Open issues and suggestions**: a push to an address typed by hand is seen only after the next `git fetch`.
