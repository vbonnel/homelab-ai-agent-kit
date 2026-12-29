# /feature tells the homelab docs when a change alters the homelab

Status: building
Size: normal
Database change: no
New settings (.env keys): none (one container setting: `HOMELAB_DOCS_SESSION`, empty = off)
Restart needed after merge: no

## Goal
The owner, 2026-12-28: the homelab docs must follow a change made in any project, with nothing to paste
and no second question. The session that keeps the homelab docs already accepts such messages; now
`/feature` sends one by itself after the merge, only when a fact about the homelab changed.

## Not doing
- Not on anywhere yet: the setting is empty by default, each container turns it on by itself.
- No waiting for the answer, no second try, no list of messages kept.
- Codex can't send to a Claude session: it gives the owner the text.

## Assumptions
- Most changes send nothing (about 90 recent features of four projects: hardly any changed a port, a
  service, an address or a schedule).
- The message is written in the spec before the merge, so the owner sees it on the review page and in
  the merge summary: their yes to the merge covers it.
- The answer comes a few minutes later, in the same session.

## Changes
- `bin/kit`: `kit homelab-docs` prints the session's name and when a merge goes live, or `none`.
- `install.sh`: the empty setting, for new and existing containers.
- `claude/skills/feature/SKILL.md`: when to write the message (Step 4), sending it (Step 6), the undo.
- `claude/skills/feature/spec-template.md`: `## Homelab docs`. `lib/review-page.mjs`: shows it.
- `codex/AGENTS.md`, `claude/settings.json`, `README.md`.

## Test plan
`tests/test-homelab-docs.mjs`: the command and the installer for real in temp folders, the review page,
and the words `/feature` relies on. Sending itself needs two connected sessions: tried by the owner in
one container before the others are turned on.

## Homelab docs
none
