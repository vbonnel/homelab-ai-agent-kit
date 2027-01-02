---
name: iterate
description: The review passes of /feature (one, at most two), the agent's own decision to merge, and the owner's feedback afterwards. Used by /feature at its final check. Use it also when the owner answers a finished feature with something to improve ("make it bigger", "it should also...", "that's not what I meant").
argument-hint: "<what to improve in the finished feature>"
model: opus
---

# /iterate

What the owner said (empty when /feature calls this): **$ARGUMENTS**

The owner wants to see a result, not to approve steps. You decide, on evidence. `kit iterate` keeps
count and refuses what the rules forbid: when it refuses, do what its message says, never work around it
(no edit of `.kit/iterate/` or `.kit/test-result`). `kit iterate status` says where a feature stands and
the next step: start there in a resumed session.

- Called by /feature: do "A pass", then go back to its Step 6.
- The owner wants a finished feature improved: go to "Feedback".

## A pass
Before pass 1: the feature is complete, docs included, all is saved, `kit test` passes. It says `EARLIER CHECKS CHANGED`:
`kit test --before` runs them as they were, on the new code. One that fails is something you broke, to repair; or it is right, and gets
an `OLD` line in `## Review` (the form is printed): what works differently now, with the owner's own words that ask for it. The
reviewers judge these lines and the owner reads them. A later fix changes the code: both commands again before `kit iterate approve`.

1. `kit iterate begin 1`. It notes the version to come back to and writes the files for the reviewers:
   `BRIEF:` (the request, the acceptance checks, the last test run) and `CHANGES:`; a long change has its tests
   and docs apart, as `TESTS:` and `DOCS:`. It also prints the form of a finding (point 4), and under `TOUCHES:` what is delicate in this change and what
   that asks for. The change shows on
   a screen: take the screenshots now (/feature Step 5, 3), the reviewers get them.
2. **Fresh reviewers**, in parallel, each in its own context. Never your own opinion of your own work.
   - Always: the code review of /feature Step 5, and `kit-qa-reviewer` on the result: does it do what the
     owner asked, and is each acceptance check true? At level `low` the code review runs inside your own
     conversation, so it is not a fresh look: then ask `kit-qa-reviewer` to look for bugs in CHANGES too.
   - `kit-product-reviewer` when something visible changes. `kit-architect-reviewer` only when something that
     other code or stored data relies on changes: a data format, an API, a shared function.
     `kit-security-reviewer` when /feature Step 5 calls for it.
   - Each reviewer costs tokens whether it finds something or not: start the ones whose subject really
     changed, none "to be sure". `kit iterate stats` says what each one brought so far.
   - Prompt each with: "Review the result, not the plan", the paths of BRIEF and CHANGES, TESTS for `qa`,
     DOCS for `product`, the screenshots' paths for `product` (for `qa` only when a check is about the look),
     and "AGENTS.md is in the project folder".
   - One that stopped at its limit of steps without an answer: ask it once more for what it has. Still none: it did
     not review, and is not named in point 5.
3. **You verify.** A finding is a claim: check it in the code or by running it. Confirmed ones are
   - **significant**: a part of the request or an acceptance check not met, a bug, a risk for data or
     security, a flow that would confuse the owner. Fix them: a test that fails first when it is a bug.
   - **minor**: fix it when it is quick and safe, else it is a suggestion.
   - A new idea is never built here: write it down for the handover.
   Wrong ones get one line saying why.
4. `kit test`; take the screenshots of the screens these fixes changed again, and look at those only; tick each
   acceptance check with its `proof:`. Never delete, skip or weaken a test to get there. Write `## Review` in the
   spec, **one line per finding, in this form** (the kit reads it and the owner gets it word for word):
   `- P1 | significant | fixed | product, code | The list stayed empty after a search | test "comes back"`
   - `significant` or `minor`; `fixed`, `left` (not fixed: say why) or `wrong` (not true: say why).
   - Who found it: every reviewer that said it, `agent` or `tests` when none did. What was wrong: what the owner would
     have met, in their words, no code. Two reviewers, one problem: one line.
   - Be honest about the weight. It is how the owner sees whether a pass was worth its tokens.
   `kit save "pass 1: <name>"`.
5. `kit iterate end --reviewers code,qa,... "<the main fix>"`. Name only reviewers that really ran. It counts the
   lines itself and prints what the pass achieved and used. Nobody found anything: add `--fixed 0 --remaining 0`.

**The fixes break the tests** and repairing them fails: `kit iterate undo --reviewers ... --remaining <n> "<why>"`
takes back this pass alone, then `kit test`.

**Pass 2, only when something significant remains**: `kit iterate begin 2`. One fresh reviewer, of the kind
that fits what remains: BRIEF tells it to judge by itself before it reads the earlier conclusions. Fix, test,
write its `P2` lines (also what became of the problem it ran for), save, `kit iterate end` once more.

**Stop** when nothing significant remains. There is never a third pass: when something significant is
left after pass 2, or a check can't be made, or the change can't be undone safely, it is blocked.

## Blocked
Only for what you can't settle yourself: a permission that AGENTS.md or the kit's rules keep for the owner,
a fact nobody wrote down and no default fits, a significant issue left after the last pass.
1. `kit iterate block "<the one thing that is missing>"`: nothing is merged, the work copy stays.
2. Alert the phone, then the five parts of the handover (/feature Step 6); the first part says exactly
   what you need and why, part 4 comes from `kit iterate status`.
3. The owner answers: set `Status:` back to the step you are at and go on. Their answer changes the
   feature and the passes are over: `kit iterate answered "<what they said>"` gives one focused pass for it.

## Feedback
The owner tried the feature and wants something better. One answer is one round, whatever it lists.
1. **Merged already** (the usual case): `kit start --feedback <name of the feature>`, from the real project.
   It makes `<name>-2` (then `-3`), linked to the feature and its idea, and counts the round once.
   EnterWorktree. Not merged (it is blocked, or they changed their mind): stay in its own work copy,
   `kit iterate answered "<what they said>"` when the passes are over, and go on with 3.
   A question, or "undo it", is not feedback: answer, or follow "Undo" in /feature.
2. Write its spec as a small change: `## Request` has the owner's words; right under `Status:` the lines
   `Improves: <name>` and, when there is one, `Idea: <number>`. Acceptance checks: one per thing asked.
   No team check.
3. /feature Step 3 (build and test) and Step 4 (docs).
4. One focused pass: `kit iterate begin 1`, one fresh reviewer that fits the feedback, and the security review when
   its triggers apply. Fix, test, `kit iterate end`. There is no second pass: something significant left
   is blocked.
5. /feature Step 6: approve, merge, check, hand over the new result.

Only the owner says that a feature is done. Never mark it, and never ask whether it is.
