# Plan 003b — `story-clock-narration`

Spec: [spec.md](./spec.md) · Feature lane: reviewed by the agent `reviewer` (see the "Review log" in [notes.md](./notes.md)).

## Approach

The package `packages/story-runtime` of 003 is extended; nothing new is created. A pure function gives the expected narration position (and so answers "is this time inside the span"); the clock gains one command, `report`, and one flag for "the narration is waiting for data". Plain TypeScript, no DOM, no global, no library. Tests drive the clock with a number they set and with a simulated narration that keeps its own position against the same number.

| Need | Choice | Why |
|---|---|---|
| Expected narration position and the span test (FR-002, FR-008) | `narrationMsAt(story, timeMs)` in `src/timeline.ts`: `timeMs − startAtMs` when `startAtMs ≤ timeMs < startAtMs + durationMs`, otherwise `undefined`; `undefined` for a story without narration | One pure function answers "where should the narration be" and "is this time inside the span", for the clock and for the player of 005 |
| Reports (FR-001, FR-003–FR-005, FR-009) | `clock.report(report)` in `src/clock.ts`, with `NarrationReport` as below | The clock stays the only place that keeps time; the player of 005 passes each audio event through |
| Buffering (FR-005, FR-006) | A flag `stalled` in the clock; status `buffering` | The reviewed design of 003's first spec (commit `5957f76`) |
| No timers (FR-001) | Unchanged from 003: the clock computes its time when read, commanded or reported to | CLAUDE.md §3 rule 8; tested with Vitest fake timers, `vi.getTimerCount()` stays 0 |

### Public API changes (`src/index.ts` re-exports both modules, unchanged)

```ts
function narrationMsAt(story: Story, timeMs: number): number | undefined;

type ClockStatus = "paused" | "playing" | "buffering" | "finished";
type NarrationReport = { type: "playing" | "seeked" | "timeupdate"; positionMs: number } | { type: "waiting" };
type Reading = Position & { status: ClockStatus; narrationMs?: number };
type StoryClock = {
  // ... read, play, pause, seek, restart, onFinished as in 003
  report(report: NarrationReport): void;
};
```

The report types carry the names of the audio events of HLD §6.5 (`waiting` is the element's event for "waiting for data"), so 005 passes them through. `narrationMs` is absent outside the span; the readings of a story without narration therefore keep exactly the fields of 003, and the merged tests of 003 pass unchanged (they compare with `toEqual` and `toMatchObject`).

### Clock state (additions to plan 003)

- The clock also keeps `stalled` (the narration is waiting for data).
- It **advances** when it is playing, not finished, and not (`stalled` and inside the span). Its time is then `anchor time + (now() − anchor source value)`, otherwise the anchor time.
- `report` reads the time source at most once, like every other call, and first brings the clock up to date (the end passed between two calls is reported before the report is applied).
- Setting the time (seek, restart, a position report) limits it to 0…length, moves the anchor to "now", clears `stalled` when the new time is outside the span, and finishes the clock when the new time is the length.
- Status: `finished` if finished; else `paused` if not playing; else `buffering` if `stalled` and inside the span; else `playing`.
- A reading adds `narrationMs: narrationMsAt(story, time)` when it is defined.

| Input | Effect |
|---|---|
| `play` | as in 003. A stalled clock inside the span becomes `buffering`, not `playing` |
| `pause` | as in 003; `stalled` is kept |
| `seek(t)` | as in 003; setting the time clears `stalled` when `t` is outside the span |
| `restart` | as in 003; `stalled` is cleared like for any time set outside the span, so it survives only when the narration starts at 0 (FR-006) |
| report `playing` / `seeked` / `timeupdate` with `P` | `P` not a number, no narration, finished, or current time outside the span: nothing. Else: `playing` clears `stalled`; set the time to `startAtMs + P`, `P` limited to 0…`durationMs` |
| report `waiting` | no narration, finished, or current time outside the span: nothing. Else: anchor at the current time, `stalled` |

### Tests

- `tests/story-runtime/narration.test.ts`, importing `../../packages/story-runtime/src/index.js` as the 003 tests do.
- `tests/story-runtime/simulated-narration.ts`: a narration that keeps its own position against the same simulated time; it can start, wait for data, resume, pause, seek (exactly or a few ms off) and fall behind, and sends the matching reports to the clock.
- Stories: `referenceTiming`, `withoutNarration`, `narrationFromZero` and `narrationToEnd` of `tests/story-runtime/stories.ts` (written for this part in 003, unchanged). The run of the reference story reads `tests/fixtures/stories/the-chair-by-the-window.json` through `parseStory`, as `tests/story-schema/reference-story.test.ts` does.
- Time is a variable the test sets; no test waits. The limits appear as written: `≤ 50` after a 10-minute pause, `≤ 100` after a seek, a difference of `101` corrected by the next report.
- `tests/story-runtime/clock.test.ts` of 003 is not changed (SC-005).

## Dependencies

No new package. Only `packages/story-runtime/src/` changes.

## Checked against reality (2026-11-30)

- The merged clock (`clock.ts`, 94 lines) keeps one anchor and reads the time source once per call; the additions fit that shape: `report` follows the pattern of `seek`.
- The 003 tests compare whole readings only for the story without narration (`toEqual`) and use `toMatchObject` for the narrated story, so an added `narrationMs` field does not break them.
- The player of 004 (PR #47, not merged) imports `ClockStatus` and compares it with `"playing"` and `"finished"` only; a wider union typechecks there. It sends no reports, so its clock never buffers. When both branches are on `main`, the merge touches only `src/index.ts` and `package.json` of `story-runtime` on the 004 side, which this feature does not change.
- `tests/fixtures/stories/the-chair-by-the-window.json`: three scenes of 15 000, 25 000 and 25 000 ms, narration from 5 000 ms lasting 55 000 ms (ends before the story).

## CLAUDE.md §3

Rule 1: the one runtime; nothing here is specific to the player or the preview. Rule 2: nothing from the story is executed. Rule 7: no API, no gallery; the clock takes reports and emits only the end. Rule 8: no timers (tested over a whole run). Rules 3–6: no Supabase, database or network.

## Docs touched

None outside `specs/003b-story-clock-narration/`. HLD §6.5 and §13.1 already describe this behaviour; the plan does not differ from them.
