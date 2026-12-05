# REVIEW.md - what matters when reviewing changes to this project

Read by Claude Code's `/code-review` (run by `/feature` before every merge) on top of AGENTS.md
and CLAUDE.md. Keep it short and true: only what a reviewer couldn't guess from the code.

## Always flag (Important)
- Anything that could reach the real data (<where it is>) or send something for real from a work
  copy or a test.
- A test removed, skipped or weakened to make the suite pass.
- A secret in code, logs, docs or test output; a `.env` value printed.
- A server or test on a fixed port instead of one from `KIT_PORT_BASE`.
- <project rule, e.g. "a database change without a new numbered migration step">

## Worth a look
- <e.g. "every new control fits a 390 px wide phone screen">
- <e.g. "colours come from the theme's CSS variables, never hard-coded">

## Don't flag
- <e.g. wording of docs pages, generated files such as codebase.md, formatting>
