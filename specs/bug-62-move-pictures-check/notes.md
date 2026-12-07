# Notes bug 62 — `move-pictures-check`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 2 / 0 / 0 / 1 | All taken up. Should-fix: check A keeps its two comparisons of frames, but a page's clock installed in the test replaces `requestAnimationFrame` and with it the counter that the file's `beforeEach` sets up, so the count would stay at 0 (the reviewer tried both orders outside the repo: counter first 0 calls, clock first 20); T001 now sets the counter up after the clock, checks a count above 0 before the move and shows by a trial that a view asking for frames at rest fails (spec FR-002, FR-007, "Constraints and decisions"). Should-fix: `tasks.md` said there is no code review; `do-task` gives a `logic` task one whatever its diff, so the code step's review checks the empty diff, the staged tests, that the trials are put back and the whole browser suite. Nit: the spec did not name in one sentence the requirement the bug breaks (now in "Context": 006 FR-024 with AC-14). The reviewer found no protected path, no package, no approved behaviour changed, both tests keeping their names and every value of their comparisons (compared with `gallery.spec.ts`), every point of the issue mapped, and `picturesWhileBusy` used by the two checks only | reviewer 70 539 (both rounds, the same agent continued) |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. The three findings closed by the same reviewer; the fixes add no problem and weaken no comparison | counted in the line of round 1 |
| T001 tests | 1 | CHANGES | 0 / 1 / 0 / 0 / 1 | Both taken up. Should-fix: the stepping helper's callback `atStep` gives a boolean and its name does not say so (`code-conventions.md`, "Names"). Nit: the new comment on `REST_MARGIN_MS` says "on the page's clock" while check B still reads it in real time until T002 (the comment goes back to its committed wording; T002 rewords it). The reviewer compared the corrected check A with its committed version comparison by comparison: none dropped or loosened, the name unchanged, two added (every picture from 200 to 1 000 ms; a frame count above 0 before the move); the turn between the side walls reads what it read before (the same 40 steps); `moveBy` behaves the same. Its own trials in a copy outside the worktree: corrected check A 20 of 20 at normal speed, 5 of 5 at 12 times, 10 of 10 at 20 times; the check as on `main` 10 of 10 passing at 8 times and 10 of 10 failing at 20 times with the issue's failure; the three wrong views, the view asking for frames at rest and the counter set up before the clock each fail where the implementer's report says; and a view that stands still for 500 ms and then moves fails only the added comparison (the committed test passes it). It found the changed rate of the proof (FR-006, SC-001, `tasks.md`) consistent with its numbers, and asked that `notes.md` not call it an implementation detail (reworded) | implementer 117 852 (with the fixes) · reviewer 102 566 (both rounds, the same agent continued) |
| T001 tests | 2 | PASS | 0 / 0 / 0 / 0 / 1 | None open. Both findings closed: the stepping helper's `atStep` gives nothing back and an optional `isDone` says when the steps stop, asked after the step's picture as before; the comment on `REST_MARGIN_MS` is the committed one. The reviewer ran the corrected check A and the turn between the side walls 5 of 5 each in its copy. Nit of this round, not put into the file after the last round: one line of the new comment on `stepClockAfter` is 134 characters long where its neighbours are wrapped at 120 (T002 changes that file and wraps it). Staged: `gallery.spec.ts` c455e90, `gallery-support.ts` b077776 | counted in the line of round 1 |
| T001 code (nothing to write: the diff outside the tests and the documents is empty) | 1 | CHANGES | 0 / 1 / 0 / 0 / 0 | Should-fix, taken up and checked by the lead (wording of `notes.md` only): `tasks.md` says the trials' steps and numbers go into `notes.md`, and the implementer's were not there (100 of 100 at normal speed, the corrected check at the three rates, each wrong view with the comparison it fails at); now "The regression proof (T001)", from the implementer's report. The reviewer found the staged tests the ones of round 2 and unchanged, no way to skip a test, no source file, other test, helper or fixture changed, nothing untracked, no protected path, no check loosened, and the three documents saying what was built. Checks by the lead on this state: lint, typecheck, 1 825 unit tests with coverage (no file of `packages/` or `apps/` changed), the whole browser suite (92 of 92) | the reviewer of the tests, continued: 6 109 more (108 675 in all) |
| T002 tests | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None. The reviewer compared the corrected check B with its committed version comparison by comparison: all seven kept with their values, the name unchanged, the second goal exactly 300 ms after the first on the stopped clock, the first picture now the one 100 ms after the second goal (earlier and fixed, not weaker), a missing time unable to let it pass; check A's one changed line the same filter; the stepping helpers changed in comments only; `picturesWhileBusy` and its constant gone with nothing referring to them. It judged the limit of 60 s to change no comparison (three tests of the file have 60 or 90 s) and the two new "Deviations" and "The regression proof (T002)" to say what the diff does. Its own trials in a copy outside the worktree: the corrected checks A and B and the turn between the side walls 5 of 5 each at normal speed; corrected check B 10 of 10 slowed 20 times; both wrong views fail at the comparisons the implementer names (2 127 against 1 700; `Expected: false`, `Received: true`). **It could not repeat the failure of check B as on `main`: 30 of 30 passed slowed 20 times and 10 of 10 slowed 12 times,** where the implementer's log shows 16 of 20 and 1 of 20 failing; so for check B the failing run of SC-001 rests on the implementer's trial and on the lead's reproduction (3 of 10 at 12 times), which fits what FR-006 says about the machine's load. Staged: `gallery.spec.ts` d13374a, `gallery-support.ts` 9e6027f | implementer 37 677 (continued from T001) · reviewer 26 679 (continued) |
| T002 code (nothing to write: the diff outside the tests and the documents is empty) | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None. The reviewer found the staged tests the ones it reviewed and unchanged, no way to skip a test, no source file, other test, helper or fixture changed, nothing untracked, no protected path, no check loosened, and the documents saying what was built. Checks by the lead on this state: lint, typecheck, 1 825 unit tests with coverage (no file of `packages/` or `apps/` changed), the whole browser suite (92 of 92) | the same reviewer, continued: 5 195 |
| branch (the whole branch before the pull request, after the merge of `main` at `1f4a0b6`; lenses Correctness and Code quality) | 1 | PASS | 0 / 0 / 0 / 1 / 3 | Nothing to fix. Correctness: none; the lens went through FR-001 to FR-008, found every comparison of `main` kept with its constants, every compared time on the page's clock, a missing time failing the check, and each wrong view of FR-007 failing. Code quality: no broken convention, nothing written twice, no dead code. Its three nits and its question are not taken up, because each would change a reviewed test for wording only ("Known limits"): both checks read the last goal's time and the rest's time with the same two lines before `picturesOfMove`; check A's list of the nine moments is built by its own arithmetic next to the stepping's; `isUnlikeStartAndEnd` names a function and a key of the compared objects; and the question whether a comment should say that check A's "at least one picture" is kept on purpose although the added comparison implies it (it is: FR-002) | Correctness 49 426 · Code quality 52 310 |

## State (2026-12-07, after T002)

Both tasks are committed: check A (T001) and check B (T002) run on the page's stopped clock, and `picturesWhileBusy` is gone. No file of the app changed. Next: the review of the whole branch, then the pull request.

## State (2026-12-07)

Started from issue #62 (`bug`, `ready`, opened by the owner's account) on `origin/main` at `89edf7f`, with CI on `main` green. Feature 005 `player-audio` (issue #18) is led by another session of the owner's at the same time; this session leaves it alone. No new package.

## Reproduced, and the cause (2026-12-07)

A throwaway browser test in the worktree (not committed, deleted afterwards) did what check A does (the sample exhibition, the room shown, a click on the back wall's artwork, 400 ms of waiting, then pictures in real time as `picturesWhileBusy` takes them) and logged when each step ended, when each screenshot began and ended, whether it was kept, and whether it equalled the picture before the move or the picture at rest. To stand in for a slow machine it slowed the page's processor through the test browser's own switch for that (Playwright's `page.context().newCDPSession(page)`, then `Emulation.setCPUThrottlingRate` with a rate); no package is needed. It ran on a Playwright config of its own on another port (4183), because another worktree's browser tests may use 4173 at the same time.

Check A, times in ms after the click:

- **Normal speed, 20 runs:** the view busy from about 6 and at rest at about 1 230 to 1 250 every time. Measuring the canvas (`canvasBoxOf`) ended at about 460, in two runs only at 740. A screenshot took 50 to 230. Between 1 and 5 pictures were kept; every kept picture was unlike the start and the rest. A last screenshot that ended after the rest equalled the picture at rest and was dropped, as the helper intends. 20 of 20 would pass, 2 of them with one or two pictures only.
- **Slowed 4 times, 10 runs:** the measuring ended at about 690, 1 or 2 pictures kept. 10 of 10 would pass.
- **Slowed 8 times, 10 runs:** the measuring ended at about 760 to 840, and in two runs at 1 036 and 1 288; a screenshot took 170 to 400. 8 runs kept one picture; **2 runs kept none**: the first screenshot ended after the view was at rest (1 319 and 1 386). In those two the check's `some(…)` over no pictures is `false`: the issue's `Expected: true`, `Received: false`, with the view reported busy and then at rest and the move between 800 and 1 700 ms, exactly as on the build server.

Check B (a second goal 300 ms into a move), the same way: slowed 8 times, 10 of 10 would pass with 1 to 3 pictures; **slowed 12 times, 3 of 10 kept no picture** and would fail at `during.length`. At that rate the test's own clicks also come late (the second goal 0.7 to 1.4 s after the first instead of 0.3 s), so the check's real-time moments drift as well.

So the view does what 006 FR-018 and FR-019 ask, and the cause is the one the issue guesses: the checks take their pictures in real time, and on a slow machine the wait, the measuring of the canvas and one screenshot outlast the move. The second half of the guess (the only pictures kept come from the very end and look like the rest) did not occur in these runs: a picture that equalled the rest was always one taken after the rest, and dropped.

## The correction tried (2026-12-07)

A second throwaway test (deleted too) installed the page's clock before loading, stopped it before the click (`page.clock.pauseAt`), moved it on in steps of 100 ms (`page.clock.runFor`) and took a screenshot of the canvas after each step, as the file's `middleColoursDuringMove` does for the turn between the side walls. 4 runs each at normal speed, slowed 8 times and slowed 20 times gave the same result every time: busy at 0, at rest at 1 300 on the page's clock (the move begins at the first step); the pictures at 100 to 1 200 all taken while busy and all unlike the start and the rest; the pictures at 1 300 to 1 500 equal to the rest. In real time the 15 steps took 1.2 to 1.8 s at normal speed and 4.4 to 6.4 s slowed 20 times.

## Decisions of the lead

- **Both checks are corrected, in two tasks.** The issue names check B as possibly having the same weakness; the reproduction shows it has.
- **The whole of each check runs on the page's stopped clock,** not only its pictures: the pictures, the busy time and the moment of the second goal belong to one move, and a check that measured the time on one move and took the pictures on another would say less about either. The limits stay as they are (at least 800 ms, at most 1 700 ms, and so on); they are now read on the clock the view moves by.
- **Check A gains one comparison** (every picture from 200 to 1 000 ms unlike the start and the rest): with fixed moments it costs nothing and catches a view that stands still for part of the move, which "at least one" does not.
- **Pictures every 100 ms,** not every 20 ms as the colours of `middleColoursDuringMove`: a picture of the whole canvas takes 50 to 230 ms at normal speed, so 12 to 15 of them keep the test well inside its time, also on a slow machine.
- **Both tests keep their names;** nothing is split off into a new test, so no reviewed test disappears.

## The regression proof (T001, 2026-12-07)

Trials by the implementer of T001; nothing of them is committed. Throwaway files in the worktree, deleted afterwards: a Playwright config on port 4183 and two copies of `tests/e2e/gallery.spec.ts`, one as on `main` and one corrected with a line that logs its values. Both copies slowed the page's processor in their `beforeEach` (`page.context().newCDPSession(page)`, then `Emulation.setCPUThrottlingRate` with the rate). Each line below is one run with `--repeat-each`.

Check A as on `main`:

- slowed 8 times: 20 of 20 passed, and 20 of 20 in a second run;
- slowed 12 times: 20 of 20 passed;
- slowed 20 times: 1 of 20 passed; the 19 others failed at the comparison of the pictures (`during.some(…)`, `Expected: true`, `Received: false`), the issue's failure.

Check A corrected:

- slowed 8, 12 and 20 times: 20 of 20 passed at each rate;
- normal speed, the file as committed with T001: 100 of 100 passed (`--repeat-each 100`).

What a correct run reads, the same in all 60 logged runs at the three rates: the view at rest 1 300 ms after the click on the page's clock and busy for 1 300 ms; 3 frames asked for before the move and about 80 at rest; the pictures at 100 to 1 200 ms unlike the start and the rest, the picture at 1 300 ms equal to the rest and not counted as a picture of the move.

Wrong views, each a change to `packages/gallery-engine/src/GalleryCanvas.tsx` (the part that reads the time of a move and decides that the view rests), put back after the trial and compared with a copy of the file; the corrected check A fails for each:

- a view that jumps to its goal at once and rests (the time of the move taken as 1 200 ms from the first frame): at "busy for at least 800 ms" (received 10);
- a view that jumps to its goal at once and stays busy for 1 200 ms: at "at least one picture unlike the start and the rest" (`Expected: true`, `Received: false`; every picture equals the rest);
- a view that stays at the start for 1 200 ms and then jumps: at the same comparison (every picture equals the start);
- a view that keeps asking for frames after it has come to rest: at the last comparison, no frame in the second after the rest (expected 101 calls, received 156). A first try of this trial did not keep asking for frames at rest (it only asked for more before the move), and the check passed it; the trial was wrong, not the check.
- The frame counter set up only by the file's `beforeEach`, before the clock is installed (the test's own `countFrames` taken out): at "frames before the move above 0" (received 0; the count at rest was 0 too).

The reviewer's own trials, in a copy outside the worktree, are in the "Review log" (T001 tests, round 1); among them a view that stands still for 500 ms and then moves, which fails only the comparison T001 adds.

## The regression proof (T002, 2026-12-07)

Trials by the implementer of T002, set up as for T001 (a throwaway config on port 4183; a copy of the spec file and of `gallery-support.ts` as on `main`, and a copy of the corrected file with one line that logs; the page's processor slowed in a `beforeEach`); nothing of them is committed.

Check B as on `main`:

- slowed 8 times: 20 of 20 passed;
- slowed 12 times: 19 of 20 passed; 1 failed at the busy states (two more entries than `[true, false]`: the second click came so late that the view had come to rest in between);
- slowed 20 times: 4 of 20 passed; 16 failed at "at least one picture" (`Expected: > 0`, `Received: 0`), the same loss of pictures as in the issue.

Check B corrected:

- slowed 8 and 12 times: 20 of 20 passed at each rate;
- slowed 20 times: 19 of 20 passed with the test's usual limit of 30 s; 1 run ran out of that time during a screenshot, with no comparison failed. With a limit of 60 s for this test ("Deviations"): 20 of 20, each run taking 12.3 to 22.5 s;
- normal speed, the file as committed with T002: 100 of 100 passed (`--repeat-each 100`).

What a correct run reads, the same in all 80 logged runs at the three rates: busy for 1 600 ms, at rest 1 300 ms after the second goal on the page's clock; 12 pictures of the move (100 to 1 200 ms after the second goal), each unlike the overview at rest and unlike artwork 1 at rest; the picture at 1 300 ms equal to the overview and not counted.

Wrong views, each a change to `packages/gallery-engine/src/GalleryCanvas.tsx`, put back after the trial and compared with a copy of the file; the corrected check B fails for each:

- a view that first finishes the move to artwork 1 and only then starts the move back: at "at rest no later than 1 700 ms after the second goal" (received 2 132; busy for 2 432). Its pictures do not catch it: this view passes artwork 1 between two steps of 100 ms;
- a view that starts the new move from the overview's pose instead of from the pose it has: at "the first picture after the second goal unlike the overview" (`Expected: false`, `Received: true`; every picture equals the overview).

The implementer's last runs on the repo's own config: the file 33 of 33, the whole browser suite 92 of 92; lint and typecheck pass.

## Deviations

- **The rate of the regression proof (T001, 2026-12-07; the lead's decision: a number of a reviewed success criterion, changed because the trial did not give it; nothing of the corrected test is weaker for it).** The reviewed `spec.md` (FR-006, SC-001) and `tasks.md` asked for the uncorrected check A to fail at least once in 20 repeats at 8 times. In the implementer's trial it did not: 0 of 40 at 8 times, 0 of 20 at 12 times, 19 of 20 at 20 times, each failure the issue's (`Expected: true`, `Received: false` at the comparison of the pictures). Why the reproduction got 2 of 10 at 8 times is not known; a guess, not checked: the other session's work on 005 loaded the container's two processors at that time. The rate at which the pictures are lost belongs to the machine and its load, not to the check; the three documents now ask for a failure at one of the three rates and give both sets of numbers. Nothing else of the proof changes: the corrected check passes 20 of 20 at all three rates.
- **Which pictures count as pictures of the move (T001).** `tasks.md` says a picture is kept "while the view is busy". The corrected test decides that afterwards, from the times on the page's clock (a picture counts when its moment is before the moment the page reported the rest), not by reading the busy mark right after the screenshot: the mark is set by a render that is not tied to the stopped clock.

- **Check B gets a time limit of 60 s (T002, 2026-12-07; the lead's decision).** Not in the reviewed `tasks.md`. Check B makes two moves in real time before the stepped one, and with the page slowed 20 times one of 20 runs ran out of the usual 30 s during a screenshot; FR-006 asks for a pass on every run at that rate. `test.setTimeout(60_000)` is what three other tests of the file already have. It changes no comparison and no value: a longer limit lets a slow run finish, it does not let a wrong view pass.
- **One rule for "a picture of the move" in both checks (T002).** The filter of T001 became the helper `picturesOfMove`, used by check A and check B: a picture counts when its moment, counted from the last goal, is before the rest the page reported. For check B "the first picture after the second goal" is therefore the picture 100 ms after it, where the committed test took the first screenshot that happened to be kept.

## Known limits

- **The rate at which the uncorrected checks fail is the machine's.** The lead's reproduction, the implementer's trials and the reviewer's trials gave different rates for the same test (check B as on `main`, slowed 20 times: 16 of 20 failing for the implementer, 0 of 30 for the reviewer). What all three agree on: when a check as on `main` fails under a slowed page, it fails at its comparison of the pictures with no picture kept, and the corrected checks passed every run at every rate.
- **Nits of the branch review, not taken up** (each would change a reviewed test for its wording only): both checks read the last goal's time and the rest's time with the same two lines before `picturesOfMove`; check A builds its list of the nine moments with arithmetic of its own next to the stepping's; `isUnlikeStartAndEnd` names both a function and a key of the compared objects. Check A's "at least one picture unlike the start and the rest" follows from the comparison T001 adds; it is kept on purpose (FR-002: every comparison of the reviewed test stays).

## Outside this bug

- Four checks of `tests/e2e/gallery.spec.ts` resize the window, or look at the view, `MID_MOVE_MS` (400 ms) of real time into a move ("… after a resize to 1280 × 500 … during the move" and its neighbours). They take no pictures of the move and the issue does not name them; whether a very slow machine can make them act after the move has ended was not looked at. A candidate for the same stopped clock if one of them ever fails without a code change.
- Two worktrees that run the browser tests at the same time both want port 4173 (`playwright.config.ts`, `reuseExistingServer: false`); the second one stops with an error and has to be run again. For the process backlog: a port per worktree.
