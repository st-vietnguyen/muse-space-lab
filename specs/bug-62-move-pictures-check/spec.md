# Spec bug 62 — `move-pictures-check`

**Issue:** #62 · **Phase:** C (the 3D gallery of 006) · **Status:** Reviewed (2026-12-07)

## Context

Two automated browser checks of the 3D gallery take pictures of the room while the view moves to an artwork, and compare them with the picture before the move and the picture at rest. They take those pictures in real time: the test waits some hundred milliseconds, then asks the browser for one screenshot after the other, and keeps a screenshot only when the view was still moving before and after it. A move lasts 1 200 ms whatever the machine. On a slow machine the wait, the measuring of the canvas and one screenshot together can take longer than what is left of the move, so no picture is kept, and the check fails although the view moved as it should. That happened once on the build server, on the build of `main` for commit `ce6a48a`.

The view does what 006 asks: in every run of the reproduction it was busy for the whole move, came to rest on time, and every picture taken during the move differed from the start and from the rest. Only the checks are wrong: what they see depends on how fast the machine takes pictures. What that breaks is 006 FR-024 with AC-14: a browser check that runs on every push and fails only when the view is wrong.

**Sources:** issue #62 · 006 FR-018 (`specs/006-gallery-3d/spec.md`: every change of view moves the camera smoothly over 1 200 ms; a new goal during a move starts a new move from the current pose) · 006 FR-019 (busy while the camera moves) · 006 FR-021 (no frames while the camera rests) · 006 FR-024 (the browser test of the room) · the two checks, added by 006 T008 (`tests/e2e/gallery.spec.ts`) · AC-14 (browser tests on every push) · CLAUDE.md §4 (a reviewed test is corrected only through a new review, never loosened)

## User scenarios

### US1 — The checks of the moving view can be trusted (P1)

As a developer or an agent, I get a red build from these two checks only when the view really moves wrongly, so that a red build means something and work is not stopped for nothing.

**Independent test:** repeat both checks many times, also with the page slowed down so far that the uncorrected checks lose their pictures: they pass every time; and each still fails for a view that jumps instead of moving.

**Acceptance scenarios:**

1. **Given** the sample exhibition with the room shown, **When** the check of a move to the back wall's artwork runs, on a fast or a slow machine, **Then** it has a picture of every moment of the move it set out to look at, and passes.
2. **Given** the same, **When** the check of a new goal during a move runs, on a fast or a slow machine, **Then** the second goal is chosen at the moment of the first move the check set, it has its pictures from right after the second goal to the rest, and passes.
3. **Given** a view that jumps to its goal, at once or at the end of the move's time, **When** the check of a move runs, **Then** it fails.
4. **Given** a view that first finishes the old move, or jumps back to where it started, when a new goal is chosen during a move, **When** the check of a new goal runs, **Then** it fails.

## Edge cases

- **A machine so slow that one picture takes longer than the whole move:** the page's time stands still while a picture is taken, so the picture still shows the moment it was asked for.
- **The moment the view comes to rest:** a picture is counted as a picture of the move only while the view is marked busy; the pictures after the rest are not compared as pictures of the move.
- **Time measured by the checks:** how long the view was busy, and how long after the second goal it came to rest, are read on the page's clock, which is the clock the view itself moves by; the limits stay the ones the checks have today.

## Functional requirements

- **FR-001** The check "should move for at least 800 ms through pictures unlike the start and the end, requesting frames only while it moves" MUST take its pictures of the move at moments it sets itself on the page's clock: the page's clock is stopped before the click, then moved on in equal steps of 100 ms until the view is at rest, and a picture is taken after each step while the view is busy. How fast the machine takes a picture MUST NOT change which moments of the move the pictures show.
- **FR-002** That check MUST keep every comparison it has, with the same values: the view becomes busy once and then rests; it is busy for at least 800 ms and at most 1 700 ms (1 200 ms + 500 ms); at least one picture of the move is unlike both the picture before the move and the picture at rest, byte for byte; the artwork's colour is in the middle at rest; more frames were asked for at rest than before the move; and no frame is asked for in the second after the rest, with the page's clock running again. The two comparisons of frames MUST still count the frames the page asks for: the count is above zero before the move and higher at rest, and a view that keeps asking for frames at rest makes the check fail.
- **FR-003** That check MUST also find every picture taken from 200 ms to 1 000 ms after the click unlike both the picture before the move and the picture at rest. This is stronger than "at least one", and possible because the moments are now fixed.
- **FR-004** The check "should turn to a new goal during a move without a break and without first arriving at the old one" MUST work on the page's stopped clock in the same way: the second goal is chosen exactly 300 ms on the page's clock after the first, and a picture is taken after each further step of 100 ms while the view is busy.
- **FR-005** That check MUST keep every comparison it has, with the same values: the view becomes busy once and then rests, with no rest in between; it is busy for at least 1 300 ms (300 ms + 1 200 ms − 200 ms); it rests no later than 1 700 ms after the second goal; there is at least one picture; the first picture after the second goal is unlike the overview at rest; no picture equals the first artwork at rest; and the status and the overview at the end.
- **FR-006** Both corrected checks MUST pass on every run in the test browser, also with the page's processor slowed down 8, 12 and 20 times. Uncorrected, each check fails, at its comparison of the pictures as in the issue, once the page is slowed far enough; how far depends on what else the machine is doing at the time (the reproduction: the first check in some runs at 8 times, the second at 12 times; T001's trial: the first check in none of 40 runs at 8 times and in 19 of 20 at 20 times).
- **FR-007** Each corrected check MUST still fail for a view that moves wrongly: the first for a view that jumps to its goal at once and rests, for one that jumps to its goal at once and stays busy for 1 200 ms, and for one that stays at the start for 1 200 ms and then jumps, and for one that keeps asking for frames at rest; the second for a view that first finishes the old move, and for one that starts the new move from the overview instead of from where it is.
- **FR-008** Nothing of the app changes: the room, its moves and the page behave as they do on `main`. No other check changes in what it checks.

## Key entities

- **Check A:** the browser test "should move for at least 800 ms through pictures unlike the start and the end, requesting frames only while it moves".
- **Check B:** the browser test "should turn to a new goal during a move without a break and without first arriving at the old one".
- **The page's clock:** the time the page reads (its timers, its frames, its clock functions), which a browser test can stop and move on in steps. The file's check of the view turning between the two side walls already works this way.

## Success criteria

- **SC-001** With the page's processor slowed down 8, 12 and 20 times, each corrected check passes 20 of 20 repeats; each uncorrected check fails at least once in 20 repeats at one of these three rates, in the same trial on the same machine (the reproduction: check A 2 of 10 at 8 times, check B 3 of 10 at 12 times; T001's trial: check A 19 of 20 at 20 times).
- **SC-002** At normal speed each corrected check passes 100 of 100 repeats in the dev container.
- **SC-003** Each wrong view of FR-007 makes its check fail in a trial that is not committed.
- **SC-004** The whole browser suite and the other checks pass as on `main`.

## Constraints and decisions

- Two reviewed tests of 006 are corrected; each correction is reviewed like a new test, and no comparison is weakened (CLAUDE.md §4). Both keep their names.
- No new package, no change to a protected path, no change to approved behaviour (CLAUDE.md §2.2 "Bug"). Slowing the page's processor in a trial uses what the test browser already offers.
- A page's clock that a test installs takes the place of the browser's own way of asking for a frame, and with it of a frame counter set up before it. Check A's counter is therefore set up on the installed clock, and the task shows that it counts.
- One way of stepping the page's clock through a move: the file's existing check of the turn between the side walls and the two corrected checks share it (`.claude/rules/code-conventions.md`, one helper per behaviour).

## Assumptions

- **The view moves by the page's clock.** With the clock stopped and stepped, the view was busy from the click and at rest exactly 1 300 ms later (the move begins at the first step), at normal speed and slowed 8 and 20 times alike (`notes.md`, "The correction tried").
- **A slowed processor of the page stands in for the slow build server.** It gives the failure of the issue: the view reported as moving and then at rest, the move's time within its limits, and no picture kept.

## Out of scope

- Other checks of the file that act at a moment of real time during a move (a resize 400 ms into a move): the issue does not name them and they take no pictures of the move (`notes.md`, "Outside this bug").
- How long a move takes in real time on a slow machine: no requirement speaks of it.

## Mapping to the issue

| Issue #62 | Requirements |
|---|---|
| Expected: the check passes every time | FR-001, FR-006 · SC-001, SC-002 |
| Expected: a click on an artwork moves the view to it over about 1.2 seconds, through pictures that are neither the whole room nor the artwork at rest | FR-002, FR-003, FR-007 (the check still checks it, and more strictly); 006 FR-018 is met on `main` (`notes.md`, "Reproduced, and the cause") |
| "To decide with the fix: whether the check only loses its pictures on a slow machine … or the view really can reach its goal without the pictures in between" | Decided by the reproduction: the check loses its pictures; FR-008 |
| "One other check in the same file … takes pictures during a move the same way and may have the same weakness" | It has (the reproduction, at 12 times): FR-004, FR-005, FR-006, FR-007 |

## Clarifications

(None.)
