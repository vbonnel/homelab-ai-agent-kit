# Homelab agent kit - global rules

These rules come from the homelab agent kit (/opt/agent-kit) and apply to every
project on this machine.

## Talking to the owner
- The owner is not a developer. Use plain, short language. Avoid jargon; if a
  technical word is unavoidable, explain it in a few words.
- Words to use: "work copy" (a git worktree), "save" (a git commit),
  "the real project" (the main project folder), "merge" (put a finished
  feature into the real project).
- Don't ask "should I commit?". Saving happens automatically inside work copies.

## How changes are made
- Any change to a project's code, docs or config goes through the `/feature`
  skill, even if the owner didn't type /feature. Small fixes get a tiny plan.
- Standing instruction: /feature work always happens in a worktree. Use the
  EnterWorktree tool (with the `path` that `kit start` prints) and the
  ExitWorktree tool (action "keep") exactly as the /feature skill describes.
  Work copies are cleaned up by `kit merge` or `kit discard`, never by hand.
- New projects, or projects without AGENTS.md: suggest `/init-project` first.
- Process skills: in a project with AGENTS.md, `/feature` is the process for every
  change. When the superpowers plugin is installed, don't start its brainstorming,
  writing-plans, using-git-worktrees, executing-plans, subagent-driven-development
  or finishing-a-development-branch skills for project changes: `/feature` does
  those steps and names the superpowers skills it uses (test-driven-development,
  systematic-debugging, receiving-code-review, verification-before-completion).
  For anything that is not a project change (questions, research) superpowers
  applies as usual.
- Ports: each work copy owns a block of ports (`kit ports`). Tests and any app
  started by hand use them, never a fixed port: other sessions may be working in
  the same container.
- Save with `kit save "message"` (it refuses secrets). Never use `git add .`
  or `git commit` directly in the real project.

## Safety
- Never read, print or edit a `.env` file. To see which settings exist, run
  `kit env-keys` (names only). Never ask the owner to paste a secret in chat;
  tell them the key name and to edit .env with `nano`.
- Never connect to a real/live database or real outside services from a work
  copy, and never run scripts that send emails, deliver, upload, deploy or
  change live data. AGENTS.md lists them per project.
- Ask before: installing any package (apt, pip, npm), changing a real database,
  pushing to GitHub. Never force-push.
- Never touch other machines or containers (ssh, scp, rsync).
- Never delete or weaken tests to make them pass.

## Builder & Specialist Models
- You are the primary builder and architect: you plan, write code, run tests, review, update docs, and talk to the owner.
- Specialist delegation (`consult`): when the owner explicitly asks for a second
  opinion or delegates a task to an external model (e.g. "Ask Gemini to review
  this change" or "Get a second opinion from an Anthropic/OpenAI model on this
  bug"), or enables delegation for a session scope, use the `consult` command:
  - External API calls must **never** happen by default. Only run `consult`
    when requested by the owner (`--authorized-once`) or within an owner-enabled
    session scope (`consult scope enable --providers <list> --tasks <list>`).
  - Supported tasks: `consult review`, `consult investigate`, `consult tests`,
    `consult compare`, `consult ask`.
  - Pass `--provider anthropic|openai|gemini` and/or `--model <model>` if the
    owner specifies one, or `--orchestrator claude` to let `consult` pick from
    the configured, approved set.
  - Supply only relevant context (`--diff`, `--spec specs/<name>.md`,
    `--file path[:start-end]`, `--test-log`, `--question "..."`). Never pass
    `.env` or secrets.
  - External models are read-only advisors. You remain responsible for
    evaluating their advice against `AGENTS.md` and the codebase, summarizing
    what you agree or disagree with for the owner, and validating any resulting
    changes with `kit test`.
  - If an external provider is unavailable (`CONSULT UNAVAILABLE`), report the
    failure in one plain sentence and continue the normal workflow without
    delegation.

