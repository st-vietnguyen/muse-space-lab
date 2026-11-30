# Spec 004 — `canvas-player`

**Issue:** #17 · **Phase:** B · **Status:** Reviewed (2026-11-30)

## Context

This is the first time a story can be seen. Features 002 and 003 gave the story format and the clock; nothing draws yet. This feature adds the public exhibition page, a sample exhibition written by hand, and the story player: the artwork moves on one continuous canvas, an archival image fades in and out, captions appear, and the Visitor controls playback. It proves "cinematic, not a slideshow" before sign-in, uploads or publishing exist. Feature 005 adds sound, the transcript and Reduced Motion to this player; 006 and 007 put the 3D gallery around it; 014 reuses the player as the editor's preview; 016 replaces the sample with published exhibitions.

**Sources:** ROADMAP 004 · vision §3.2 (steps 3–4), §3.3, §4 (MVP-0) · HLD §4.1, §6.1–§6.3, §6.5, §6.6, §7.6, §8.2, §8.5 (snapshot), §9.4 (`/e/{slug}`), §10, §12.1–§12.4, §13.1, §13.3 (workflows 7–9) · AC-06 (part: pan/zoom and image overlays), AC-07 (part: nothing runs after close), AC-09 (setup), AC-11, AC-13, AC-14 (first scenario) · OQ-09, OQ-22 (both decided) · CLAUDE.md §3 rules 1, 2, 5, 7, 8.

**Terms.** The **view** is the part of the artwork a story shows at a moment: a rectangle in artwork-relative coordinates (0–1), as focus regions are (HLD §6.6). The **stage** is the area of the window in which the artwork is drawn. The **story time** is the time the clock of feature 003 reports.

## User scenarios

### US1 — Watch a story (P1)

As a Visitor, I open an exhibition link and watch a story, so that I experience the artwork's story instead of reading about it.

**Independent test:** open the sample exhibition's link, start the story and watch it to the end without touching anything.

**Acceptance scenarios:**

1. **Given** the sample exhibition's link, **When** I open it, **Then** I see the exhibition's title and its artwork with a "Start Story" control, and the page has only read static files.
2. **Given** the exhibition page, **When** I start the story, **Then** the player opens and the story plays from its start, from the sample data.
3. **Given** the reference story is playing, **When** the first scene runs, **Then** the picture zooms slowly into the chosen region; **When** the second scene runs, **Then** the picture holds while the archival image fades in beside the artwork and out again; **When** the third scene runs, **Then** the picture pulls back to the whole artwork. The artwork is never replaced, reloaded or cut between scenes.
4. **Given** any desktop window shape, **When** a scene has brought a focus region into view, **Then** the whole region is inside the window with a 5% margin, and the space around it shows the rest of the artwork, or a plain background beyond the artwork's edges.
5. **Given** a scene with a caption, **When** the story time enters the scene, **Then** its caption appears, and **When** the story time leaves the scene, **Then** it disappears.
6. **Given** a link whose exhibition does not exist, **When** I open it, **Then** I see "Exhibition not found".

### US2 — Control playback (P2)

As a Visitor, I play, pause, seek, skip and close, so that I watch at my own pace.

**Independent test:** with the story open, use every control once with the mouse and once with the keyboard alone.

**Acceptance scenarios:**

1. **Given** the story is playing, **When** I pause, **Then** the picture, the archival image, the caption and the progress bar freeze; **When** I resume, **Then** playback continues from the same story time.
2. **Given** the story is open, **When** I seek to a time in the middle of a scene, **Then** the screen shows exactly what normal playback shows at that time, and the story keeps playing or stays paused as it was.
3. **Given** the story is in a scene that is not the last, **When** I skip, **Then** the story is at the start of the next scene; in the last scene, a skip goes to the end of the story.
4. **Given** the story reaches its end, **Then** playback stops on the last picture and the play control offers "Replay", which plays the story again from the start.
5. **Given** the story is open, **When** I close it, **Then** the player disappears, the exhibition page is back with the keyboard focus on the control that opened the story, and nothing of the story keeps running.
6. **Given** only a keyboard, **When** I open a story, **Then** I can reach and use play/pause, the progress bar, skip and close, and Escape closes the story.

### US3 — Keep it working (P3)

As the owner, I see on every push that the player still works, so that later features cannot break it unnoticed.

**Independent test:** the browser tests run in CI on a push and include the scenario below.

**Acceptance scenarios:**

1. **Given** a push, **When** the browser tests run, **Then** one scenario opens the sample exhibition, starts the story, sees it play, pauses, seeks, skips and closes it, and fails if any of these stops working or if the page sends a request that is not a read of a static file.

## Edge cases

- **Unknown exhibition:** no snapshot file for the slug → "Exhibition not found"; nothing else is shown. A static host may answer an unknown address with the app's own page instead of "not found"; that counts as no snapshot file too.
- **Slug that is not a valid slug** (HLD §9.4: `^[a-z0-9](?:-?[a-z0-9])*$`, 3–60 characters), including encoded path characters (`%2F`, `..`): "Exhibition not found", and no request is made with it. An address that is not `/e/{slug}` shows "Page not found".
- **Snapshot that cannot be trusted:** JSON that cannot be parsed, wrong `snapshotVersion`, a missing or unknown field, an invalid story, a story naming an asset the snapshot does not resolve, or a media address that is not an http(s) or same-site address → "This exhibition cannot be shown"; nothing is played.
- **Snapshot cannot be loaded** (network failure): the same message as above.
- **Artwork without a story:** shown without a "Start Story" control.
- **A story image fails to load** (the artwork or an archival image): the player shows "This story cannot be played" with the close control; the clock is never started.
- **Slow images:** the player shows "Loading story…" and starts the story at time 0 only when the artwork image and every archival image of the story have loaded. Closing while loading works.
- **Window resized,** also while paused: the picture follows the new window shape at the next frame, by the same fit rule.
- **Memory Reveal as the first scene:** the view is the whole artwork while the archival image fades.
- **Two Cinematic Focus scenes in a row:** the view moves from the first region straight to the second.
- **Memory Reveal shorter than 6 s:** each fade takes a quarter of the scene.
- **Scene without a caption:** no caption is shown during it; the caption of the scene before does not stay.
- **Seek before the start or beyond the end:** limited to the story's range (003 FR-007); a seek to the end ends the story.
- **Start Story used twice quickly:** one player, one playback.
- **Browser tab in the background:** the story time goes on (the clock follows time, 003); on return the picture shows the current story time.

## Functional requirements

### The exhibition page and the sample

- **FR-001** The address `/e/{slug}` MUST show the exhibition of that slug from its snapshot: the exhibition's title and, per artwork, the artwork's title, its image and, if the artwork has a story, a "Start Story" control.
- **FR-002** The page MUST read only static files: the app's own files, the snapshot and the media the snapshot names, each with a plain read (GET). It MUST NOT send a request to a backend API or database, from opening the link to closing a story (AC-11, CLAUDE.md §3 rule 5).
- **FR-003** A sample exhibition written by hand MUST ship with the app and be reachable by its link: one artwork with an image, an archival image, and the reference story's three scenes (HLD §8.2: Cinematic Focus 15 s, Memory Reveal 25 s beside the artwork, Final Reveal 25 s, each with its caption), without narration and transcript. Its scenes MUST equal those of the reference story fixture of feature 002.
- **FR-004** A snapshot MUST be accepted only if all of this holds; otherwise the page shows "This exhibition cannot be shown" and offers no story:
  - it is a JSON object with the `snapshotVersion` the app knows (1) and exactly the fields the snapshot format defines (a field it does not define is rejected, as in the story format);
  - every artwork has an id, a title, an image address and the image's pixel width and height (whole numbers above 0), and no two artworks have the same id;
  - every story passes the story format's validation through its single entry point (002);
  - every asset a story names is resolved by the snapshot to an image address;
  - every media address is an http(s) address or an address on the page's own site.
- **FR-005** A slug that is not valid (HLD §9.4) MUST show "Exhibition not found" without any request made with it. A valid slug without a snapshot file MUST show "Exhibition not found"; there is no snapshot file when the read is answered with an error status, or with something that is not declared as JSON (a static host's fallback page). While the snapshot is being read the page shows "Loading…".

### The canvas

- **FR-006** Starting a story MUST open the player over the whole window and, once the story's images have loaded, play the story from time 0.
- **FR-007** The artwork MUST be drawn once and stay the same picture element for the whole story. The view MUST be a continuous function of the story time: at every scene boundary the view just before the boundary equals the view at it.
- **FR-008** At story time 0 the view MUST be the whole artwork (`x 0, y 0, width 1, height 1`).
- **FR-009** **Cinematic Focus:** during the scene the view MUST move from the view at the scene's start to the scene's region, eased (slow at both ends), never leaving the range between the two, and equal the region exactly at the scene's end.
- **FR-010** **Memory Reveal:** during the scene the view MUST stay the view at the scene's start. The archival image named by the scene MUST fade from invisible (opacity 0) at the scene's start to fully visible (opacity 1), hold, and fade back to invisible at the scene's end. Each fade lasts 1 500 ms, or a quarter of the scene when the scene is shorter than 6 000 ms. The archival image keeps its proportions, and its place is a pure calculation from the window size, the image's pixel size, the placement and the opacity.
  - `over`: the stage is the whole window; the archival image is centred in the window and as large as fits in 70% of the window's width and 70% of its height.
  - `beside`: the archival image is shown in the right part of the window and the stage is the left part; they do not overlap. The right part grows with the fade, from nothing to 40% of the window's width at full visibility, and shrinks back with the fade out. The archival image is centred in the right part and as large as fits in 90% of that part's width and 90% of its height.
- **FR-011** **Final Reveal:** during the scene the view MUST move, eased as in FR-009, from the view at the scene's start to the whole artwork, and equal it exactly at the scene's end.
- **FR-012** Outside Memory Reveal scenes no archival image MUST be visible, and never more than one at a time.
- **FR-013** **Focus fit (HLD §6.6).** For a view, an artwork size in pixels and a stage size, the artwork MUST be drawn so that:
  1. it is scaled by one factor in both directions (never distorted);
  2. the view lies inside the stage, at least 5% of the stage's width from its left and right edges and 5% of its height from its top and bottom edges, and the factor is the largest for which this is possible;
  3. in each direction, if the scaled artwork is at least as large as the stage, the artwork is moved from "view centred in the stage" only as far as needed to cover the stage, and never so far that it breaks point 2; if the scaled artwork is smaller than the stage, the artwork is centred in the stage, as far as point 2 allows;
  4. the parts of the stage the artwork does not cover show one plain background colour.

  The rule is a pure calculation, tested at 16:9 and at odd window shapes (HLD §13.1). A stage without area draws nothing.
- **FR-014** When the window changes size, the picture MUST follow the new stage at the next frame, also while paused.
- **FR-015** While the story time is in a scene that has a caption, exactly that caption MUST be shown; a scene boundary belongs to the scene that starts there (003 FR-002). A scene without a caption shows none. Captions and titles are shown as plain text and never interpreted as markup or code, whatever they contain (CLAUDE.md §3 rule 2).
- **FR-016** What the player shows (view, archival image with its placement and opacity, caption, progress) MUST depend only on the story, the story time and the window size: after a seek to a time it is the same as when playback reaches that time.
- **FR-017** The player MUST read the story time from one clock of feature 003, once per display frame, and derive everything in FR-016 from that one reading. It MUST NOT sequence scenes or effects with timers (CLAUDE.md §3 rule 8).

### The controls

- **FR-018** The player MUST offer play/pause (one control), a progress bar, skip to the next scene, and close. Each MUST work with the mouse and with the keyboard alone (reachable with Tab, used with Enter or Space; the progress bar with the arrow keys), have an accessible name, and show where the keyboard focus is.
- **FR-019** Pause MUST freeze the view, the archival image, the caption and the progress bar; resume MUST continue from the same story time (AC-07: within 50 ms, proven for the clock in 003).
- **FR-020** The progress bar MUST show the story time against the story's length and follow playback. A click or drag on it MUST seek to that time; the Left and Right arrow keys MUST seek 5 s back and forward, Home to the start and End to the end, limited to the story's range. A seek keeps the story playing or paused as it was (003 FR-007).
- **FR-021** Skip MUST move the story to the start of the next scene; in the last scene, to the end of the story.
- **FR-022** At the end of the story playback MUST stop on the last picture with its caption, and the play/pause control MUST become "Replay", which plays from time 0. After a seek back from the end the story is paused at the target (003 FR-009).
- **FR-023** Close (the close control, or the Escape key) MUST remove the player, show the exhibition page again and put the keyboard focus on the control that opened the story. After close nothing of the story runs: no frame is requested and no animation is active (AC-07, HLD §12.4). Starting the story again plays from time 0.
- **FR-024** While the player is open the keyboard focus MUST start inside it and MUST NOT reach any element of the page behind it, and the page behind it MUST NOT be operable and MUST NOT scroll. When the story starts playing, the focus MUST be on the play/pause control unless the Visitor has already moved it off the close control, so that Space or Enter pauses instead of closing. (After the last control, Tab may leave to the browser's own controls and come back, as with any modal dialog of the browser.)
- **FR-025** Every text of the app itself (control names, messages; not exhibition content) MUST be English and come from one place in the app: the app's English translation file, read through the i18n library (OQ-22).

### One player, tested on every push

- **FR-026** The player MUST be one self-contained piece that is given a story, the artwork image with its pixel size, the story's archival images and what to do on close. It MUST NOT depend on the exhibition page or on where the data came from, so that the story editor can use it unchanged as its preview (AC-09, ADR-004, CLAUDE.md §3 rule 1). An automatic boundary check MUST fail when the shared player's code imports from a page.
- **FR-027** A browser test MUST run on every push and: open the sample exhibition's link, start the story, see that it plays (progress grows, the first caption is shown, the picture moves), pause and see that it is frozen, seek into the second scene and see its caption and the archival image, skip to the third scene, close, see the exhibition page again, and see that no frame is requested after close. It MUST fail if the page made a request that is not a GET to the page's own site.

## Key entities

- **Snapshot (sample):** what the page reads for one exhibition (HLD §8.5), limited to what this feature shows: `snapshotVersion`, the exhibition's title and content language, its artworks (id, title, image address with pixel size, optional story), and the map from each asset id used by a story to its image address. The other snapshot parts of HLD §8.5 (template, gallery configuration, slots, audio) come with the features that use them.
- **Story:** as defined by 002; read through its validation.
- **Frame:** what is shown at one story time: the view, the archival image (which one, where, how visible) and the caption.

## Success criteria

- **SC-001** The reference story's three scenes play from start to end in the sample exhibition with no visible cut or jump between scenes (owner's check in a 1080p window).
- **SC-002** For every tested window shape (16:9, 4:3, 21:9, a tall 9:16 and a 1 000 × 300 strip) and every tested region, the region is inside the stage with the 5% margin, to the pixel fraction the tests state.
- **SC-003** For a set of story times covering every scene and boundary, the frame after a seek equals the frame reached by playing, value for value.
- **SC-004** The browser scenario of FR-027 passes in CI on every push, and its request check finds only static reads.
- **SC-005** `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` pass.

## Constraints and decisions

- One runtime for the player and the editor's preview; no second one (CLAUDE.md §3 rule 1, ADR-004).
- A story is data: nothing from a story or snapshot is executed or interpreted as markup (rule 2, HLD §12.3).
- The Visitor page reads only the static snapshot (rule 5, ADR-009).
- `story-runtime` never calls an API and only reports events (rule 7); everything reads one master clock, no timer chains (rule 8, HLD §6.5).
- MVP-0 effects are Cinematic Focus, Memory Reveal and Final Reveal; an overlay exists only as a Memory Reveal parameter (OQ-09).
- UI text is English, in one translation file per app (OQ-22, HLD §4.1).
- Desktop browsers only (vision §2.2); Chromium is the browser of the automated tests until the spike of feature 005 (HLD §11).
- Time and progress changes do not re-render the whole page (HLD §12.1).

## Assumptions

- **The sample story has no narration and no transcript.** This feature has no sound, and a caption-only story is valid (HLD §8.2). 005 adds both with the audio file.
- **The sample's pictures are simple drawings made for the sample,** not real artwork; the reference media arrive with the seed (017).
- **Memory Reveal holds the view;** fades of 1 500 ms; `over` at most 70% of the stage; `beside` takes 40% of the window on the right.
- **Easing** of view moves is slow-in, slow-out; Final Reveal also keeps the 5% margin.
- **The story starts playing when it opens;** at the end it stops on the last picture and offers "Replay".
- **Keys:** Tab, Enter and Space on the controls, arrows/Home/End on the progress bar, Escape to close. No other shortcuts.
- **Messages:** one for "not found", one for everything else that cannot be shown; 007 designs these states (ROADMAP 007).
- **A snapshot with a field the format does not define is rejected,** as stories are (HLD §8.2).
- **The story time goes on in a background tab.**

## Out of scope

- Narration, volume, the transcript and Reduced Motion (005).
- The 3D gallery, the 3D↔2D transition, grid view, the intro and the "desktop only" notice (006, 007).
- Published exhibitions, the "exhibition unavailable" state and the snapshot parts this feature does not show (016; 007 for the states).
- The zoom cap by image resolution (HLD §9.2, OQ-02): the sample's pictures are drawings without a pixel limit; it belongs with real image variants.
- Detail Journey, Atmosphere Transition, ambient audio, Static Mode (MVP-1).
- Performance measurement (017, OQ-08).
- Phones and tablets (vision §2.2).

## Mapping to the issue's criteria

| Issue #17 criterion | Requirements |
|---|---|
| Open the sample link, start a story, plays from sample data, no request to our server | FR-001–FR-006 |
| Cinematic Focus, Memory Reveal, Final Reveal; one canvas, no cut | FR-007–FR-012 |
| Focus region fits with a 5% margin in any desktop window shape | FR-013, FR-014 |
| Captions appear and disappear at the right time | FR-015 |
| One player the editor will reuse | FR-026 |
| Play, pause, seek, skip, close with mouse and keyboard | FR-018, FR-020, FR-021, FR-023, FR-024 |
| Pause freezes, resume continues | FR-019 |
| Seek shows exactly what playback shows | FR-016, FR-017 |
| After close no animation keeps running | FR-023 |
| Labels in English, in one place | FR-025 |
| Automated browser test on every push | FR-027 |

## Clarifications

- 2026-11-29 — The owner chose a process PR for the browser tests before this feature (hand-over on issue #17; `notes.md`). Done: PR #43.
- 2026-11-30 — Margin or clamping (FR-013)? HLD §6.6 said both "5% safe margin" and "the view is clamped to the image bounds"; for a region at the artwork's edge both cannot hold. The owner chose "Lề 5% thắng" ("the 5% margin wins"): the region always keeps its margin and background shows on that side. HLD §6.6 is reworded in this feature's PR.
- 2026-11-30 — The owner approved the seven new packages and decided that this is one feature and one pull request (`notes.md`).
