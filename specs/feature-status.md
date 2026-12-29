# True status of every feature: kit features

Status: ready to merge
Size: normal
Database change: no
New settings (.env keys): none
Restart needed after merge: no

## Goal
The owner, 2026-12-28: statuses are wrong, "can we improve the kit for this?". A spec keeps saying
"ready to merge" for ever after its merge. `kit features` says where each
feature really stands: in progress, waiting for the owner, merged but to publish, live, undone. The
future ideas dashboard will read the same answer (`--json`).

## Not doing
- No change to old specs: their `Status:` line stays as it is and is no longer the source.
- No dashboard, no web address serving the list, no idea numbers (later features).
- `PUBLISH` is not turned on in any project here: it is one line in the project's own `.agentkit`.
- The missing lock in `kit merge` is a separate feature.

## Assumptions
- Git is the only source for finished features: the merge `Feature: <name>` made by `kit merge`, and
  `git revert` for an undo. The `Status:` line counts only while a work copy is open.
- A merge is live at once, except in projects that say otherwise in `.agentkit`:
  `PUBLISH=push` (live once pushed to GitHub) or `PUBLISH=manual` (live once the owner's deploy ran
  `kit published`).

## Current situation
`kit status` lists only open work copies. Nothing reads the merges. `kit merge` doesn't touch the spec.

## Changes
- `lib/features.mjs` (new): `readFeatures(main)` and the text / `--json` output. Reads only.
- `bin/kit`: `kit features [--all] [--json]`, `kit published`; help.
- `claude/skills/feature/SKILL.md`: `Status: plan ready` while the plan question waits, so "waiting
  for you" is right for the plan too.
- `codex/AGENTS.md`: the same three statuses for features built with Codex.
- `claude/settings.json`: `kit features` allowed, `kit published` asks (only the owner's deploy says so).
- `README.md`: the commands and the `PUBLISH` setting.

## Tasks
1. States from Git (live, undone, done again, rebuilt), test first.
2. States from open work copies, test first.
3. `PUBLISH=push` / `manual` and `kit published`, test first.
4. Command output, settings, skill, README, test first.

## Test plan
`tests/test-features.mjs`: throwaway git projects driven by the real `kit` commands. No network: the
"GitHub" of the push test is a bare folder.

## Try it
1. In any project: `kit features` -> finished features are under "Live", with their date.
2. `kit features --json` -> the same, for a program.

## Acceptance checks
- [x] Merged = live with its date, undone, done again, rebuilt under the same name: tests 1-4.
- [x] Open work copies: in progress, or waiting for the owner on the plan or the merge: tests 6-8.
- [x] `PUBLISH=push` and `PUBLISH=manual`, wrong value refused: tests 9-14.
- [x] Read-only on the project: test "kit features changes nothing in the project".
- [x] Tried read-only on the real histories of six projects: the only features not live are two
      undone ones and one saved without a merge.
- [x] `kit test`: 153 tests, 153 pass.

## After the merge (owner)
1. Push the kit to GitHub: the 00:35 sync brings it to the other containers.
2. A project with its own deploy script: `PUBLISH=manual` in `.agentkit`, `kit published` as the
   script's last line, and one `kit published` by hand (before it, everything shows "to publish").
3. A project published by a push: `PUBLISH=push` in `.agentkit`.
