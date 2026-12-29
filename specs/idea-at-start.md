# Idea numbers: known from the first step

Status: ready to merge
Size: small
Database change: no
New settings (.env keys): none
Restart needed after merge: no

## Goal
An ideas dashboard follows a feature by the number of its idea. The number was only in the plan, which
is written minutes after the start: until then the idea looked as if nobody had started it.

## Changes
- `bin/kit`: `kit start <name> --idea W-17` keeps the number in `.kit/idea` of the work copy (never saved
  in git). A text that is not a number is left out with a warning; the work goes on.
- `lib/features.mjs`: an open feature has that number until its spec gives one.
- `claude/skills/feature/SKILL.md`, `codex/AGENTS.md`: give the number at the start.

## Try it
1. In any project: `/feature [T-1] <a small change>`. As soon as the work copy exists, `kit features`
   shows `[T-1]` next to it. (auto: "the number given at the start counts before the spec is written")
