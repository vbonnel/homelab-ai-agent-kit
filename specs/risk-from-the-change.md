# The changed files say how risky a change is, not only the plan

Status: building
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
- "Yes" is the owner's words with the date, or a rule of `AGENTS.md` quoted word for word. The kit can't know whether the
  owner really said it: the result shows these words to them, above everything else.
- A change of logins needs the security review. The skill said so already; now the kit keeps to it.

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
- [ ] A migration with a plan that says "no" is not approved; with the owner's words and the date it is.
- [ ] The files of `Data files:` count, and a change can't take them off the list.
- [ ] A new package needs the owner's yes, another version does not.
- [ ] Logins, the live step, packages, permissions of the agent and rules are said first; an ordinary change says nothing.
- [ ] An undo doesn't believe a plan that says no change of data when a migration was merged.
- [ ] `scripts/test.sh` passes

## Team check
None: the plan was agreed with the owner in a conversation.

## Review

## Undo
`kit undo risk-from-the-change`. No data. A plan written meanwhile keeps its `Permission:` line, which the older kit reads too.

## Handover
**Decisions I need to make**: publishing the kit ("publish").
**How to try it**: see "Try it".
**What was built**: the kit reads the changed files to know how risky a change is. Stored data and new packages wait for the
owner's yes; logins, the live step, permissions and rules are said first in the result.
**What each pass improved**: see "Review".
**Open issues and suggestions**: a data format that no migration, SQL or `Data files:` line names is not seen.
