# Token diet: smaller requests, sessions that don't grow forever

Status: ready to merge
Size: small
Database change: no
New settings (.env keys): none
Restart needed after merge: no (new Claude sessions pick the settings up)

## Goal
Get more done per Claude plan at the same model and effort. A 30-day count of real session logs
showed where the tokens go: about 80 % of each request is old conversation re-read at every step
(average context 232k tokens against a 46k start), sessions running for hours or days, and whole
files and PDFs dumped into the conversation. Instruction files are a small part. So the kit caps
how big a session grows, trims what every request carries, and asks for ranges instead of whole files.

## Changes
- `claude/settings.json`: `CLAUDE_CODE_AUTO_COMPACT_WINDOW=300000` (summarize at 300k tokens),
  `ENABLE_CLAUDEAI_MCP_SERVERS=false` (no claude.ai connectors in project containers),
  `skillOverrides`: 26 skills a project container never uses are `off`.
- `lib/merge-settings.mjs`: merges `skillOverrides` like `env` (only keys you have not set;
  `--remove` takes back only unchanged kit values).
- `claude/CLAUDE.md`: the consult how-to moves to the consult skill; its rules stay (never by
  default, never `.env` or secrets, read-only advice checked with `kit test`). New "Keep the
  context small" rules.
- `claude/skills/feature/SKILL.md`: the last message says a new task is cheaper in a fresh session.
- `claude/skills/consult/SKILL.md`: the task list. README: "Fewer tokens per change".

## Assumptions
- Setting names and values were checked against Claude Code 2.1.346: a test session's first
  request went from 26.2k to 18.3k tokens (skills listed 43 -> 26, connectors gone); `"on"`
  keeps a skill.

## Try it
1. After `kit update`, start a Claude session in a project and type `/context`: no claude.ai
   connectors, a shorter skill list.
2. `/feature` ends with "a new task is cheaper in a fresh session (/clear)".

## Acceptance checks
- [x] Settings values and the skills kept on: test "settings: context window, no claude.ai connectors...".
- [x] A value set by hand wins and `--remove` undoes only kit values: test "merge-settings: skillOverrides...".
- [x] Consult safety rules still in CLAUDE.md, new context rules: test "global rules: consult safety kept...".

## Team check
Skipped: small change (settings and text), no code path in the projects changes.

## Review
`/code-review` on the diff before the merge.
