# Tasks bug 59 — `page-behind-player-check`

Spec: [spec.md](./spec.md). There is no `plan.md`: the fix adds no package and no technology. One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane.

The first commit on branch `bug-59-page-behind-player-check` holds `spec.md`, this file and `notes.md`.

## US1 — The check of the page behind the player can be trusted

- [ ] **T001** `logic` The check waits for the room before its first reading.
  Tests (`tests/e2e/story-player.spec.ts`, the reviewed test "should keep the page behind at its scroll position for the wheel and the scrolling keys while open, and scroll again after Close"; it is corrected, and the correction is the whole task: there is no source code to write):
  - Before "Start Story" the test waits until the room's status says the whole room is shown, with the helpers 006 has for it in `tests/e2e/gallery-support.ts` (`statusOf`, `WHOLE_ROOM`); nothing else of the test changes: the window, the check that the page can scroll by more than 300 px, every comparison of the scroll position (still `toBe`), the keys, the part after "Close".
  - The regression proof, a trial that is not committed (its steps and numbers go into the report and `notes.md`): with the room's loading held back so that it finishes after the test's first reading (for example one gallery image of the sample answered late), the test as it is on `main` fails every time with the scroll position 57 px (or the build server's 55 px) further down, and the corrected test passes every time. The corrected test then passes 200 of 200 repeats (`--repeat-each 200`).
  - The corrected test still fails for a page behind that scrolls: shown by a trial that takes the player's hold away (the style that stops the page behind from scrolling while the player is open), not committed.
  - No other test of the file reads the page's scroll position; if another check of the browser tests has the same race (a reading of the page behind taken while the room may still be loading), it is named in the report and not changed here.
  - How the task runs: the corrected test passes from the start, by design (the app is right; CLAUDE.md §2 Implement step 1, "the reason it passes already is stated"); the trial with the room held back stands in for the failing run. The code step has nothing to write, so its diff is empty: the tests review also repeats the trial and the repeats, and there is no code review of its own.
  Files: `tests/e2e/story-player.spec.ts`
  FR-001–FR-004 · SC-001–SC-003 · 004 FR-024 · AC-14
