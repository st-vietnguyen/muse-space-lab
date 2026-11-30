# Notes 003b — `story-clock-narration`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 2 / 0 / 0 / 2 | All four fixed in `tasks.md` (T002): a seek past the span (62 000, 65 000) while buffering; each kind of position report on a paused clock, and "started playing" while paused and stalled; a report at `D` on a playing clock (nit); the US2 heading (nit) | reviewer 47 525 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected | reviewer (continued; no token count reported) |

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

## Known limits

None yet.

## Outside this feature

- "Current status" in `docs/ROADMAP.md` still describes the `process-remove-size-rule` PR as waiting; it is merged (PR #46). A feature branch never edits it (CLAUDE.md §2.1).
