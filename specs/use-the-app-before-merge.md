# The agent uses the app before you do

Status: building
Plan approved: by the agent, 2027-01-02
Size: normal
Database change: no
New settings (.env keys): none
Permission: none needed
Restart needed after merge: no

## Request
"yes do all that. but do the 3 fixes yourself instead of making them as ideas" (the owner, 2027-01-01). This is the third of
the three, as it was described to them: the agent tries the feature before merging.

## Goal
Before a merge, the agent does the "Try it" steps itself, in the running app of the work copy, in a real browser, on a computer
and a phone, and looks at a picture after each step. The result tells the owner what was used and what nobody has tried yet.

## Not doing
- Replacing the browser tests of a project: a step that a test does may stay with the test, as long as one is done by hand.
- Steps without a browser (a command, a robot, a mail): the plan says why they are not tried, and the owner reads it.
- Checking that the agent really looked at the pictures: the reviewers get them too.
- Knowing whether the app was built again after a change: the kit asks for another try, the agent has to start the new version.

## Assumptions
- The steps are written in Playwright's own language, which the agents know: no new one to learn. The kit gives the page, and
  `see` / `gone` to look at the result; a step that looks at nothing fails.
- The agent starts the preview as `AGENTS.md` says; nothing new to describe in the projects.
- Only the ports of the work copy may be opened. The rest of the home network is cut off in that browser, also when the app sends
  it there, keeps a live connection, or a step asks by itself. The internet is only read (a live connection to it is not cut off).
- A step that can't be tried never blocks: `(not tried: <why>)` in the plan is enough, and the result says so.
- Of 213 past features, 95 have a step to do by hand, 29 have tests for all, 48 changed a screen without any step, 41 need nothing.

## Changes
- `lib/try.mjs` (new), `bin/kit`: `kit try` makes `.kit/try.mjs` from the plan; `kit try <address>` does the steps and notes the
  result for this version. On a failure it names what is on the screen.
- `lib/iterate.mjs`: `begin` and `approve` refuse while the app was not used in this version; the reviewers get the steps and
  the pictures; the handover says what was used, what a test does and what nobody has tried.
- `lib/shots.mjs`: one text is shared. Skills `feature`, `iterate`, `init-project`, the plan template, the QA reviewer, Codex's
  rules, settings, help, README.

## Test plan
`tests/test-try.mjs` (written first, seen to fail): throwaway projects with the real kit commands, a stand-in for the browser, own
ports (12000-14400). Then the real browser on past features of four real projects, in throwaway copies in their own containers.

## Try it
Nothing to open here. In a project, after the kit is published: the next feature's result has the line "Used in the app before the
merge: steps 1 and 2, on a computer and a phone", and its evidence page has a picture after each step.

## Acceptance checks
- [x] No review and no merge before the app was used, in the version that is merged.
  proof: test "nothing is reviewed or merged before the app was used, in the version that is merged"
- [x] A step that does not work, a page that breaks (also in a new tab), a server error, or a step that looks at nothing fails, with the
  reason.
  proof: test "a step that does not work, a broken page, a server error or a step that looks at nothing: failed, with the reason"
- [x] A live app can't be touched: other addresses are refused, and what the page, the app or a step asks there is cut off.
  proof: test "only the app of this work copy: a live one is never touched"; and with the real Chromium (two versions) against a small
  server that stood for the live app: redirects, live connections, direct requests and new pages all tried, nothing arrived there
- [x] A step that a test does, or that can't be tried, says so in the plan, and the owner reads it in the result.
  proof: test "a step that a test does, or that nobody can try here, says so, and the owner reads it"
- [x] A change without a screen and without steps is asked for nothing.
  proof: test "a change on a screen needs steps to try; one without a screen or steps is asked for nothing"
- [x] It works with the real browser in real projects.
  proof: kit try on a past feature of four projects, in throwaway copies: 14 steps, on a computer and a phone, 3 to 6 seconds each time
- [x] `scripts/test.sh` passes
  proof: kit test, 303 of 303

## Team check
None: the plan was agreed with the owner in a conversation.

## Review
- P1 | significant | fixed | code, qa | Words like "(auto-save)" in a step were read as "a test does this step": nobody would have tried it, and the result would have said a test did | test "the steps of the plan: a list, each with the test that does it or why nobody can"
- P1 | significant | fixed | code, qa | A try could still reach a live app: when the app itself sends the browser there, by a live connection, or when a step asks it directly | test "only the app of this work copy: a live one is never touched", and the same with the real browser
- P1 | significant | fixed | code | In a work copy made by an old kit, without its own ports, any app on the same machine could be used, also the live one | the same test
- P1 | significant | fixed | code, qa | A step that was changed in the plan after the try still counted as tried | test "nothing is reviewed or merged before the app was used, in the version that is merged"
- P1 | significant | fixed | code, qa | A list inside a step was read as more steps, so the numbers in the result were not those you see in the plan | the first test again
- P1 | minor | fixed | qa | Settings of a web server or of the build were seen as a change on a screen, and asked for steps to try | test "what shows on a screen: pages and styles, not tests, servers or documents"
- P1 | minor | fixed | qa | A page that breaks in a new tab went unnoticed | test "a step that does not work, a broken page, ..."

## Undo
`kit undo use-the-app-before-merge`. No data to recover.

## Handover
**Decisions I need to make**: None.
**How to try it**: nothing to do; the next feature that shows on a screen says in its result what was used before the merge.
**What was built**: before each merge the agent does your "Try it" steps itself in a real browser, on a computer and a phone, and
looks at a picture after each. The result says what nobody has tried yet.
**What each pass improved**: see the facts of the kit.
**Open issues and suggestions**: projects with nothing to preview still rely on you for the screens; the result says so each time.
