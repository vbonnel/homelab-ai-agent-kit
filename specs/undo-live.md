# Undo puts the live app back too, not only the code

Status: merging
Idea: H-8
Plan approved: by the agent, 2027-01-01
Size: normal
Database change: no
New settings (.env keys): none
Permission: none needed
Restart needed after merge: no

## Request
"[H-8] Undo puts the live app back too, not only the code

As a homelab owner I want "undo the last feature" to bring back the app I had before, live, so that I can let
features merge by themselves and still go back with one sentence.

Today, on version 230d8a5: only `kit merge` runs scripts/after-merge.sh. The undo in the /feature skill runs `git revert`
and rebuilds the docs, nothing else. Tried in a throwaway project whose after-merge.sh copies the app to a live folder: the
code went back, the live folder kept the new version, and `kit features` said "undone".

What I want
- After an undo, the live app is the earlier version again, and you looked at it before you say so.
- When that fails, or when the project is published by a separate step, say it plainly. "Undone" is never shown while the
  live app still has the feature, neither in your message nor in `kit features`.
- Putting an undone feature back works the same way.
- It works the same with Claude and with Codex.

What must not change
- The undo of the code: `git revert`, nothing removed from the history.
- My real data: an undo never touches it. When the feature changed data, tell me what stays changed.
- Pushes and deployments stay mine.

Proof: a test with that throwaway project: after the undo, the live folder has the old version. A second test where
after-merge.sh fails during the undo.

This repository is public: no private name or address in it."

## Goal
One sentence of the owner takes a feature out of the code and out of the live app. The kit says "undone" only after
somebody looked at the live app.

## Not doing
- Recovering data that a feature changed: said to the owner, never done by the undo.
- Pushing, deploying, or restarting what AGENTS.md leaves to the owner.
- Running the project's tests in the real project at an undo (they belong to work copies, with safe settings).
- Solving an overlap with later work by itself: the undo stops, nothing is changed, and says so.

## Assumptions
- Two commands, used by Claude and by Codex: `kit undo <name>` and `kit redo <name>`. The same `git revert` as today.
- The name is needed. Without one the command only says which feature is the last one: an undo that was cut short and
  asked again must not take a second feature out.
- They run without a permission question, like `kit merge`: the owner's sentence is the go-ahead ("with one sentence"), and
  each one can be turned around by the other. The skill allows them only on the owner's word.
- scripts/after-merge.sh is the project's own way to go live, so the undo runs it too, the version that is in the code after the undo.
- A feature whose plan does not clearly say `Database change: no`: that script might change data again. The command stops before it changes
  anything, until the agent has read the script: `--script-safe` (it changes no data) or `--code-only` (it does: not run).
- A feature that was improved after feedback (`x`, then `x-2`) has one merge for each round. They go out newest first (the kit refuses
  another order) and come back oldest first. The kit says what is still in. "Undo the last feature" means all its rounds;
  "undo the last change" means the newest one: the skill says so.
- Until somebody has looked, an undo is listed as "to finish", not as undone.
- An undo made by hand (`git revert` without the kit) in a project with a live step is "to finish" too. Features merged before
  the kit kept records stay as they are shown today: nobody knows more about them.

## Current situation
- `bin/kit` `cmd_merge`: revert is not there; docs build and after-merge.sh are its step 6.
- `lib/features.mjs` `readMerges`: knows undo and redo from "This reverts commit <hash>"; `finished`: `undone`, or `to-publish` with
  `undone: true`; `checkedLive` is skipped for an undone merge.
- `lib/iterate.mjs`: record `.kit/iterate/<name>.json`, `handover --live ...` for a merge only.
- `claude/skills/feature/SKILL.md` "Undo"; `codex/AGENTS.md` does not mention the undo.

## Changes
- `bin/kit`
  - `go_live <main>`: docs build and scripts/after-merge.sh, taken out of `cmd_merge`, which uses it. Same behaviour.
  - `cmd_undo`, `cmd_redo` -> `cmd_turn undo|redo <name> [--script-safe|--code-only]`: from the real project only; the merge's lock (exit
    11), no unsaved changes (7); then
    - to do: `git revert` (`-m 1` for a merge, the undo's version for a redo). Overlap: taken back, files named, exit 3.
    - done in the code already, live not confirmed: only the live step runs again, no second revert.
    - looked at and found wrong: the live step runs again too. The stop for changed data counts here as well.
    - done and confirmed: says so, changes nothing.
    - live step: `go_live`; script fails: exit 13 and "NOT LIVE". No script: says that nothing put the app live;
      the feature brought the script itself, so it is gone now: "NOT LIVE", exit 13. The feature changed the script: said.
    - prints what stays changed in the data, from the plan that was merged, a restart the plan names, and the next step (look, then handover).
  - `UNDO:` lines name `kit undo`; "merged, then undone" names `kit redo`; help; `turning` is internal.
- `lib/features.mjs`: `readMerged(main)` exported (finished features, without open work copies over them). Undone or put back: the record's
  entry for exactly that version decides:
  - script failed, or looked at and not good: `waiting`/`blocked`, with `undone: true` for an undo;
  - not looked at: `to-publish`, `undone: true`, `unchecked: true`, also when the separate publishing step was done since;
  - looked at, and a restart or a deployment of the owner is still to come (`--live to-publish`): `to-publish`, `undone: true`;
  - looked at and good (`ok`), or nothing runs from the project (`none`, refused when the merge had a live step): `undone`;
  - never published at all (PUBLISH): `undone` at once, the live app never had it.
  Put back: as a merge (`live`, `unchecked` until looked at, blocked when it failed).
  - Text: a group of its own, "Undo to finish"; the word undone only for the finished ones.
- `lib/iterate.mjs`: `turns` in the record (version, undone, when, script's exit code, check). `turning` tells `kit undo` what to do;
  `note <name> turned|turn-after`; `handover <name> --live ...` after an undo or redo notes the check there, with the same refusals, and prints
  the facts: what runs, what stays changed in the data, how to turn it around. `pending` and `stats` know an undo; a failed undo never
  counts as a merged feature (feedback, "already merged").
- `claude/skills/feature/SKILL.md` "Undo" (the homelab docs message goes only after the look), `codex/AGENTS.md` (points to it), `spec-template.md`, `claude/settings.json`, `codex/agent-kit.rules`,
  `init-project` (template after-merge.sh: also run at an undo, never a step that changes data), `README.md`.

## Tasks
1. `lib/features.mjs`, `lib/iterate.mjs`, `bin/kit` + `tests/test-undo.mjs`, tests first.
2. Skill, Codex rules, permissions, template, README + tests that they say the same.

## Test plan
`tests/test-undo.mjs` and `tests/test-undo-safe.mjs`, with the real kit commands on throwaway projects in a temp folder, no network, own ports (44000+). The
project of the request: after-merge.sh copies app.txt to a live folder next to the project.
- undo: the live folder has the old version, the history keeps both, not "undone" before the look, "undone" after it.
- after-merge.sh fails during the undo: exit 13, never "undone", then run again and finished without a second revert.
- redo, also when it fails; PUBLISH=manual and push; no script; `git revert` by hand; database change: stops, `--code-only`, `--script-safe`.
- improvements: newest first, and back oldest first. The look finds a problem after a script that worked: run again.
- overlap (undo and redo), unsaved changes, unknown name, no name, another merge running: nothing changed.
- an older record, a feature without a record, an open work copy with the same name.

## Try it
With a small, harmless feature.
1. In a project whose app is live, say "undo the last feature". You should see: what was taken out, that the earlier version is live again
   and how that was checked, and what stays changed in your data. (auto: "undo: the live folder has the old version, and it is undone once somebody looked")
2. Ask "where do my features stand?": it is under Undone.
3. Say "put it back": the feature is live again, said the same way. (auto: "put back: the feature is live again, said the same way, also when that fails")

## Acceptance checks
- [x] After an undo the live folder has the old version, and the history keeps the merge and its undo. proof: test "undo: the live folder has the old version, and it is undone once somebody looked"
- [x] "Undone" is shown only after somebody looked at the live app and said how. proof: same test, and "cut short after the code was changed", "a revert by hand in a project with a live step is not called undone"
- [x] after-merge.sh fails during the undo: said plainly, `kit features` does not say undone, and it can be finished later. proof: test "after-merge.sh fails during the undo: said plainly, never "undone", finished later without a second revert"
- [x] Published by a separate step: said plainly, and not "undone" before that step; nothing is pushed or deployed. proof: tests "published by a separate step: not undone before it, and the kit neither pushes nor deploys", "published by a push"
- [x] Putting it back works the same way. proof: test "put back: the feature is live again, said the same way, also when that fails"
- [x] Claude and Codex have the same steps and the same permissions for it. proof: test "Claude and Codex: the same steps, the same permissions, and no bare git revert"
- [x] Unless the plan clearly says `Database change: no`, undo and redo stop with nothing changed or run until `--script-safe` or `--code-only` is given; the output says what stays changed. proof: tests "a feature that changed data: nothing runs before the script was read", "no change of data in the plan is said"
- [x] `scripts/test.sh` passes. proof: `kit test`: all pass

## Team check
- Product: an undo whose restart or deployment is still yours stays "to finish", never "undone"; the homelab docs are told only after the look.
- Architect: the feature that brought the live step itself takes it away at the undo: that is "not live", not "nothing to do".
- Architect: after you deploy an undo, somebody still looks before it is called undone.
- Architect: a feature you had improved goes out round by round, and the kit says what is still in.
- QA: a failed undo is never taken for a feature that is in; a look that finds a problem lets the live step run again.

## Review
- P1 | significant | fixed | code | A feature improved a second time after an undone improvement could never be taken out | test "improved again after an undone improvement: the same name twice, and it can still go out"
- P1 | significant | fixed | code | A feature from before the project had a live app was called undone although the live step had been left out | test "a script that the project got later puts the feature live too; one that was removed later is no failed undo"
- P1 | significant | fixed | code | When the plan said nothing clear about data, the live step ran before anybody had read it | test "no change of data in the plan is said; without a clear no, the script has to be read first"
- P1 | significant | fixed | code | After a failed undo in a project with its own publishing step, the kit named a next step that it then refused | test "a live step next to a separate publication: a failure names a step that is possible, and the script counts before the first publication"
- P1 | significant | fixed | code | An undo was called failed for a wrong reason when the live step had been removed on purpose, later | test "a script that the project got later puts the feature live too; one that was removed later is no failed undo"
- P1 | significant | fixed | code, architect | The kit could say that somebody had looked at the live app when nobody had | test "a feature without a record, and one whose name is open again"
- P1 | significant | fixed | architect | An undo cut short at the wrong moment showed as undone, a put-back as live | test "cut short after the code was changed: to finish, also without a live step, and for a put-back"
- P1 | significant | fixed | qa | The agent had no words for a put-back, nor for a project where nothing runs: you could have been told the opposite | test "Claude and Codex: the same steps, the same permissions, and no bare git revert"
- P1 | significant | fixed | qa, architect | An undo made by hand and then published showed as undone before anybody had looked | test "by hand in a project that is published by a step: still not undone before a look"
- P1 | minor | fixed | qa | A live step in a project that was never published was not counted as live | test "a live step next to a separate publication: a failure names a step that is possible, and the script counts before the first publication"
- P1 | minor | fixed | qa | The agent was not told to finish an undo that was cut short before taking out another feature | the word "Not finished yet" in the skill, checked by the test "Claude and Codex"
- P1 | minor | fixed | code | One damaged note file stopped the list of all features | test "a feature without a record, and one whose name is open again"
- P1 | minor | fixed | code | The status of a feature that was taken out still said "done" | test "the evidence page and the numbers follow"
- P1 | minor | fixed | architect | Reminders about an old undo by hand never ended | they stop after a week, as for merges; `kit features` still lists it
- P1 | minor | left | qa | Features undone by hand before the kit kept records stay "undone" without a look | nobody knows more about them, and flagging all old ones would be noise; `kit undo <name>` checks one again

## Undo
`git revert -m 1 <merge>` in the kit, then push it and update the machines. No data to recover: the records get one more list,
which an older kit ignores.

## Handover
**Decisions I need to make**: none for the feature. Pushing the kit to GitHub stays yours: the other machines get it after that.
**How to try it**: see "Try it", in a project whose app is live, with a small harmless feature.
**What was built**: "undo the last feature" takes the feature out of the code and puts the earlier app live again; "put it back" does the
opposite. It is called undone only after somebody looked at the live app; until then `kit features` lists it under "Undo to finish" or
"Blocked". Your data is not touched, and you are told what stays changed. The same commands and rules for Claude and Codex. Both may run
them without a permission question, only when you ask for an undo.
**What each pass improved**: see Team check and Review.
**Open issues and suggestions**: features undone by hand before the kit kept records stay "undone" without a look. An existing
scripts/after-merge.sh that also changes data should lose that step: an undo runs the script again.

## Implementation notes
The repository is public: no private name or address. Comments in the style of the files.
