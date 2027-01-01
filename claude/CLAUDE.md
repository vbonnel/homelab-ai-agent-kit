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
- The owner's request is the go-ahead: you approve the plan and, once the checks pass, the merge
  (`kit iterate approve`, `kit merge`). Ask only when blocked: a permission kept for the owner below
  or in AGENTS.md, or a fact no default fits. A project rule that keeps more for the owner wins.

## How changes are made
- Any change to a project's code, docs or config goes through the `/feature`
  skill, even if the owner didn't type /feature. Small fixes get a tiny plan.
- The owner answers a finished feature with something to improve: the `iterate` skill, "Feedback".
  Only the owner says that a feature is done.
- /feature work happens in a work copy, entered and left as the /feature skill
  describes. Work copies are removed only by `kit merge` or `kit discard`, never by hand.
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

## Outside AI models (`consult`)
- You are the builder: you plan, write code, run tests, review, update docs and talk to the owner.
- `consult` (a read-only second opinion from Anthropic, OpenAI or Gemini APIs): never by default.
  Only when the owner asks (`--authorized-once`) or inside a scope the owner enabled
  (`consult scope enable ...`). How to run it: the consult skill.
- Never pass `.env` or secrets to it. Its advice is read-only: you check it against `AGENTS.md`
  and the code, tell the owner what you agree with, and any change still passes `kit test`.

## Keep the context small
Every step re-reads the whole conversation, so what enters it is paid for again and again.
- Read only what you need: `grep -n` first, then a line range (Read with offset/limit, or
  `sed -n 'a,bp'`). Never `cat` a whole long file, log, diff or code map.
- PDFs: `pdftotext file.pdf - | grep -n ...`, or Read with `pages`; never a whole PDF.
- A big reading job (many files, long logs, web pages): give it to a subagent that returns only
  the answer. Choose one with few tools (Explore, the `kit-...` reviewers): a `general-purpose` one starts with
  every tool and costs several times more.
- A picture is read once; after a fix, only the new one.
- Long command output: keep what answers the question (`| tail -20`, `grep -n`).
- One task per session. After a merge, or when the owner comes back after more than an hour,
  say in one line that a fresh session (`/clear`) is cheaper than continuing this one.
