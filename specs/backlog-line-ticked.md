# A backlog line that gets built is ticked

Status: ready to merge
Size: small
Database change: no
New settings (.env keys): none
Restart needed after merge: no

## Goal
A line of `specs/backlog.md` that `/feature` builds stays open today, and the feature often has another
name, so nobody can see that the idea is done. From now on the feature takes the name of the line and
ticks it before the merge, and the docs page of next ideas follows.

## Changes
- `claude/skills/feature/SKILL.md`:
  - Step 1: before choosing a name, look in `specs/backlog.md` for an open line that asks for the same
    thing, also in other words. The feature takes that line's short name; a line without a short name:
    choose one as usual.
  - Step 2: the spec's Changes name the line, so that `continue` and the final check know about it.
  - Step 4: the docs page of next ideas (when the site has one) is brought up to date, the way that page
    already treats finished ideas.
  - Step 5: tick the line (`- [x]`) in the work copy, before `ready to merge`. Several lines built: tick
    each. Only a part built: the line stays open, says what is left and gets a new short name.
- `claude/skills/feature/spec-template.md`: the backlog line in Changes.
- `codex/AGENTS.md`: the same rule, short.
- `README.md`: one sentence next to the one about the backlog.
- `tests/test-workflow.mjs`: the rule is in the skill (name, tick before the merge, docs page), in the
  template and in the Codex rules.

An undo needs nothing: the tick is part of the merge, so undoing the merge opens the line again.

## Try it
1. In a project with a backlog: `/feature <an open line, in your own words>`. The work copy has the
   line's name.
2. Say yes to the merge, open `specs/backlog.md`: the line starts with `- [x]`.

## Acceptance checks
- [x] The skill gives the name rule before `kit start`, the tick before `ready to merge`, the docs page in Step 4
  (test "/feature: a backlog line that gets built gives its name and is ticked before the merge")
- [x] The template and the Codex rules say it too (same test)
- [x] `scripts/test.sh` passes (`kit test`: 166 passed, 0 failed)

## Review
Code review (low): 1 finding, fixed. A partly built line kept its name, so the next feature would have
taken the name and the spec of one already merged: what is left now gets a new short name.
