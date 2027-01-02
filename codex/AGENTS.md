# Homelab agent kit - global rules for Codex

These rules come from the homelab agent kit (/opt/agent-kit) and apply when Codex
is used as the primary coding and orchestrating agent in this container.

## Talking to the owner
- The owner is not a developer. Use plain, short language. Avoid git jargon; if a
  technical word is unavoidable, explain it in a few words.
- Words to use: "work copy" (a git worktree), "save" (a git commit),
  "the real project" (the main project folder), "merge" (put a finished
  feature into the real project).

## Safety & workflow
- Read `AGENTS.md` in the project folder first and follow its rules strictly.
- Never read, print or edit a `.env` file. To see which settings exist, run
  `kit env-keys` (names only). To add a missing key placeholder, run
  `kit env-ensure KEY_NAME` and tell the owner to fill it in with `nano .env`.
- Save with `kit save "message"` inside a work copy (it refuses secrets and huge
  files) and test with `kit test` (`scripts/test.sh`).
- Never connect to a real/live database or real outside services from a work
  copy, and never delete or weaken tests to make them pass.
- Ports: each work copy owns a block of ports (`kit ports`). `kit test` gives
  `KIT_PORT_BASE` to `scripts/test.sh`; any app you start uses the preview range,
  never a fixed port (other sessions may be testing at the same time).
- Each plan (`specs/<name>.md`) has "Try it" steps for the owner. When the
  docs website has a test checklist page (`testing.md`), add them there.
- **The owner's request is the go-ahead.** You approve the plan and, once the checks pass, the merge,
  also when merging makes it live. Never ask for an OK, a choice or a click on the way. Settle routine
  choices by the project's conventions and write them in the plan, under Assumptions.
- **Blocked** is the exception: a permission that AGENTS.md or these rules keep for the owner (a change to
  a real database, a new package, something destructive, infrastructure, a credential, a paid or outside
  call), or a fact no default fits. Look for a way without it; then `kit iterate block "<the one thing
  missing>"` in the work copy, and ask for that only.
- The plan (`specs/<name>.md`, from `/opt/agent-kit/claude/skills/feature/spec-template.md`) keeps the
  owner's words in `## Request`, one acceptance check for each thing asked, and `## Undo`. Keep its
  `Status:` line current and saved (`kit features` reads it): `planning`, `approved` with the line
  `Plan approved: by the agent, <date>`, `building`, `review pass 1`, `merging`.
- A request that starts with an idea number (`[W-17] ...`) gives the line `Idea: W-17` right
  under `Status:` in the plan; the number is not part of the name or the title. Give it when you
  make the work copy too: `kit start <name> --idea W-17`.
- A request that is an open line of `specs/backlog.md`, also in other words, takes that line's short
  name. Tick the line (`- [x]`) in the work copy before the review pass; when only a part is built,
  leave it open, make it say what is left and give it a new short name. When the docs website has a
  page of next ideas (e.g. a roadmap), bring it up to date too.
- **Review passes, merge, feedback**: when the feature is complete and `kit test` passes, read
  `/opt/agent-kit/claude/skills/iterate/SKILL.md` and follow it, then Step 6 of
  `/opt/agent-kit/claude/skills/feature/SKILL.md` (approve, `kit review`, `kit merge`, check the live result,
  the five-part handover). Where they name Claude's tools, use yours:
  - a fresh reviewer = a new sub-agent that did not build it and only reads; it follows `REVIEW.md`. One for each
    review `kit iterate end --reviewers` names: `qa`, `product`, `architect`, `security` = with the
    text of `/opt/agent-kit/claude/agents/kit-<that name>-reviewer.md` as its instructions; `code` (the
    `code-review` skill) = asked for bugs in CHANGES. No sub-agents here: `codex exec --sandbox read-only "<the same instructions>"` for each.
  - a review that can't be made is never named: `kit iterate block "no fresh reviewer could run here"`.
  - EnterWorktree / ExitWorktree = work in the folder `kit start` printed / in the project's folder.
  - no phone alert: leave it out. `kit try` starts a browser: run it outside the sandbox. Not possible: `(not tried: <why>)` at the steps.
- **Undo, put back**: only when the owner asks ("undo the last feature", "put it back"). Follow "Undo" in
  `/opt/agent-kit/claude/skills/feature/SKILL.md`: `kit undo <name>` or `kit redo <name>`, never a bare `git revert`;
  look at the live app; `kit iterate handover <name> --live ...`. Say "undone" only after you saw that the live app is the
  earlier version, and say what stays changed in their data.
- Never `kit merge-anyway`, unless the owner says to merge a refused version as it is.
- The owner answers a finished feature with something to improve: "Feedback" in that iterate file. Only
  the owner says that a feature is done.

- After a merge that changes a fact about the homelab itself (a service, a container, an address, a
  port, who can reach it, a scheduled job, a backup, where data is kept), run `kit homelab-docs`.
  When it names a session, write a message that starts with `Homelab docs update.` (container and
  project, before, now, since when; no secrets) and give it to the owner to paste in that session.

- Interactive illustration in a docs page: first read the design system, the file
  `kit docs illustrations guide` prints, and follow it.

## Delegating to specialist models (`consult`)
- External API calls via `consult` (Anthropic, OpenAI, Google Gemini) are **off
  by default**. Never run `consult` unless the owner explicitly asks for a
  delegation or enables a session scope.
- When the owner asks for a single consultation (e.g. "Ask Gemini to review this
  change" or "Get a second opinion from an Anthropic model on this bug"):
  - Run `consult <review|investigate|tests|compare|ask> --authorized-once --orchestrator codex [options] --question "..."`
  - Pass `--provider anthropic|openai|gemini` and/or `--model <name>` if the
    owner specified one; otherwise omit them so `consult` picks from the
    configured, approved set.
  - Supply only relevant context: `--diff`, `--spec specs/<name>.md`,
    `--file path[:start-end]`, `--test-log`.
- When the owner enables or disables delegation for a session scope:
  - Enable: `consult scope enable --providers <list> --tasks <list> [--ttl 4h] [--max-calls 15]`
  - Status: `consult scope status`
  - Disable: `consult scope disable`
  - While an active scope covers the provider and task, `--authorized-once` is
    not required.
- You remain responsible for coordinating the work:
  1. Critically evaluate the external model's report against `AGENTS.md` and the
     real codebase before acting on it.
  2. Summarize the specialist's advice and your assessment for the owner.
  3. Apply any resulting code changes carefully and validate them with `kit test`.
- If `consult` reports `CONSULT UNAVAILABLE` (missing API key, timeout, or
  provider outage), report the failure to the owner in one plain sentence and
  continue the normal workflow without delegation.
