# Tasks 003b — `story-clock-narration`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

The first commit on branch `003b-story-clock-narration` holds `spec.md`, `plan.md`, this file and `notes.md`.

## US1, US2 — Follow the narration, proven without a browser

T002 also holds the run of the reference story (US2 scenario 2); the tests of both tasks are the proof of US2 scenario 1.

- [x] **T001** `logic` `narrationMsAt`: the expected narration position and the span.
  Tests (`tests/story-runtime/narration-position.test.ts`, one table row per story and time): the reference timing: 0 and 4 999 → none; 5 000 → 0; 30 000 → 25 000; 59 999 → 54 999; 60 000, 65 000 and +∞ → none; −1 and −∞ → none; the story without narration → none at 0, 30 000 and 65 000; narration from 0: 0 → 0, 29 999 → 29 999, 30 000 → none; narration ending at the story's end: 64 999 → 59 999, 65 000 → none. The same story and time asked twice give the same answer.
  Files: `packages/story-runtime/src/timeline.ts`, `tests/story-runtime/narration-position.test.ts`
  FR-002, FR-008 (the expected position) · AC-13

- [x] **T002** `logic` The clock follows the narration: `report`, buffering, the expected position in the reading; the run of the reference story.
  Tests (`tests/story-runtime/narration.test.ts` with `tests/story-runtime/simulated-narration.ts`; time is a variable the test sets):
  - Lead-in: played from 0, source +4 999 → 4 999; each kind of report received before 5 000 (started playing, finished seeking at 0, position update, waiting) changes nothing, and the clock keeps advancing.
  - Re-anchoring: clock at 5 080, "started playing" at 0 → 5 000; +250 ms → 5 250; position update 250 → 5 250; the reading shows status playing and expected position 250.
  - Drift (table): clock 101 ms ahead, 5 000 ms ahead, 101 ms behind, 100 ms ahead, 30 ms ahead → after a position update `P` the clock is exactly 5 000 + `P`.
  - Paused inside the span (table, one row per kind of position report: "started playing", "finished seeking", position update): the time becomes 5 000 + `P` and the status stays paused. Paused and stalled, then "started playing": status paused; `play()` then → playing, not buffering. Pause and resume together: in step at 20 000, both paused, source +10 min, a position update at the narration's paused position, the clock played, "started playing" at the same position → moved ≤ 50 ms (exactly 0) from 20 000.
  - Buffering: "waiting" at 20 000 → source +3 000 → still 20 000, status buffering; "started playing" at 15 000 → status playing, continues from 20 000. During buffering: a position update or "finished seeking" moves the time and it stays stopped; paused → status paused, played → buffering until "started playing"; a seek inside the span → the target, still stopped; a seek to the lead-in, a seek past the span to 62 000 and a restart (reference timing) → the clock runs again, advancing with the source; a seek to 65 000 → finished, listener called once; a position report at `D` → the clock runs again from 60 000; "waiting" while paused → played → buffering. Narration ending at the story's end: a position report at `D`, while playing and while buffering, finishes the story at 65 000, listener called once. Narration from 0: a restart during buffering → time 0, status still buffering, and it runs after "started playing".
  - Limits of a report: position −5 → 5 000; position `D` + 1 000 and +∞ → 60 000 (the clock then runs alone); −∞ → 5 000; a position that is not a number → time and status unchanged.
  - Expected position in the reading: none at 4 999, 0 at 5 000, 25 000 at 30 000, none at 60 000; absent for a story without narration; the readings of a story without narration have exactly the fields of 003.
  - Seek: playing at 10 000, seek to 30 000 → expected position 25 000; the simulated narration seeks there exactly, and 40 ms off, and reports "finished seeking" → clock and narration differ by ≤ 100 ms (0), also after +1 000 ms.
  - Outside the span: reports after 60 000 change nothing and the clock finishes at 65 000 on the time source (narration ending before the story); reports on a finished clock change nothing and do not call the listener; a story without narration ignores every report; with narration from 0 a report counts at time 0; a narration that never reports → the clock runs through the span to the end.
  - The end passes before a report: playing at 64 000, source +5 000, then a report → the end reported once, the report ignored.
  - One reading of the time source per `report` call, with a source that moves on at every read (the same check as for the other commands in 003).
  - Reference story (`tests/fixtures/stories/the-chair-by-the-window.json`, read with `parseStory`), Vitest fake timers on: played with the simulated narration (lead-in, start, position updates, a short wait for data, its end at 60 000 ms) from start to end → scene index changes at 15 000 and 40 000, the listener is called once at 65 000, `vi.getTimerCount()` is 0.
  Files: `packages/story-runtime/src/clock.ts`, `tests/story-runtime/narration.test.ts`, `tests/story-runtime/simulated-narration.ts`
  FR-001–FR-007, FR-008 (in the reading), FR-009, FR-010 · SC-002, SC-003, SC-005 · AC-07 (pause ≤ 50 ms, seek ≤ 100 ms), AC-13
