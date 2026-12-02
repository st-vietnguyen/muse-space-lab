# Spec 006 — `gallery-3d`

**Issue:** #19 · **Phase:** C · **Status:** Reviewed (2026-12-01)

## Context

Until now an exhibition is a page with a list of artworks and a story player (004). This feature adds the room: the first gallery template, `minimal@1`, with the sample exhibition's artworks hung in it, and a camera the Visitor moves from artwork to artwork with the mouse and the keyboard. It is the project's first 3D work and is kept apart from stories on purpose, so that its risks (rendering, loading, testing a 3D view) show on their own. Feature 007 joins room and story (starting a story from the room, the 3D↔2D transition, grid view, intro, Reduced Motion for the room); 013 lets Creators assign artworks to the places; 016 builds real snapshots; 018 adds a second room and customization.

**Sources:** ROADMAP 006 · vision §3.2 (steps 1–2), §4 (MVP-0: one template `minimal@1`, Visitor 3D tour with mouse and keyboard) · HLD §4.3, §4.4, §5 (templates, artwork placement, Visitor navigation; ADR-001), §8.5 (templates are versioned; snapshot holds template id and version, slots, variant addresses), §9.2 (`gallery` variant, long edge at most 2048 px), §10 (`gallery-layout`, `gallery-engine`), §11, §12.1, §12.2, §13.1 (`gallery-layout` tests), §13.3 (workflow 7) · AC-03 (the rule "two artworks never share a place", Visitor side), AC-04, AC-11, AC-13, AC-14 · CLAUDE.md §3 rules 5, 6, 7, 9 · spec 004 (the exhibition page and the snapshot check).

**Terms.** A **room** is a gallery template in one version: its shape, its surfaces and light, its **places** (the fixed spots where an artwork can hang; "slots" in the HLD) and its **overview** (the camera view of the whole room). A **placement** says which artwork hangs in which place. The **hung size** is the size of an artwork on the wall, in the room's unit (metres). A **pose** is where the camera is and what point it looks at. The **3D view** is the part of the exhibition page that shows the room.

## User scenarios

### US1 — See the artworks on the walls (P1)

As a Visitor, I see each artwork hung in its place at the right size, so that the room feels like a real exhibition.

**Independent test:** open the sample exhibition's link: the room appears with every artwork of the sample on a wall, none stretched, none overlapping.

**Acceptance scenarios:**

1. **Given** the sample exhibition's link, **When** I open it, **Then** I see the room `minimal@1` from its overview: light walls, a floor, and each artwork of the sample hanging in its own place.
2. **Given** artworks of different shapes (wide, tall, square), **When** they hang, **Then** each keeps its proportions, is as large as its place allows and never larger, and its centre is the place's centre.
3. **Given** a snapshot in which two artworks name the same place, an artwork names a place the room does not have, or the room or its version is unknown, **When** I open the link, **Then** I see "This exhibition cannot be shown" and no room.
4. **Given** the room has more places than the exhibition has artworks, **Then** the other places are empty wall.

### US2 — Move between artworks (P1)

As a Visitor, I move between artworks with the mouse and the keyboard, so that I explore at my own pace.

**Independent test:** in the sample exhibition, click an artwork, use Next and Previous with the mouse and the arrow keys, and return to the overview.

**Acceptance scenarios:**

1. **Given** the overview, **When** I click an artwork, **Then** the camera moves smoothly until it faces that artwork, which is then in the middle of the 3D view and wholly visible, and the page names the artwork I am viewing.
2. **Given** I am viewing an artwork, **When** I use Next or Previous (the buttons, or the Right and Left arrow keys), **Then** the camera moves smoothly to the neighbouring artwork in the room's order; after the last artwork Next goes to the first, and before the first Previous goes to the last.
3. **Given** the overview, **When** I use Next, **Then** the camera moves to the first artwork; **When** I use Previous, **Then** to the last.
4. **Given** I am viewing an artwork, **When** I use the overview control, **Then** the camera moves smoothly back to the overview.
5. **Given** the camera is moving, **When** I choose another artwork or the overview, **Then** the camera turns towards the new goal from where it is, without a jump.
6. **Given** only a keyboard, **Then** I can reach the 3D view and its controls with Tab and do everything above.

### US3 — Keep it working (P3)

As the owner, I see on every push that the room still works.

**Acceptance scenarios:**

1. **Given** a push, **When** the browser tests run, **Then** one scenario opens the sample exhibition, sees the artworks in the room, moves between them with the mouse and the keyboard, returns to the overview, and fails if any of these stops working, if the room loaded a story-size image, or if the page sent a request that is not a read of a static file.

## Edge cases

- **Snapshot without a room, with an unknown room or version, with an artwork without a place, with a place the room does not have, or with one place named twice:** "This exhibition cannot be shown"; nothing of the snapshot is used (004 FR-004).
- **An exhibition with no artwork:** the empty room is shown; Next, Previous and the overview control do nothing a Visitor can see beyond the overview.
- **An exhibition with one artwork:** Next and Previous both go to that artwork.
- **An artwork much wider or much taller than its place:** it touches the place's limit in one direction and is smaller in the other; it is never cropped or stretched.
- **A gallery image fails to load:** the 3D view shows "The 3D gallery cannot be shown" in place of the room; the list of artworks and the story (004) keep working.
- **Slow gallery images:** the 3D view shows "Loading gallery…" until every gallery image has loaded, then the room with all artworks at once.
- **The browser cannot draw 3D** (no WebGL): the same message as for a failed image; the list of artworks keeps working (the grid view of 007 replaces this).
- **A click on a wall, the floor or an empty place:** nothing happens.
- **A click on the artwork already viewed:** nothing changes.
- **Window or 3D view resized,** while the camera rests or moves: the picture follows the new shape at once; at rest the viewed artwork is wholly visible in the middle, and a move ends at the pose for the new shape.
- **A very wide or very tall 3D view:** in the overview the whole front of the room stays visible; facing an artwork, the whole artwork stays visible.
- **A story is started from the list while the room is shown** (004): the player opens over the page as before; the room does not react to the keyboard or the mouse while the player is open, and after close nothing of the room has changed.
- **The camera rests:** the 3D view asks the browser for no further frames until something changes (a control, a click, a resize), so a page at rest costs nothing and the story player's "nothing runs after close" (004 FR-023) still holds.

## Functional requirements

### The room and its places

- **FR-001** The project MUST define the room `minimal` in version 1 as fixed data: its shape (a rectangular room, open at the front, with a floor and light walls lit as by daylight), at least five places, the order of the places, and its camera settings (the angle of view, how much of the view an artwork may fill, and how near a wall the camera may come), from which the overview (FR-008) and the view facing each artwork (FR-007) follow. Each place has an id that is unique in the room, a centre on a wall, the direction it faces (into the room) and the largest width and height an artwork may have there. The places MUST NOT overlap.
- **FR-002** A room is found by its id and version. Asking for a room or a version that does not exist MUST give "no such room", never another room or version.
- **FR-003** The data of `minimal` version 1 MUST NOT change once this feature is merged: automated tests compare, with values written in the tests, the room's data and the camera views it gives (the overview, and the view facing an artwork of the largest size in each place, for a 16:9 view). So a change to its shape, places, camera settings or the rule that turns them into views fails a test and has to become a new version (HLD §5, §8.5; CLAUDE.md §3 rule 9).

### Hanging artworks (pure rules, tested before the code)

- **FR-004** Given a room and a list of placements (artwork id, place id, the artwork's image size in pixels), the layout MUST either give, for every placement, the artwork's hung size, centre and facing direction, or refuse the whole list with a reason that names the kind of fault: a place the room does not have, a place named twice, an artwork named twice, or an image size that is not above 0 in both directions. It MUST NOT hang two artworks in one place under any input (AC-03).
- **FR-005** The hung size MUST keep the image's proportions (width ÷ height, within rounding) and be the largest size for which the width is at most the place's largest width and the height at most its largest height. An artwork is enlarged up to that size when its image is small.
- **FR-006** A hung artwork's centre MUST be its place's centre, and it MUST face the way the place faces, flat on the wall.
- **FR-007** For a hung artwork and the shape of the 3D view (width ÷ height), the layout MUST give the camera pose that faces it: the camera is on the line through the artwork's centre along its facing direction, looks at the centre, and is at the nearest distance from which the whole artwork lies inside the middle 70% of the view's width and the middle 70% of its height; the camera MUST stay inside the room, at least half a metre from every wall and not beyond the open front. When the room is too small for that distance (a very narrow view), the camera stays at that limit and the artwork fills more of the view.
- **FR-008** For a room and the shape of the 3D view, the layout MUST give the overview pose: the camera is outside the open front, on the room's middle line, and looks into the room from the nearest distance from which the whole front opening is inside the view.
- **FR-009** The layout MUST give the order in which Next and Previous visit the artworks: the order of their places in the room; and from a current view (the overview or an artwork) the artwork that Next and Previous lead to, as US2 scenarios 2 and 3 say.
- **FR-010** The rules FR-002 to FR-009 MUST be pure calculations without drawing, loading or a browser, and each MUST have automated tests written before its code (AC-13, CLAUDE.md §4): proportions kept, size limits respected, centred, no place with two artworks, a valid camera pose for artworks of different shapes and for wide and tall views.

### The exhibition's room in the snapshot

- **FR-011** A snapshot MUST name its room (id and version) and, per artwork, the place it hangs in and a gallery image (an address with the image's pixel width and height, long edge at most 2048 px, HLD §9.2). The check of 004 FR-004 MUST also refuse a snapshot when any of these is missing or of the wrong kind, when the room or version is unknown (FR-002), when the layout refuses the placements (FR-004), or when a gallery image's address is not an http(s) address or an address on the page's own site.
- **FR-012** The sample exhibition MUST name `minimal` version 1 and have at least three artworks, each in its own place, of different shapes (one wider than tall, one taller than wide), each with a gallery image that is another file than its story-size image. The first artwork keeps its story.

### The 3D view

- **FR-013** The exhibition page MUST show the 3D view for an accepted snapshot: the room of the snapshot with every artwork's gallery image at its hung size, centre and direction (FR-004 to FR-006), drawn without distortion and with the image's own colours. The list of artworks with "Start Story" (004 FR-001) stays on the page below it.
- **FR-014** The page MUST load, for the room and the list, only the gallery images; a story-size image is loaded only when a story is started (HLD §12.1). Every read is a plain GET of a static file (AC-11, CLAUDE.md §3 rule 5).
- **FR-015** The 3D view opens in the overview (FR-008). While the gallery images load it shows "Loading gallery…"; if one fails to load, or the browser cannot draw 3D, it shows "The 3D gallery cannot be shown" and no room, and the rest of the page keeps working.
- **FR-016** A click on a hung artwork MUST make it the viewed artwork. A click anywhere else in the room changes nothing.
- **FR-017** The 3D view MUST offer the controls "Previous artwork", "Next artwork" and "Whole room", which change the view as FR-009 and US2 say. The Left and Right arrow keys MUST do what Previous and Next do while the keyboard focus is on the 3D view or one of its controls; an arrow key held with Alt, Ctrl, Shift or Meta is left to the browser. The controls are offered while the room is shown, not while it loads or cannot be shown. The 3D view and each control MUST be reachable with Tab, have an accessible name and show where the keyboard focus is; the controls work with Enter and Space.
- **FR-018** Every change of view MUST move the camera smoothly from the pose it has at that moment to the goal's pose (FR-007 or FR-008): its position and the direction it looks in change continuously, slowly at the start and at the end, over 1 200 ms, and the pose is exactly the goal's at the end. The view turns from the start's direction to the goal's by the shorter way and never flips: the looked-at point never passes through the camera. When the start and the goal look in opposite directions, exactly or within 1° of it (two artworks on facing walls), the view turns through the direction the overview looks in, into the room and not out of it; if that does not decide either, it turns to the left. A new goal during a move starts a new move from the current pose. There is no character to steer, no free camera and no physics. The pose during a move is a pure calculation from the start pose, the goal pose and the time since the move began, tested without a browser.
- **FR-019** The page MUST say in text, as a status that assistive technology announces, what is viewed: the viewed artwork's title with its number and the number of artworks, or that the whole room is shown. While the camera is moving the 3D view MUST be marked as busy, and no longer once it has arrived.
- **FR-020** When the 3D view changes size, the picture MUST follow at once without distortion, and a resting camera takes the pose of FR-007 or FR-008 for the new shape. A move that is under way goes on, without a jump, to the goal's pose for the new shape.
- **FR-021** While the camera rests and nothing loads, the 3D view MUST NOT ask the browser for frames. While the story player is open, the room MUST NOT react to the keyboard or the mouse.
- **FR-022** The part that draws the room MUST hold no rule about exhibitions: it is given a room, hung artworks with their image addresses and the view to show, and reports clicks and what happened to loading; what is viewed, the order and the texts are decided outside it (HLD §4.4 principle 3, CLAUDE.md §3 rule 7). The existing boundary checks for `gallery-layout` (pure) and `gallery-engine` (no business rules) MUST pass.
- **FR-023** Every text the app itself shows for this feature MUST be English and come from the app's translation file through the i18n library (OQ-22, 004 FR-025). Artwork titles are shown as plain text (CLAUDE.md §3 rule 2).

### Tested on every push

- **FR-024** A browser test MUST run on every push and: open the sample exhibition's link; see the room with each artwork's own colours where the layout puts it in the overview, and wall colour just outside it; click an artwork and see the status name it, the view busy and then at rest, and that artwork's colours in the middle of the view; use Next and Previous with the buttons and with the arrow keys, including the step from the last artwork to the first; return to the overview; and see that no frame is requested at rest. It MUST fail if a story-size image was requested before a story was started, or if the page made a request that is not a GET to the page's own site.

## Key entities

- **Room (template):** id, version, shape, surfaces and light, places in order, overview. Fixed data in the project; versions are never changed or removed (HLD §5, §8.5).
- **Place:** id, centre, facing direction, largest width and height.
- **Placement:** artwork id, place id, image size in pixels. In the snapshot each artwork names its place.
- **Hung artwork:** artwork id, place id, hung size, centre, facing direction.
- **Pose:** camera position and looked-at point.
- **Snapshot (sample), extended:** the room's id and version; per artwork the place and the gallery image. The other parts are those of 004.

## Success criteria

- **SC-001** For every tested image shape (16:10, 10:14, 1:1, 10:1, 1:10) and every place of `minimal@1`, the hung size keeps the proportions to 1e-9, touches the place's limit in one direction and does not exceed it in the other.
- **SC-002** No list of placements, valid or not, gives two hung artworks with the same place: the layout refuses every list that names a place twice.
- **SC-003** For every artwork of the sample and view shapes 16:9, 4:3, 21:9 and 9:16, the pose of FR-007 shows the whole artwork inside the middle 70% of the view, touching that limit in one direction, with the camera inside the room.
- **SC-004** The browser scenario of FR-024 passes in CI on every push; the browser tests of 004 pass with no change to what they check (their sample data gains the new snapshot fields).
- **SC-005** `pnpm lint` (with the boundary rules), `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` pass.

## Constraints and decisions

- Rooms are versioned templates in code, never edited by Creators; a published exhibition never changes because a room changed (ADR-001, HLD §5, §8.5, CLAUDE.md §3 rule 9).
- `gallery-layout` is pure code: no I/O, no framework, no 3D library (rule 6). `gallery-engine` draws and holds no business rule (rule 7, HLD §4.4).
- The Visitor page reads only static files (rule 5, AC-11, ADR-009).
- Point-and-click navigation with Next, Previous and a return to the overview; no character controller, no physics (HLD §5).
- The room uses the `gallery` image variant, long edge at most 2048 px (HLD §9.2).
- Desktop browsers only (vision §2.2); the automated browser tests run in Chromium (HLD §11).
- Time and progress changes do not re-render the page; the 3D scene is not rebuilt when the view changes (HLD §12.1).
- UI text is English, from the app's translation file (OQ-22).

## Assumptions

- **`minimal@1` is a rectangular room 12 m wide, 8 m deep and 4 m high, open at the front, with five places:** one on the left wall, three on the back wall, one on the right wall, visited in that order (left to right as seen from the overview). Each place allows 2.4 m by 1.8 m, centred 1.6 m above the floor.
- **The sample has three artworks and five places,** so two places stay empty. The two new artworks are simple drawings made for the sample, like the first (004), and have no story.
- **The 3D view is a part of the exhibition page,** above the list of artworks, not the whole window: 007 designs the Visitor's whole flow (intro, starting a story from the room, grid view).
- **Next after the last artwork goes to the first** (the room is walked in a circle), and from the overview Next goes to the first artwork.
- **A camera move takes 1 200 ms,** whatever the distance.
- **The viewed artwork fills at most 70% of the view** in each direction, so the wall around it shows.
- **One failed gallery image, or no WebGL, replaces the whole 3D view by a message;** the list below keeps working. 007 adds the grid view for these cases.
- **Artworks hang without a frame;** frames come with gallery customization (MVP-1).
- **The snapshot format stays version 1 and gains fields.** No snapshot has been published (016 writes the first); until then the format grows with the features that show its parts (004 plan, "Snapshot format").
- **The list of artworks shows the gallery images** from now on, so the page loads no story-size image before a story starts.

## Out of scope

- Starting a story from the room, the 3D↔2D transition, dimming the room, stopping the room's drawing while a story plays (007).
- Reduced Motion for camera moves, the grid view, the intro and the "desktop only" notice (007).
- A second room and gallery customization: wall colour, floor, light, frames (MVP-1, 018).
- Creators choosing places for their artworks (013): the sample sets the places.
- Performance targets (HLD §12.1): measured at the demo launch (017).
- Real image variants made from uploads (011); the sample's images are drawings.
- Phones and tablets, touch (vision §2.2).

## Mapping to the issue's criteria

| Issue #19 criterion | Requirements |
|---|---|
| At least five fixed places; each artwork of the sample hangs in its own place | FR-001, FR-012, FR-013 |
| Each artwork keeps its proportions, never exceeds the size its place allows, and is centred in it | FR-005, FR-006, FR-013 |
| Two artworks can never be shown in the same place | FR-004, FR-011 |
| The rules for size, orientation and where the camera looks have automated tests, written before the code | FR-010 |
| The room has a version; a later change makes a new version | FR-001–FR-003, FR-011 |
| Click an artwork: the camera moves smoothly to face it | FR-016, FR-018, FR-007 |
| Next and previous (buttons and arrow keys); a control returns to the whole room | FR-009, FR-017, FR-018 |
| No character to steer and no physics | FR-018 |
| The room loads the smaller gallery images, not the full-size images used in stories | FR-011, FR-014 |
| An automated browser test opens the sample exhibition and moves between artworks with the mouse and the keyboard | FR-024 |

## Clarifications

- 2026-12-01 — The owner approved the three new packages `three` 0.187.0, `@react-three/fiber` 9.8.2 and `@types/three` 0.187.0 (`notes.md`, "Owner's answers").
