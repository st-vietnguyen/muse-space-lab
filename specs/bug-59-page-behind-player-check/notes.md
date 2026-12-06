# Notes bug 59 — `page-behind-player-check`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | PASS | 0 / 0 / 0 / 0 / 2 | None open. The reviewer found the cause in these notes holding against the code (the room's controls are rendered only once the room is shown and add the 57 px; the page behind is held by `overflow: hidden` on the page while the player is open, which stops the wheel and the keys but not the browser moving the scroll position with content that grows above the window; the check reads its first position as soon as the first caption shows; the list's images have their sizes, so they cannot move the page), 004 FR-024 met on `main` (it is about the Visitor not being able to move the page behind), the correction within the issue's own words and narrowing the check to the state it was written for without loosening it against FR-024, T001 rightly `logic` and its trial acceptable as the regression proof. Nits, both taken up and checked by the lead: `tasks.md` now says that the corrected test passes from the start and that the code step is empty; the spec's edge case says what the check does in a browser that cannot show the room. The reviewer also showed that the room's change of height is approved behaviour (006 FR-017): "Outside this bug" says so now | reviewer 48 181 |

## State (2026-12-06)

Started from issue #59 (`bug`, `ready`, opened by the owner's account; drafted by the lead on 2026-12-06 at the owner's request, labelled `ready` by the owner the same day) on `origin/main` at `e82e933`, next to feature 005 `player-audio` (issue #18), which waits for a measurement by the owner. No new package.

## Reproduced, and the cause (2026-12-06)

A throwaway browser test in the worktree (not committed, deleted afterwards) did what the failing check does up to its first reading (a window of 800 × 300, the sample exhibition, "Start Story", the first caption visible) and then read, on every frame for 1.5 s, the page's scroll position, the page's height, the height of the room's region, the top of the list and the room's status text. 60 repeats on the code of `main`:

- In 47 the room had finished loading before the first reading: the status said "Viewing the whole room", the scroll position was 857 and nothing changed afterwards.
- In 13 the status still said "Loading gallery…" at the first reading and the scroll position was 800. Between 21 and 28 ms later the status became "Viewing the whole room", the room's region grew from 277 to 334 px, the list's top went from 408 to 465, the page's height from 2 438 to 2 495, and the scroll position from 800 to 857, each by the same 57 px.

So nothing scrolls the page. When the room finishes loading, its region gets 57 px higher (the room's controls appear under the picture), everything below moves down by that much, and the browser moves the scroll position by the same amount so that what is in the window stays where it is. The Visitor sees no move, and the player covers the window anyway. The check compares the scroll position with a reading taken before the room had finished, and so fails whenever the room finishes between the two: the values of the issue (800 and 857 in the dev container; 787 and 842 on the build server, a difference of 55 there) are these two states.

The requirement the check is for, 004 FR-024 ("the page behind it … MUST NOT scroll"), is met: the wheel and the scrolling keys move nothing. The fault is in the check, which the review of 004's branch added before the room existed above the list (`specs/004-canvas-player/tasks.md`, "Added by the branch review (FR-024)").

## Decisions of the lead

- **The check is corrected, the product is not changed.** The issue left open whether the page really moves for a Visitor; the reproduction says it does not. The correction makes the check wait until the room has finished loading before the story is started, and leaves every comparison exact. A reviewed test of 004 changes, so the correction goes through the tests review again (CLAUDE.md §4); nothing is loosened.
- **No committed test for "the room finishes loading while the player is open".** What the scroll position should read then is nowhere required (it is the browser's doing and differs between browsers), and writing it down would be new behaviour, not this bug.
- **The regression proof is a trial, not a new test:** with the room's loading held back so that it finishes after the first reading, the check as it is on `main` fails every time and the corrected check passes; and the corrected check is repeated often enough to show the race is gone (`tasks.md`).

## Deviations

(None yet.)

## Outside this bug

- **The room's region changes its height when the room has loaded** (277 to 334 px in a window of 800 × 300: its controls appear), so on the exhibition page everything below the room moves down by 57 px at that moment. With the page at its top a Visitor sees the list jump down once. It follows from approved behaviour: 006 FR-017 offers the room's controls "while the room is shown, not while it loads". Keeping the region's height from the start (room for the controls while loading) would be a change to 006's page and its reviewed browser tests. For the owner: an issue of its own, or part of 007, which reworks the Visitor's page.
- `tests/e2e/story-player.spec.ts` is also changed by feature 005 on its branch (its shared helpers move to `tests/e2e/support.ts`). The branch that merges second gets a small conflict in this file's imports.
