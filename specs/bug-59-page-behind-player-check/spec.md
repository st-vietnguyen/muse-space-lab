# Spec bug 59 — `page-behind-player-check`

**Issue:** #59 · **Phase:** B (the story player of 004) · **Status:** Reviewed (2026-12-06)

## Context

One automated browser check of the story player fails now and then: the one that makes sure the page behind the open player stays where it is for the mouse wheel and the scrolling keys. It was added with 004, when the exhibition page was a list of artworks. Since 006 the 3D room stands above the list, and the room's region gets higher when the room has finished loading. The check takes its first reading right after the story starts; when the room finishes after that reading, the browser has moved the scroll position with the page's content, and the check reads that as scrolling. The player and the page do what they should: only the check is wrong.

**Sources:** issue #59 · 004 FR-024 (`specs/004-canvas-player/spec.md`: while the player is open, the page behind it MUST NOT scroll) · the check itself, added by the review of 004's branch (`specs/004-canvas-player/tasks.md`, "Added by the branch review (FR-024)") · 006 `gallery-3d` (the room above the list) · AC-14 (browser tests on every push) · CLAUDE.md §4 (a reviewed test is corrected only through a new review, never loosened)

## User scenarios

### US1 — The check of the page behind the player can be trusted (P1)

As a developer or an agent, I get a red build from this check only when the page behind the player really scrolls, so that a red build means something and work is not stopped for nothing.

**Independent test:** repeat the check many times, also with the room's loading slowed down: it passes every time; and it still fails for a player that lets the wheel or the keys scroll the page behind.

**Acceptance scenarios:**

1. **Given** the sample exhibition in a low window, **When** the check runs, whether the room loads fast or slowly, **Then** it passes: its first reading of the page's position is taken only once nothing on the page behind is still about to change the page's height.
2. **Given** a player that does not hold the page behind (the wheel or a scrolling key moves it), **When** the check runs, **Then** it fails, as before the correction.

## Edge cases

- **The room cannot be shown** (no 3D support, or an image of the room fails): the room's region does not change again either; the check is about the sample exhibition in the test browser, where the room loads. In a test browser that cannot show the room the corrected check fails while it waits for the room, which says what went wrong.
- **The room finishes loading while the player is open:** not part of this check any more; what the scroll position reads then is the browser's own doing and no requirement speaks of it.

## Functional requirements

- **FR-001** The browser check of 004 FR-024's "the page behind MUST NOT scroll" MUST take its first reading of the page's scroll position only after the room of the exhibition page has finished loading, so that no later change of the page's height can come between that reading and the comparisons.
- **FR-002** The check MUST keep everything else it checks, unchanged and exact: the window of 800 × 300, the page being scrollable by more than 300 px, the same scroll position after the mouse wheel and after each scrolling key while the player is open, and the page scrolling again after "Close".
- **FR-003** The corrected check MUST pass on every run in the test browser, also when the room's loading is slowed down so that, uncorrected, the room would finish between the first reading and the comparison; uncorrected, it fails in that case.
- **FR-004** Nothing of the app changes: the player, the exhibition page and the room behave as they do on `main`.

## Key entities

- **The check:** the browser test "should keep the page behind at its scroll position for the wheel and the scrolling keys while open, and scroll again after Close".

## Success criteria

- **SC-001** The corrected check passes 200 of 200 repeats in the dev container, where the uncorrected one fails about 1 in 40 (the issue) and the reproduction found the room still loading at the first reading in 13 of 60 runs.
- **SC-002** With the room's loading held back past the first reading, the uncorrected check fails every time and the corrected one passes every time.
- **SC-003** The whole browser suite and the other checks pass as on `main`.

## Constraints and decisions

- A reviewed test of 004 is corrected; the correction is reviewed like a new test, and no comparison is weakened (CLAUDE.md §4).
- No new package, no change to a protected path, no change to approved behaviour (CLAUDE.md §2.2 "Bug").

## Assumptions

- **"Finished loading" is what the page itself says:** the room's status text for the whole room being shown. After it the room's region does not change its height again without a Visitor's action.
- **The room loads in the test browser** on the build server and in the dev container, as 006's own browser tests need.

## Out of scope

- The room's region changing its height when the room has loaded, which moves the list down once (`notes.md`, "Outside this bug").
- What the page's scroll position should be when the room finishes loading while the player is open.

## Mapping to the issue

| Issue #59 | Requirements |
|---|---|
| Expected: the check passes every time | FR-001, FR-003 · SC-001, SC-002 |
| Expected: while the player is open, the page behind stays where it was when the story started | FR-002 (the check still checks it); 004 FR-024 is met on `main` (`notes.md`, "Reproduced, and the cause") |
| "To decide with the fix: whether the page really moves for a Visitor … or only the check reads too early" | Decided by the reproduction: the check reads too early; FR-004 |

## Clarifications

(None.)
