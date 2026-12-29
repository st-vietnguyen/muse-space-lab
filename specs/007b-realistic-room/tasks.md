# Tasks 007b — `realistic-room`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order; after each one `pnpm lint`, `pnpm typecheck`, `pnpm test` and, when the task changes `apps/web/` or `tests/e2e/`, `pnpm test:e2e` pass.

The first commit on branch `007b-realistic-room` holds `spec.md`, `plan.md`, this file, `notes.md` and the owner-approved change to `docs/HLD.md` §5 and §11.

"Request check" in a task's tests means: the test collects the page's requests (`collectRequests`, `originOf`, `expectOnlyOwnGets` in `tests/e2e/support.ts`) and fails on one that is not a GET to the page's own site (AC-11).

"Full look fixed" means the test opens the dark sample with `?measure&look=full` (T004), so the test browser's slow software drawing never switches the look.

No older code that this feature changes is listed under "Process backlog" in `docs/ROADMAP.md`, so no task brings older code in line first.

## US1, US4 — The room's data

- [x] **T001** `logic` The room `dark@1` as data in `gallery-layout`: the type `RealisticLook`, the optional `realism` of `GalleryTemplate`, `DARK_1` (plan, "first draft") in the list of rooms.
  Tests:
  - `tests/gallery-layout/template.test.ts`: `findTemplate("dark", 1)` gives `DARK_1`, frozen as `minimal@1` is (the two tests of "cannot be changed by a caller" run for both rooms); `findTemplate("minimal", 1)` still equals the values written in the test, with no `realism`; the slot checks of "the slots of minimal@1" run for `dark@1` too (a `describe.each` over both rooms, the written values unchanged); `dark@1` has at least as many slots as `minimal@1`; exactly one spotlight per slot, in slot order, each above its slot's centre (higher than the slot, inside the room) and aimed at it (its target is the slot's centre); every number of `realism` is finite and every share (`roomBrightness`, `edgeDarkening.strength`, `reflection.strength`, `frame.shadow.strength`) is within 0–1; every colour is `#rrggbb`. The case `["dark", 1]` of "a room that does not exist" becomes `["dark", 2]`, and `["dark", 0]` is added: the spec now defines `dark@1` (reviewed again, CLAUDE.md §2 Implement step 1).
  - `tests/gallery-layout/camera.test.ts`: in `dark@1`, the overview and the pose facing an artwork of the largest size in each place, for a 16:9 view, keep the camera inside the room, at least the wall margin from every wall (the checks 006 has for `minimal@1`, run for both rooms).
  - `tests/gallery-layout/layout.test.ts`: `hangArtworks` hangs three artworks (wide, tall, square) into places of `dark@1`, each within its place's limits; a place id `dark@1` does not have (`left-3`) is refused with the fault of 006.
  - `tests/web/snapshot.test.ts`: a snapshot naming `dark` 1 with artworks in its places is accepted, and `sceneOf` gives its hung artworks; the two cases `["dark", 1]` as an unknown room become `["dark", 2]` (same reason as above).
  Test helpers that exist: `minimal`, `slotOf`, `hung`, `hungOne` (`tests/gallery-layout/rooms.ts`; a `dark()` beside `minimal()` there); `projectPoint` (`tests/gallery-layout/projection.ts`); `deepFreeze` (`tests/deep-freeze.ts`); `base`, `reason`, `sampleSnapshot`, `sceneOf` (in `tests/web/snapshot.test.ts`).
  Files: `packages/gallery-layout/src/template.ts`, `packages/gallery-layout/src/templates/dark-1.ts` (new), `packages/gallery-layout/src/index.ts`, `tests/gallery-layout/template.test.ts`, `tests/gallery-layout/camera.test.ts`, `tests/gallery-layout/layout.test.ts`, `tests/gallery-layout/rooms.ts`, `tests/web/snapshot.test.ts`
  FR-001, FR-003, FR-004, FR-008 · AC-17

## US1, US5 — The room's files

- [x] **T002** `logic` The script that makes the room's files, and the files.
  Tests (`tests/scripts/room-files/`):
  - `noise.test.ts`: the same seed gives the same values; two seeds give different ones; every value is within 0–1; the result has the asked width × height.
  - `surfaces.test.ts`: each surface gives detail, normal and roughness pixels of the asked size; the detail is grey (the three channels equal) with a mean within a written band, so a base and a sharp size of one surface differ in mean brightness by less than 2%; normals have length 1 within rounding.
  - `lightmap.test.ts`, for `dark@1`: one channel per texel, within 0–1; on each wall, the texel at a slot's centre is brighter than the texel midway between that slot and its neighbour on the same wall, by at least a written factor; near the line where a wall meets the floor or the ceiling, darker than at the same spot 1 m away; with `roomBrightness` 0 and no spotlight, every texel is 0; doubling a spotlight's `brightness` never makes a texel darker.
  - `sources.test.ts` (FR-023): every file in `packages/gallery-engine/src/rooms/dark-1/` other than `.ts` files and `SOURCES.md` is named in `SOURCES.md` with its source and licence, and every file `SOURCES.md` names exists.
  Test helpers that exist: none for images or noise (looked in `tests/images.ts`, `tests/scripts/`); `DARK_1` from T001.
  Files: `scripts/room-files/noise.ts`, `scripts/room-files/surfaces.ts`, `scripts/room-files/lightmap.ts`, `scripts/room-files/make-dark-1.ts`, `scripts/room-files/smooth-step.ts`, `scripts/room-files/enums/` (`index.ts`, `room-plane.ts`, `room-surface.ts`) (all new), `package.json` (script `room:dark-1`), `packages/gallery-engine/src/rooms/dark-1/*.webp` and `SOURCES.md` (new, made by the script), the four test files (new)
  FR-002 (deterministic files), FR-005, FR-008, FR-023 · AC-17

## US1, US6 — The room drawn

- [x] **T003** `logic` The realistic room in the engine, base look, and the dark sample with two artworks (the corner of FR-020). First step: a trial in the worktree that `pnpm build` copies the files of `rooms/dark-1/files.ts` with hashed addresses, and that the glow's stencil keeps an artwork's pixels (plan, "Glow"); a failed trial is reported to the lead before code is written.
  Tests:
  - `tests/gallery-engine/rooms.test.ts`: `ROOM_FILES` has an entry for `dark@1` and none for `minimal@1`; each entry names a base and a sharp file for each surface and a lightmap for each wall, the floor and the ceiling.
  - `tests/e2e/gallery-dark.spec.ts` (full look fixed), on `/e/sample-dark`: the room is shown with both artworks; at points on each artwork, in the overview and facing it, the colour is the drawing's own (exact, as in 006); the wall midway between two places is dark (luminance under a written bound); the wall just above a frame is brighter than the wall midway between places; a ring just outside each artwork has the frame's colour, not the artwork's nor the wall's, and is darker than the lit wall just above the frame; the wall just below a frame, inside its shadow near the frame's lower corner, is darker than the wall at the same height just past the shadow's side (a frame's width away the spotlight's pool can be brighter than the shadowed wall under the frame, so the two points are taken beside each other); on a vertical line through an empty place, across where a frame's top and bottom border would be, no pixel is much darker than the line's ends (no empty frame); at points midway between places, the wall just above the floor and just below the ceiling is darker than the wall 1 m further in; in the overview, the floor where a back-wall artwork is seen mirrored is brighter than the floor where the dark wall midway between places is seen mirrored (the floor reflection; the grain and sheen of the surfaces are checked on their files in T002, not on screen); a click on a frame, the floor, a wall, an empty place or a spotlight's fitting changes nothing; a click on an artwork, Next, Previous (buttons and arrow keys) and the overview control lead to the same views and texts as in the first room; a base file of the room answered with 404 shows "The 3D gallery cannot be shown" above the grid, and so does a lightmap smaller than the build's inline limit (it keeps its own address); in the overview, a point just inside a side-wall artwork's edge nearest the camera shows the artwork's colour, not the frame's (the frame never covers the artwork); beside each side-wall fitting's lens the wall is at least 4 times brighter just outside the lens than 0.4 m away (the glow); the request check. Added after the code (code review of T003): the lightmap, edge and glow tests, and in `rooms.test.ts`, `roomFilesOf` gives a room's entry by id and version from the table it is given and fails for a realistic room with none.
  - The browser tests of `minimal@1` (`gallery.spec.ts`, `gallery-no-webgl.spec.ts`, `visit*.spec.ts`) pass unchanged (FR-003).
  Test helpers that exist: `openRoom`, `viewOf`, `overviewOf`, `screenPointOf`, `screenRectOf`, `pointOnArtwork`, `coloursAt`, `edgesOnScreen`, `clickInOverview`, `controlOf`, `statusOf`, `viewingText`, `moveBy`, `expectNothingChanges`, `expectGalleryFailedAboveGrid`, `nearestColour` (`tests/e2e/gallery-support.ts`; those that read the first sample gain the sample as a parameter); `collectRequests`, `originOf`, `expectOnlyOwnGets` (`tests/e2e/support.ts`). New in `gallery-support.ts`: `luminanceOf`, and `expectDarkRoomDrawn(page, sample)` (the sample is a parameter: the support file cannot import a snapshot that a later task creates) with the dark-wall, spotlight-pool, frame-ring, frame-shadow and empty-place checks, so that T006 repeats them for the lighter look.
  Files: `packages/gallery-engine/src/GalleryCanvas.tsx`, `packages/gallery-engine/src/realistic-room.tsx` (new; the surfaces, frames, shadows, fittings, glow, reflector and drawing order), `packages/gallery-engine/src/rooms/index.ts`, `packages/gallery-engine/src/rooms/dark-1/files.ts` (new), `packages/gallery-engine/src/turned-to-face.ts` (new), `apps/web/vite.config.ts` (the room's files keep their own hashed addresses instead of being inlined), `packages/gallery-layout/src/templates/dark-1.ts` and the lightmaps in `packages/gallery-engine/src/rooms/dark-1/` (when the spotlights must change so that the wall just above every frame, a tall artwork's too, lies in its pool), `apps/web/public/snapshots/exhibitions/sample-dark.json` (new), `tests/gallery-engine/rooms.test.ts` (new), `tests/e2e/gallery-dark.spec.ts` (new), `tests/e2e/gallery-support.ts`
  FR-005, FR-006, FR-007, FR-009, FR-010, FR-011, FR-013 (base files), FR-024 (first part) · AC-17, AC-11

## US2 — Measuring

- [x] **T004** `logic` The measurement switch and its panel.
  Tests:
  - `tests/web/measurement.test.ts`: `measurementOf(search)` gives off for `""`, `"?look=full"`, `"?Measure"`; on with no fixed look for `"?measure"`, `"?measure=1"`; on with the look for `"?measure&look=full"` and `"?measure&look=lighter"`; on with no fixed look for an unknown `look`.
  - `tests/gallery-engine/frame-rate-watch.test.ts`, with written times: `framesPerSecond` over a steady 60 per second is 60 (within 1) and over a steady 8 per second is 8; the time up to a first frame of a run is not counted (two runs at 60 per second with a 2 s rest between them give 60); `isSlow`: 60 per second for 5 s stays false; 40 per second turns true at 3 s of counted time, not before; 8 per second for 3 s turns true; 40 per second in runs of 1.2 s with rests between them turns true only during the third run; a mean of 56 per second over 3 s stays false; once true it stays true at 60 per second; a frame at the same time as the one before counts once.
  - `tests/e2e/measurement.spec.ts`: without the switch, no panel and no `requestAnimationFrame` call while the room rests (the 006 check); with it, the panel under the 3D view shows a time to the first view above 0, a download above 0 bytes, the look ("full"), and frame rates after a move; with `look=full` and with `look=lighter`, the look shown is the fixed one, the 3D view's `data-look` is the same, and after a move the room's frame rate is shown; the panel stays while a story plays and shows the page's frame rate; the request check.
  Test helpers that exist: `countFrames`, `frameCalls`, `expectNoFramesFor`, `openPage`, `startStory` (`tests/e2e/support.ts`); `openRoom`, `moveBy`, `galleryOf` (`tests/e2e/gallery-support.ts`).
  Files: `packages/gallery-engine/src/frame-rate-watch.ts` (new), `packages/gallery-engine/src/enums/room-look.ts` (new; moved from T003, which did not need it), `packages/gallery-engine/src/enums/index.ts`, `apps/web/src/visitor-experience/measurement.ts` (new), `apps/web/src/visitor-experience/MeasurementPanel.tsx` (new), `apps/web/src/visitor-experience/useMeasurement.ts` (new), `apps/web/src/visitor-experience/GalleryView.tsx`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/locales/en.json`, `packages/gallery-engine/src/GalleryCanvas.tsx` (`fixedLook`, `onLookChange`, `onFrameRate`; its camera rig feeds the watch), `tests/web/measurement.test.ts` (new), `tests/gallery-engine/frame-rate-watch.test.ts` (new), `tests/e2e/measurement.spec.ts` (new)
  FR-017 (the measurement), FR-021 · AC-17

- [x] **T005** `config/docs` The corner measured on the reference laptop (FR-020): the lead hands over with the steps of `plan.md` ("Measuring on the reference laptop"); with the owner's numbers, `notes.md` records them and `plan.md` ("File sizes", "Glow", "Floor reflection", the `dark@1` draft) is set to what they allow. A change of scope that follows from them is handed over again.
  Files: `specs/007b-realistic-room/notes.md`, `specs/007b-realistic-room/plan.md`
  FR-020 · AC-17

## US3 — Weaker computers

- [x] **T006** `logic` The switch to the lighter look (the watch is T004's).
  Tests:
  - In `tests/e2e/dark-room-look.spec.ts`, with `look=lighter` fixed: `expectDarkRoomDrawn` passes (shape, frames, spotlight pools and darkening kept, FR-016), and the artworks' colours are their own; in the overview the floor where it mirrors a back-wall artwork is no longer `REFLECTION_RATIO` times as bright as where it mirrors the dark wall, and beside each side-wall lens the point just outside it is no longer `GLOW_RATIO` times as bright as the point 0.4 m away (the reflection and the glow dropped; the inverse of the full look's checks in `gallery-dark.spec.ts`).
  - `tests/e2e/dark-room-look.spec.ts`: with `slowFrames` (about 30 frames per second), three moves between artworks switch the 3D view's `data-look` from `full` to `lighter`, with no "Loading gallery…", no grid, the move under way kept (the third move is busy as long as the first, within a written margin), the status text and the camera's picture of the viewed artwork as before the switch (the artwork's edges on screen within the 006 tolerance); after the switch fewer draw calls per frame than before, and after a fourth move the look is still `lighter` (FR-018); with the look fixed to `full` the same moves leave it `full`; at rest for 5 s with `slowFrames`, it stays `full`; in `minimal@1` with `slowFrames`, nothing changes (no `data-look`).
  Test helpers that exist: `countDrawCalls`, `drawCalls` (`tests/e2e/support.ts`); `moveBy`, `busyFor`, `edgesOnScreen`, `expectEdgesNear`, `EDGE_TOLERANCE_PX`, `statusOf`, `expectDarkRoomDrawn`, `coloursAt` (`tests/e2e/gallery-support.ts`); `slowFrames` is new in `support.ts`; `expectOwnColours`, `floorReflectionsOf` and `lensSurroundsOf` move into `gallery-support.ts` from `gallery-dark.spec.ts`.
  Files: `packages/gallery-engine/src/realistic-room.tsx`, `packages/gallery-engine/src/GalleryCanvas.tsx`, `tests/e2e/dark-room-look.spec.ts` (new), `tests/e2e/support.ts` (`slowFrames`, `startSlowFrames`), `tests/e2e/measurement.spec.ts` (its own frame delay replaced by `slowFrames`), `tests/e2e/gallery-support.ts` and `tests/e2e/gallery-dark.spec.ts` (`expectOwnColours`, `floorReflectionsOf`, `lensSurroundsOf` moved from the spec into the helper, for the lighter look's checks)
  FR-015, FR-016, FR-017, FR-018, FR-019 · AC-17

## US2 — Loading

- [ ] **T007** `logic` Sharper surfaces after the first view, and the download budget.
  Tests (`tests/e2e/dark-room-loading.spec.ts`):
  - The bytes of every response before the room reports `Ready` add up to at most 3 MB (`bytesBefore`), page code included (FR-014).
  - No sharp file is requested before `Ready`; in the full look (fixed) each is requested after it; in the lighter look (fixed) none is.
  - With the sharp files held back, the room is shown and a click and Next work; when they are let through, the camera's picture keeps the artwork's edges within the 006 tolerance and the wall's mean luminance over a written patch changes by less than a written bound (no flash).
  - A sharp file answered with 404 leaves the room shown, with no failure text and no grid.
  - The environment map (sheen, FR-005) is built after the first view, in both looks (the lighter look drops only what FR-016 lists); its intensity is settled against FR-005's darkening, which an even light washes out; with it, `expectDarkRoomDrawn` still passes (the darkening where walls meet floor and ceiling stays), and its arrival keeps the edges and the wall's mean luminance as the sharp files do.
  Test helpers that exist: `holdBack`, `collectRequests` (`tests/e2e/support.ts`); `openRoom`, `edgesOnScreen`, `expectEdgesNear`, `coloursAt`, `statusOf` (`tests/e2e/gallery-support.ts`); `bytesBefore` is new in `support.ts`.
  Files: `packages/gallery-engine/src/GalleryCanvas.tsx`, `packages/gallery-engine/src/realistic-room.tsx`, `tests/e2e/dark-room-loading.spec.ts` (new), `tests/e2e/support.ts`
  FR-011, FR-012, FR-013, FR-014 · AC-17

## US1, US4, US6 — The whole room

- [ ] **T008** `logic` The room's detail as the measurement allows, the whole dark sample, and the room frozen.
  Tests:
  - `tests/gallery-layout/template.test.ts`: `findTemplate("dark", 1)` equals every value written out in the test; the overview and the pose facing an artwork of the largest size in each place, for a 16:9 view, equal written values (as 006 FR-003 does for `minimal@1`).
  - `tests/gallery-engine/dark-1-files.test.ts`: the SHA-256 of each file of `rooms/dark-1/` equals the value written in the test.
  - `tests/e2e/gallery-dark.spec.ts`: the dark sample has at least three artworks of different shapes, each with its own colours on screen; from an artwork with a story, Start Story opens it, it plays, and closing it returns to the room as in `minimal@1`; with Reduced Motion on, Next is a cut (as in `visit-reduced-motion.spec.ts`); the request check.
  Test helpers that exist: those of T001 and T003; `startInRoom`, `expectStoryPlays`, `expectCutTo` (`tests/e2e/gallery-support.ts`); `reducedMotionOf`, `switchPressed`, `closeWithButton` (`tests/e2e/support.ts`).
  Files: `packages/gallery-layout/src/templates/dark-1.ts`, `scripts/room-files/*` and `packages/gallery-engine/src/rooms/dark-1/*` (if the detail changes), `apps/web/public/snapshots/exhibitions/sample-dark.json`, two new SVG drawings in `apps/web/public/snapshots/media/`, `tests/gallery-layout/template.test.ts`, `tests/gallery-engine/dark-1-files.test.ts` (new), `tests/e2e/gallery-dark.spec.ts`
  FR-001, FR-002, FR-009, FR-024 · AC-17

- [ ] **T009** `config/docs` The finished room measured on the reference laptop (FR-022): hand-over as in T005; `notes.md` records the time to the first view, the download before it, and the frame rates while browsing and while a story plays, against HLD §12.1.
  Files: `specs/007b-realistic-room/notes.md`
  FR-022 · AC-17
