# Idea numbers: a feature remembers the idea it came from

Status: ready to merge
Size: small
Database change: no
New settings (.env keys): none
Restart needed after merge: no

## Goal
An ideas dashboard gives each idea a number and sends it with the request: `/feature [W-17] ...`.
The feature keeps that number, so the dashboard can show where the idea stands (waiting for the
owner, in progress, live) without anyone linking them by hand.

## Not doing
- No dashboard in the kit: any program that reads `kit features --json` can use the number.
- Nothing changes for a request without a number.

## Changes
- `claude/skills/feature/SKILL.md`, step 2.3: a request that starts with `[W-17]` gives the line
  `Idea: W-17` right under `Status:`; the number is not part of the name or the title.
- `claude/skills/feature/spec-template.md`: the optional line.
- `codex/AGENTS.md`: the same rule for Codex.
- `lib/features.mjs`: `idea` in each feature that has one (`--json` and the text list). For an undone
  feature the spec is gone from the project: its title and number are read from its merge in git.
- `README.md`: the line in the commands table.

## Try it
1. In any project: `/feature [T-1] <a small change>`. After the plan, `kit features` shows `[T-1]`
   next to it. (auto: "a feature keeps the number of its idea")

## Acceptance checks
- [x] open, merged and undone features give their `idea`; none when the spec has no such line (test: "a feature keeps the number of its idea: open, live, undone")
- [x] something that is not a number in `Idea:` is ignored (test: "no idea without a number in the spec")
- [x] `scripts/test.sh` passes (163 tests)
