# Review follow-ups: screenshots that always find a browser, review links that work, a browser check

Status: ready to merge
Size: small
Database change: no
New settings (.env keys): none
Restart needed after merge: no (`kit review` restarts an old docs server itself)

## Goal
Fix what Claude Code's `/code-review` (level `medium`) found in modern-workflow, and give every
project a cheap browser check: `kit shots --check` opens the main pages on desktop and phone in
`scripts/test.sh` and fails on errors.

## Changes
- `lib/shots.mjs`: every Playwright found is tried until one starts a browser (the project's first,
  then the kit's copy); two addresses that would give the same file name are numbered
  (`shotIndexes`); waits up to 30 s for the app to answer; `--check`: HTTP error, script error,
  console error, failed request to the app, page wider than the phone -> `CHECK FAILED` and exit 1,
  pictures in `.kit/smoke/`.
- `bin/kit`: `kit review` gives the docs website address only when it answers with the review pages
  (an old docs server is restarted once), else the page's file; an empty port entry older than a
  minute is reused; help text.
- `lib/review-page.mjs`: links to `index.html`, so the pages also work opened as files.
- Template `scripts/test.sh`, `/init-project`, `/feature`, README: the browser check.

## Try it
1. In a project with a web app: `kit shots --check http://127.0.0.1:<port>/` -> `CHECK OK` lines.
2. `kit review` in a work copy: the address it prints opens the page.

## Acceptance checks
- [x] Project Playwright without a browser -> the kit's copy is used: test "shots: a project
      Playwright whose browser does not start falls back to the kit copy".
- [x] `--check` failures named and other origins, favicon and warnings ignored: test "shots --check: ...".
- [x] The app still starting is waited for; nothing answering is said: test "shots: waits for an app...".
- [x] Same page twice gets numbered files: test "shots: the same page twice...".
- [x] Review address is the file when no docs server answers, the website when it does: test
      "kit review: the docs website address only when...".
- [x] Old empty port entry reused: test "ports: an empty entry left by an interrupted start...".
- [x] `scripts/test.sh` passes: `kit test` -> 112 tests, 112 pass.

## Review
Findings of `/code-review medium` on modern-workflow, and what was done:
- Fixed: project Playwright without a browser blocked the kit's copy (important); review link dead
  until the docs server restarts, or with no docs service (important + nit); same-path addresses
  overwrote each other's pictures (important); an empty port entry blocked its block forever (nit,
  from the builder's own race fix); review page links did not work as files (nit).
- Ruling, not changed: review pages show the changes to whoever can open the docs website. Kit docs
  websites stay on the home network (README says so); an opt-in switch was not added. Cost if
  wrong: a docs website opened to the internet shows the waiting changes.
- Deferred (minor): old pictures stay in `.kit/shots/` between rounds and show on the review page;
  a narrow race when two `kit start` clean the same stale entry at the same moment; lock files are
  counted in the summary's file list but not shown in the changes.
