# Spec 003b — `story-clock-narration`

**Issue:** #41 · **Phase:** B · **Status:** Reviewed (2026-11-30)

## Context

The master clock of 003 keeps time on its own: it runs on the time source and can be played, paused, sought and restarted. A story with narration also needs that time locked to the sound: when the narration starts a moment late, stalls while it loads or is sought, the images and captions must stay with it. This feature teaches the clock to follow reports from the narration. It is pure logic, proven with a simulated time source and a simulated narration; 005 connects the real audio and checks the timing on real browsers. It was split from 003 by the owner's decision of 2026-11-28.

**Sources:** ROADMAP 003b · HLD §6.5 (timeline synchronization, ADR-010), §8.2 (narration `startAtMs`, `durationMs`), §13.1 (`story-runtime` tests: lead-in, re-anchoring and interpolation, pause/resume, buffering, drift > 100 ms, completion) · CLAUDE.md §3 rules 1, 7, 8 and §4 (test-first for the pure timeline) · spec 003 (the clock this feature extends; its FR-010 is replaced by this feature) · AC-07 (pause ≤ 50 ms, seek ≤ 100 ms; "after close" belongs to 005), AC-13 · ADR-004 · no related OQ.

Terms used below, beyond those of spec 003 (**length**, **time source**, **position**, **reading**):

- **S** and **D**: the narration's start time in the story and its duration, both from the story.
- **Narration span**: the story times from `S` (included) to `S + D` (excluded). Before `S` is the **lead-in**.
- **Report**: what the narration tells the clock. Four kinds: *started playing at position P*, *finished seeking at position P*, *position update P* (all three are **position reports**), and *waiting for data*. `P` is the narration's own position, from 0 to `D`.
- **Expected narration position**: where the narration should be for the clock's time: the clock's time minus `S` inside the span, none outside it.

## User scenarios

US1 matches the issue's story "Follow the narration", US2 "Prove it without a browser". The examples use the reference timing: scenes of 15 s, 25 s and 25 s (length 65 000 ms), narration from `S` = 5 000 ms lasting `D` = 55 000 ms (span 5 000–60 000 ms).

### US1 — Follow the narration (P1)

A Visitor hears narration that matches what they see.

**Independent test:** with a simulated narration that reports its position, the clock runs alone in the lead-in, takes the narration's position on every report, moves with the time source between reports, stops while the narration waits for data, is within 100 ms of the narration after a seek, and runs alone again after the narration ends.

**Acceptance scenarios:**

1. **Given** a clock played from 0, **When** the time source moves on 4 999 ms, **Then** its time is 4 999 ms, and a report of any kind received then does not change it.
2. **Given** the clock playing at 5 080 ms, **When** the narration reports it started playing at position 0, **Then** the time is 5 000 ms; 250 ms later it is 5 250 ms; a position update of 250 then leaves it at 5 250 ms.
3. **Given** the clock playing at 20 000 ms, **When** the narration reports it is waiting for data and the time source moves on 3 000 ms, **Then** the time is still 20 000 ms and the status is buffering. **When** the narration reports it started playing at position 15 000, **Then** the clock is playing and continues from 20 000 ms.
4. **Given** the clock 101 ms ahead of the narration (and likewise 5 000 ms ahead, or 101 ms behind), **When** the narration sends a position update `P`, **Then** the clock's time is exactly 5 000 + `P`.
5. **Given** the clock playing at 10 000 ms, **When** it is sought to 30 000 ms, **Then** the expected narration position is 25 000 ms. **When** the narration reports it finished seeking at 25 000 (or at 25 040), **Then** clock and narration differ by 0 ms (limit 100 ms), also 1 000 ms later.
6. **Given** clock and narration in step at 20 000 ms, **When** both are paused, the time source moves on 10 minutes, the narration sends a position update at its paused position, the clock is played and the narration reports it started playing at the same position, **Then** the clock's time has moved by no more than 50 ms (exactly 0 ms) from 20 000 ms.
7. **Given** the clock playing at 59 000 ms, **When** the time source moves on 6 000 ms with no report after the narration's end, **Then** the clock passed 60 000 ms on the time source and finishes at 65 000 ms; a report received after 60 000 ms changes nothing.

### US2 — Prove it without a browser (P1)

The owner trusts the timing rules before any sound is played.

**Independent test:** the whole test suite of this feature runs without a browser, real audio or real waiting.

**Acceptance scenarios:**

1. **Given** the tests of US1, **Then** each uses a simulated time source and a simulated narration and asserts the limits as written in AC-07: ≤ 50 ms after a pause, ≤ 100 ms after a seek, a difference over 100 ms corrected by the next report.
2. **Given** the reference story "The Chair by the Window" played from start to end with its simulated narration, in a run in which every timer would be recorded, **Then** no timer was scheduled, the scene changes at 15 000 ms and 40 000 ms, and the end is reported once at 65 000 ms.

## Edge cases

- A story without narration: the clock runs on the time source from start to end; every report is ignored.
- Narration starting at 0: there is no lead-in; reports count from the start.
- Narration ending exactly at the story's end: a position report at `D` finishes the story (the end is reported once).
- A report while the clock's time is outside the span, or while the clock is finished: ignored (for example a "finished seeking at 0" that arrives after the Visitor sought back into the lead-in).
- A report with a position below 0 or above `D`, or of +∞ or −∞: the position is limited to 0…`D`. A position report whose position is not a number: ignored, like a seek to "not a number" (spec 003 FR-007).
- A position report while paused inside the span: the time takes the narration's position and the clock stays paused.
- "Waiting for data" while paused inside the span: the time does not change; when the clock is played it is buffering until the narration reports it started playing.
- The narration never reports (it failed to start): the clock runs on the time source through the span to the end; the story is not blocked.
- Paused while buffering, then played: still buffering until the narration reports it started playing.
- A finished-seeking report or a position update while buffering: the time takes the narration's position and stays stopped.
- A seek inside the span while buffering: the time moves to the target and stays stopped until the narration reports it started playing.
- A seek or restart to a time outside the span while buffering, or a position report at `D`: buffering ends and the clock runs (or finishes, when that time is the story's end).
- Restart while buffering in a story whose narration starts at 0: time 0 is inside the span, so the clock is at 0 and still buffering until the narration reports it started playing (the same rule as a seek inside the span).
- The narration waits for data and never recovers: the clock stays stopped until a seek or restart takes it outside the span. What the player shows then belongs to 005.
- The end passes between two calls while playing (a tab in the background): a report that arrives first finds the clock finished and is ignored; the end is reported once (spec 003 FR-009).

## Functional requirements

These extend the clock of spec 003; its FR-001 to FR-009 still hold, and FR-010 of spec 003 ("the narration does not change the clock") is replaced by FR-001 to FR-007 below.

- **FR-001** The clock MUST accept reports from the narration: *started playing at P*, *finished seeking at P*, *position update P* and *waiting for data*. It MUST NOT read the narration itself or schedule anything to wait for it (spec 003 FR-003).
- **FR-002** Outside the narration span (in the lead-in and from `S + D` on) and in a story without narration, the clock MUST run on the time source alone and MUST ignore every report. A finished clock MUST ignore every report.
- **FR-003** Inside the span, every position report MUST set the clock's time to `S + P`, with `P` limited to 0…`D`, whether the clock is playing, buffering or paused, and MUST NOT change a paused clock to playing. Between reports a playing clock advances with the time source from that time (spec 003 FR-005). A position report whose position is not a number MUST be ignored.
- **FR-004** After every position report the clock's time MUST equal the narration's position plus `S` (difference 0 ms). So when clock and narration are more than 100 ms apart, the next report brings the clock to the narration's position (HLD §6.5); a smaller difference is corrected the same way.
- **FR-005** Inside the span, a report that the narration is waiting for data MUST stop the clock's time: the status is buffering while the clock would otherwise be playing, and paused while it is paused. Buffering MUST continue until the narration reports it started playing, from which the clock continues at `S + P`. Buffering MUST also end when the clock's time leaves the span: a seek or restart to a time outside it, or a position report at `D`. A seek inside the span MUST NOT end it; nor do a finished-seeking report or a position update.
- **FR-006** Restart MUST set the time to 0 and start playing from any state, as in spec 003 FR-008; its status is playing, except that a clock that was buffering stays buffering when time 0 is inside the span (narration starting at 0, FR-005).
- **FR-007** A narration that never reports MUST NOT stop or slow the clock: the clock runs on the time source through the span to the end.
- **FR-008** A reading MUST give, besides the status and position of spec 003 FR-004 (status now one of paused, playing, buffering or finished), the expected narration position: the clock's time minus `S` inside the span, none outside it and for a story without narration. After a seek to a time `t` inside the span it is exactly `t − S`; once the narration reports it finished seeking there, clock and narration differ by 0 ms (limit: 100 ms, AC-07).
- **FR-009** When a report brings the clock's time to the length (narration ending at the story's end), the clock MUST finish as in spec 003 FR-009: time exactly the length, every listener for the end called exactly once.
- **FR-010** A pause and resume of clock and narration together, of any length, inside the span MUST move the position by no more than 50 ms (AC-07); with reports at the narration's paused position, it moves by 0 ms.

## Key entities

- **Narration report**: its kind and, for a position report, the narration's position in milliseconds. Given to the clock; never stored.
- **Clock** (spec 003): status now paused, playing, buffering or finished; it also remembers whether the narration is waiting for data.
- **Reading** (spec 003): adds the expected narration position, derived from the story and the clock's time.

## Success criteria

- **SC-001** Every FR and every edge case above has an automated test that runs with a simulated time source and a simulated narration, without a browser, real audio or real waiting, and was written before the code (AC-13).
- **SC-002** The tests assert the AC-07 limits as written: position moved ≤ 50 ms after a 10-minute pause, clock and narration ≤ 100 ms apart after a seek, a difference of 101 ms corrected by the next report.
- **SC-003** The reference story plays from start to end in a simulated run with its narration: scene changes at 15 000 ms and 40 000 ms, the end reported once at 65 000 ms, no timer scheduled.
- **SC-004** `pnpm lint` (with the boundary rules for `story-runtime`), `pnpm typecheck` and `pnpm test` pass; the files changed by this feature have no line or branch that no test runs.
- **SC-005** The merged tests of spec 003 still pass unchanged.

## Constraints and decisions

- One master clock; animation, overlays, captions and audio all read it. No chains of timers (CLAUDE.md §3 rule 8, HLD §6.5).
- The same runtime serves the player and the editor preview (CLAUDE.md §3 rule 1, ADR-004).
- The runtime never calls the API and never controls the gallery; it only takes reports and reports events to its listeners (CLAUDE.md §3 rule 7).
- The report kinds are those of the audio events named in HLD §6.5 (`playing`, `seeked`, `timeupdate`) plus waiting for data, so 005 passes them through without translation.
- Every position report re-anchors the clock (HLD §6.5, re-anchoring on each event); the drift rule follows from it (decided in 003, see `notes.md`).
- The timeline logic does not depend on the animation library (HLD §11) and is unit-tested with a fake clock (HLD §6.5, §13.1); tests are written first (CLAUDE.md §4).
- The clock takes a story that 002's reading has accepted; `S + D` never exceeds the length (002).
- Limits: 50 ms after pause, 100 ms after seek and for drift (AC-07, HLD §6.5).

## Assumptions

- Buffering is a status of its own, so the player can show that the story waits for the sound.
- A position report while paused updates the time but keeps the clock paused; only `play` resumes it.
- Restart while buffering with narration from 0 stays buffering: time 0 is inside the span, like a seek there.
- The narration reports with positions from its own start (0…`D`), not story times.
- The clock does not tell the narration where to go: after a seek or restart, the player reads the expected narration position and moves the narration (005).

## Out of scope

- Playing real audio, volume and mute; connecting the audio events to the clock; checking the timing on real browsers (005).
- Stopping all sound within 200 ms after a story closes (AC-07, third limit; 005).
- What the player shows when the narration fails to load or never recovers (005).
- Ambient audio (MVP-1).

## Mapping to the issue's criteria

| Issue criterion | Covered by |
|---|---|
| Before the narration starts, the clock runs on its own | FR-002 · US1 scenario 1 |
| Narration playing: the clock follows its position and moves smoothly between updates | FR-003 · US1 scenario 2 |
| Narration stops to load: the clock stops, continues when the narration does | FR-005 · US1 scenario 3 |
| More than 100 ms apart: the clock jumps to the narration's position | FR-004 · US1 scenario 4 |
| After a seek, clock and narration within 100 ms | FR-008, FR-003 · US1 scenario 5 |
| Pause of any length while the narration plays: moved ≤ 50 ms on resume | FR-010 · US1 scenario 6 |
| Narration ends before the story: the clock runs on its own to the end | FR-002 · US1 scenario 7 |
| Every rule tested with a simulated clock and narration, exact limits, before the code | SC-001, SC-002 · US2 scenario 1 |
| Reference story in a simulated run with its narration: scenes at 15 s and 40 s, end once at 65 s | SC-003 · US2 scenario 2 |
| Never driven by chains of timers; everything reads the one clock | FR-001 · SC-003 · US2 scenario 2 |

## Clarifications

None asked: the issue lists no open question, and the decisions taken in 003 for this part are recorded in `notes.md`.
