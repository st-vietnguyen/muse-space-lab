# Tasks 006 — `gallery-3d`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

The first commit on branch `006-gallery-3d` holds `spec.md`, `plan.md`, this file and `notes.md`.

## Before the feature: older code brought in line

- [x] **T001** `logic` `ExhibitionPage.tsx` follows `.claude/rules/react.md`: `ExhibitionView` and `ExhibitionPage` become arrow functions assigned to a `const`, `ExhibitionView` gets a props type `ExhibitionViewProps` right above it, and the order inside the components is state and hooks, handlers, effects, the return. No behaviour changes.
  Tests: none is added, so the tests step of this task writes nothing: it only confirms, by running them before the change, that the tests named here pass and are the ones that pin the behaviour. The task is `logic` because it changes source code, and its code is reviewed. The behaviour is pinned by the merged browser tests, which must pass unchanged: every test of `tests/e2e/exhibition-page.spec.ts` (the page's states, the list, "Start Story", markup in titles, the request check) and the tests of `tests/e2e/story-player.spec.ts` that open and close the player from the page.
  Files: `apps/web/src/visitor-experience/ExhibitionPage.tsx`
  No FR (roadmap "Process backlog"; `.claude/rules/code-conventions.md`, "older code is brought in line by a task of its own")

## US1 — See the artworks on the walls: the rules

- [x] **T002** `logic` The room `minimal@1` and its lookup: the new package `gallery-layout` with the room's types, the data and `findTemplate`.
  Tests (`tests/gallery-layout/template.test.ts`):
  - `findTemplate("minimal", 1)` equals, value for value, the room written out in the test: id, version, room 12 × 8 × 4, the three surface colours, the light, the camera settings (field of view 50, fill 0.7, wall margin 0.5), and the five slots in order with their ids, centres, facing directions and largest sizes (FR-003: a change to the data fails here).
  - The data cannot be changed by a caller: the object, its `room`, its `slots` list and one slot are frozen, and two calls return the same values.
  - `findTemplate` gives `undefined` for `("minimal", 2)`, `("minimal", 0)`, `("minimal", 1.5)`, `("Minimal", 1)`, `("", 1)`, `("dark", 1)` and for the names of object properties: `("__proto__", 1)`, `("constructor", 1)`.
  - Every slot of `minimal@1`: the id is unique; the facing direction has length 1 and points into the room (from the centre a step along it stays inside the room's box); the centre lies on a wall (the back wall `z = −4`, the left wall `x = −6` or the right wall `x = 6`); the slot's rectangle of its largest size lies inside that wall, between floor and ceiling and between the wall's ends.
  - No two slots on the same wall overlap: their rectangles of the largest size are apart by more than 0.
  - There are at least five slots.
  Files: `packages/gallery-layout/package.json`, `packages/gallery-layout/src/index.ts`, `packages/gallery-layout/src/template.ts`, `packages/gallery-layout/src/templates/minimal-1.ts`, `pnpm-lock.yaml`, `tests/gallery-layout/template.test.ts`
  FR-001, FR-002, FR-003, FR-010 · AC-13

- [x] **T003** `logic` Hanging artworks: `hangArtworks` and `LayoutFault`.
  Tests (`tests/gallery-layout/layout.test.ts`, on `minimal@1` and on a small room written in the test with slots of other sizes):
  - Image shapes 1600 × 1000, 1000 × 1400, 1200 × 1200, 3000 × 300 and 300 × 3000 in a slot of 2.4 × 1.8: the hung width and height (2.4 × 1.5; 1.2857… × 1.8; 1.8 × 1.8; 2.4 × 0.24; 0.18 × 1.8) keep width ÷ height to 1e-9, one side equals the slot's limit and the other is at most its limit (SC-001).
  - A small image (16 × 10) is enlarged to the same hung size as 1600 × 1000.
  - In a slot that is taller than wide (1.0 × 2.0) the other direction decides for the same images.
  - Each hung artwork has its slot's centre and facing direction, value for value, and its own artwork id and slot id; the result is in the list's order.
  - Three artworks in three different slots are all hung; an empty list gives an empty result.
  - Refused, with the fault and the artwork id of the first faulty entry, and nothing hung: a slot the room does not have (`UnknownSlot`; also `""`, `"__proto__"` and a slot id in other letter case); the same slot twice, next to each other and apart (`SlotTaken`, naming the second); the same artwork id twice in two slots (`ArtworkTwice`); an image width or height of 0, below 0, `NaN` or `Infinity` (`ImageSize`).
  - Ways around "one artwork per slot" (SC-002): for every pair of entries naming one slot, in lists of 2 to 5 entries built in the test, the result is a refusal; no accepted result has two artworks with the same slot id.
  - A list with two faults reports the one that comes first in the list.
  - The inputs are not changed, and frozen inputs are accepted.
  - Artwork ids that are names of object properties (`constructor`, `__proto__`, `toString`): each used once they are hung; `constructor` used twice is refused with `ArtworkTwice`.
  - Helpers have one home (tests review): `minimal()`, which `template.test.ts` had, moves to `tests/gallery-layout/rooms.ts` and is imported by both test files (in `template.test.ts` only that changes); the deep freeze of test inputs is `tests/deep-freeze.ts`.
  Files: `packages/gallery-layout/src/layout.ts`, `packages/gallery-layout/src/enums/layout-fault.ts`, `packages/gallery-layout/src/enums/index.ts`, `packages/gallery-layout/src/index.ts`, `tests/gallery-layout/layout.test.ts`, `tests/gallery-layout/rooms.ts`, `tests/gallery-layout/template.test.ts`, `tests/deep-freeze.ts`
  FR-004, FR-005, FR-006, FR-010 · SC-001, SC-002 · AC-03 (the rule), AC-13

- [x] **T004** `logic` Camera poses and the visiting order: `artworkPose`, `overviewPose`, `visitOrder`, `neighbour`.
  Tests (`tests/gallery-layout/camera.test.ts`, `tests/gallery-layout/navigation.test.ts`; a helper in `tests/gallery-layout/projection.ts` gives the position of a point in the view for a pose, a field of view and an aspect, from −1 to 1 in each direction):
  - `artworkPose` for an artwork of 2.4 × 1.5 in `back-2` at aspect 16:9: the target is the artwork's centre; the position is on the line from the centre along the facing direction, at distance 1.5 / 2 / (0.7 × tan 25°) (the height decides); the same artwork at aspect 9:16: the width decides, distance 2.4 / 2 / (0.7 × tan 25° × 0.5625).
  - For each of the three sample artworks' hung sizes, in a back slot and in a side slot, at aspects 16:9, 4:3, 21:9 and 9:16: the artwork's four corners, projected with the helper, lie within ±0.7 in both directions, and in one direction they are at ±0.7 to 1e-9 (SC-003); the camera is inside the room, at least 0.5 from every wall and not beyond the front.
  - A view so narrow that the distance would leave the room (aspect 0.2): for a back slot the camera is at the open front (`z = 4`), for a side slot 0.5 from the opposite wall; the target is still the centre. The limit follows the room's own shape: in a room 6 deep, written in the test, the camera facing a back slot stops at `z = 3`.
  - Added after the code (code review): the camera also keeps the wall margin from the wall the artwork hangs on. A hung artwork of 2.4 × 0.0024 in `back-2` at aspect 8, for which the formula gives a distance of 0.46, is faced from `z = −3.5`; the same in a side slot from 0.5 off that wall.
  - `overviewPose` at 16:9: position (0, 2, 4 + 6 / (tan 25° × 16 / 9)), target (0, 2, −4); at 9:16 the width decides again with the larger distance; at aspect 4 the height decides: (0, 2, 4 + 2 / tan 25°). At each tested aspect the four corners of the front opening project within ±1 and touch ±1 in one direction, and every slot's centre projects inside the view.
  - The views of `minimal@1` are frozen (FR-003): at 16:9 the overview pose and, for an artwork of 2.4 × 1.8 in each of the five slots, the pose facing it equal positions and targets written out as numbers in the test (to 1e-9).
  - The camera settings come from the room: on a room written in the test with fill 0.5 and wall margin 1, the distance to the same artwork is 0.7 / 0.5 times the one of `minimal@1`, and the limit in a narrow view is 1 from the opposite wall.
  - Both functions give the same result for the same inputs and change no input.
  - `visitOrder`: artworks hung in `right-1`, `back-2`, `left-1` (given in that order) are visited `left-1`, `back-2`, `right-1`; one artwork gives a list of one; none gives an empty list.
  - `neighbour` on an order of three: from the first, step 1 gives the second and step −1 the third; from the third, step 1 gives the first; from `null`, step 1 gives the first and step −1 the third. On an order of one: both steps give that artwork, from `null` and from itself. On an empty order: `null`. A current id that is not in the order is treated as the overview.
  Files: `packages/gallery-layout/src/camera.ts`, `packages/gallery-layout/src/navigation.ts`, `packages/gallery-layout/src/index.ts`, `tests/gallery-layout/camera.test.ts`, `tests/gallery-layout/navigation.test.ts`, `tests/gallery-layout/projection.ts`, `tests/gallery-layout/rooms.ts` and `tests/gallery-layout/layout.test.ts` (tests review: the helper that finds a room's slot by its id, `slotOf`, moves from `layout.test.ts` to `rooms.ts` and is imported by both test files; nothing else changes in `layout.test.ts`)
  FR-007, FR-008, FR-009, FR-010 · SC-003 · AC-13

## US1 — See the artworks on the walls: the exhibition's room

- [x] **T005** `logic` The room in the snapshot: the type in `contracts`, the checks in `readSnapshot`, the sample with three artworks and their drawings; the list shows the gallery images.
  Tests (`tests/web/snapshot.test.ts`, `tests/e2e/exhibition-page.spec.ts`):
  - Test data of 004 gains the new fields and nothing else changes in those tests: in `snapshot.test.ts` the helpers `base()` (a `template`) and `artwork()` (a `slotId`, different for each id the tests use, and a `galleryImage`); in `tests/e2e/support.ts` the type of `sample`; in `exhibition-page.spec.ts` the artwork written by hand ("Silent Piece": its own slot and a gallery image). Every expectation of these tests stays as merged.
  - `readSnapshot` accepts the sample and returns its `template`, and each artwork's `slotId` and `galleryImage`.
  - Refused as a missing or wrong field, one row each: `template` missing, not an object; `template.id` missing, a number; `template.version` missing, `"1"`, 1.5, 0; an artwork's `slotId` missing, a number; `galleryImage` missing; its `url` missing; its `width` or `height` missing, 0, 1.5, a string; a long edge of 2049 (2048 is accepted, in width and in height); an unknown field in `template` and in `galleryImage`.
  - Refused with the reason `UnknownTemplate`: `("minimal", 2)`, `("dark", 1)`, `("__proto__", 1)`.
  - Refused with the reason `BadLayout`: a second artwork in the first one's slot; three artworks of which the first and the third share a slot; a slot the room does not have; `"__proto__"` as a slot. An exhibition with five artworks in the five slots is accepted; one with no artwork is accepted.
  - Refused with the reason `BadAddress`: a gallery image address with `javascript:`, with `data:`, and one on another scheme hidden by upper case or leading spaces, in the first and in a later artwork; an `https:` and a same-site gallery address are accepted.
  - The sample: `minimal` version 1; three artworks with three different slots of `minimal@1` ("The Chair by the Window" in `back-2`, "Harbour at Dawn" in `left-1`, "Three Pears" in `right-1`); one image wider than tall and one taller than wide; every `galleryImage.url` starts with `/snapshots/media/`, differs from the artwork's `image.url`, and has a long edge of at most 2048; only the first artwork has a story.
  - Browser (`exhibition-page.spec.ts`, new tests): the list shows the three artworks' titles, each with a loaded image whose address is the artwork's gallery image; from opening the link until "Start Story" is used, no request goes to any artwork's `image.url`, and after it the first artwork's `image.url` is requested (FR-014); a snapshot (served by the test) with two artworks in one slot shows "This exhibition cannot be shown" and no list.
  Files: `packages/contracts/src/snapshot.ts`, `apps/web/package.json`, `pnpm-lock.yaml`, `apps/web/src/visitor-experience/snapshot.ts`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/enums/snapshot-reason.ts`, `apps/web/public/snapshots/exhibitions/sample-exhibition.json`, `apps/web/public/snapshots/media/` (five new drawings: `the-chair-by-the-window-gallery.svg`, `harbour-at-dawn.svg`, `harbour-at-dawn-gallery.svg`, `three-pears.svg`, `three-pears-gallery.svg`), `tests/web/snapshot.test.ts`, `tests/e2e/exhibition-page.spec.ts`, `tests/e2e/support.ts`
  FR-011, FR-012, FR-014 · AC-03 (Visitor side), AC-11, AC-13

## US2 — Move between artworks: the move

- [x] **T006** `logic` The pose during a camera move: the new package `gallery-engine` with `poseDuring` and `MOVE_MS`.
  Tests (`tests/gallery-engine/camera-move.test.ts`, importing `packages/gallery-engine/src/camera-move.js`):
  - `MOVE_MS` is 1200.
  - At 0 ms the pose equals the start pose and at 1200 ms the goal pose, value for value (`toEqual`, not "close to"), also for coordinates such as 5.999999999999999 and 6 whose difference is one rounding step.
  - Before 0 (−50 ms) it is the start pose; after the end (1201 ms, 10 000 ms) the goal pose; for `NaN` the goal pose.
  - At 600 ms every coordinate of position and target is exactly halfway (the curve is symmetric).
  - At 300 ms every coordinate is between the start and the halfway value and nearer to the start (slow start); at 900 ms the mirror image (slow end).
  - Over 24 equal steps every coordinate moves in one direction only, and no step is larger than 15% of the whole distance (no jump).
  - A move whose start and goal are equal gives that pose at every time.
  - A new move started from the pose at 500 ms of another: its pose at 0 ms equals that pose (no jump when the goal changes).
  - The inputs are not changed; the result is a new object each time.
  Files: `packages/gallery-engine/package.json`, `packages/gallery-engine/src/index.ts`, `packages/gallery-engine/src/camera-move.ts`, `pnpm-lock.yaml`, `tests/gallery-engine/camera-move.test.ts`
  FR-018 (the calculation) · AC-13

## US1, US2 — The room on the page

- [x] **T007** `logic` The 3D view, part 1: `GalleryCanvas` draws the room and the hung artworks; `GalleryView` on the exhibition page with its loading and failure states; drawing only on change. Adds `three`, `@react-three/fiber` and `@types/three` (approved by the owner on 2026-12-01).
  Tests (`tests/e2e/gallery.spec.ts`, `tests/e2e/gallery-no-webgl.spec.ts`, helpers in `tests/e2e/gallery-support.ts`; on the sample at 1280 × 720 unless said; "the colour at a point" is read from a screenshot; a point's place on screen is the helper of T004, `tests/gallery-layout/projection.ts`, scaled to the canvas's box, not a second calculation):
  - Helpers moved, nothing else changed in `tests/e2e/story-player.spec.ts`: its inline frame counter (the init script around `requestAnimationFrame`, and `rafCalls`) becomes `countFrames(page)` and `frameCalls(page)` in `tests/e2e/support.ts`, used by that file and by `gallery.spec.ts`. Every test of `story-player.spec.ts` stays as merged and passes.
  - The page has a region named "3D gallery" with a canvas, above the list of artworks; its status reads "Viewing the whole room" once the room is shown.
  - In the overview: the colour at the projected centre of the artwork on the back wall (from `hangArtworks`, `overviewPose` and the size of the canvas) is the colour of its middle block, exactly. The two artworks on the side walls are seen at a steep angle and only a few pixels wide there, so at their projected centres the colour is nearer to that artwork's middle colour than to any other colour of the three drawings, the walls, the floor or the ceiling (their exact colours are checked when they are viewed, T008). At the projected centre of each of the two empty slots the colour is nearer to the wall's colour than to any colour of a drawing.
  - Proportions and size on screen, for the artwork on the back wall in the overview: its left and right edges, found by scanning the screen along the projected middle row, and its top and bottom edges, found along the projected middle column (from a quarter of its size outside the projected rectangle; an edge is the first or last pixel whose nearest colour, of all the drawings' and the room's colours, is one of the artwork's two), are each within 2 px of the projected edges of the hung artwork; points 5% inside the projected edges show exactly the artwork's own edge colour (FR-005, FR-006, FR-013: a stretched, enlarged or shifted artwork fails).
  - While the test holds back one gallery image's answer: the region shows "Loading gallery…" and no canvas; when it is let through, the room appears with all three artworks.
  - A gallery image request the test aborts: the region shows "The 3D gallery cannot be shown" and no canvas; the list of artworks and "Start Story" still work (the story opens and plays).
  - Without WebGL (`gallery-no-webgl.spec.ts`, its own browser options): the same message, no canvas, no page error; the list and "Start Story" work.
  - At rest: in 1 s after the room is shown, the count of `requestAnimationFrame` calls does not grow (FR-021).
  - Resizing the window to 900 × 900 at rest: the colours at the newly projected centres of the three artworks are again each artwork's own, and after the resize the frame count stops growing again.
  - The story started from the list and closed again: the count of frames does not grow in the 500 ms after close, and the region still shows the whole room.
  - Every request from opening the link is a GET to the page's own site; none goes to a story-size image.
  - `sceneOf` (code review: the pure function that turns a snapshot into the room the view draws, in `snapshot.ts`), unit tests in `tests/web/snapshot.test.ts`, added after the code: for the sample, the room of `minimal@1` and the three artworks in the snapshot's order, each with its slot's centre and facing, its hung width and height and its gallery image's address; `null` for a room the lookup does not know; `null` for two artworks in one slot.
  Files: `packages/gallery-engine/package.json`, `packages/gallery-engine/src/GalleryCanvas.tsx`, `packages/gallery-engine/src/web-gl.ts`, `packages/gallery-engine/src/enums/gallery-status.ts`, `packages/gallery-engine/src/enums/index.ts`, `packages/gallery-engine/src/index.ts`, `apps/web/package.json`, `pnpm-lock.yaml`, `apps/web/src/visitor-experience/GalleryView.tsx`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `README.md`, `tests/e2e/gallery.spec.ts`, `tests/e2e/gallery-no-webgl.spec.ts`, `tests/e2e/gallery-support.ts`, `tests/e2e/support.ts`, `tests/e2e/story-player.spec.ts` (the frame counter moves out, see above), `tests/gallery-layout/rooms.ts` and `tests/gallery-layout/layout.test.ts` (tests review: the helper that hangs a list of placements and expects it accepted, `hung`, moves from `layout.test.ts` to `rooms.ts` and is used by `gallery-support.ts` too; nothing else changes in `layout.test.ts`), `packages/story-runtime/src/canvas.ts` (GSAP's ticker also sleeps from the moment the module loads, so the page requests no frame at rest) with its test in `tests/story-runtime/canvas-timers.test.ts` (loading the module leaves no timer), `apps/web/src/visitor-experience/snapshot.ts` (the mapping of artworks to placements gets one home, `placementsOf`, used by `readSnapshot` and `sceneOf`; `sceneOf` moves here from `GalleryView`) with its tests in `tests/web/snapshot.test.ts`
  FR-013, FR-014, FR-015, FR-020 (at rest), FR-021 (frames), FR-022, FR-023 · AC-04 (part), AC-11

- [ ] **T008** `logic` The 3D view, part 2: click an artwork, Next, Previous and "Whole room" with the mouse and the keyboard, the smooth move, the status text; the full scenario.
  Tests (`tests/e2e/gallery.spec.ts`):
  - A click at the projected centre of the artwork on the back wall: the status becomes "Viewing The Chair by the Window, artwork 2 of 3" (the title of the sample's artwork in `back-2` and its number in the visiting order); the region is busy (`aria-busy="true"`) and, within 3 s, at rest again; then the colour at the middle of the canvas is that artwork's middle colour, and the colours 10% inside the edges of its rectangle projected with `artworkPose` are its edge colour while points outside it show none of its colours (it is wholly visible, in the middle, at the size FR-007 gives).
  - The move is not a cut: the time from the click to "at rest" is at least 800 ms; a screenshot taken about 400 ms after the click differs from the one before the click and from the one at rest; the frame count grows during the move and stops growing after it.
  - A click on the wall between two slots, on the floor and on an empty slot changes neither the status nor the picture.
  - A click on the artwork already viewed: the status stays and the region does not become busy.
  - "Next artwork" and "Previous artwork" with the mouse: from the overview Next views artwork 1, again 2, again 3, again 1 (the circle); Previous from 1 views 3; from the overview Previous views 3. Each time the status names the artwork and, at rest, the middle of the canvas shows its colour.
  - The Right and Left arrow keys do the same with the keyboard focus on the region, and with the focus on one of the three buttons; with the focus on "Start Story" in the list below they do nothing.
  - "Whole room" from an artwork: the status reads "Viewing the whole room" and at rest the three artworks' colours are at their overview positions again.
  - A new goal during a move (Next, and 300 ms later "Whole room"): the region stays busy without a break, ends at rest in the overview, and no screenshot taken every 100 ms during it equals the picture of artwork 1 at rest (the camera turned around before arriving).
  - With the keyboard alone: Tab reaches the region and each of the three buttons in order, each shows a focus outline (a computed outline width above 0) and has its accessible name; Enter on "Next artwork" and Space on "Whole room" work.
  - While the story player is open (started from the list): the arrow keys and a click where an artwork is change neither the status nor, after close, the picture.
  - Resizing the window to 700 × 900 while viewing an artwork: at rest the artwork is in the middle and wholly visible at the new shape (the same colour checks with the new projection).
  - Resizing the window to 700 × 900 about 400 ms after a click on an artwork, during the move: the region stays busy until the move ends, and at rest the artwork is in the middle and wholly visible at the new shape.
  - A snapshot (served by the test) with one artwork: Next and Previous both view it. One with no artwork: the room shows, the status stays "Viewing the whole room" after Next.
  - A snapshot (served by the test) whose artwork title contains `<img src=x onerror="window.__hit=1">`: after Next the status shows that text literally, the page has no such `img` element and `window.__hit` is not set.
  - The scenario of FR-024 in one test: open the link, see the three artworks in the overview, click one, Next and Previous with the buttons and with the arrow keys including the step from the last to the first, back to the whole room, no frame requested at rest, no story-size image requested, and every request a GET to the page's own site.
  Files: `packages/gallery-engine/src/GalleryCanvas.tsx`, `apps/web/src/visitor-experience/GalleryView.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `tests/e2e/gallery.spec.ts`, `tests/e2e/gallery-support.ts`
  FR-009 (on the page), FR-016, FR-017, FR-018, FR-019, FR-020, FR-021 (the player open), FR-023, FR-024 · SC-004 · AC-04, AC-14
