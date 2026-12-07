# Notes bug 62 — `move-pictures-check`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 2 / 0 / 0 / 1 | All taken up. Should-fix: check A keeps its two comparisons of frames, but a page's clock installed in the test replaces `requestAnimationFrame` and with it the counter that the file's `beforeEach` sets up, so the count would stay at 0 (the reviewer tried both orders outside the repo: counter first 0 calls, clock first 20); T001 now sets the counter up after the clock, checks a count above 0 before the move and shows by a trial that a view asking for frames at rest fails (spec FR-002, FR-007, "Constraints and decisions"). Should-fix: `tasks.md` said there is no code review; `do-task` gives a `logic` task one whatever its diff, so the code step's review checks the empty diff, the staged tests, that the trials are put back and the whole browser suite. Nit: the spec did not name in one sentence the requirement the bug breaks (now in "Context": 006 FR-024 with AC-14). The reviewer found no protected path, no package, no approved behaviour changed, both tests keeping their names and every value of their comparisons (compared with `gallery.spec.ts`), every point of the issue mapped, and `picturesWhileBusy` used by the two checks only | reviewer 70 539 (both rounds, the same agent continued) |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. The three findings closed by the same reviewer; the fixes add no problem and weaken no comparison | counted in the line of round 1 |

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

## Outside this bug

- Four checks of `tests/e2e/gallery.spec.ts` resize the window, or look at the view, `MID_MOVE_MS` (400 ms) of real time into a move ("… after a resize to 1280 × 500 … during the move" and its neighbours). They take no pictures of the move and the issue does not name them; whether a very slow machine can make them act after the move has ended was not looked at. A candidate for the same stopped clock if one of them ever fails without a code change.
- Two worktrees that run the browser tests at the same time both want port 4173 (`playwright.config.ts`, `reuseExistingServer: false`); the second one stops with an error and has to be run again. For the process backlog: a port per worktree.
