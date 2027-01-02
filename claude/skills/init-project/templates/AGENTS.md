# AGENTS.md - rules for every AI working on this project

Read by AI agents working on this project. Keep it short and true.

## What this project is
<1-3 plain sentences.>
More background: <links to the owner's notes, e.g. 1_PROJECT_BRIEF.md, 2_MAINTENANCE.md>
Internet-facing: no | yes - <what the internet can reach, e.g. "the public website, through the reverse proxy">
Data files: <files that decide how this project stores its data, e.g. `server/store.ts, importers/`, or "none": the kit asks for the owner's OK when one changes. It sees database migrations and SQL without this line>

## Where things are
- `<folder or file>` - <what it is>
- Code map: `<codebase.md>` <how to refresh it, e.g. `npx ai-digest`, or "none">. It is a snapshot for chat tools: AI agents must not read it whole, search the real files instead
- Docs website source: `docs/src/content/docs/`
- Feature plans: `specs/`

## How to run the tests
Run `scripts/test.sh` from the project root. It must pass before anything is merged.
How tests stay safe: <e.g. "they use a throwaway SQLite file in .kit/, set in
scripts/test.sh" or "external APIs are mocked">.
<If there are few or no real tests yet: "Each /feature adds tests for what it builds.">
Ports: tests and anything they start use the work copy's own ports (`KIT_PORT_BASE`, given by
`kit test`), never a fixed port.
Review rules: `REVIEW.md` (read by the code review before each merge).

## How to preview a work copy
<How to start the app from a work copy, to use it before a merge (`kit try`, `kit shots`), without the real data, on a
port of the work copy's preview range (`kit ports`), and which pages to look at. e.g.
"`PORT=<preview port> APP_DATA_DIR=.kit/preview-data npm start &`, pages `/` and `/settings`;
stop it after". Or "nothing to preview (no screens)".>

## Safety rules (never break these)
- Never connect to the real database: <where it is, e.g. "PostgreSQL in LXC 'db' (DB_HOST)">.
- Never run these (they send, upload, deliver or change live data):
  - `<script>` - <what it does>
- Never read, print or edit `.env` (secrets). Work copies get a safe `.env`
  made from `.env.workcopy`.
- Never install packages without the owner's OK. If you need one, say so.
- Don't commit, push or change branches directly: kit commands handle saving and merging.

## How the app runs for real
<e.g. "systemd service `fablab-web` runs webapp/server.js on port 3000",
"cron runs scripts/fetch.sh every hour", or "run manually with ...">
Restart after a change: `<command>` <or "not needed">

## Applying database changes
<How the database structure is changed, e.g. "SQL files in database/migrations/,
applied with ...". Always ask the owner first and back up first: `<backup command>`.>

## Conventions
- <language and style notes, e.g. "Python 3.11, black formatting, plain
  functions, no new frameworks without asking">

## Specialist delegation (`consult`, opt-in only)
- External API calls (`consult`) are off by default. Only run `consult` when the
  owner explicitly requests a delegation (`--authorized-once`) or enables a
  session scope (`consult scope enable ...`).
- Tasks: `consult review | investigate | tests | compare | ask` (supports
  `--provider anthropic|openai|gemini`, `--model <name>`, `--diff`, `--spec`,
  `--file path[:start-end]`, `--test-log`, `--question "..."`).
- External models are read-only advisors. Critically verify their suggestions
  against this file and the codebase, and validate any changes with `scripts/test.sh`.
  If a provider is unavailable, report the failure in one line and continue without it.

