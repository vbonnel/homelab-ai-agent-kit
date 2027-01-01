# The agent approves, reviews in passes, merges; the owner only tries the result

Status: merging
Plan approved: by the agent, 2027-01-01 (as the brief asks)
Size: normal
Database change: no
New settings (.env keys): none
Restart needed after merge: no

## Request
(The owner's brief, shortened to what it asks. Names and addresses of the homelab are left out: this repository is public.)

Build an iterate skill in the agent kit. Automatic plan approval and automatic merging are both required. Apply this
workflow to the skill itself and to later features in projects that use the kit. "My request starts the work. The agent
approves the plan and begins implementation immediately. After the checks pass, the agent approves and merges the
feature, including when merging makes it live. Do not pause for my OK at either step." The owner then marks the feature
as done in the ideas dashboard, or answers in the conversation with what to improve.

1. Plan: read the kit, rules, reviewers, permissions, publication settings. Isolated work copy. The spec keeps the
   original request, idea number, scope, acceptance checks, test plan, undo steps. Planning reviewers when useful; routine
   choices by convention, assumptions written down. No plan confirmation, routine question or approval alert. A genuine
   blocker: name the missing information or permission.
2. Passes, inside the final check of /feature, the kit's checks once per pass, from a complete feature whose tests pass,
   with a recoverable checkpoint before each. Pass 1 always: a fresh reviewer compares the result with the request and each
   acceptance check; specialists by relevance (product/UX, QA, architecture, security with all its triggers). The builder
   verifies and fixes, adds regression tests, proves each check, never weakens a test. Pass 2 only when a significant issue
   remains, by a fresh reviewer who judges before reading the earlier conclusions. Never a third. A pass that breaks the
   tests and can't be fixed is undone alone. Unmerged when a check is missing, tests fail, a significant issue remains or
   there is no safe undo.
3. Approve and merge: decision and evidence recorded against the reviewed version, `kit review`, `kit merge` without a
   question. Keep the lock, final tests, docs build, protection against changes made meanwhile; validate the combined
   result; no stale evidence, no reset of the limit on resume. Live on merge: check it safely. Separate publication:
   "Merged, to publish" until verified. Record the merge and the exact undo. Other restrictions stay.
4. Handover in five parts, in order: decisions I need to make; how to try; what was built; what each pass improved; open
   issues and suggestions. Evidence stays readable after the work copy is gone. Feedback: linked to the original, a new
   work copy when merged, one focused pass, same checks, automatic merge. Only the owner marks a feature done.
5. Update the skills, reviewers, settings, Codex rules, installer, `kit features`, the review page, tests, README. Older
   specs still work. Local restrictions win and a conflict is reported at install.
6. Count the owner's revision rounds (one per batch of feedback after a handover), passes, blockers and merges, without
   transcripts; compare ten features before and after where records allow; missing history is unknown. Test all of it, and
   demonstrate it on a disposable project, with a simulated improvement and an undo.

## Goal
A request goes from idea to live without a question: the agent approves its own plan, reviews the result in one or two
passes, merges when the checks pass, and hands over something to try. What was the owner's yes becomes a check that
`kit merge` makes itself: no recorded, current approval, no merge.

## Not doing
- A "done" button or any decision taken by the dashboard: only the owner marks a feature done, there.
- Pushing, deploying or publishing: same permissions as before.
- A new reviewer agent: the three that exist also learn to review a result.
- Permission changes for Codex beyond `kit merge`.

## Assumptions
- The check belongs in `kit merge`, not only in the skill's text: one rule for Claude, Codex and any other agent, and
  the reason why allowing `kit merge` without a question is safe.
- A way out stays for the owner: `kit merge-anyway <name>` merges what the check refuses, and still asks first.
- The counts and decisions live in `.kit/iterate/<name>.json` of the real project (never in git, no chat text, notes cut at
  300 characters). What people read (request, review, handover) lives in the spec, in git.
- What AGENTS.md keeps for the owner (a change to a real database, a package, infrastructure) is a genuine blocker, asked
  for alone, as early as the plan. It is not a plan approval.
- One phone alert stays when the result is ready to try, one when blocked. Neither asks for an approval.
- Small changes get pass 1 too: a low-level code review and the QA reviewer.

## Current situation
- `/feature` asks at the plan and through Claude Code's permission prompt at `kit merge` (`ask` in `claude/settings.json`).
  Codex is told to ask at both. `kit merge` trusts whoever runs it.
- `lib/features.mjs` reads `Status: plan ready` and `ready to merge` as waiting for the owner; the dashboard shows that.
- The final check runs the code review, security review, screens and evidence once, with no limit, count or checkpoint.
- The review page is moved to `.kit/runs/<name>/review/` at the merge and is not served any more.

## Changes
- `lib/iterate.mjs` (new), run by `kit iterate`: `status`, `begin <1|2>`, `end`, `undo`, `recheck`, `approve`, `block`,
  `answered`, `handover`, `stats`; `gate`, `started`, `note`, `merged`, `feedback`, `pending` for the other kit commands only (`kit iterate` refuses them). The record, its limits, and what an
  approval needs (see Rules).
- `bin/kit`:
  - `cmd_test` notes which version was tested (`.kit/test-result`: the tree of the files, so a save after it changes nothing).
  - `cmd_merge`: the approval check (exit 14), at the start and again on the exact version the tests ran on; makes the
    review page; notes each attempt and the merge; says ALREADY MERGED instead of failing when a session resumes after the
    merge; finishes a merge that was cut short. `merge-anyway`: the same without the check.
  - `cmd_start --feedback <name>`: the next free `<name>-2`, `-3`..., its idea number, one round counted. Twice: same copy.
  - `keep_runs` keeps the passes' files; `review_drop` adds the result to the page. `kit doctor` reports a rule that would
    still ask at the merge.
- `lib/features.mjs`: `Status: blocked - why` is "Blocked, needs you" (JSON: `waiting`, `waitingFor: blocked`, which the
  dashboard already shows as "needs your input"). So is a merge whose restart or live check failed. The two old statuses keep their meaning, for older specs.
- `lib/review-page.mjs`: the five-part handover first, the result after the merge. `lib/docs-serve.mjs`: the page of a merged
  change stays at the same address.
- `claude/skills/iterate/SKILL.md` (new): passes, stop conditions, feedback. `claude/skills/feature/SKILL.md`,
  `spec-template.md`: agent decisions, `Request`, `Undo`, `Handover`. `claude/agents/*`: `DECISION` instead of a question to
  the owner, and how to review a result. `claude/CLAUDE.md`, `codex/AGENTS.md`: the same rules.
- `claude/settings.json`: `kit merge *` and `kit iterate *` allowed, `kit merge-anyway *` asks, no hand edit of the record.
  `codex/agent-kit.rules` (new): the same for `kit merge` in Codex, copied (Codex does not follow links there). `lib/merge-settings.mjs --conflicts`, `install.sh`: link the skill and the rules; say when a local rule still asks.
- `README.md`, `kit help`, tests. `tests/test-merge.mjs`, `test-features.mjs`, `test-workflow.mjs`: what they say about the lock,
  the lists and the page is unchanged; they merge with `merge-anyway`, and the same cases with an approval are in
  `tests/test-iterate-merge.mjs`. Three tests of the old contract (the plan question, the two "waiting" statuses, the
  reviewers' question to the owner) now describe the new one, as the request asks.

## Rules
`kit iterate approve` refuses, and says everything that is missing, unless: all is saved; the last pass is closed with no
significant issue left; nothing outside `specs/` changed since the reviewed version; the tests passed on this version;
every acceptance check is ticked with its `proof:`; `## Undo` and `## Handover` are written; a database change has its
`Permission:` line; the status is not blocked.
`kit merge` accepts only the approved version, or that version plus the merges of the real project it made itself.

| Event | What happens |
|---|---|
| `begin` again after a cut session | same pass, same checkpoint |
| `begin 2` with nothing significant left, `begin 3`, `begin 2` in a feedback round | refused |
| Conflict or failing tests at the merge (exit 3, 4, 6) | fix, test, `kit iterate recheck "..."`, approve again; 3 times at most. No other change after the last pass |
| A pass breaks the tests and can't be repaired | `undo`: back to the checkpoint, the lost work keeps a name in git, the plan's notes stay |
| Before the merge, the owner answers a blocker or changes the request, and the passes are over | `answered`: one focused pass, not a revision round |
| Another session saves in the work copy during the merge | not merged (exit 14), also when the project changed in the same moment |
| Unsaved changes in the project (exit 7) | blocked; then tests and approval again, no new review |
| The result does not work live | "Blocked, not working live"; a repair is a feedback copy that is not counted as a round, and clears the first one |
| The session ends between the merge and the handover | `kit status` names it, `kit features` says that the live result was not checked |
| The project changed meanwhile (exit 11, 12) | the approval stays: merge again |

## Tasks
1. `.kit/test-result` in `cmd_test` + tests
2. `lib/iterate.mjs`: record, passes, undo, approve, block + `tests/test-iterate.mjs` (first)
3. `kit merge`: check, notes, resume, cut-short merge + tests; existing merge tests go through the check
4. Feedback rounds, handover, stats + tests
5. `features.mjs`, `review-page.mjs`, `docs-serve.mjs` + tests
6. Settings, Codex rules, installer, doctor + tests
7. Skills, template, reviewers, global rules, README, help + contract tests
8. Demonstration on a disposable project

## Test plan
Throwaway git projects in a temp folder driven by the real `kit` (as in `tests/test-merge.mjs`): first-pass success, a
justified second pass, a third refused, a failed pass undone, blockers, changes made meanwhile, a failed restart, separate
publication, resume without a second merge, one count per batch of feedback. No network, no browser, ports 39000-39900.

## Try it
1. Send an idea from the dashboard to a project: no question comes; the card shows it at work, then to review.
2. Read the handover in the conversation: five parts, a link to try, how to undo.
3. Answer with one thing to improve: a second version comes the same way.

## Acceptance checks
- [x] A feature that passes is merged with no owner prompt; the same merge without an approval is refused.
  proof: demonstration, no permission asked or refused in 3 merges; tests "first pass is enough", "no approval, no merge: exit 14"
- [x] Pass 2 only with a significant issue left; never a third, also after a resume.
  proof: test "a second pass only when something significant is left, and never a third, also in a resumed session"
- [x] A pass that breaks the tests is undone alone, and its work can be found again.
  proof: test "a pass that breaks the tests is undone alone"
- [x] An approval counts only for the version it was given for.
  proof: tests "an approval counts for one version only", "what is saved in the work copy while the merge runs its tests is not merged", "nor when the project got a new version in the same moment", "what the kit notes itself can't be noted by hand"
- [x] A change of the real project is tested together with the feature before the merge.
  proof: tests "the project changed since the review", "together they fail", "a conflict: exit 3", "two approved merges at the same time"
- [x] A failed restart and a separate publication are never called live.
  proof: tests "a failed restart is never live", "a separate publication: merged at once", "a restart that is the owner's", "a separate publication whose restart fails"
- [x] A resumed session does not merge twice.
  proof: tests "a session that resumes after the merge does not merge twice", "a merge cut short before its restart is finished, not repeated"
- [x] A batch of feedback counts once; the follow-up is linked to the original and gets one pass.
  proof: test "feedback on a finished feature: linked, one focused pass, counted once"; demonstration
- [x] `kit features` tells blocked work from automatic progress; older specs read as before.
  proof: tests "something significant left after pass 2: blocked", "a work copy and a plan from the older kit can go on", `tests/test-features.mjs`; demonstration
- [x] The five-part summary and the evidence can be read after the work copy is gone.
  proof: test "the summary and the evidence can be read after the work copy is gone, at the same address"
- [x] Claude and Codex may run `kit merge` without a question, `kit merge-anyway` asks; a local rule that still asks is reported.
  proof: tests "kit merge runs without a question, kit merge-anyway asks", "Codex reads the rule as meant". Codex's other kit commands still go through its own reviewer
- [x] `kit iterate stats` gives rounds and the share without revision; features without a record are unknown.
  proof: test "stats: rounds, share without a revision"
- [x] Demonstration: search filter without its empty-result message, found, repaired, merged, improved, undone.
  proof: 2027-01-01, real Claude sessions on a disposable project, see Review
- [x] `scripts/test.sh` passes. proof: `kit test`, 221 of 221

## Team check
One fresh reviewer with the three views (21 points). Taken: the approval is checked again on the tested version; a recheck
only after a failed merge; undo is a reset with a saved name; `merge-anyway` is its own command (a quoted option could slip
past a permission rule); an answered blocker gets a focused pass; short names leave room for `-2`; a failed restart is never
"live"; the review page is made by the merge itself; old docs servers are restarted; Codex rules are copied. Not taken: to
keep the work copy when its run files can't be copied (it would show as still in progress): the merge warns instead.

## Review
Pass 1 (2027-01-01), two fresh reviewers: QA with the product view, against the request; code and security. 11 significant, all fixed
with a test each; nothing significant left, so no pass 2.
- Dead ends: no way on when the owner answers or changes the request after a clean pass; the same after exit 7 (both reviewers).
- Approval: another session's save could be merged when the project changed in the same moment; the kit's own notes could be made by
  hand (an approval, a third pass); a pass could be undone without any review; a database change passed with an empty `Permission:`.
- Live: "live" for what still needs a restart, or failed to restart; a repaired feature stayed blocked; a session cut between the
  merge and the handover left no trace.
- Codex had no named way to do two required reviews.
- Minor, fixed: template text taken for an Undo or a summary, half-resolved conflicts saved by `block`, proofs kept from an undone
  pass, a merge undone and then finished again, passes before an answer missing in the handover, names with odd characters, numbers.
- Minor, not fixed: two sessions writing the same feature's record within a few milliseconds, one note can be lost. From before this
  change: files another session adds to a work copy while it is being merged go away with it.

Demonstration (real Claude sessions without anyone to answer a prompt; the owner's messages were written for it, and the first
session was told to leave the gap):
- "Search box, say so when nothing matches", built without the message: three reviewers found it, each alone; test first, fixed,
  merged, live page checked, five-part handover. 2.2 minutes, no permission asked or refused.
- "Repeat what I typed": one focused pass, merged, live, one round counted. 1.4 minutes. Undone on request: the page is as before.
- A request that lacks a fact (a phone number): blocked at the plan with that one question, nothing invented; answered, merged, live
  in 1.2 minutes. This one ran on the final code.
- Not shown by it: a second pass (none was needed), Codex. A first try at "blocked" named a package in the request, and the session
  took that as the OK for it; stopped before anything was installed.

## Undo
`git revert -m 1 <merge>` in the kit, push it, and let the containers update (`kit update`, or the nightly sync). The old
question at the merge comes back with the old settings. The records in `.kit/iterate/` can stay: nothing reads them then.
No data to recover.

## Handover
1. **Decisions I need to make**: publish the kit (push `main`), so that the other containers get it.
2. **How to try it**: send a small idea from the dashboard to a container that has the new kit. No question should come; the card
   goes to review, with a five-part message in the conversation. Answer with one thing to improve.
3. **What was built**: `/feature` approves its plan, reviews in one or two passes, merges, checks the live result and hands over.
   `kit merge` refuses what was not reviewed and approved. Undo: see above.
4. **What each pass improved**: see Review. Pass 2 was not needed.
5. **Open issues and suggestions**: a work copy made with the older kit needs one pass before it can be merged. Codex: the rules are
   written and its merge rule is checked, a whole feature was not run with it. To see after ten features: `kit iterate stats`.
