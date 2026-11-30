# Notes 003b — `story-clock-narration`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 2 / 0 / 0 / 2 | All four fixed in `tasks.md` (T002): a seek past the span (62 000, 65 000) while buffering; each kind of position report on a paused clock, and "started playing" while paused and stalled; a report at `D` on a playing clock (nit); the US2 heading (nit) | reviewer 47 525 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected | reviewer 51 579 (same agent continued; the count includes round 1) |
| T001 tests | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None. Staged blob: `narration-position.test.ts` 7addc00 | implementer 25 229 · reviewer 28 698 |
| T001 code | 1 | PASS | 0 / 0 / 0 / 0 / 1 | Nit not fixed, kept as a known limit: `narrationMsAt(story, NaN)` gives `NaN` | implementer 27 592 (continued; includes the tests phase) · reviewer 26 143 |
| T002 tests | 1 | CHANGES | 0 / 2 / 0 / 0 / 1 | Both should-fix fixed: the read-count test of `report` sent its report in the lead-in (ignored by FR-002), so it expected a wrong value; the seek-to-lead-in and restart tests during buffering did not go back into the span. Nit taken up: 4 tests pass before the code, reason under "Tests that pass before the code" | implementer 48 939 · reviewer 51 450 |
| T002 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected. Staged blobs: `narration.test.ts` dca6536, `simulated-narration.ts` 40f5948 | implementer 53 051 · reviewer 56 119 (both continued; the counts include round 1) |
| T002 code | 1 | PASS | 0 / 0 / 0 / 0 / 2 | Both nits taken up in round 2, comments only: a header comment line over 120 characters reflowed; three guards that the other rules already imply (`inSpan` in `currentMs` and in the status, `finished` in `report`, shown by the reviewer's mutation trials) kept for readability, with a comment saying why | implementer 64 267 (continued; includes the tests phase) · reviewer 43 056 |
| T002 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected; only comments changed since round 1 | implementer 67 024 · reviewer 46 907 (both continued) |
| branch fix, tests | 1 | PASS | 0 / 0 / 0 / 0 / 1 | The tests changed after the review of the whole branch (PR description, line `branch`). Nit not taken up: the ignored `waiting` report is asserted to read the source exactly once; meant, since every other call is pinned the same way | implementer 73 185 (continued) · reviewer 61 453 (continued) |
| branch fix, code | 1 | PASS | 0 / 0 / 0 / 0 / 0 | Comment move only; none open, none rejected | reviewer 49 270 (continued) |

## Decisions of the lead

Taken while drafting the spec, plan and tasks (2026-11-30). Each is also an "Assumption" or "Constraint" in `spec.md`, so the owner can overturn it.

- **Start from the reviewed narration part of 003.** The first spec of 003 (commit `5957f76`, reviewed in two rounds) held the narration requirements, edge cases and test list; the owner's split of 2026-11-28 moved them to issue #41. They are taken over here, renumbered, and adapted to the clock as merged in 003 (one reading of the time source per call, listeners as built).
- **Every narration position report re-anchors the clock** (decided and reviewed in 003, `specs/003-story-clock/notes.md`, "For the follow-up feature"). HLD §6.5 names re-anchoring on `playing`, `seeked` and `timeupdate`; the 100 ms drift rule is then its guaranteed result, not a second mechanism. The browser spike of 005 is where to revisit it if re-anchoring on small differences is visible.
- **Restart while buffering, narration from 0:** buffering continues, by the same rule as a seek inside the narration span (decided in 003).
- **Buffering is a fourth clock status, `buffering`**, as in the reviewed first spec of 003. The player of 004 (PR #47) shows "Play" for any status other than `playing` and `finished`; it sends no narration reports, so its clock never buffers. For 005: the player's play/pause control must treat `buffering` like `playing`.
- **This feature supersedes 003 FR-010** ("the narration does not change the clock"). The merged test of 003 FR-010 stays valid: a narration that never reports leaves the clock on the time source (FR-007 here). `specs/003-story-clock/` is not edited: it records a merged feature.
- **No new package.** Only our own `story-runtime` changes; nothing is downloaded.

## Owner's answers

None yet.

## Deviations

None yet.

## Tests that pass before the code (T002)

Four tests of `narration.test.ts` pass before `report` exists, because they guard behaviour the clock of 003 already has: the lead-in runs on the time source alone (4 999 ms after play); a story without narration has no expected narration position; its readings have exactly the fields of 003 (SC-005); a narration that never reports leaves the clock running to the end (FR-007). They must keep passing once the code is written.

## Known limits

- **T001:** `narrationMsAt(story, NaN)` gives `NaN`, not `undefined` (both comparisons are false). No FR asks for "not a number" handling there; the clock of T002 never passes one on (a position report whose position is not a number is ignored, FR-003; a seek to one is ignored, spec 003 FR-007). Same kind of limit as `positionAt` in 003.
- **Branch review, listeners:** a report that arrives first after the end passed is ignored (spec edge case), unless an end listener sends a command back into the clock during that report (for example a seek back): the listener runs inside `report`, which then applies the report to the moved clock. `seek` and `restart` of 003 behave the same way (003 `notes.md`, "Known limits"); the player of 004 registers no listener that drives the clock. Not fixed in `report` alone, so the commands stay consistent.

## Outside this feature

- "Current status" in `docs/ROADMAP.md` still describes the `process-remove-size-rule` PR as waiting; it is merged (PR #46). A feature branch never edits it (CLAUDE.md §2.1).
