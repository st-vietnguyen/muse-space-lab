# Spec 007 — `visitor-flow`

**Issue:** #20 · **Phase:** C · **Status:** Reviewed (2026-12-08)

## Context

The exhibition page has a room (006) and a story player (004, 005), but they do not know each other: a story is started from a list below the room and covers the page at once. This feature joins them into one visit. A story is started in the room, the artwork's picture glides out of its place on the wall into the story and back, and the room rests while the story plays. It also adds what a Visitor meets around that: a short intro, a grid of artworks for browsers without 3D and for whoever prefers it, Reduced Motion outside the player, a notice on phones and tablets, and a message for an exhibition that was unpublished. It completes the Visitor's side on sample data; 016 writes real snapshots, 017 measures performance.

**Sources:** ROADMAP 007 · issue #20 · vision §2.2 (desktop only), §3.2 (Visitor journey, steps 1–3) · HLD §5 (grid view, Visitor navigation), §6.4 (3D↔2D, ADR-002), §6.7 (Reduced Motion outside the story), §8.1 (`lang`), §9.4 (snapshot file; "not found" and "unavailable"), §12.1 (stop the room's drawing during a story; the desktop notice), §12.2, §12.4, §13.3 (workflows 7–11) · AC-04, AC-08, AC-10 (the Visitor's side), AC-11, AC-14 · OQ-10, OQ-19, OQ-22 · CLAUDE.md §3 rules 1, 2, 5, 7, 8 · specs 004 (the player, the page's states), 005 (Reduced Motion in the player), 006 (the room) · the owner's answers of 2026-12-08 (`notes.md`).

**Terms.** The **room view** is the 3D view of 006 with its controls. The **grid view** is the list of artworks with their thumbnails. The **frame** of an artwork is the rectangle it covers on screen while the camera rests facing it. The **story's first place** is where the player shows the whole artwork at story time 0 (004 FR-013). The **opening move** takes the picture from the frame to the story's first place, the **closing move** from where the picture is back to the frame. The **intro** is the panel a Visitor sees on arrival. The **desktop notice** is what a phone or tablet sees first.

## User scenarios

### US1 — Go from the room into a story and back (P1)

As a Visitor, I move from the room into a story and back without a jump, so that the visit feels like one continuous experience.

**Independent test:** in the sample exhibition, click the artwork that has a story, choose Start Story, watch the picture leave the wall, let the story end or close it, and see the picture return to the wall with the room as it was.

**Acceptance scenarios:**

1. **Given** the camera rests facing an artwork that has a story, **When** I choose Start Story, **Then** the room dims, the artwork's picture appears exactly on its frame, moves smoothly to the story's first place while the room goes dark behind it, and the story starts when it has arrived.
2. **Given** a story plays, **Then** the room behind draws nothing and reacts to nothing, also when I resize the window.
3. **Given** a story plays, **When** I close it (Close or Escape) or it reaches its end, **Then** the story stops, the picture moves smoothly back into its frame while the room comes back, and I am in the room facing the same artwork, with the keyboard focus on Start Story.
4. **Given** I resized the window during the story, **When** it closes, **Then** the picture arrives on the frame the room has for the new window.
5. **Given** I watched one story, **When** I start another artwork's story, **Then** nothing of the first one runs: no sound, no picture, no frame requested for it.

### US2 — Visit without 3D or motion (P1)

As a Visitor without 3D support, using a keyboard or a screen reader, or sensitive to motion, I can still see every artwork and story.

**Independent test:** open the sample in a browser without WebGL and start the story from the grid; in a browser with WebGL, switch to the grid and back; with Reduced Motion on, move between artworks and open and close a story and see no movement.

**Acceptance scenarios:**

1. **Given** a browser that cannot draw 3D, **When** I open an exhibition, **Then** I see the grid view: each artwork with its thumbnail, its title and, when it has a story, Start Story.
2. **Given** the room view, **When** I choose "Grid view", **Then** the grid replaces the room; **When** I choose "3D room" there, **Then** the room is back, showing the whole room.
3. **Given** only a keyboard or a screen reader, **Then** I can reach and use the switch, every artwork of the grid and its Start Story.
4. **Given** the grid view, **When** I choose Start Story, **Then** the story opens at once, and after it closes I am in the grid with the focus on that Start Story.
5. **Given** Reduced Motion (the system's setting, or the page's "Reduced motion" control), **When** I go to another artwork or the whole room, **Then** the view changes at once, without a camera move; **When** I start or close a story, **Then** the story appears and goes at once, without the opening or closing move.
6. **Given** I turned Reduced Motion on with the page's control, **When** I start a story, **Then** the story opens with Reduced Motion on.

### US3 — Know what to do on arrival (P2)

As a first-time Visitor, I get a short introduction, so that I know I can click an artwork.

**Independent test:** open the sample: the intro shows its title, its description and a hint; skip it once with the mouse and, after a reload, once with the keyboard.

**Acceptance scenarios:**

1. **Given** an exhibition's link, **When** the exhibition has loaded, **Then** an intro shows the exhibition's title, its description and a hint to click an artwork, with the keyboard focus on "Enter exhibition".
2. **Given** the intro, **When** I choose "Enter exhibition" (mouse, Enter or Space), press Escape, or click outside the intro's panel, **Then** the intro goes away and I can use the exhibition.

### US4 — Know the site is for desktops (P2)

As a Visitor on a phone or tablet, I am told the site is made for desktop browsers.

**Acceptance scenarios:**

1. **Given** a device whose only pointing device is a touch screen, or a window narrower than 1024 px, **When** I open an exhibition's link, **Then** I see "This exhibition is best viewed in a desktop browser." with "Continue anyway", and nothing of the exhibition yet.
2. **When** I choose "Continue anyway", **Then** the exhibition is shown as on a desktop (the intro first).

### US5 — Understand a wrong or removed link (P2)

As a Visitor, I get a clear message when an exhibition is not there.

**Acceptance scenarios:**

1. **Given** a link to an exhibition that was never published, **Then** the page shows "Exhibition not found".
2. **Given** a link to an exhibition that was unpublished, **Then** the page shows "Exhibition unavailable".

### US6 — Keep it working (P3)

As the owner, I see on every push that the whole visit still works.

**Acceptance scenarios:**

1. **Given** a push, **When** the browser tests run, **Then** they choose an artwork in the room, start and watch its story, close it, are back in the room, use the grid view and Reduced Motion, see each message of US4 and US5, and fail if in any of these the page made a request that is not a read of a static file of its own site.

## Edge cases

- **Start Story while the whole room is shown, while the camera moves, or facing an artwork without a story:** the control is there but unavailable; using it does nothing.
- **The story's media are slow:** the room stays dimmed behind "Loading story…" until they have loaded; the opening move starts then.
- **The story's media fail to load** (004 FR-005, 005 FR-009): "This story cannot be played" with Close over the dimmed room; closing brings the room back at once, without a move.
- **Close while the media load:** the room is back at once, without a move.
- **Close during the opening move:** the picture moves back to the frame from where it is; the story never started.
- **Close while the picture is zoomed in or an archival image is shown:** the archival image, the caption and the controls go away when the closing move starts; the artwork's picture moves from the place and size it has at that moment.
- **The story reaches its end by Skip in the last scene or by a seek to the end:** it closes as when it plays to its end.
- **The window is resized during the story:** nothing of the room is drawn until the story closes; the closing move goes to the frame for the new window.
- **The window is resized during an opening or closing move:** the move finishes towards the place worked out when it began; right after it the picture, or the room, has its right place for the new window.
- **Reduced Motion is switched on while a move runs** (the system's setting changes): that move finishes; the next change is a cut.
- **Reduced Motion switched on in the player** (005 FR-018): the story closes without the closing move; the page's own choice does not change.
- **A gallery image fails to load** (006 FR-015): the page switches to the grid view and says "The 3D gallery cannot be shown" above it; "3D room" is not offered.
- **No WebGL:** the grid view from the start, the same message above it, no "3D room" control.
- **An exhibition with no artwork:** the room view shows the empty room (006); the grid view says "This exhibition has no artworks".
- **An exhibition without a description:** the intro shows the title and the hint.
- **A long description:** it scrolls inside the intro's panel; "Enter exhibition" stays visible.
- **Markup in the title or the description:** shown as plain text; no script runs (CLAUDE.md §3 rule 2).
- **A device with a touch screen and a mouse** (a touch laptop) in a window at least 1024 px wide: no desktop notice.
- **The window becomes narrower than 1024 px after the page opened,** or wider: the notice neither appears nor goes away; it is decided once, when the page opens.
- **The desktop notice on an address that is not an exhibition's** ("Page not found", or a slug that cannot exist): not shown.
- **A snapshot file that says "unpublished" and something more,** or another status: not an unpublished notice; it goes through the snapshot check and gives "This exhibition cannot be shown" (004 FR-004).
- **Escape while the intro is shown:** it closes the intro only.
- **Close or Escape used again during the closing move:** nothing changes; the move finishes.

## Functional requirements

### Starting a story in the room

- **FR-001** While the room is shown (006 FR-017), the room view MUST offer the control "Start Story" with its other controls. It is available when the camera rests facing an artwork that has a story. Otherwise it stays in its place, is announced as unavailable, does nothing when used, and keeps the keyboard focus if it has it.
- **FR-002** Using an available Start Story MUST open that artwork's story over the room: the page behind is not operable and not reachable with Tab (004 FR-024), the room is dimmed but still visible, and the player's status says "Loading story…" until the story's images and narration have loaded (004, 005 FR-009).
- **FR-003** The gallery engine MUST give an artwork's frame as a pure calculation, tested before its code: for a room, a hung artwork and the 3D view's box on screen (left, top, width, height), the rectangle the artwork covers on screen when the camera has the pose facing it for that view's shape (006 FR-007). For every place of `minimal@1` and every view shape that rectangle is upright, has the artwork's proportions to 1e-9, and its centre is the view's centre.
- **FR-004** When the media have loaded and Reduced Motion is off, the opening move MUST run: the artwork's story-size picture appears on the frame (each edge within 2 px of the artwork's edge as the room draws it), then its position and size change continuously, slowly at the start and at the end, over 600 ms, to the story's first place (each edge within 1 px), while the room behind darkens and is hidden when the move ends. No picture of the story other than this one is shown during the move, and no control of the player but Close is offered.
- **FR-005** The story MUST start (story time 0, narration included, 004 FR-018, 005 FR-004) when the opening move has ended, and not before. When it starts, the keyboard focus is on the play/pause control as 004 FR-024 says.

### While the story plays

- **FR-006** From the moment a story opens until the room is shown again, the 3D view MUST draw nothing, also when the window changes size, and MUST NOT react to the keyboard or the mouse (006 FR-021; HLD §12.1).
- **FR-007** Only one story can be open. After a story has closed nothing of it runs (004 FR-023, 005 FR-008), and a story started afterwards, of the same or another artwork, plays from time 0 with its own pictures and narration.

### Coming back

- **FR-008** A story MUST close when the Visitor uses Close or Escape (004 FR-023) and, from this feature on, when the story reaches its end: by playing, by Skip in the last scene or by a seek to the end. The "Replay" control is no longer offered; the Visitor sees a story again with Start Story. This replaces 004 FR-022 and the last sentence of 004 US scenario 4 (the owner's decision of 2026-12-08).
- **FR-009** When a story that was opened in the room closes while its picture is shown and Reduced Motion is off in the player, the closing move MUST run, in this order: the story stops (no narration plays, no frame is requested for it); its caption, controls and any archival image go away; the room draws again for the window's shape at that moment; the artwork's picture moves, as in FR-004, over 600 ms from the place and size it has to the frame for the 3D view's box at that moment (each edge within 2 px), while the room comes back from dark. Then the player is removed. During the move the page is not operable.
- **FR-010** After a story has closed, with or without a move, the room view MUST show the same artwork as before the story, at full brightness, with the same status text, and the keyboard focus MUST be on Start Story (004 FR-023). At rest the page requests no frame (006 FR-021).
- **FR-011** A story closes without a move, and the room is back at once, when it is closed before its media have loaded, after they failed, or with Reduced Motion on in the player. A story closed during the opening move goes back from where its picture is.

### The grid view

- **FR-012** The exhibition page MUST show an accepted snapshot in one of two views: the room view, or the grid view, which lists every artwork in the snapshot's order with its gallery image as thumbnail (the title as its text alternative), its title as a heading and, when it has a story, the control "Start Story". The list of 004 and 006 becomes this view; it is no longer shown below the room.
- **FR-013** The page MUST open in the room view when the browser can draw 3D (006 FR-015) and in the grid view when it cannot. When a gallery image fails to load, the page MUST switch to the grid view. In both cases "The 3D gallery cannot be shown" is said as a status above the grid, and no room is shown. When the switch of a failed image removes the control that had the keyboard focus, the focus MUST move to the grid's region ("Artworks"), so it is never lost. Which view the page opens in is a pure rule, tested before its code.
- **FR-014** The room view MUST offer the control "Grid view", from the moment the view is on the page (also while the room loads); the grid view MUST offer "3D room" when the room can be shown (not after FR-013's two cases). A switch replaces one view by the other at once; the keyboard focus is then on the switch control of the view now shown. Returning to the room view shows the whole room.
- **FR-015** A story started in the grid view MUST open at once, as before this feature (no dimmed room, no move), and after it closes the grid is shown with the keyboard focus on the Start Story that opened it (004 FR-023).
- **FR-016** The grid view MUST be usable with the keyboard and a screen reader alone: it is a named region ("Artworks"), its artworks are list items, every control is reached with Tab in the order shown and works with Enter and Space, and shows where the keyboard focus is. With no artwork it says "This exhibition has no artworks".

### Reduced Motion on the page

- **FR-017** The page MUST have its own Reduced Motion state: it follows the system's setting (`prefers-reduced-motion`), also when that changes while the page is open, until the Visitor uses the page's control "Reduced motion"; from then on the Visitor's choice holds until the page is left. The control is offered in both views, shows whether Reduced Motion is on, and works with the keyboard.
- **FR-018** With the page's Reduced Motion on, every change of what the room shows (006 FR-016, FR-017) MUST be a cut: the next picture drawn has the goal's pose, and the 3D view is never marked as busy. A story started in the room opens without the opening move: the room is dimmed while the media load, then the story is shown at once and starts.
- **FR-019** A story MUST open with the page's Reduced Motion state as the player's own starting state: a choice the Visitor made on the page counts as a choice made in the player; without one the player follows the system's setting as before (005 FR-018). A change made in the player lasts for that opening and does not change the page's state (the owner's decision of 2026-12-08). Whether the closing move runs follows the player's state at the moment of closing (FR-009, FR-011).

### The intro

- **FR-020** When an exhibition has loaded, in either view, the page MUST show the intro over it: the exhibition's title, its description when it has one, and a hint ("Click an artwork to look at it, then start its story." in the room view; "Choose Start Story to watch an artwork's story." in the grid view). Title and description are shown as plain text and marked with the exhibition's language.
- **FR-021** The intro MUST have the control "Enter exhibition", which has the keyboard focus when the intro appears. Using it (click, Enter, Space), the Escape key, or a click outside the intro's panel removes the intro. While it is shown the page behind is not operable and not reachable with Tab. After it is gone the keyboard focus is on the 3D view in the room view, and on the grid's region in the grid view.
- **FR-022** The intro is shown once per opening of the page; nothing is stored, so a reload shows it again. It appears and goes without motion.
- **FR-023** A snapshot MAY name the exhibition's description, a text. The check of 004 FR-004 MUST refuse a snapshot whose description is not a text. The two sample exhibitions each get a description.

### The desktop notice

- **FR-024** Whether the notice is due MUST be a pure rule, tested before its code: it is due when none of the device's pointing devices is a fine one (a mouse or a trackpad), or when the window is narrower than 1024 px (1023 is, 1024 is not).
- **FR-025** On an exhibition's address (004 FR-005: a slug that can exist), when the notice is due at the moment the page opens, the page MUST show "This exhibition is best viewed in a desktop browser." and the control "Continue anyway", with the keyboard focus on it, and nothing of the exhibition, its loading text or its messages. After "Continue anyway" the page behaves as on a desktop. The notice is decided once per opening of the page.

### Messages for a link

- **FR-026** When the snapshot file's content is exactly the notice of an unpublished exhibition, an object with the one member `status` whose value is `unpublished` (HLD §9.4), the page MUST show "Exhibition unavailable" and nothing of an exhibition (AC-10). Recognising that notice is a pure rule, tested before its code. Any other content goes through the check of 004 FR-004 as before.
- **FR-027** An address whose snapshot file does not exist keeps showing "Exhibition not found" (004 FR-005). The sample data gains an unpublished exhibition at `/e/sample-unpublished`.

### Text, language and layout

- **FR-028** Every text the app itself shows for this feature MUST be English and come from the app's translation file through the i18n library (OQ-22, 004 FR-025).
- **FR-029** A story's caption and its transcript MUST be marked with the exhibition's language (HLD §8.1), so a screen reader reads them in that language; the player is given the language by whoever opens it and marks nothing without one.
- **FR-030** The room view MUST keep its height from "Loading gallery…" to the shown room: when the room's controls appear, nothing on the page moves.

### Requests, and tested on every push

- **FR-031** In every state of this feature (the notice, the intro, both views, a story opened and closed from each view, "not found", "unavailable") every request the page makes MUST be a GET of a static file of its own site (AC-11, CLAUDE.md §3 rule 5). A story-size image is requested only when its story is started (006 FR-014).
- **FR-032** Browser tests MUST run on every push and cover: choosing an artwork in the room and starting its story with the opening move (the picture on the frame at the move's start, at the story's first place at its end, the story time at 0 until then); the room drawing nothing during the story, also across a resize; closing by Close, by Escape and by the story's end, with the closing move ending on the frame, also after a resize; the room and the focus afterwards; two stories one after the other; the grid view without WebGL, by the switch, with the keyboard, and a story from it; Reduced Motion by the system's setting and by the page's control, in the room and for a story; the intro with mouse and keyboard; the desktop notice for a touch-only device and for a narrow window; "not found" and "unavailable"; and the request check of FR-031 in each of these (HLD §13.3, workflows 7 to 11; AC-14).

## Key entities

- **Snapshot (sample), extended:** `exhibition.description`, optional text. The other parts are those of 004 and 006.
- **Unpublished notice:** the content of a snapshot file after unpublish: `status` = `unpublished`, nothing else (HLD §9.4).
- **Frame:** a rectangle on screen (left, top, width, height in CSS pixels).

## Success criteria

- **SC-001** In the sample at 1280 × 720 and at 1100 × 900, for the artwork with a story: at the start of the opening move each edge of the picture is within 2 px of the artwork's edge on screen, and at its end within 1 px of the picture the story shows at time 0; at the end of the closing move each edge is within 2 px of the artwork's edge on screen.
- **SC-002** Between the opening of a story and the start of its closing move the 3D view makes no draw call, in a run that resizes the window twice.
- **SC-003** The browser tests of FR-032 pass in CI on every push. The browser tests of 004, 005 and 006 pass with changes only to how they reach the state they test (the intro skipped, the view switched) and, for the tests of "Replay", to what FR-008 changed; each such change is listed in `tasks.md` and reviewed.
- **SC-004** `pnpm lint` (with the boundary rules), `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` pass.

## Constraints and decisions

- The player stays one self-contained piece that the story editor will reuse (004 FR-026, AC-09, CLAUDE.md §3 rule 1): it learns where its picture comes from and goes back to from whoever opens it, and knows nothing of the room.
- The page coordinates the room and the player (HLD §6.4); the story runtime never controls the gallery engine (CLAUDE.md §3 rule 7), and the engine holds no rule about exhibitions.
- The story's timeline reads one clock and starts after the opening move; no chain of timers orders the steps (CLAUDE.md §3 rule 8).
- The Visitor page reads only static files (rule 5, AC-11, ADR-009).
- Reduced Motion outside the story means an instant cut or a crossfade (HLD §6.7, AC-08); this feature uses the cut.
- Desktop browsers only; the notice gives no guarantee after "Continue anyway" (vision §2.2, HLD §12.1, OQ-10). The automated browser tests run in Chromium (HLD §11).
- The intro is skippable and keyboard-accessible (OQ-19). UI text is English from the translation file (OQ-22).
- At a story's end the Visitor is returned to the room; no "Replay" (the owner, 2026-12-08). The page's Reduced Motion control gives the player its starting state; a change in the player lasts for one opening (the owner, 2026-12-08).

## Assumptions

- **Start Story is one control of the room view,** next to Previous, Next and Whole room, and always in its place, so the controls do not shift and the keyboard focus is never lost when it becomes unavailable.
- **Both moves take 600 ms.** The camera move of 006 keeps its 1 200 ms.
- **The opening move waits for the story's media,** with the room dimmed behind "Loading story…": the picture that glides is the story-size one, so nothing is swapped when the story starts.
- **A story reached by a seek to its end closes too,** like one that plays to its end.
- **Reduced Motion uses cuts,** not crossfades, for the camera and for opening and closing a story.
- **The page shows one view at a time;** the grid is the list of 004 and 006 in the snapshot's order.
- **Back in the room view after the grid, the whole room is shown,** not the artwork viewed before.
- **The intro is shown at every opening of the page,** in both views, also with Reduced Motion on. Nothing is remembered between visits.
- **"Touch-only" means no fine pointing device at all** (the browser's `any-pointer` answer); a touch laptop with a trackpad is a desktop.
- **The desktop notice is decided once, when the page opens,** and only on an exhibition's address.
- **The description is optional in the snapshot** and has no length limit here; the limit a Creator gets belongs to 010.
- **The sample's room pictures stay the test patterns of 006,** so in the sample the picture changes from the pattern to the drawing when the opening move starts and back when the closing move ends (006 `notes.md`, "Known limits"). Real variants (011) are the same picture in two sizes.
- **A story-size image and its gallery image have the same proportions** (HLD §9.2: variants of one image). If they differ, the picture starts and ends on a rectangle of its own proportions with the frame's width and centre.

## Out of scope

- Real published exhibitions: the page reads sample data until publishing (016).
- The room reacting to a story's mood, Atmosphere Transition (MVP-1).
- Static Mode (MVP-1).
- Performance targets (HLD §12.1): measured at the demo launch (017).
- Phones and tablets beyond the notice; touch gestures (vision §2.2).
- A second room, frames around artworks, gallery customization (MVP-1).
- Link previews (HLD §9.4, OQ-15) and the abuse-report link (HLD §12.3): 017.
- Firefox and Safari in the automated tests (roadmap, "Process backlog").

## Mapping to the issue's criteria

| Issue #20 criterion | Requirements |
|---|---|
| Start Story: the room dims slightly, the image moves from its exact place in the frame to the story view with no visible jump, and the story starts | FR-001–FR-005 |
| While a story plays, the 3D room pauses in the background | FR-006 |
| The story ends or I close it: the image moves back into its frame and I am in the room, in front of the same artwork | FR-008–FR-011 |
| Opening another artwork's story: the previous story never keeps playing | FR-007 |
| A short intro shows title, description and a hint to click an artwork; skippable with the mouse or the keyboard | FR-020–FR-023 |
| A browser without 3D support: a grid of artworks (thumbnail, title, Start Story) instead of the room | FR-012, FR-013 |
| I can switch to the grid myself, and use it fully with the keyboard and a screen reader | FR-014–FR-016 |
| Reduced Motion: camera moves and the move into and out of a story become an instant cut or a crossfade | FR-017–FR-019 |
| Touch-only device or a window narrower than 1024 px: a "best viewed in a desktop browser" notice with "continue anyway" | FR-024, FR-025 |
| A link to an exhibition that was never published: "exhibition not found" | FR-027 |
| A link to an exhibition that was unpublished: "exhibition unavailable" | FR-026, FR-027 |
| In every case the visitor page sends no request to our server; an automated browser test checks it | FR-031, FR-032 |
| Automated browser tests cover choosing an artwork, watching, closing, returning to the room, the grid view and Reduced Motion | FR-032 |

FR-029 and FR-030 come from the roadmap's process backlog ("for the planning of 007"), not from the issue.

## Clarifications

- 2026-12-08 — What the Visitor page does at a story's end (issue #20 against 004 FR-022): the owner chose the return to the room; "Replay" goes (`notes.md`, "Owner's answers").
- 2026-12-08 — Where Reduced Motion outside the player comes from: the owner chose a control in the room that gives the player its starting state (`notes.md`, "Owner's answers").
