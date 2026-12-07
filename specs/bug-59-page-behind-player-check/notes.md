# Notes bug 59 — `page-behind-player-check`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | PASS | 0 / 0 / 0 / 0 / 2 | None open. The reviewer found the cause in these notes holding against the code (the room's controls are rendered only once the room is shown and add the 57 px; the page behind is held by `overflow: hidden` on the page while the player is open, which stops the wheel and the keys but not the browser moving the scroll position with content that grows above the window; the check reads its first position as soon as the first caption shows; the list's images have their sizes, so they cannot move the page), 004 FR-024 met on `main` (it is about the Visitor not being able to move the page behind), the correction within the issue's own words and narrowing the check to the state it was written for without loosening it against FR-024, T001 rightly `logic` and its trial acceptable as the regression proof. Nits, both taken up and checked by the lead: `tasks.md` now says that the corrected test passes from the start and that the code step is empty; the spec's edge case says what the check does in a browser that cannot show the room. The reviewer also showed that the room's change of height is approved behaviour (006 FR-017): "Outside this bug" says so now | reviewer 48 181 |
| T001 tests | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None. The corrected test passes from the start, by design (`tasks.md`); the reviewer repeated the trials with a throwaway file of its own, 10 runs each, and got the numbers of "The regression proof": the test as on `main` fails every time with the room held back (800, then 857), the corrected one passes (857 both times), and with the hold on the page behind taken away the corrected one fails at the wheel (857, then 557). It found the wait in the right place (the status text and the room's controls come from one value in one render, so the extra height is on the page when the text shows; nothing behind changes height afterwards without a Visitor's action), only three lines added and none removed, every comparison still exact, the helpers of 006 reused, no other check of `tests/e2e/` with this race, and the check not weakened against 004 FR-024. There is no code step and no code review: the app does not change. Staged: `story-player.spec.ts` d7416e7 | implementer 67 901 · reviewer 53 759 |
| branch (the whole branch before the pull request, lenses Correctness and Code quality) | 1 | PASS | 0 / 0 / 0 / 0 / 2 | Nothing to fix in the test. Nits, both taken up in these notes: the issue's "about 1 in 40" and the reproduction's 13 of 60 stand side by side without a reason for the gap (found by both lenses; "Reproduced, and the cause" now says that the reason is not known, with a guess); the head line of `tests/e2e/gallery-support.ts` names only the tests of the 3D view ("Outside this bug"). Both lenses found the three added lines within the rules, the wait the same statement the tests of 006 use, no import cycle, the page's height unable to change after the wait, and the three documents agreeing with each other and with the diff | Correctness 75 723 · Code quality 72 755 |

## State (2026-12-06)

Started from issue #59 (`bug`, `ready`, opened by the owner's account; drafted by the lead on 2026-12-06 at the owner's request, labelled `ready` by the owner the same day) on `origin/main` at `e82e933`, next to feature 005 `player-audio` (issue #18), which waits for a measurement by the owner. No new package.

## State (2026-12-07)

T001 is committed and PR #60 is open. The branch holds `main` at `9b8c639` (the process change of PR #61). `main` is red at that commit for this very bug: its browser tests failed at the check this PR corrects (expected 787, received 842). By the owner's answer of 2026-12-07 ("Owner's answers") this PR is the fix for the red `main`: one Claude review round, and the owner merges it, because the merge gate merges nothing while `main` is red. Until `main` is green again no other work starts.

## Owner's answers

- **2026-12-06, the dependency audit (the hand-over on PR #60).** The build of PR #60 was red at the step "Dependency audit" for a new advisory in `cross-spawn`, GHSA-w3gc-668g-rf8f, which the branch has nothing to do with. Handed over on the PR with three options: A, a process PR that adds the advisory to the audit's exceptions until 2026-12-20 (recommended); B, wait until 2026-12-20; C, lift the 21-day install rule for the package. The owner answered in the lead's session: "chọn A, làm trong phiên này đi". Done as PR #61 in the process lane, merged by the owner on 2026-12-06; this branch merged `main` afterwards.
- **2026-12-07, `main` red after PR #61 (asked in the lead's session).** The build of `main` for the merge commit of PR #61 failed in the browser tests, at the check of this bug and nowhere else. The lead offered: A, PR #60 as the fix (the merge of `main` into this branch pushed, the build, the review on CI, then the owner merges it, since the gate merges nothing while `main` is red; recommended); B, the owner runs the failed job on `main` again. The owner answered: "chọn A, làm tiếp đi". The lead had merged `main` into this branch locally before it had read that build's result (one command for both steps); the merge was not pushed until this answer.

## Reproduced, and the cause (2026-12-06)

A throwaway browser test in the worktree (not committed, deleted afterwards) did what the failing check does up to its first reading (a window of 800 × 300, the sample exhibition, "Start Story", the first caption visible) and then read, on every frame for 1.5 s, the page's scroll position, the page's height, the height of the room's region, the top of the list and the room's status text. 60 repeats on the code of `main`:

- In 47 the room had finished loading before the first reading: the status said "Viewing the whole room", the scroll position was 857 and nothing changed afterwards.
- In 13 the status still said "Loading gallery…" at the first reading and the scroll position was 800. Between 21 and 28 ms later the status became "Viewing the whole room", the room's region grew from 277 to 334 px, the list's top went from 408 to 465, the page's height from 2 438 to 2 495, and the scroll position from 800 to 857, each by the same 57 px.

So nothing scrolls the page. When the room finishes loading, its region gets 57 px higher (the room's controls appear under the picture), everything below moves down by that much, and the browser moves the scroll position by the same amount so that what is in the window stays where it is. The Visitor sees no move, and the player covers the window anyway. The check compares the scroll position with a reading taken before the room had finished, and so fails whenever the room finishes between the two: the values of the issue (800 and 857 in the dev container; 787 and 842 on the build server, a difference of 55 there) are these two states.

The requirement the check is for, 004 FR-024 ("the page behind it … MUST NOT scroll"), is met: the wheel and the scrolling keys move nothing. The fault is in the check, which the review of 004's branch added before the room existed above the list (`specs/004-canvas-player/tasks.md`, "Added by the branch review (FR-024)").

The two rates do not match, and why is not known: by this account every one of the 13 runs would have failed the check (the room finished well inside the check's 300 ms before its comparison), about 1 in 5, where the issue counts about 1 failure in 40 repeats of the check itself. A guess, not checked: the throwaway test used "Start Story" sooner after the page opened than the check does, which first reads the page's height, and so met the room still loading more often. The cause does not depend on the rate; the trials below hold the room back and get the failure every time.

## The regression proof (T001, 2026-12-06)

Trials by the implementer of T001; nothing of them is committed (a throwaway spec file, deleted; one style line taken out and put back).

- **The room held back** (one gallery image of the sample, `three-pears-gallery.svg`, answered only when the trial lets it through; 20 runs each). The test as on `main`, the image let through right after the first reading: fails 20 of 20 at the comparison after the wheel; the first reading is 800 with the status "Loading gallery…", the reading after the wheel 857 with "Viewing the whole room", 57 px further down every time. The corrected test, the image let through 1.5 s after the page opened: passes 20 of 20, the first reading 857 every time.
- **The corrected test repeated:** 200 of 200 (`--repeat-each 200`, 6.6 min).
- **The corrected test still catches a page behind that scrolls:** with `overflow: hidden` taken out of the style that holds the page behind while the player is open, it fails at the comparison after the wheel (expected 857, received 557). The style is back as it was.
- **No other check with this race** in `tests/e2e/`: the other position readings of `story-player.spec.ts` measure elements inside the open player, which fills the window and does not move with the page; every reading of the room in `gallery.spec.ts` comes after a wait for the whole room; the other files read no scroll position and no box.

## Decisions of the lead

- **The check is corrected, the product is not changed.** The issue left open whether the page really moves for a Visitor; the reproduction says it does not. The correction makes the check wait until the room has finished loading before the story is started, and leaves every comparison exact. A reviewed test of 004 changes, so the correction goes through the tests review again (CLAUDE.md §4); nothing is loosened.
- **No committed test for "the room finishes loading while the player is open".** What the scroll position should read then is nowhere required (it is the browser's doing and differs between browsers), and writing it down would be new behaviour, not this bug.
- **The regression proof is a trial, not a new test:** with the room's loading held back so that it finishes after the first reading, the check as it is on `main` fails every time and the corrected check passes; and the corrected check is repeated often enough to show the race is gone (`tasks.md`).

## Deviations

(None yet.)

## Outside this bug

- **The room's region changes its height when the room has loaded** (277 to 334 px in a window of 800 × 300: its controls appear), so on the exhibition page everything below the room moves down by 57 px at that moment. With the page at its top a Visitor sees the list jump down once. It follows from approved behaviour: 006 FR-017 offers the room's controls "while the room is shown, not while it loads". Keeping the region's height from the start (room for the controls while loading) would be a change to 006's page and its reviewed browser tests. For the owner: an issue of its own, or part of 007, which reworks the Visitor's page.
- `tests/e2e/gallery-support.ts` begins "Shared by the browser tests of the 3D view (spec 006)"; since T001 the story player's test file uses two of its helpers too. The line is in a file outside this task: for the task that next changes it.
- `tests/e2e/story-player.spec.ts` is also changed by feature 005 on its branch (its shared helpers move to `tests/e2e/support.ts`). The branch that merges second gets a small conflict in this file's imports.
