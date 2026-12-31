# Spec 007b — `realistic-room`

**Issue:** #91 · **Phase:** C · **Status:** Reviewed (2026-12-23)

## Context

The first room, `minimal@1` (006), is deliberately plain: light walls, even light, no shadows. This feature adds a second room, `dark@1`: a dark gallery with a spotlight on each artwork, soft shadows, real-looking materials and light reflecting off the floor, shown on a second sample exhibition. It builds on 006 (the room, its places and the camera) and 007 (story from the room, grid view, Reduced Motion). It comes before the creator tools are finished, so that 013 can offer the room as soon as a Creator creates an exhibition; 018 later lets Creators change its colours, floor, lighting and frames.

**Sources:** ROADMAP 007b · vision §4, AC-17 · HLD §5 ("Templates", "Realism", ADR-001), §8.5, §11, §12.1 (reference device, targets), §13.3 · OQ-08 (targets measured at MVP-0, met at MVP-1), OQ-24 (partly decided 2026-12-23) · CLAUDE.md §3 rules 1, 5, 6, 7, 9 · specs 006 and 007.

**Terms.** As in spec 006: a **room**, its **places**, its **overview**, a **pose**, the **3D view**. A **look** is how the room is drawn on one computer: the **full look** has every effect of this feature; the **lighter look** has fewer effects and smaller surface images (FR-016). The **first view** is the moment the room is first shown, in place of "Loading gallery…". The **dark sample** is the second sample exhibition, set in `dark@1`. The **reference laptop** is the device of HLD §12.1: integrated graphics, latest Chrome, a 1080p window.

## User scenarios

### US1 — A room that feels like a real exhibition (P1)

As a Visitor, I walk into a dark gallery that looks like a real one, so that viewing artworks feels like attending an exhibition rather than browsing pictures.

**Independent test:** open the dark sample's link and look at the overview and at each artwork.

**Acceptance scenarios:**

1. **Given** the dark sample's link, **When** I open it, **Then** I see `dark@1` from its overview: dark walls, a pool of light on each artwork from its spotlight, soft darkening where the walls meet the floor and the ceiling, a floor and walls that look like real materials, and the light reflected in the floor.
2. **Given** the room, **Then** each artwork hangs in a frame with visible depth, and the frame casts a soft shadow on the wall.
3. **Given** an artwork in the room, **When** I face it, **Then** its colours are the image's own: no light, shadow, reflection, glow or blur of the room changes the artwork's pixels.
4. **Given** the room, **Then** it has at least as many places as `minimal@1`.
5. **Given** the dark sample, **When** I click an artwork, use Next, Previous and the overview control (mouse and arrow keys), start a story from an artwork and close it, **Then** everything behaves exactly as in `minimal@1` (specs 006 and 007).
6. **Given** Reduced Motion is on, **When** I move between artworks, **Then** each move is a cut, as in `minimal@1` (spec 007).

### US2 — Fast on an ordinary laptop (P1)

As a Visitor, I see the room quickly and it moves smoothly, so that the richer look never costs waiting or stutter.

**Independent test:** open the dark sample on the reference laptop with the measurement switch on (FR-021) and read the numbers.

**Acceptance scenarios:**

1. **Given** the first corner of the room (walls, floor, lighting, two framed artworks) is built, **When** the owner measures it on the reference laptop, **Then** its download size and frames per second are recorded in `notes.md` before the rest of the room is built, and the full room's detail follows from them.
2. **Given** the dark sample, **When** it is opened, **Then** the room is shown as soon as what the first view needs has arrived; sharper surfaces may arrive later, and when they do, nothing jumps or flashes and the Visitor can keep moving meanwhile.
3. **Given** the finished room, **When** the owner measures on the reference laptop, **Then** the time to the first view, the download before it, and the frames per second while browsing and while a story plays are recorded against the targets of HLD §12.1.

### US3 — Weaker computers still get the room (P2)

As a Visitor on a slower computer, I still get the 3D room, so that only browsers that cannot show 3D at all fall back to the artwork grid.

**Independent test:** open the dark sample on a computer (or a simulated one) whose drawing is slower than 55 frames per second, move between artworks for a few seconds, and see the room switch to the lighter look.

**Acceptance scenarios:**

1. **Given** the room in the full look, **When** it has drawn at fewer than 55 frames per second for a few seconds of drawing, **Then** it switches to the lighter look by itself, without a reload, with the camera, the viewed artwork and any move under way unchanged.
2. **Given** a browser that cannot draw 3D, or a room that fails to load, **Then** the grid is shown, as today (spec 007); in no other case.

### US4 — Rooms that never change once used (P1)

As a Creator, I trust that a published exhibition looks the same tomorrow.

**Acceptance scenarios:**

1. **Given** the sample exhibition in `minimal@1`, **When** this feature is merged, **Then** it looks and behaves exactly as before.
2. **Given** `dark@1` is merged, **When** someone changes its shape, places, camera settings, lighting or surfaces, **Then** a test fails, and the change has to become `dark@2`, with `dark@1` kept.

### US5 — Free to use (P2)

As the owner, I know every part of the room may be used freely.

**Acceptance scenarios:**

1. **Given** the room's files, **Then** each one is public domain or made for the project, and a record next to the room names, for each file, where it came from and under which licence; a file the record does not name fails a test.

### US6 — Keep it working (P3)

As the owner, I see on every push that the dark room still works.

**Acceptance scenarios:**

1. **Given** a push, **When** the browser tests run, **Then** a scenario opens the dark sample, sees its artworks in the room with their own colours, moves between them, opens and closes a story, and checks the download before the first view; and the scenarios of `minimal@1` pass unchanged.

## Edge cases

- **A snapshot that names `dark` in a version that does not exist:** "This exhibition cannot be shown", as for any unknown room (006 FR-002).
- **Something the first view needs fails to load** (a surface, a light image, a gallery image): the room has failed; the grid is shown (spec 007).
- **A sharper surface fails to load:** the room stays in the look it has, with the base surface; no message, no grid.
- **The camera rests:** no frames are drawn and none are counted (006: a room at rest asks for no frames), so a slow computer at rest is never switched; the switch can only follow drawing.
- **The page is hidden, or a story is open:** the room draws nothing (spec 007 FR-006) and nothing is counted.
- **Reduced Motion on:** cuts draw few frames; the switch depends only on frames drawn, so it may never come.
- **Already in the lighter look and still slow:** the room stays in the lighter look; it never switches back to the full look or to the grid during the visit.
- **A resize during the switch:** the picture follows the new shape, as in 006.
- **More places than artworks:** the empty places are dark wall, lit or not as the room's data says; no empty frame.

## Functional requirements

### The room `dark@1`

- **FR-001** The project MUST define the room `dark` in version 1 as fixed data, found by id and version like `minimal@1` (006 FR-001, FR-002): its shape, at least as many places as `minimal@1`, their order, its camera settings, its surfaces (walls, floor, ceiling, each with its colour and its material), its lighting (one spotlight per place, and the room's own light), and its frame (depth, profile, colour).
- **FR-002** The data of `dark@1`, and every file it draws from, MUST NOT change once this feature is merged: tests compare, with values written in the tests, the room's data, the camera views it gives (as 006 FR-003 does for `minimal@1`) and a fingerprint of each of its files. A change fails a test and has to become a new version (HLD §5, ADR-001; CLAUDE.md §3 rule 9).
- **FR-003** `minimal@1` MUST look and behave exactly as before: its data, its views and its tests stay unchanged, and none of this feature's effects (materials, spotlights, reflection, glow, frames, the lighter look) applies to it.
- **FR-004** The snapshot of an exhibition MAY name `dark` version 1 as its room; the check of a snapshot (spec 004, 006) accepts it on the same terms as `minimal@1`. Creators cannot choose it yet (013).

### How the room looks

- **FR-005** In the full look, the room MUST show: dark walls; on each artwork, a pool of light from its spotlight that is brighter than the wall around it; a soft darkening where walls meet the floor and the ceiling; floor and wall surfaces with the grain and sheen of real materials; and the room's light reflected in the floor.
- **FR-006** Each artwork MUST hang in a frame with visible depth that casts a soft shadow on the wall. The frame surrounds the hung artwork (006 FR-005, FR-006) without covering any of it; the artwork's size, centre and facing stay those of the layout.
- **FR-007** The artwork's pixels MUST be the image's own: no light, shadow, reflection, tone change, glow or blur of the room changes them. A test compares the colour at points of an artwork on screen with the image's colour there.
- **FR-008** The surfaces' brightness from the room's light MUST be kept apart from their colour, so that a later version (018) can change a wall's colour without changing its light (HLD §5).

### Moving through the room

- **FR-009** Clicking artworks, Next, Previous, the overview control, the arrow keys, starting a story from an artwork, the 3D↔2D transition, closing a story, the grid view and Reduced Motion MUST behave in `dark@1` as specs 006 and 007 define for any room. No rule of theirs names `minimal` on its own.
- **FR-010** Clicks on the frames, the walls, the floor, a spotlight or any other part of the room that is not an artwork MUST do nothing (006).

### Loading

- **FR-011** The room MUST be shown (the first view) once what it needs for that view has arrived: its shape, its surfaces at their base size, its light (the baked light of its surfaces; the environment light that gives them their sheen MAY follow, FR-012), its frames and every gallery image (006 FR-015). Until then "Loading gallery…" is shown, as today.
- **FR-012** Sharper surfaces, and the environment light that gives the surfaces their sheen, MAY arrive after the first view. While they load the Visitor can move as usual. When one arrives, the picture MUST NOT jump or flash: no change of the camera, no blank frame, and no change of brightness the Visitor can see as a flash.
- **FR-013** A failure of what FR-011 needs MUST fail the room (the grid, spec 007); a failure of a sharper surface MUST NOT.
- **FR-014** Before the first view, the dark sample MUST download at most 3 MB in all (the page, its code and the room's files; HLD §12.1). This one target does not depend on the device, so a test checks it.

### Two looks

- **FR-015** The room MUST start in the full look.
- **FR-016** The lighter look MUST keep the room's shape, places, frames, spotlight pools and the darkening of FR-005, and drop the effects that cost the most to draw: the floor's reflection, the glow, and the larger surface images.
- **FR-017** While the room draws, it MUST measure its frame rate over the frames it draws. When the rate over the last few seconds of drawing (time when no frame was drawn does not count) is below 55 frames per second, it MUST switch to the lighter look: without a reload, without "Loading gallery…", with the camera's pose, the viewed artwork and any move under way unchanged.
- **FR-018** The switch happens at most once per visit: the room never returns to the full look and never falls back to the grid because of its frame rate.
- **FR-019** The grid MUST be shown only when the browser cannot draw 3D or the room fails to load (spec 007), never because of the frame rate.

### Measuring

- **FR-020** A first version of the room (its walls, floor and lighting, with two framed artworks hung, which is at least the issue's "first corner") MUST be built and measured on the reference laptop for its download and its frame rate before the room's detail is settled (surface sizes, reflection, glow, the number of places and artworks); the result, and the detail it allows, are recorded in `notes.md`. The room's data is frozen (FR-002) only after that.
- **FR-021** The page MUST offer a measurement switch, off by default and not shown to Visitors, that shows on the page the time to the first view, the download before it, the current look, the room's frame rate while it draws, and the page's frame rate (also while a story plays), so that the owner can measure on the reference laptop without developer tools. With it, the owner MAY also fix the look (full or lighter), so that each look can be measured and the automatic switch (FR-017) does not run. With the switch off, nothing of it runs and nothing of it is shown.
- **FR-022** The time to the first view, the download before it, and the frame rates while browsing and while a story plays MUST be measured on the reference laptop with the finished room and recorded in `notes.md` against HLD §12.1. At this milestone they are recorded, not required (OQ-08); FR-014 is required.

### Free to use

- **FR-023** Every file the room draws from (surfaces, light, shapes) MUST be public domain or made for the project. A record next to the room names, for each file, its source and licence; a test fails when a file of the room is not in the record, or the record names a file that does not exist.

### The dark sample

- **FR-024** A second sample exhibition, set in `dark@1`, MUST be served like the first (static files, no request to the Backend API; 007 FR-031, AC-11), with at least as many artworks as the first sample, at least one with a story, and artworks of different shapes (wide, tall, square).

## Success criteria

- **SC-001** On the dark sample, every acceptance scenario of US1 and US6 passes in the browser tests.
- **SC-002** All tests of `minimal@1` and the first sample pass unchanged.
- **SC-003** The download before the first view of the dark sample is at most 3 MB (automated).
- **SC-004** The corner's measurement (FR-020) and the finished room's (FR-022) are in `notes.md`.
- **SC-005** A simulated slow room switches to the lighter look within a few seconds of drawing, with the camera unchanged (automated).

## Constraints and decisions

- Templates are versioned and immutable (ADR-001, HLD §8.5, CLAUDE.md §3 rule 9).
- `gallery-layout` stays pure; `gallery-engine` holds no business rule (CLAUDE.md §3 rules 6, 7). The frame-rate rule that decides the switch is the room's drawing, not a business rule.
- The Visitor flow reads only static files (CLAUDE.md §3 rule 5, AC-11).
- Targets of HLD §12.1 are measured at MVP-0 and met at MVP-1 (OQ-08); the 3 MB download is checked now (FR-014; Assumptions).
- Only CC0 or self-made assets (HLD §5).

## Assumptions

- The 3 MB download before the first view is checked by a test now, because it does not depend on the device; the time and frame-rate targets are only recorded (issue: "recorded, and must be met at the next milestone").
- The owner measures on the reference laptop: the agents cannot reach one (FR-020, FR-022).
- "A few seconds of drawing" in FR-017 is a value of the plan, between 2 and 5 seconds.
- The lighter look is the only lower look; there is no third one.
- The measurement switch is a parameter of the page's address; Visitors never see it unless they type it.
- The dark sample uses the same artworks and images as the first sample, plus what it needs for shapes and count; no new story.

## Out of scope

- Creators choosing the room (013); changing wall colour, floor, lighting or frames (018).
- Walking freely, larger rooms or several rooms (OQ-24, after MVP-1).
- Any change to `minimal@1`.
- A control for the Visitor to pick a look.

## Clarifications

- 2026-12-23, the owner, answering the hand-over on #91: how the room's files are made and which tools draw its effects (`notes.md`, "Owner's answers"; HLD §5, §11); the owner measures on the reference laptop (FR-020, FR-022); the assumptions above stand.
