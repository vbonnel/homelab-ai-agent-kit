# Homelab AI agent kit

One command to build software using AI in your SWE projects:

```
/feature <what you want, in plain words>
```

- **Your request is the go-ahead**: the agent approves its own plan, builds, has the result reviewed in
  one or two passes, merges it when the checks pass and hands you something to try. No question on the
  way, unless it is blocked. You then mark the feature as done, or answer with what to improve (see
  [Passes, approval, feedback](#passes-approval-feedback)).
- **A small team for every change**: on a normal-size change, three read-only reviewer agents
  (product, architect, QA) check the plan. Once it is built, fresh reviewers compare the result with your
  request, Claude Code's own `/code-review` looks for bugs (and a security reviewer where that matters), the agent takes desktop and phone screenshots and looks at them, and a **review page** keeps
  the evidence (see [What each change goes through](#what-each-change-goes-through)).
- **Model-agnostic builders**: Use your preferred agent—**Claude Code**, **Codex**, or **Gemini CLI**—to architect, write code, run tests, and update documentation directly in an isolated work copy.
- **Specialist delegation (`consult`)**: Whenever you ask or authorize it, your
  primary agent can delegate read-only reviews, bug investigations, test suggestions, or approach comparisons to **Anthropic**, **OpenAI**, or **Google Gemini** models via direct API calls.
- Everything happens in a separate **work copy** of your project. The real
  project changes only by `kit merge`, which refuses a version the agent did not review and approve.
- Each project gets a **docs website** at `http://<container-IP>:4321`, updated
  after every merge. Its Mermaid diagrams are drawn by [pele](https://pele.run) when
  the website is built (no diagram code in the browser), in the Atlassian Design
  System colours (Confluence, Jira) for light and dark. Mark what a box is with
  `:::service`, `:::ui`, `:::data`, `:::queue`, `:::external`, `:::person`, `:::new`
  or `:::risk`; C4 diagrams are coloured by themselves. A diagram with an error stops
  the build (with the page and line), so it is never merged. Clicking a diagram or a
  picture opens it full screen (zoom and move it; a click closes it). There, a diagram has
  **Copy code** (its Mermaid code, that diagram only), **Copy SVG** (paste it into Figma or
  Penpot) and **Save SVG** (an `.svg` file), the SVG with the colours of the theme being shown
  written into it. A **version pill** next to the title
  shows which saved version the website was built from.
- Each page title has a **Copy page** button: it copies the page as Markdown (for AI
  tools); its menu also prints the page and opens it in Claude or ChatGPT: a site with a
  public address (`site:` in `astro.config.mjs`) gives them the page's address; a site on the
  local network (which they can't read) copies the page and opens them with a prompt: paste
  the page with Ctrl+V. Every page also has a Markdown
  version next to it (`/getting-started.md`). The "On this page" list shows the section
  being read with an accent bar, and the light / dark choice is one icon button.
- An **Export docs** button on the right of the top bar downloads the whole documentation as
  one Markdown file (every page of the sidebar, in its order), to upload into an AI tool's
  project as context.
- An **Edit** button next to each page title (when turned on for the project with
  `kit docs edit on`) lets you fix the text of a page in the page itself: click Edit, type, then
  **Save** (or **Discard**). Only the words you changed are written into the page's Markdown file;
  the website is rebuilt and the file is saved in git as its own version (undo works like for any
  change). Text and new lines: **Enter** starts a new paragraph (a new item in a list),
  **Shift+Enter** a new line in the same paragraph, both a new line in a table cell (none in a
  title, a heading, bold, a link or code); a click anywhere in a table cell puts the cursor in it.
  No formatting: characters like `*` or `#` show as typed; code blocks, diagrams and pictures
  can't be changed there. Renaming a heading changes its
  `#anchor`: the links to that section in the site's pages are updated in the same save (when
  one can't be, e.g. a link in the sidebar settings, nothing is saved and the bar names it). It is off by default: when on,
  **anyone who can open the website can change it** (no password), so turn it on only for a site
  that only you can reach. Other websites can't save through your browser, and a copy of the
  site served by anything else never shows the button.
- **Pictures** are built in a few widths (each screen downloads the size it needs). An
  original picture in `docs/src/` over 2000 px or 500 KB stops the docs build;
  `npm run images` (in `docs/`) resizes and compresses them, and updates the pages when a
  picture becomes a `.webp`. The build also warns about unused or duplicate pictures and
  pictures put in `public/`.

---

## 1. Install in your container

```bash
git clone https://github.com/<your-github-name>/homelab-ai-agent-kit /opt/agent-kit
bash /opt/agent-kit/install.sh
```

It installs basic tools, connects the kit, and links helper commands (`kit`, `consult`).
Then reload your environment:

```bash
source /etc/profile.d/agent-kit.sh   # or open a new terminal
```

---

## 2. Configure API keys (per container)

When you import the kit to a new container, generate dedicated API keys with spending limits for each provider you plan to use with `consult`:

```bash
nano ~/.config/agent-kit/secrets.env
```

Add your keys (chmod 600, never committed):
```env
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
GEMINI_API_KEY=...
```

You can define default models and budget limits in `~/.config/agent-kit/config`:
```bash
nano ~/.config/agent-kit/config
```

---

## 3. Prepare a project (once per project)

```bash
cd /opt/your-project-folder     # your project folder
claude                         # or your builder CLI
/init-project
```

The agent inspects the project, makes sure secrets and data can never be saved in
git, writes the project rules (`AGENTS.md`), a test script (`scripts/test.sh`), safe settings for
work copies (`.env.workcopy`), and the docs website. It shows you everything before saving.

**New project from scratch?** `mkdir /opt/myapp && cd /opt/myapp && claude`,
then `/init-project a small to-do web app in Python`.

---

## 4. Every day

```
/feature add a weekly summary email of new projects
/feature the search page crashes when the title is empty
/feature continue            (picks up where you left off)
```

What happens:

| Step | Who | What |
|---|---|---|
| Plan | Builder Agent | reads the code, writes `specs/<name>.md` (goal, tasks, test plan, "Try it" steps) |
| Team check | 3 reviewer agents | normal-size changes: product, architect and QA read the plan in parallel |
| Approval | Builder Agent | approves its plan, tells you in 5 lines what it builds, starts at once |
| Build & Test | Builder Agent | tests first for logic, code in the work copy, loops until `scripts/test.sh` passes (systematic debugging when stuck) |
| Docs | Builder Agent | updates docs website pages, including the test checklist |
| Pass 1 | fresh reviewers | the result against your request and each acceptance check, `/code-review`, screenshots; the agent verifies, fixes, proves, and notes what each reviewer found |
| Pass 2 | a fresh reviewer | only when something significant is left; never a third |
| Merge | Builder Agent | records its decision for exactly this version, merges, checks the live result |
| Handover | You | try it in 1-2 minutes (your phone buzzes): done, or say what to improve |

One merge at a time per project: a second one waits (30 minutes at most), then is tested on top of the
first. When the project changes while the tests run, they run again. If the restart after a merge
(`scripts/after-merge.sh`) fails, the merge says **MERGED, BUT NOT LIVE**, and `kit features` shows the
feature as blocked until a check says that it works.

To undo a merged feature, just say: **"undo the last feature"**. To have it back: **"put it back"**.

- The code goes back (`git revert`: the history keeps both versions) and so does the live app: `kit undo` runs
  `scripts/after-merge.sh` again. The agent then looks at the live app, and only after that it is called undone.
- When the live app could not be put back, or waits for your own push, deployment or restart, you are told so, and `kit features`
  lists it under "Blocked" or "Undo to finish", not under "Undone".
- Your data is never touched. When the feature changed data, you are told what stays changed. Unless its
  plan clearly says no, the agent has to read `scripts/after-merge.sh` before it may run again (`--script-safe`, or `--code-only` to leave it out).
- A feature you had improved goes out round by round, newest first. An undo that overlaps with later work changes nothing and says so.

### Passes, approval, feedback

`kit iterate` keeps count and refuses what the rules forbid, for Claude, Codex or any other agent; the
skill `iterate` says what to do. `kit iterate help` lists its commands.

- **Passes.** A pass starts from a saved version whose tests pass. It notes that version (the checkpoint) and
  writes the files a fresh reviewer needs: your request, the acceptance checks, the changes. Pass 2 runs only
  when something significant is left, and its reviewer judges before reading the first conclusions. A pass that
  breaks the tests and can't be repaired is undone alone; its work keeps a name in git (`refs/kit/undone/`).
- **Approval.** `kit iterate approve` refuses while something is missing: an open issue, an acceptance check
  without its `proof:`, tests that did not run on this version, a way to undo, the summary for you. `kit merge`
  merges only the approved version (exit 14 otherwise). When the project changed meanwhile, it tests the two
  together first. A merge that failed on a conflict, the tests or the docs needs its repair looked at
  (`kit iterate recheck`).
- **Checks from before.** A feature that changes or removes an existing test, `scripts/test.sh` or the settings of the
  tests is judged by the old ones too: `kit test --before` runs them as they were, on the new code. One that fails is a
  break to repair, or the plan quotes your words that ask for the change; a fresh reviewer judges that, and the result
  says what works differently than before. The review rules (`REVIEW.md`, `Internet-facing:`) are read from the real
  project, not from the change. A project without a test fails `kit test` until a feature brings one.
- **What still needs you.** What `AGENTS.md` or the kit's rules keep for you: a change to a real database, a new
  package, a push, a deployment, a password. The agent asks for that one thing and the work shows as **Blocked**
  (`kit iterate block`). To merge something it refuses, say so: `kit merge-anyway <name>` asks you first.
  For stored data and new packages the kit doesn't rely on the plan: it reads the changed files (migrations, SQL
  that changes a table, `package.json`, `requirements.txt`, and what the line `Data files:` of `AGENTS.md` names), and refuses
  to approve until the plan has your words with their date, or the rule of `AGENTS.md` that allows it.
- **Look at this first.** When a change touches stored data, logins, the way the app goes live, packages, what the
  agent may do without asking, or a rule of the project, the result says so above everything else. It is merged
  all the same. The reviewers get the same list, and a change of logins always gets the security review.
- **Feedback.** Answer in the conversation with what to improve. `kit start --feedback <name>` makes `<name>-2`,
  linked to the feature and its idea; it gets one focused pass and is merged the same way. What you change
  before the merge gets one focused pass too (`kit iterate answered`).
- **What each pass achieved.** Every finished feature says, for the check of the plan and for each pass: whether it was
  worth it (a significant problem repaired, small improvements only, or nothing to fix), each problem with who
  found it and its proof, what each reviewer brought, and its share of the tokens. The agent writes one line per finding
  in the plan; the kit counts them, and refuses a pass whose findings are missing. Same text on the evidence page and
  in `kit iterate status <name>`.
- **Handover.** Always the same five parts: decisions you need to make, how to try it, what was built, what each
  pass improved, open issues and suggestions. A project published by a separate step says "Merged, to publish".
- **Cut short.** A session that ended between the merge and the handover: `kit status` names the feature, and
  `/feature continue` finishes it. `kit features` says when a live result was not checked yet.
- **Numbers.** `kit iterate stats`: how many times you asked for a change per feature (one answer = one round; the
  repair of a result that did not work live is not one),
  the share without any, passes, blockers, merges; the tokens of a feature and the part of the review passes; for each
  reviewer, what it found, what nobody else saw, and what it costs. Features from before have no record: unknown.
  Records: `.kit/iterate/<name>.json` in the project, never in git: dates, counts, versions, short notes, tokens.

Your own rules win. A rule of yours that asks at `kit merge` is kept; `install.sh` and `kit doctor` say so. To
have one project ask you before each merge, write it in its `AGENTS.md`, or add `"Bash(kit merge *)"` to
`permissions.ask` in its `.claude/settings.json`.

**Going back to the questions:** `git revert -m 1 <merge of "Feature: iterate">` in the kit, then `kit update` in
each container. Work that was open at that moment goes on with the older steps.

### What each change goes through

- **Team check** (normal-size changes). The agents `kit-product-reviewer`, `kit-architect-reviewer`
  and `kit-qa-reviewer` (in `claude/agents/`, linked into `~/.claude/agents/`) read the draft plan
  and answer in 15 lines or fewer: MUST FIX, DECISION (with options, for the agent), SUGGEST. In a review
  pass they read the result the same way. They can only read files and run on Sonnet, to spare your plan's limits. A request too big for one change
  is split: the other parts wait in `specs/backlog.md`. A feature that builds one of those lines takes
  its name and ticks it (`- [x]`) before the merge.
- **Independent review.** `/code-review` (level `low` for small changes, `medium` for normal ones,
  `high` for database changes or internet-facing projects) reviews the work copy's branch, following
  the project's `REVIEW.md`. The read-only `kit-security-reviewer` runs too when `AGENTS.md` says
  `Internet-facing: yes` (then on Opus) or the change touches logins, uploads or user input. (Claude Code's own
  `/security-review` needs a copy of the project on GitHub to compare with, which many projects don't have.)
- **The agent uses the app before you do.** It starts the work copy with throwaway data, as `AGENTS.md` says,
  and does the plan's "Try it" steps in it with `kit try`: a real browser, on a computer (1440x900) and a phone
  (390x844), with a picture after each step that it looks at. No review and no merge without, and again when the
  app changed since. A step that a test does, or that can't be tried before the merge, says so in the plan; the
  result tells you what was used and what nobody has tried yet. `kit try` only opens the app of its own work
  copy: the rest of the home network is cut off and the internet is only read, so a live app can't be touched.
  `kit shots` takes pictures of other pages. Both use the project's own Playwright, or the kit's copy installed
  once per container by `kit shots setup` (in `~/.local/state/agent-kit/shots`; projects are not changed), and
  wait up to 30 s for the app to answer.
- **Browser check in the tests.** `kit shots --check` turns the same tool into a smoke test:
  `scripts/test.sh` starts the app on its own port and fails when a main page shows an error, a
  script or console error, a failed request, or is wider than a phone (pictures in `.kit/smoke/`).
- **Review page.** `kit review` writes `.kit/review/<name>/` in the real project: the summary, the goal,
  the "Try it" steps, the screenshots, the review notes, the last test run and the changes. The docs
  website serves it at `http://<container-IP>:4321/_kit/review/<name>/` (the changes not merged yet at
  `/_kit/review/`). Merging or throwing the work copy away moves it to `.kit/runs/<name>/review/`, with the
  result of the merge on top; its address stays the same.
  A docs server started before this kit version is restarted once by `kit review`; with no docs
  website, the page's file is given instead. The pages show the changes' code and test output to
  whoever can open the docs website: keep docs websites on the home network.
- **Test checklist.** Each docs website has a "Test checklist" page (`testing.md`): a 2-5 minute tour
  of the app by hand. Each change adds its "Try it" steps and marks those a test also does.
- **Own ports.** Each work copy owns 100 ports (`kit ports`: tests `+0..49`, previews `+50..99`);
  `kit test` gives `KIT_PORT_BASE` to `scripts/test.sh`, so several sessions can test at once.
- **Phone alerts.** With Remote Control, the session sends a push notification when a result can be
  tried, and when it is blocked.
- **superpowers.** If the [superpowers](https://github.com/obra/superpowers) plugin is installed,
  `/feature` stays the process and uses four of its skills at fixed steps:
  test-driven-development, systematic-debugging, receiving-code-review and
  verification-before-completion. Without it, `/feature` follows its own short versions of them.

**Projects set up with an older kit** get it all with one request:
`/feature adopt the kit's newer workflow (REVIEW.md, preview, test checklist page, own test ports)`.

---

## 5. Ask a specialist model (`consult`, opt-in only)

External specialist calls **never happen by default**. You control when they run:

- **One-off request** (at any point in a session):
  - *"Ask Gemini to review this change"*
  - *"Get a second opinion from an Anthropic model on this bug"*
  - *"Ask OpenAI gpt-5 to suggest edge-case tests for `auth.py`"*
  - *"Compare two ways to cache this query using Gemini"*
  - Or directly: `/consult gemini review`
- **Enable for a session scope** (so the primary agent can consult automatically
  within your limits during the session):
  - *"Enable Gemini code reviews and bug investigations for this session"*
  - *"Disable external delegation"*

How it works:
- You can name the provider (`anthropic`, `openai`, `gemini`) and model, or let
  the primary agent pick from your configured, approved list.
- Specialist models are **read-only**: they receive only the selected files,
  diff, spec, or test log (with `.env` files blocked and secret patterns
  redacted) and return advice or proposed code via HTTPS API calls. They never get shell or write access.
- Your primary agent evaluates the specialist's response against `AGENTS.md` and
  the real code, summarizes what it agrees or disagrees with, and validates any
  accepted changes with `kit test`.

---

## 6. Keep the kit up to date

```bash
kit update
```

What `kit update` does safely in existing containers:
- Pulls the latest kit code (`git pull --ff-only`) and runs `install.sh --quick`.
- Links any new commands and skills.
- **Preserves your `~/.config/agent-kit/config`** and appends newly added default settings.
- **Preserves your credentials**: never overwrites `~/.config/agent-kit/secrets.env` or project `.env` files.

Projects are never changed by `kit update`. To give a docs website made with an older
kit the newest docs features (diagrams drawn by pele, diagram and picture zoom, Copy code / Copy / Save SVG,
version pill, copy-page menu, Export button, Edit button, "On this page" style, light / dark button,
picture checks), run this in the project:

```
/feature add the kit's docs features (kit docs upgrade)
```

`kit docs upgrade` adds the files to `docs/src/` and a few lines to `docs/astro.config.mjs`
(the kit's astro-mermaid lines become the pele ones) and the `images` script to
`docs/package.json`, and installs `pele` in place of
`astro-mermaid` and `mermaid`. It never touches your pages, keeps any of those files you
changed yourself (they lose the `agent-kit: managed file` line), and can be run again after
later kit updates to get the newest version of the files. A website whose astro-mermaid
settings were changed by hand keeps mermaid.js; the command says what to change to switch.

pele draws its own layout, so diagrams look a little different from mermaid.js. Mermaid
themes (`%%{init: {"theme": ...}}%%`) no longer apply (colours come from
`docs/src/diagrams/theme.css`; `classDef` and `style` still work), and icons (`fa:fa-...`)
or maths in labels show as plain text.

---

## Useful commands

| Command | What it does |
|---|---|
| `kit doctor` | checks that everything is installed and configured |
| `kit version` | shows installed kit version |
| `kit status` | lists work copies in progress (with their ports) |
| `kit features [--all] [--json]` | where every feature stands: in progress, blocked (needs you), merged but to publish, live, undo to finish, undone. Read from git, not from the specs' `Status:` line. With the number of the idea it came from, when the request started with one (`/feature [W-17] ...`) |
| `kit homelab-docs` | the session `/feature` tells when a change alters the homelab, or `none` (see `HOMELAB_DOCS_SESSION`) |
| `kit published` | notes the current version as live: last line of your own deploy script, with `PUBLISH=manual` |
| `kit ports` | the work copy's own ports (`KIT_PORT_BASE`) |
| `kit try [<address>]` | the plan's "Try it" steps, done in the app of this work copy, on a computer and a phone, a picture after each; without an address: the steps as a file to fill in (`.kit/try.mjs`) |
| `kit shots <address>` | desktop and phone screenshots into `.kit/shots/` |
| `kit shots --check <address>...` | the same pictures as a smoke test (for `scripts/test.sh`): fails on an HTTP error, a script or console error, a failed request or a page wider than a phone |
| `kit shots setup` | installs the kit's screenshot tool (playwright-core and Chromium) once per container |
| `kit review [<name>]` | writes the review page (served by the docs website at `/_kit/review/`) |
| `kit iterate [status]` | the review passes of a feature, the agent's approval, the handover; `stats` for the numbers |
| `kit start --feedback <name>` | a work copy for what you want improved in a merged feature |
| `kit undo <name>` | takes a merged feature out again, in the code and live (used when you say "undo"); without a name it only says which one is the last |
| `kit redo <name>` | puts it back, the same way |
| `kit merge-anyway <name>` | merges what `kit merge` refuses, when you say so |
| `consult models` | shows configured delegation providers, approved models, and key status |
| `consult scope status` | shows whether session delegation is active or off |
| `consult usage` | shows token and estimated cost usage for specialist calls |
| `kit docs url` | shows the docs website address |
| `kit docs update ["msg"]` | rebuilds docs website after manual edits and saves |
| `kit docs upgrade` | adds the kit's docs features (diagrams drawn by pele, diagram and picture zoom, SVG and code copy, version pill, copy-page menu, Export button, Edit button, picture checks...) to an existing docs website |
| `kit docs illustrations` | adds the shared parts of the interactive illustrations to a docs website; `new <Name>` starts one, `check <address>...` runs the browser checklist, `guide` says where the design system is |
| `kit docs edit on` / `off` / `status` | lets anyone who can open the docs website change its pages' text in the browser (off by default) |
| `kit update` | updates the kit from GitHub (preserves config and secrets) |

---

## What's in this kit

```
install.sh                  one-time setup and safe updater (--quick, --uninstall)
bin/kit                     helper commands (work copies, save, test, merge, docs)
bin/consult                 delegates read-only tasks to Anthropic, OpenAI, or Gemini APIs
prompts/                    prompts for consult (review, investigate, tests, compare, ask)
claude/CLAUDE.md            global rules for Claude (linked into ~/.claude/CLAUDE.md)
claude/settings.json        permissions, context size and skill list for Claude (merged into ~/.claude/settings.json)
claude/skills/feature/      the /feature command
claude/skills/iterate/      the review passes and your feedback (used by /feature)
claude/skills/consult/      the /consult command for specialist delegation
claude/skills/init-project/ the /init-project command + project templates (AGENTS.md, REVIEW.md, test.sh...)
claude/skills/illustration/ how to build an interactive illustration (loaded only when a task needs one)
claude/agents/              read-only reviewer agents for the plan and for the result (product, architect, QA, security)
codex/AGENTS.md             global rules for Codex (linked into ~/.codex/AGENTS.md)
codex/agent-kit.rules       lets Codex run `kit merge`, `kit undo` and `kit redo` without a question (copied to ~/.codex/rules/)
templates/docs/             the standard docs website (Starlight, diagrams drawn by pele, diagram and picture zoom, SVG and code copy, version pill, page actions, Export button, Edit button, picture checks)
lib/                        helpers (consult.mjs, docs web server and its page saving, docs upgrade, settings merge,
                            review-page.mjs for kit review, iterate.mjs, pass-report.mjs and tokens.mjs for kit iterate, features.mjs for kit features, shots.mjs for kit shots, try.mjs for kit try,
                            illustration-check.mjs for kit docs illustrations check)
```

## Interactive illustrations

A docs page can hold a small 2D or 3D picture that moves: plain SVG drawn when the site is built, a few
KB of script, no added package. The rules, colours and code are in one page, the **illustration design
system**: `templates/docs/src/content/docs/illustrations.mdx`. A site gets the shared parts only when it
asks (`kit docs illustrations`), then `kit docs upgrade` keeps them up to date. The illustrations
themselves belong to each site (`src/components/illustrations/`). Claude loads the `illustration` skill
when a task needs one; any other AI can be given that page.

## Fewer tokens per change

Every step of a Claude session re-reads the whole conversation, so most tokens go to carrying old
context, not to the rules files. The kit's `claude/settings.json` therefore sets, only where you
have not set them yourself:
- `CLAUDE_CODE_AUTO_COMPACT_WINDOW=300000`: a session is summarized at 300k tokens instead of
  growing towards the 1M window.
- `ENABLE_CLAUDEAI_MCP_SERVERS=false`: the claude.ai connectors (mail, calendar, drive...) are not
  loaded in project containers.
- `skillOverrides`: skills a project container never uses (office files, browsers, superpowers'
  planning skills that `/feature` replaces...) are off, so their descriptions leave every request.
  `/feature`, `/consult`, `/code-review`, `/security-review`, `pdf` and the superpowers skills
  `/feature` uses stay on.

`CLAUDE.md` adds "Keep the context small" (read ranges, not whole files; PDFs through `pdftotext`;
big reading jobs to a subagent; one task per session), and `/feature` ends by saying that a new task
is cheaper in a fresh session (`/clear`).

The review passes are kept cheap too:
- The kit's reviewers run on Sonnet (security on Opus when the project is internet-facing) with three read-only tools: such a helper starts at about 11,000 tokens, one with every tool
  at 45,000, and both are read again at each of its steps. Each stops after 30 steps.
- A reviewer starts only when its subject changed, and a long change is split into code, tests and docs, so that
  each one reads what it needs. Pictures are looked at once.
- Pass 2 runs only for something significant, with one reviewer.

**How tokens are counted.** Claude Code and Codex note the tokens of each call in their session files on the machine;
`kit iterate` adds them up between the steps of a feature (`lib/tokens.mjs`). No model is asked and nothing is sent.
When a session works on several features, each gets its own part. Amounts are at list prices, to compare one step
with another: a subscription is not billed this way. For Codex only the shares are given, its helpers together, and
a reviewer started with `codex exec` is not counted. Those files are internal to both tools: when they can't be read, the kit says "not
measured" and goes on.

To keep a skill, set it to `"on"` in your own
`~/.claude/settings.json`: the kit never overwrites a value you set.

## Settings (per project)

`.agentkit` in the project folder (saved in git with the project):

```ini
DOCS_DIR=docs                # where the docs website is (default: docs)
DOCS_PORT=4321               # written by `kit docs service`
PUBLISH=manual               # when a merge is not live at once: `manual` = after your deploy script,
                             # which ends with `kit published`; `push` = once pushed to GitHub (the label clears by itself);
                             # missing = live as soon as it is merged
DOCS_EDIT=on                 # Edit button on (kit docs edit on / off); missing = off
DOCS_EDIT_HOSTS=docs.lan     # optional: names (not IP addresses) the website is opened with,
                             # when editing should work through them too
DOCS_EDIT_VALUES=docs/src/lib/save-values.mjs
                             # optional: the project's module that saves its own values
```

**Project values (`DOCS_EDIT_VALUES`).** Pages made by a project's own components (text from its
data files rather than from the page's Markdown) can be edited with the same Edit button: the
component puts each value in an element with `data-kit-value="<id>"` (the id says where the value
comes from; the docs server accepts only ids the built page holds). On Save the browser sends
`values: [{ id, before, after }]` (a new line typed in a value marked `data-kit-kind="b"` is
U+2028), and the docs server calls the module's
`export async function saveValues({ root, page, values })`, which checks and writes them and
returns `{ count, restore }` (restore puts the files back if the website build then fails) or
`{ error: 'value' | 'changed', message }` (the message is shown in the bar). Values are not saved
in git by the kit: keeping their history is the project's choice.

## Settings (per container)

`~/.config/agent-kit/config`:

```ini
DOCS_PORT=4321
HOMELAB_DOCS_SESSION=                # exact name, in quotes, of the Claude session (Remote Control) that
                                     # keeps your homelab's docs. After a merge that changes a port, a
                                     # service, a backup..., /feature sends it the facts. Empty = off

# Specialist delegation (consult) - opt-in only
CONSULT_PROVIDERS=anthropic,openai,gemini
CONSULT_DEFAULT_PROVIDER=gemini
CONSULT_MODEL_ANTHROPIC=             # e.g. claude-sonnet-4-5
CONSULT_MODEL_OPENAI=                # e.g. gpt-5
CONSULT_MODEL_GEMINI=                # e.g. gemini-2.5-pro
CONSULT_ALLOWED_MODELS=              # optional allowlist (leave empty to allow any model)
CONSULT_TIMEOUT_SECS=600             # 10 minutes: room for models that think for a long time
CONSULT_MAX_INPUT_BYTES=120000
CONSULT_MAX_OUTPUT_TOKENS=16384
CONSULT_MAX_COST_CALL_USD=0.50
CONSULT_MAX_COST_DAILY_USD=5.00
CONSULT_MAX_CALLS_SESSION=15
```

The kit's own state (never in a project): `~/.local/state/agent-kit/` (`KIT_STATE_DIR`), with
`ports/` (which work copy owns which block of ports; an entry whose work copy is gone is reused) and
`shots/` (the screenshot tool, after `kit shots setup`). Blocks are taken from port 20000 to 29999
(`KIT_PORT_FIRST`, `KIT_PORT_LAST` in the environment change that).

Before each call, consult checks a worst-case cost (prompt + `CONSULT_MAX_OUTPUT_TOKENS`
answer) against `CONSULT_MAX_COST_CALL_USD`, so raising the output limit can block
calls to expensive models. You only pay for the tokens actually used.

## Troubleshooting

- **`kit: command not found`**: `source /etc/profile.d/agent-kit.sh`, or run
  `bash /opt/agent-kit/install.sh` again.
- **Something looks wrong**: `kit doctor`.
- **Docs website not showing**: `kit docs build`, then `kit docs service`.
- **Remove the kit**: `bash /opt/agent-kit/install.sh --uninstall`.
