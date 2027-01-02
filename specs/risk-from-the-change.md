# The changed files say how risky a change is, not only the plan

Status: merging
Plan approved: by the agent, 2027-01-01
Size: normal
Database change: no
New settings (.env keys): none
Permission: none needed
Restart needed after merge: no

## Request
"yes do all that. but do the 3 fixes yourself instead of making them as ideas" (the owner, 2027-01-01). This is the first of the
three, as it was described to them: the changed files decide the risk of a change, a change of stored data needs their OK,
and each project can list the files that change its data.

## Goal
A feature that changes stored data, or adds a package, is not merged before the owner said yes, whatever its plan says. The
other delicate things (logins, the way the app goes live, the rules of the project) are still merged by the agent, and the
owner reads about them first.

## Not doing
- Asking the owner for anything else than today: stored data and new packages were theirs already.
- Seeing everything: a data format that is only in the code is known once `Data files:` names its file.
- Checks that are weakened, and trying the app before the merge: the two features after this one.

## Assumptions
- Stored data is seen in the names of migrations, `.sql` and Prisma files, in changed lines with SQL that changes a table,
  and in the files `AGENTS.md` lists. Tests and docs don't count. Tried on 465 merged features of real projects:
  6 were named, all 6 changed stored data, and no other feature did so by a migration or SQL.
- The `AGENTS.md` that counts is the one of the real project, so a change can't take a file off the list for itself.
- "Yes" is the owner's words in quotes with the date, or a rule of `AGENTS.md` quoted word for word that allows it. The kit
  can't know whether the owner really said it: the result shows these words to them, above everything else.
- A change of logins needs the security review, also when a later fix brings it. The skill said so already; now the kit keeps to it.
- The packages of the kit's own docs website (astro, sharp, pele...) are no new packages.

## Changes
- `lib/change.mjs` (new): what a change touches, read from its files and lines.
- `lib/iterate.mjs`: `begin` names it (also to the reviewers), `end` asks for the security review, `approve` refuses without
  the owner's yes, `handover` and the evidence page say first what the owner should look at. An undo no longer believes
  a plan that says "no change of data" when the files say otherwise.
- Project template and `/init-project`: the line `Data files:`. Skills `feature` and `iterate`, plan template, README.

## Test plan
`tests/test-change.mjs` (written first, seen to fail): throwaway projects with the real kit commands, own ports (45000, 45500).
Everything else: the existing tests.

## Try it
In a project, after the kit is published: nothing to do. The next feature that changes a table stops and asks you; the
next one that changes a login page says so above its summary.

## Acceptance checks
- [x] A migration with a plan that says "no" is not approved; with the owner's words and the date it is.
  proof: test "stored data changes: the word of the plan is not enough, the owner says yes before the merge"
- [x] The files of `Data files:` count, and a change can't take them off the list.
  proof: tests "AGENTS.md names what else changes the stored data of a project", "a change can't take a file off the list for itself"
- [x] A new package needs the owner's yes, another version does not.
  proof: test "a new package needs the owner; another version of a known one is only said"
- [x] Logins, the live step, packages, permissions of the agent and rules are said first; an ordinary change says nothing.
  proof: tests "said at the start of the review, to the reviewers, and first after the merge", "a change that touches none of it says nothing about it"
- [x] An undo doesn't believe a plan that says no change of data when a migration was merged.
  proof: test "an undo doesn't believe a plan that says no change of data when the files say otherwise"
- [x] `scripts/test.sh` passes. proof: kit test, 277 tests, 0 failed

## Team check
None: the plan was agreed with the owner in a conversation.

## Review
- P1 | significant | fixed | code, qa | A feature could take its own file off the list of data files; the result and the undo then said nothing about the data | test "a change can't take a file off the list for itself"
- P1 | significant | fixed | code, qa | In the list of data files, what came after a remark or the word "and" was not read, so a change there needed no OK | test "AGENTS.md names what else changes the stored data of a project"
- P1 | significant | fixed | code, qa | A rule that says "never without the owner's OK" was accepted as the owner's permission | test "a rule that keeps something for the owner is no permission"
- P1 | significant | fixed | code | A table deleted with "drop table" in small letters was not seen | test "stored data is seen in the files and in the lines"
- P1 | significant | fixed | code, qa | Logins changed by a later fix got no security review | test "logins that change after the security review get another one"
- P1 | minor | fixed | qa | A button called "Create view selection" looked like a change of the database: a needless question | test "stored data is seen in the files and in the lines"
- P1 | minor | fixed | qa | A permission without the owner's words ("waiting for the owner since ...") was accepted | test "stored data changes: the word of the plan is not enough"
- P1 | minor | fixed | code | A rule below a smaller heading could be taken out without a word | test "a rule below a smaller heading is a rule too"
- P1 | minor | fixed | qa | Packages listed by their address, in a requirements folder or next to the browser tests were not seen | test "packages are seen wherever they are listed"
- P1 | minor | fixed | agent | The example in the plan template, left as it is, counted as the owner's yes | test "stored data changes: the word of the plan is not enough"
- P1 | minor | left | qa | A test file named test_x.py outside a tests folder counts as the app's own code when it has SQL | rare, and it only costs one question

## Undo
`kit undo risk-from-the-change`. No data. A plan written meanwhile keeps its `Permission:` line, which the older kit reads too.

## Handover
**Decisions I need to make**: publishing the kit ("publish").
**How to try it**: see "Try it".
**What was built**: the kit reads the changed files to know how risky a change is. Stored data and new packages wait for the
owner's yes; logins, the live step, permissions and rules are said first in the result.
**What each pass improved**: see "Review".
**Open issues and suggestions**: a data format that no migration, SQL or `Data files:` line names is not seen.
