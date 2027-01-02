# A change can't weaken the tests that judge it

Status: merging
Plan approved: by the agent, 2027-01-02
Size: normal
Database change: no
New settings (.env keys): none
Permission: none needed
Restart needed after merge: no

## Request
"yes do all that. but do the 3 fixes yourself instead of making them as ideas" (the owner, 2027-01-01). This is the second of
the three, as it was described to them: a change can't weaken its own tests.

## Goal
When a feature changes or removes a test that was there before, the old test still has its say: it runs on the new code. If it
fails, either the feature broke something, or the owner asked for what is different, and then the result tells them so.

## Not doing
- Forbidding changes of tests: on 619 merged features of real projects, four in ten change an existing test or the test
  script, nearly always because the app works differently on purpose.
- Judging whether a new test is good: that stays with the fresh reviewers.
- Checking what the agent says it did, and trying the app before the merge (the latter is the feature after this one).

## Assumptions
- A test counts as changed when one of its lines is gone (not: a remark or an import), when a line came in that switches tests
  off (`exit 0`, `test.skip`), or when `scripts/test.sh`, the settings of the tests, or a test command of `package.json`
  changed. New tests change nothing for the old ones.
- The old tests run only when they were changed, by a command of their own. They run in a folder of their own inside the work
  copy, so no file of it moves. That takes as long as one more test run.
- A test run stops at the first part that fails, so the kit can't know how many old tests fail. It asks for the reason once;
  the fresh reviewers look whether each failure is explained. Something that fails only since they looked is shown to one of
  them again.
- "Asked for" needs the owner's own words from the request, their answer, or the feature that is improved.
- The rules for the review (`REVIEW.md`, `Internet-facing:`) come from the real project.

## Changes
- `lib/change.mjs`: which checks from before a change touched, and how to put them back as they were.
- `bin/kit`: `kit test` names them, `kit test --before` runs them; `kit test` fails while `scripts/test.sh` is still the empty
  template. `kit help` no longer runs `kit features` in the middle of its text.
- `lib/iterate.mjs`, `lib/pass-report.mjs`: `begin` and `approve` refuse without that run, or while a failure has no `OLD`
  line in the plan; the reviewers get the lines and the output; the result says what works differently than before. A
  failure that only came with a repair after the review needs one more fresh look (`kit iterate recheck`).
- `lib/features.mjs`: the folder of the old tests is no feature.
- Skills `feature`, `iterate`, `init-project`, the QA reviewer, the test template, settings, README.

## Test plan
`tests/test-old-checks.mjs` (written first, seen to fail): throwaway projects with the real kit commands, own ports (46000).
Then the new command on past features of the real projects, in throwaway clones in their own containers.

## Try it
In a project, after the kit is published: nothing to do. When a feature changes what an old test checked, its result has a line
"Works differently than before, as asked", with the words of yours that asked for it.

## Acceptance checks
- [x] A test script that was emptied does not hide a broken app: no review and no merge before the old one ran.
  proof: test "a test script that was emptied does not hide a broken app"
- [x] An old test that fails needs the owner's words from the request; words that are not there are refused.
  proof: test "a check from before fails: the plan says what is different now, with the words that asked for it, and so does the result"
- [x] The result says what works differently than before; tests that were only out of date are counted, not listed.
  proof: the same test, and "only the check was out of date: the owner reads how many, not each one"
- [x] A feature that changes no old test is asked for nothing.
  proof: test "a feature that changed no check from before is asked for nothing"
- [x] The rules for the review come from the real project, not from the change.
  proof: test "the rules for the review are those of the real project, not of the change"
- [x] A project without a test fails `kit test` until a feature brings one.
  proof: test "a project without a test: the first feature brings one"
- [x] `scripts/test.sh` passes
  proof: kit test, 292 of 292

## Team check
None: the plan was agreed with the owner in a conversation.

## Review
- P1 | significant | fixed | code, qa | An old test could be switched off by adding a line to it, and nobody would have known | test "a check counts as changed when a line of it is gone or one came in that switches checks off"
- P1 | significant | fixed | code, qa | A check taken out of an old test went unnoticed when a new test had the same line | the same test
- P1 | significant | fixed | code, qa | A project that forgot the last line of the template in its test script would have failed every test run, and its checks could have been removed unseen | test "a project without a test: the first feature brings one"
- P1 | significant | fixed | code | A long sentence of yours, quoted word for word, was refused as not yours, so the feature could not be merged | test "long words of the owner are theirs as well"
- P1 | significant | fixed | code, qa | An old test that broke after the review could hide behind the explanation of another one | test "what failed when the reviewers looked may go on failing, something new that fails may not"
- P1 | minor | fixed | qa | Python tests next to the code, and pictures that tests compare with, were not seen as tests | the first test again
- P1 | minor | left | code | When the real project moved on during a feature, the old tests do not run on the two together | that other work passed them before its own merge, and all tests of today run on the two together
- P1 | minor | left | qa | Settings of tests inside pyproject.toml, setup.cfg or the jest part of package.json are not compared | none of the 13 projects has one
- P1 | minor | wrong | qa | The run of the old tests has no other settings files and no built folders | a new work copy has none either, and 20 past features of ten real projects ran well like that

## Undo
`kit undo checks-out-of-reach`. No data to recover.

## Handover
**Decisions I need to make**: None.
**How to try it**: nothing to do; the next feature that changes an old test shows it in its result.
**What was built**: a feature that changes or removes an existing test is judged by the old one too. If the old one fails, the
plan has to quote your words that ask for the difference, a fresh reviewer judges it, and the result tells you.
**What each pass improved**: see the facts of the kit.
**Open issues and suggestions**: a run of the old tests takes as long as the tests do; about four features in ten need it.
