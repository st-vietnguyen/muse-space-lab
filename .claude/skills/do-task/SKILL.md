---
name: do-task
description: Do one task from specs/00X-<name>/tasks.md, or one fix from a review round. In the feature lane the agents implementer and reviewer write and review the tests, then the code; in the process lane the owner reviews both before anything is committed. Use for every implementation step.
---

# Do one task

Rules: CLAUDE.md §2 Implement. Take the first unchecked task in `tasks.md`, or the one the owner names, and read its FR, files and `AC-xx`.

Two lanes, same three steps:

- **Feature lane** (a roadmap feature or a bug in its worktree, led by the skill `run-features`; a bug's folder is `specs/bug-<N>-<name>/` and has no `plan.md`): the agent `implementer` writes, the agent `reviewer` reviews, you check and commit. You write no source code in the worktree yourself. No owner stop; what CLAUDE.md §2.3 lists is handed over (`run-features` step 5). All commands use `git -C <worktree>` / `pnpm -C <worktree>`. Before each task, check the issue still has the label `ready` (`gh issue view N --json labels`); without it, stop work on the feature and tell the owner.
- **Process lane** (a process change, CLAUDE.md §2.2, or any work the owner drives by hand): you write, the owner reviews at each **Stop**; if the owner asks for changes, apply them and stop again at the same step. There is no spec folder: the proposal the owner approved stands in for `tasks.md`, and deviations go into the PR description instead of `notes.md`.

Every task, and every fix from a review round, starts at step 0. A task with nothing to test (`config/docs`) and a fix from a review round then go on at step 2.

## 0. Start from the newest main

So the work always builds on the newest code, before anything else of the task:

1. `git -C <repo> fetch origin`. Never `git pull` (it may merge or rebase on its own), never rebase a pushed branch, and never push to `main` (CLAUDE.md §2.1).
2. **Main checkout.** On `main`, with nothing changed (untracked files of the owner outside `.claude/` aside): `git -C <repo> merge --ff-only origin/main`. On another branch whose PR is merged (`gh pr list --state merged --head <branch>` lists it) and that `origin/main` contains (`git -C <repo> merge-base --is-ancestor HEAD origin/main` succeeds), with nothing changed as above: `git -C <repo> switch main`, then the same ff-only. A branch with no merged PR is never switched away from, even with no commits of its own (a process branch just made). Anything else: stop and tell the owner. Process lane: the branch of the change in progress stays checked out, item 4. Feature lane: only while no other feature or bug is in progress (`gh issue list --label in-progress` lists this one alone); otherwise the main checkout is left as it is, because another lead session compares its `HEAD` before and after every agent run (below), and it is brought level at that session's start and at the merge gate.
3. **Feature lane: the worktree.** Between tasks only: `git -C <worktree> status --short` is empty. When `git -C <worktree> merge-base --is-ancestor origin/main HEAD` fails: `git -C <worktree> merge origin/main`, `pnpm -C <worktree> install --frozen-lockfile`, `lint`, `typecheck` and `test`, then push. A conflict outside the lockfile, and a merge after the PR's latest Claude review round, follow `run-features` step 4. A task already started (staged or unstaged work, read by a new session) is finished first; the merge comes before the next one.
4. **Process lane: the branch.** The first task, once item 2 left the main checkout on `main` level with `origin/main`: `git switch -c process-<topic>`. A later task, when the branch is behind `origin/main`: `git merge --no-ff --no-commit origin/main` (a plain merge commits at once) and the checks. **Stop:** show the owner the result (a clean merge, or how a conflict was resolved) and commit it only once they agree.

## Feature lane: after every agent run

Agents work on text they did not write, so check both checkouts yourself each time one finishes, before you use its report. Do it in this order, before the agent starts and after it finishes, and compare the two:

1. Your own two commands on the main checkout: `git -C <repo> status --short` and `git -C <repo> rev-parse HEAD`. They must be what they were. The script of the next step lives in the main checkout, so an unchanged main checkout is also what lets you trust it; if anything changed there, stop and do not run it.
2. `bash <repo>/.claude/skills/do-task/agent-check.sh <repo> <worktree> [reviewed test files]`. It reads through git, changes no file of either working tree, and prints the rest of the list below; when it cannot look (a wrong path, no `origin/main`, a test file git does not know) it prints `CHECK FAILED` and exits 1, which is never a clean answer. It is a net, not a proof: it does not see files git ignores, and the review still reads the diff. Its tests are in `tests/hooks/agent-check.test.mjs`.

What must hold:

- Main checkout: `git -C <repo> status --short` and `git -C <repo> rev-parse HEAD` are what they were (it supplies the rules; no agent writes there).
- `git -C <worktree> rev-parse HEAD` is what it was before the agent started (agents never commit).
- `git -C <worktree> status --short --untracked-files=all` lists no protected path (CLAUDE.md §2.3) and nothing staged that you did not stage.
- The reviewed tests are the ones you staged: `git -C <worktree> ls-files -s -- <test files>` shows the blob ids you noted in step 1, and `git -C <worktree> diff -- <test files>` is empty.
- After a `reviewer` run: the status and both hashes the script prints (tracked changes, and untracked files, which `git diff` leaves out) are exactly what they were before it started.
- After every run: no test helper or fixture changed outside the task's file list; after phase `code`, no other test either. The changes add no way to skip, narrow or invert a test (`.skip`, `.only`, `.todo`, `.fixme`, `.fail`, `.fails`, `skipIf`, `runIf`, or the options `skip`, `only`, `todo`, `fails`) and switch off no check in code (`@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `eslint-disable`, a coverage ignore): each of those is a loosened check and is handed over (CLAUDE.md §2.3).

Anything else than expected: do not commit it. A changed reviewed test goes back to step 1's review; a protected path, or a test deleted, skipped or loosened, is handed over.

## 1. Tests

For security-sensitive logic (guards, validation, permissions) the tests cover ways around the rule, not only the normal case.

- **Feature lane.**
  1. Start `implementer` (phase `tests`) with the repo root, the worktree path and the task ID. When "Current status" in `docs/ROADMAP.md` on `main` (`git -C <repo> show origin/main:docs/ROADMAP.md`, never a branch's copy) names a trial of another model for this feature's implementer, start every `implementer` of the feature on that model (the Agent tool's `model`); without one, the agent's own model applies. No agent but the `implementer` takes a trial's model: not the `reviewer`, not the lenses of `self-review`.
  2. Start `reviewer` (mode `tests`) with the same, plus the list of test files from the implementer's report, and nothing of the implementer's reasoning.
  3. Verify the findings; a `[question]` you confirm is a `[should-fix]`. The severity is the reviewer's: treating a `[should-fix]` as a nit is rejecting it. Fixes go back to the same implementer (continue it, in Claude Code with `SendMessage`, so it keeps its context; if it is gone, start a new one). Then you check the fixes yourself, as below, and write "checked by the lead" in the Review log instead of a round 2 line (at the retro of phase C, 15 second rounds in 007 and 008 had found three findings, each a name or a helper written twice). The reviewer's second round runs instead when:
     - round 1 had a `[blocker]` or a `[needs-owner]`;
     - you reject a `[blocker]`, `[should-fix]` or `[needs-owner]`: it goes back to the reviewer with your reason (you never drop a finding alone, CLAUDE.md §2.3);
     - the task is security-sensitive logic (guards, validation, permissions), or the fixes change anything under `tests/integration/`, `tests/hooks/`, `tests/boundaries/` or `tests/sandbox/`;
     - the fixes change a test that was already reviewed (staged, or committed by an earlier task), or a helper such a test uses; or, once the task's code exists (step 2.4, a fix from a review round), any test other than one in a new test file: that is where a test gets bent to fit the code. One exception, in this step while the task's code does not exist yet: a helper in `tests/e2e/` or of a unit test, moved or reused because the reviewer asked for it (most often into `tests/e2e/support.ts`), with the earlier test files that then use it; you check it (point 3), with the task's file list in `tasks.md` grown by them;
     - the fixes answer a finding with a document change that settles something: a task's type, file list, tests, FR or `AC-xx`, a package or version, an owner's answer, or a note that a line cannot be reached;
     - your check fails a second time, or you are in doubt.

     The second round is with the same reviewer (continued; if it is gone, a new one that gets the round 1 findings and what was done about each). Your check:
       1. Before the fixes: keep a copy (scratchpad) of every file `git -C <worktree> status --short --untracked-files=all` lists, as the reviewer saw it, and note `git hash-object` of each copy in your own context (agents can write in the scratchpad).
       2. After the fixes: `agent-check.sh` as in "after every agent run", with the reviewed test files. Each copy still has the hash you noted; one that does not is a check that failed, and the reviewer's second round decides. Read the diff of every file the fixes changed: `git diff --no-index <copy> <file>` for a file you copied, `git -C <worktree> diff -- <file>` for any other tracked file, `git diff --no-index /dev/null <file>` for a new one.
       3. Every finding of round 1 is answered by that diff, and the diff does nothing else: no test dropped unless a finding asked for exactly that, no check of a concrete value loosened or removed. In a helper or an earlier test file the diff only moves, renames or reuses: every earlier test keeps each check it had, and those tests still pass (the files that import a changed helper, `run-features` step 4).
       4. For each test the diff adds or rewrites, you can name the concrete value it checks and one wrong implementation it would catch, as the `reviewer` in mode `tests` would. A test that fails only because the module does not exist yet shows nothing about its strength.
       5. The checks run again. In this step: each new test still fails because the behaviour is missing, lint is clean, and typecheck reports nothing but the modules the task will create. After the code (step 2.4): the checks step 2.4 names.

       A fix that fails your check goes back to the implementer once. The Review log line says, per finding, what in the diff answers it, with the value and the wrong implementation of point 4 for a test.

     That second round is the last: a finding the reviewer keeps against your reason, a `[needs-owner]` that holds up, or a `[blocker]`/`[should-fix]` still open is handed over. After it, or after your own check of the fixes, nothing changes before the commit: a nit from round 2 goes into the Review log, not into the files; a fix the owner's answer to a hand-over asks for gets one more run of the reviewer on that fix alone.
  4. When the review passes (round 1 with nothing changed after it, round 2, or your check of the fixes), stage the reviewed test files by name (`git -C <worktree> add <files>`), with the helpers and earlier test files the fixes changed or created (from here on they count as reviewed test files: for `agent-check.sh` and for the `reviewer`), and note their blob ids (`git -C <worktree> ls-files -s -- <files>`) in the task's "Review log" line. The staged copy is the reviewed one: later checks compare against it, and a new session reads it as "tests reviewed".
- **Process lane.** Write only the task's tests and run them (`pnpm test <path>`; a browser test in `tests/e2e/` with `pnpm test:e2e <path>`, because `pnpm test` skips that folder and passes with no tests). **Stop:** show the owner the test files and what each test checks. Do not commit.

## 2. Code

The minimum code that makes the reviewed tests pass, written to the conventions in `.claude/rules/` (what the task writes is consistent with its neighbours and writes nothing twice). A different scope, or a technology HLD §11 does not list, is never decided here: feature lane, hand over; process lane, ask first, and also for another package, version, task order or split of tasks. Feature lane: another version (the newest `minimumReleaseAge` allows), task order or split of tasks is yours to decide, like an implementation detail: update `plan.md`/`tasks.md` in the same commit and record it in `notes.md`. A package the reviewed plan does not name stops the task until it is judged as `start-feature` step 6 says: one you may decide alone goes into `plan.md` and to the `reviewer` in mode `spec` before it is installed; any other, and any package for a bug, is handed over.

- **Feature lane.**
  1. Continue the same `implementer` (phase `code`). It also writes a `config/docs` task.
  2. Read the diff, then run the checks yourself: `pnpm -C <worktree> lint`, `typecheck`, `test` and `test:coverage`, and the whole browser suite when the task changes `apps/web/`, `tests/e2e/` or `playwright.config.ts`, under the shared lock: `flock -E 99 -w 1800 /tmp/musespace-e2e.lock pnpm -C <worktree> test:e2e` (exit code 99: the lock was not had in 30 minutes, hand over; `run-features` step 4). The implementer ran them already; yours is the run the review relies on, and the only whole browser suite of the task (`run-features` step 4) unless something changes after it: after any change, run them again before the review.
  3. Start `reviewer` (mode `code`) with the repo root, the worktree path, the task ID, the list of reviewed test files, and the result of your run of step 2.2 (each check, with the browser tests' count) with the two hashes `agent-check.sh` printed for that state (tracked changes, untracked files), so the reviewer can see that the worktree has not changed since. A `config/docs` task gets no reviewer, unless it is security-relevant as the skill `self-review` defines it; a fix from a review round gets the check of step 1.3 (yours, or the reviewer's second round in the cases it lists; the findings of a Claude review round on CI, or of the branch `self-review` in `open-pr` step 2, stand for round 1 there), and a test it changes goes through step 1's review.
  4. Verify the findings; fixes go to the implementer. After them, your checks again: the whole browser suite when the fixes change anything the trigger of step 2.2 names other than the task's own spec files (`apps/web/`, a helper in `tests/e2e/`, `playwright.config.ts`), otherwise the task's browser tests (`run-features` step 4). A missing test is written by the implementer, checked by the `reviewer` in mode `tests` (told that the test was added after the code), then staged like the others. Questions, rejected findings, your check of the fixes, the second round and the hand-over work as in step 1.3.
- **Process lane.** Write the code. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm test:e2e` when the change touches `apps/web/`, `tests/e2e/` or `playwright.config.ts` (CLAUDE.md §4). Self-review with the skill `self-review`. **Stop:** show the owner the diff, the self-review result (fixed, and not fixed with the reason) and any deviation from the plan. Do not commit.

## 3. Commit

Feature lane: when the review passes. Process lane: after the owner's approval.

`git status`, stage files by name (never `-A` or `.`), mark the task `[x]` in `tasks.md`, commit `T00X: <what>` (a review fix: `Review fix: <what>`), push. Write the message to a file and commit with `git commit -F <file>`: the guard reads the command text, quoted messages included. A failing hook means fixing the cause, never skipping it.

- Feature lane: `notes.md` with the task's "Review log" lines is part of the commit. Push with `git -C <worktree> push origin 00X-<name>`. Then go on with the next task in this session.
- Process lane: update "Current status" in `docs/ROADMAP.md` if this step changes it, then tell the owner that the next task starts in a new session (`/clear`, CLAUDE.md §2 Sessions).

After the last task, open the PR with the skill `open-pr`.
