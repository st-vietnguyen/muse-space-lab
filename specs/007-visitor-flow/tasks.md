# Tasks 007 — `visitor-flow`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order; after each one `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` pass.

The first commit on branch `007-visitor-flow` holds `spec.md`, `plan.md`, this file and `notes.md`.

"Request check" in a task's tests means: the test collects the page's requests (`collectRequests`, `originOf`, `expectOnlyOwnGets` in `tests/e2e/support.ts`) and fails on one that is not a GET to the page's own site (FR-031).

## Before the feature: older code brought in line

- [x] **T001** `logic` The source files this feature changes follow `.claude/rules/`: the effect that loads the snapshot moves from `ExhibitionView` into the new hook `useSnapshot(slug)`; the state `playing` becomes `playingArtworkId`; in `snapshot.ts`, `load-snapshot.ts` and `useStoryPlayer.ts` the functions written as `function` declarations become arrow functions assigned to a `const`, the form the newer modules use (`packages/gallery-layout/src/`), with an implicit return where the body is one expression. No behaviour changes.
  Tests: none is added, so the tests step writes nothing: it confirms, by running them before the change, that the tests named here pass and pin the behaviour. They must pass unchanged: `tests/web/snapshot.test.ts`, `tests/web/load-snapshot.test.ts`, and the browser tests `tests/e2e/exhibition-page.spec.ts`, `story-player.spec.ts`, `story-narration.spec.ts`, `story-reduced-motion.spec.ts`, `gallery.spec.ts`.
  Test helpers that exist: not needed.
  Files: `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/visitor-experience/useSnapshot.ts` (new), `apps/web/src/visitor-experience/snapshot.ts`, `apps/web/src/visitor-experience/load-snapshot.ts`, `apps/web/src/ui/useStoryPlayer.ts`
  No FR (roadmap "Process backlog"; `.claude/rules/code-conventions.md`, "older code is brought in line by a task of its own")

- [x] **T002** `logic` The browser tests reach the page and the story in one way, and their helpers have one home. This task changes tests only; what each test checks stays.
  Tests (changed: `tests/e2e/support.ts`, `gallery-support.ts`, `exhibition-page.spec.ts`, `gallery.spec.ts`, `gallery-no-webgl.spec.ts`, `story-player.spec.ts`, `story-narration.spec.ts`, `story-reduced-motion.spec.ts`):
  - Every test that opens an exhibition that loads does it through `openPage(page, path)` of `support.ts`; a test that needs the page before the exhibition has loaded (a held-back snapshot or image) through a second helper there that only goes to the address. Tests of addresses without an exhibition keep `page.goto`.
  - Every test that starts a story from the list does it through `startStory` or one helper of `support.ts` that starts it on a page already open; no test clicks the Start Story button by itself for that.
  - Roadmap "Process backlog", in these files: steps written out where `support.ts` has a helper use the helper (the request check, `tabTo` with `expectFocusOutline`, "no frame is requested", the dialog and slider in `expectStoryPlays`, the loop over the headings against `expectList`); the out-of-date comment in `story-player.spec.ts` (about an image "the page had already loaded") and the first line of `gallery-support.ts` are corrected.
  - The tests review compares each changed file with the merged one: no check is lost or weakened, no expected value changes. All browser tests pass before and after.
  Test helpers that exist: `openPage`, `startStory`, `expectOnlyOwnGets`, `collectRequests`, `originOf`, `tabTo`, `expectFocusOutline`, `countFrames`, `frameCalls`, `dialogOf`, `sliderOf`, `progressOf` (`tests/e2e/support.ts`); `expectStoryPlays`, `expectList` (`tests/e2e/gallery-support.ts`).
  Files: the eight test files named above. No source file.
  No FR (roadmap "Process backlog"; it prepares T007, T011 and T012, which change how a test reaches the exhibition)

## US5 — Understand a wrong or removed link

- [x] **T003** `logic` "Exhibition unavailable": the unpublished notice is recognised and shown.
  Tests:
  - `tests/web/visit.test.ts`, `isUnpublishedNotice`: `true` for `{ status: "unpublished" }`. `false` for: the notice with one more member; `{ status: "published" }`, `{ status: "Unpublished" }`, `{ status: ["unpublished"] }`, `{ status: null }`; `{}`; an object that only inherits `status` (`Object.create({ status: "unpublished" })`); `null`, a text, a number, the list `["unpublished"]`; the sample snapshot.
  - `tests/web/load-snapshot.test.ts`: a JSON answer holding the notice gives `{ kind: LoadKind.Unavailable }`; the notice with one more member gives `LoadKind.Error`; a missing file still gives `LoadKind.NotFound`.
  - `tests/e2e/exhibition-page.spec.ts`: `/e/sample-unpublished` shows "Exhibition unavailable" and no heading, no 3D gallery region, no artwork, no Start Story; the same for the notice served at another slug; the notice with one more member shows "This exhibition cannot be shown"; an unknown slug still shows "Exhibition not found". Request check in each.
  Test helpers that exist: `serveSnapshot`, `collectRequests`, `originOf`, `expectOnlyOwnGets` (`tests/e2e/support.ts`); the stubbed `fetch` of `tests/web/load-snapshot.test.ts` (in that file).
  Files: `apps/web/src/visitor-experience/visit.ts` (new), `apps/web/src/enums/snapshot-status.ts` (new), `apps/web/src/enums/load-kind.ts`, `apps/web/src/enums/index.ts`, `apps/web/src/visitor-experience/load-snapshot.ts`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/locales/en.json`, `apps/web/public/snapshots/exhibitions/sample-unpublished.json` (new), `tests/web/visit.test.ts` (new), `tests/web/load-snapshot.test.ts`, `tests/e2e/exhibition-page.spec.ts`
  FR-026, FR-027, FR-028, FR-031 · AC-10, AC-11

## US3 — Know what to do on arrival: the data

- [x] **T004** `logic` The exhibition's description in the snapshot and in the samples.
  Tests (`tests/web/snapshot.test.ts`): a snapshot with `exhibition.description` as a text passes the check and the result holds that text; one without it passes and the result has no `description`; an empty text passes; a number, `null`, a list or an object as description is refused with `InvalidField`; the two sample files (`sample-exhibition.json`, `sample-narrated.json`) pass the check and each has a description that is not empty.
  Test helpers that exist: `base()` and `artwork()` in `tests/web/snapshot.test.ts`; `tests/web/narrated-sample.test.ts` shows how a sample file is read in a unit test.
  Files: `packages/contracts/src/snapshot.ts`, `apps/web/src/visitor-experience/snapshot.ts`, `apps/web/public/snapshots/exhibitions/sample-exhibition.json`, `apps/web/public/snapshots/exhibitions/sample-narrated.json`, `tests/web/snapshot.test.ts`
  FR-023

## US1 — Go from the room into a story and back: the frame

- [x] **T005** `logic` The frame: `frameBoxOf` in `gallery-engine`.
  Tests (`tests/gallery-engine/frame-box.test.ts`, importing the module by its file; artworks hung with `hangArtworks` on `minimal@1`):
  - An artwork of 2.4 × 1.5 in `back-2`, view box (0, 0, 1280, 720): the height decides, so the frame is 806.4 × 504 at left 236.8, top 108 (to 1e-6). The same artwork, view box (0, 0, 720, 1280): the width decides: 504 × 315 at left 108, top 482.5.
  - A view box that does not start at 0 (left 100, top 50, 1280 × 720) gives the first frame moved by (100, 50).
  - For each of the three sample artworks' hung sizes in each of the five slots, at view boxes of 16:9, 4:3, 21:9 and 9:16: the frame equals, to 1e-6 px, the box around the four corners projected with `tests/gallery-layout/projection.ts` for `artworkPose` and scaled to the view box; it has the artwork's proportions to 1e-9; its centre is the view box's centre.
  - A view so narrow that the camera stops at its limit (width ÷ height 0.2): the frame is wider than 70% of the view box and still equals the projection.
  - The same inputs give the same result; frozen inputs are accepted and not changed.
  Test helpers that exist: `tests/gallery-layout/projection.ts` (the projection; gains `projectToScreen` and `projectedArtworkRect`, moved from `screenPointOf` and `screenRectOf` of `tests/e2e/gallery-support.ts`, which now call them), `tests/gallery-layout/rooms.ts` (`minimal()`, `slotOf`, `hung`; gains `hungOne`, moved from `tests/gallery-layout/layout.test.ts`), `tests/deep-freeze.ts`.
  Files: `packages/gallery-engine/src/frame-box.ts` (new), `packages/gallery-engine/src/index.ts`, `packages/gallery-layout/src/camera.ts` (exports `halfFovTangent`), `tests/gallery-engine/frame-box.test.ts` (new), `tests/gallery-layout/projection.ts`, `tests/gallery-layout/rooms.ts`, `tests/gallery-layout/layout.test.ts`, `tests/e2e/gallery-support.ts`
  FR-003 · AC-13

## US2 — Visit without 3D or motion

- [x] **T006** `logic` Reduced Motion on the page: its state, its control, and the camera's cut.
  Tests (`tests/e2e/visit-reduced-motion.spec.ts`, new):
  - With the system's setting on (`page.emulateMedia`): a click on an artwork, Next, Previous (buttons and arrow keys) and Whole room each change the status text, the 3D view is never marked busy, and the goal's picture is on screen at the first reading after the change (the viewed artwork's colours in the middle of the view; for the whole room the overview's picture); afterwards the page requests no frame.
  - The control "Reduced motion" on the page: not pressed when the system's setting is off, pressed when it is on; it follows a change of the system's setting while the page is open. After a click it shows the Visitor's choice, and a later change of the system's setting no longer changes it.
  - Switched on by the control with the system's setting off: the next change of view is a cut. Switched off again: the next change is a move (busy, then at rest), as in 006.
  - The system's setting switched on while a camera move runs: that move goes on (the 3D view stays busy and comes to rest at the goal no sooner than a move takes); the change of view after it is a cut.
  - The control is reached with Tab, works with Enter and Space, has a focus outline, and is there while the room loads (a held-back gallery image).
  - Request check.
  Test helpers that exist: `openPage`, `holdBack`, `tabTo`, `expectFocusOutline`, `countFrames`, `frameCalls`, `collectRequests`, `expectOnlyOwnGets` (`support.ts`); `statusOf`, `controlOf`, `viewingInSample`, `WHOLE_ROOM`, `recordBusy`, `busyChanges`, `moveBy`, `hasComeToRest`, `viewOf`, `overviewOf`, `coloursAt`, `colourOf`, `pictureOf`, `isSamePicture` (`gallery-support.ts`).
  Files: `apps/web/src/ui/useReducedMotion.ts`, `packages/gallery-engine/src/GalleryCanvas.tsx`, `apps/web/src/visitor-experience/GalleryView.tsx`, `apps/web/src/visitor-experience/useGalleryView.ts`, `apps/web/src/visitor-experience/useExhibitionVisit.ts` (new), `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `tests/e2e/visit-reduced-motion.spec.ts` (new), `tests/e2e/gallery-support.ts` only for a helper two spec files share, `tests/e2e/gallery.spec.ts` only to import the helpers moved from it, and `tests/e2e/support.ts` with `tests/e2e/story-reduced-motion.spec.ts` only for the control helpers both spec files share
  FR-017, FR-018 (the camera), FR-028, FR-031 · AC-08

- [x] **T007** `logic` The grid view, the switch, and the room view's steady height.
  Tests:
  - `tests/web/visit.test.ts`: `initialViewMode(true)` is `ViewMode.Room`, `initialViewMode(false)` is `ViewMode.Grid`.
  - `tests/e2e/visit-grid.spec.ts` (new): the page opens in the room view with no artwork heading and no artwork list; "Grid view" is offered, also while a gallery image is held back. After "Grid view": no canvas; a region named "Artworks" holds one list item per artwork in the snapshot's order, each with its loaded gallery image (the title as text alternative), its title as a heading and Start Story only where there is a story; the focus is on "3D room". After "3D room": the canvas is back, the status says the whole room is shown, also when an artwork was viewed before the switch, and the focus is on "Grid view".
  - With the keyboard alone: Tab reaches the switch and each Start Story in the order shown; Enter and Space work on each; each shows a focus outline.
  - A story from the grid opens at once and plays (no running animation in the page, `document.getAnimations()` is empty, and the dialog's corner is the player's black while it loads); after Close the grid is shown and the focus is on that Start Story.
  - A gallery image answered with status 500: the page shows the grid, "The 3D gallery cannot be shown" as a status above it, no canvas and no "3D room".
  - A gallery image held back while the keyboard focus is on "Grid view", then answered with status 500: the focus is on the region "Artworks" (added after the code, T007 code review).
  - A snapshot without artworks, in the grid view: "This exhibition has no artworks".
  - The room view's region has the same height while a gallery image is held back and after the room is shown, at 1280 × 720 and after a resize to 1100 × 300; the element below it does not move.
  - Request check in the grid view; no story-size image is requested before Start Story: covered by two tests of `tests/e2e/exhibition-page.spec.ts` that show the grid, "should make only GET requests to the page's own site when opening the link" and "should request no story-size image before Start Story and the first artwork's after it", so `visit-grid.spec.ts` has no request test of its own.
  - `tests/e2e/gallery-no-webgl.spec.ts`: without WebGL the page opens in the grid view with the status above it, no canvas, no "3D room", and the story plays from it.
  - Changed earlier tests: the helpers of `support.ts` and `gallery-support.ts` that start a story from the list, or check the list, switch to the grid view first; the tests of 006 that read "The 3D gallery cannot be shown" in the room's region read it above the grid. No other expectation changes; the tests review compares with the merged files. Changed in the tests themselves, each reviewed (`notes.md`, Review log): three tests of `gallery.spec.ts` approved by the owner on 2026-12-09 (no list in the room view; the arrow-key test without its Start Story part; the two tests of a story's player open the story, close it and use "3D room"), and, after the code, `gallery.spec.ts` "should not react to the arrow keys or a click on an artwork while the story player is open" (it watches the room shown again) and `story-player.spec.ts` "should keep the page behind at its scroll position …" (it measures the grid, the page behind the dialog).
  Test helpers that exist: `openPage`, `startStory`, `holdBack`, `serveSnapshot`, `tabTo`, `expectFocusOutline`, `isFocused`, `dialogOf`, `collectRequests`, `expectOnlyOwnGets`, `SAMPLE_STORY_SIZE_IMAGES`, `sample` (`support.ts`); `canvasOf`, `galleryOf`, `statusOf`, `controlOf`, `expectList`, `expectStoryPlays`, `GALLERY_FAILED`, `WHOLE_ROOM`, `coloursAt` (`gallery-support.ts`).
  Files: `apps/web/src/enums/view-mode.ts` (new), `apps/web/src/enums/index.ts`, `apps/web/src/visitor-experience/visit.ts`, `apps/web/src/visitor-experience/ArtworkGrid.tsx` (new), `apps/web/src/visitor-experience/GalleryView.tsx`, `apps/web/src/visitor-experience/useGalleryView.ts`, `apps/web/src/visitor-experience/useExhibitionVisit.ts`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `tests/web/visit.test.ts`, `tests/e2e/visit-grid.spec.ts` (new), `tests/e2e/gallery-no-webgl.spec.ts`, `tests/e2e/support.ts`, `tests/e2e/gallery-support.ts`, `tests/e2e/visit-reduced-motion.spec.ts` (imports only: `reducedMotionOf` and `PEARS_GALLERY_URL` moved into the shared helpers), and the spec files of 004 to 006 only where a test reads the list or the failure message itself
  FR-012–FR-016, FR-028, FR-030, FR-031 · AC-04, AC-11

## US1 — Go from the room into a story and back: the player

- [x] **T008** `logic` The player closes at its story's end, marks its texts with the language, and takes its starting Reduced Motion state from its opener. Stories are still opened from the grid, at once.
  Tests:
  - `tests/e2e/story-player.spec.ts`, `story-narration.spec.ts`, `story-reduced-motion.spec.ts`, the tests that use "Replay" (the owner's answer of 2026-12-08, `notes.md`): each keeps its checks up to the story's end; what it checked through "Replay" becomes FR-008's behaviour. Together they must show: a story that plays to its end closes (no dialog, the grid shown, the focus on its Start Story, no frame requested afterwards, the narration's element gone); Skip in the last scene closes it; a seek to the end with the slider (pointer, and the End key) closes it; no control named "Replay" exists at any moment of a story (read at the last scene); a story started again plays from time 0, with Reduced Motion on as well, and a narrated one plays its narration from the start of its file.
  - New, in `story-player.spec.ts`: with the sample (`lang` "en") the caption and the transcript's text carry `lang="en"`; with a served snapshot whose `lang` is "vi", `lang="vi"`.
  - New, in `tests/e2e/visit-reduced-motion.spec.ts`: the page's control on, then a story from the grid: the player's "Reduced motion" is pressed and the first scene's still is shown; switched off in the player and the story closed: the page's control is still on, and the next story opens with it pressed again. No choice on the page and the system's setting on: the player follows the system's setting and its changes, as before (005 FR-018). The page's control used to switch off while the system's setting is on: the story opens with the player's control not pressed.
  - The tests review compares each rewritten test with the merged one and lists what each lost and what replaced it.
  Test helpers that exist: `startStory`, `openPage`, `dialogOf`, `sliderOf`, `toolOf`, `progressOf`, `seekTo`, `pauseAt`, `countFrames`, `frameCalls`, `isFocused`, `serveSnapshot`, `readSound`, `NARRATED_PAGE` (`support.ts`); the stills' helpers of `story-reduced-motion.spec.ts` (in that file; move one to `support.ts` when a second file needs it).
  Files: `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/ui/useStoryPlayer.ts`, `apps/web/src/ui/TranscriptPanel.tsx`, `apps/web/src/ui/useReducedMotion.ts`, `apps/web/src/visitor-experience/useExhibitionVisit.ts`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/locales/en.json`, `tests/e2e/story-player.spec.ts`, `tests/e2e/story-narration.spec.ts`, `tests/e2e/story-reduced-motion.spec.ts`, `tests/e2e/visit-reduced-motion.spec.ts`, `tests/e2e/support.ts`
  FR-007 (a story started again), FR-008, FR-019, FR-029 · AC-08

- [x] **T009** `logic` Start Story in the room, the paused room and the opening move. A story still closes at once (T010 adds the closing move).
  Tests:
  - `tests/web/picture-move.test.ts` (new): `transformOnto({ left: 236.8, top: 108, width: 806.4, height: 504 }, { width: 1600, height: 1000 })` is `translate(236.8px, 108px) scale(0.504)`; for a box of other proportions (800 × 400 at (100, 100), the same artwork) the picture has the box's width and is centred on it: `translate(100px, 50px) scale(0.5)`. `firstPlace({ width: 1280, height: 720 }, { width: 1600, height: 1000 })` is the box (121.6, 36, 1036.8, 648), and for three more window and artwork sizes it equals `fitView` of the whole artwork on `stageSize(window, null)` turned into a box; a window without area gives a box of zeros. `MOVE_MS` is 600.
  - `tests/e2e/visit-story.spec.ts` (new), at 1280 × 720 and, for the two box checks, also at 1100 × 900:
    - Start Story is in the room's controls once the room is shown. It is announced as unavailable (`aria-disabled`) for the whole room, while the camera moves and for an artwork without a story; a click or Enter on it then opens nothing. With the focus on it, Next by the arrow key leaves the focus on it and the arrow keys keep working.
    - Facing the artwork with a story, at rest: Start Story opens the player. While the story-size image is held back: the status says "Loading story…", a point of the wall beside the artwork is darker than the wall's colour and not black, and Tab does not reach the page behind.
    - After the image is released, with the move's animations paused at time 0: each edge of the player's picture is within 2 px of the artwork's edge on screen (as read before Start Story); the progress bar is at 0 and no control but Close is offered. At the middle of the move the box lies strictly between the two. At the end each edge is within 1 px of the box the picture has once the story plays at time 0, and a corner of the window is the player's black.
    - The story starts only then: while the animations are held at their start for 500 ms the progress stays 0 and, in the narrated sample, the narration's element stays paused at 0; after the move the first caption shows, the progress rises and the focus is on the play/pause control.
    - While the player is open, across two window resizes, the page makes no WebGL draw call.
    - With the page's Reduced Motion on: no animation runs at any time; the room is dimmed while the image is held back; the story is shown at once after it and starts.
    - The system's Reduced Motion switched on while the opening move is held at its middle: the move's animations are still there and end on the story's first place, and the story starts.
    - The window resized (1280 × 720 to 1100 × 900) while the opening move is held at its middle: the move ends on the first place worked out for the window it began in, and once the story plays its picture is within 1 px of the first place for the new window.
    - After Close: no dialog, the room draws again (the artwork's colours in the middle of the view, the wall at its own colour), the status text is the one from before, the focus is on Start Story.
    - Request check; the story-size image is requested only after Start Story.
  - Changed earlier tests: a test of 006 that checks the room's controls by their number gets the fourth one; the tests review compares. Two tests of `gallery.spec.ts` that T007 changed get their subject back (the owner's answer of 2026-12-09, `notes.md`): "request no frame after a story … is closed" and "should not react … while the story player is open" open their story with the room's Start Story again, so the room is on the page while the player is open and the checks of no frame and no reaction can fail; the arrow-key test of `gallery.spec.ts` lost its Start Story part in T007, and the rule of this task (the arrow keys keep working with the focus on the room's Start Story) is its replacement.
  Test helpers that exist: `openPage`, `holdBack`, `dialogOf`, `playerStatusOf`, `sliderOf`, `toolOf`, `artworkOf`, `progressOf`, `readSound`, `NARRATED_PAGE`, `isFocused`, `tabTo`, `countFrames`, `collectRequests`, `expectOnlyOwnGets`, `SAMPLE_STORY_SIZE_IMAGES`, `CAPTION_1` (`support.ts`); `viewOf`, `screenRectOf`, `edgesOnScreen`, `coloursAt`, `colourOf`, `surfaceColours`, `controlOf`, `statusOf`, `viewingInSample`, `moveBy`, `hungOf` (`gallery-support.ts`). New in `support.ts`: the draw-call counter (next to `countFrames`) and the helpers that pause, seek and finish the page's animations.
  Files: `packages/gallery-engine/src/GalleryCanvas.tsx`, `apps/web/src/visitor-experience/GalleryView.tsx`, `apps/web/src/visitor-experience/useGalleryView.ts`, `apps/web/src/visitor-experience/useExhibitionVisit.ts`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/ui/useStoryPlayer.ts`, `apps/web/src/ui/picture-move.ts` (new), `apps/web/src/enums/player-status.ts`, `apps/web/src/styles.css`, `tests/web/picture-move.test.ts` (new), `tests/e2e/visit-story.spec.ts` (new), `tests/e2e/support.ts`, `tests/e2e/gallery-support.ts`, `tests/e2e/gallery.spec.ts` (a count of controls, and the two tests named above)
  FR-001, FR-002, FR-004, FR-005, FR-006, FR-018 (a story), FR-031 · SC-001, SC-002 · AC-11

- [x] **T010** `logic` The closing move, and one story at a time.
  Tests (`tests/e2e/visit-story.spec.ts`):
  - Close, Escape and the story's end (a seek to just before the end, then playing), each from the room: the story has stopped when the move begins: the caption and every control of the player are gone, in the narrated sample the narration's element is gone too, and while the move's animations are held for 500 ms the page requests fewer than 10 frames (the room's own redraw: 2 to 4 in the trial; a playing story requests one per screen refresh). With the move's animations paused at their end each edge of the picture is within 2 px of the artwork's edge on screen; after they finish there is no dialog, the wall beside the artwork has its own colour, the status text is the one from before the story, the focus is on Start Story, and at rest no frame is requested.
  - Closed while zoomed in (paused inside the second scene): at the move's time 0 the picture's box equals its box just before Close (1 px).
  - After a resize during the story (1280 × 720 to 1100 × 900): the move ends within 2 px of the artwork's edges for the new window, read after the move.
  - Closed while the story-size image is held back, and closed after it failed (status 500: "This story cannot be played" over the dimmed room): no animation, the room is back at once.
  - Closed during the opening move (the animations held at the middle, then Close): the picture goes back to the frame from that box; the progress never left 0 and the narration never played.
  - Reduced Motion switched on in the player, then Close: no animation, the room is back at once; the page's control is unchanged.
  - The other way round: the page's Reduced Motion on (the story opens without a move), switched off in the player, then Close: the closing move runs and ends within 2 px of the artwork's edges; the page's control is still on.
  - Escape pressed three times in a row, and Close used again, while the closing move is held at its middle: the dialog stays, the move's animations are the same ones, and after they finish the room is back as above.
  - The window resized (1280 × 720 to 1100 × 900) while the closing move is held at its middle: the move ends on the frame worked out when it began, and after it the room draws the artwork within 2 px of the calculation for the new window.
  - During the closing move Tab does not reach the page behind and a click on a room control changes nothing.
  - Two stories (a served snapshot in which a second artwork has a story with its own caption and narration): the first story is watched and closed, the second artwork is viewed and its story started: only the second story's caption and narration are there, one sound element exists, and the first story's narration address is requested no more.
  - Request check.
  Test helpers that exist: those of T009, with its animation helpers and draw counter; `seekTo`, `pauseAt`, `serveSnapshot`, `serveTwoPhotos`, `readSound`, `isNarrationRequest` (`support.ts`).
  Files: `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/ui/useStoryPlayer.ts`, `apps/web/src/visitor-experience/useExhibitionVisit.ts`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/enums/player-status.ts`, `apps/web/src/visitor-experience/useGalleryView.ts`, `apps/web/src/visitor-experience/GalleryView.tsx`, `tests/e2e/visit-story.spec.ts`, `tests/e2e/support.ts`
  FR-007, FR-009, FR-010, FR-011, FR-031 · SC-001 · AC-11

## US3 — Know what to do on arrival

- [x] **T011** `logic` The intro.
  Tests (`tests/e2e/visit-intro.spec.ts`, new):
  - When the sample has loaded: a dialog named by the exhibition's title shows the title, the description and "Click an artwork to look at it, then start its story."; title and description carry the exhibition's `lang`; the focus is on "Enter exhibition"; Tab does not reach the page behind, and a click on a room control behind changes nothing.
  - Gone after: a click on "Enter exhibition"; Enter on it; Space on it; Escape; a click in a corner of the window, outside the panel. A click on the description's text leaves it. After it is gone in the room view the focus is on the 3D view, and the Right arrow key steps to the first artwork at once.
  - A reload shows it again.
  - A snapshot without a description: title and hint, and no empty paragraph. A description of 3 000 characters in a window of 1280 × 400: "Enter exhibition" is inside the window. Markup in title and description is shown as text and no script runs.
  - Not shown with "Exhibition not found", "Exhibition unavailable" and "This exhibition cannot be shown".
  - No animation runs when it appears or goes, with Reduced Motion off and on (`document.getAnimations()` is empty right after each); with Reduced Motion on it is shown as well.
  - Request check.
  - `tests/e2e/gallery-no-webgl.spec.ts`: in the grid view the hint is "Choose Start Story to watch an artwork's story." and after the intro is gone the focus is on the region "Artworks".
  - Changed earlier tests: `openPage` of `support.ts` uses "Enter exhibition" before it answers, so every earlier test passes the intro in one place; a test that needs the page before that uses the helper that only goes to the address, and passes the intro itself where it goes on.
  Test helpers that exist: `openPage`, `serveSnapshot`, `MARKUP`, `expectNoScriptRan`, `isFocused`, `tabTo`, `collectRequests`, `expectOnlyOwnGets` (`support.ts`); `galleryOf`, `controlOf`, `statusOf`, `viewingInSample` (`gallery-support.ts`).
  Files: `apps/web/src/visitor-experience/ExhibitionIntro.tsx` (new), `apps/web/src/visitor-experience/useExhibitionVisit.ts`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/visitor-experience/ArtworkGrid.tsx`, `apps/web/src/visitor-experience/GalleryView.tsx`, `apps/web/src/visitor-experience/useFocusWhen.ts` (new), `apps/web/src/ui/useModalDialog.ts` (new), `apps/web/src/ui/useStoryPlayer.ts`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `tests/e2e/visit-intro.spec.ts` (new), `tests/e2e/gallery-no-webgl.spec.ts`, `tests/e2e/support.ts`, `tests/e2e/story-player.spec.ts` (its `languageOf` moves into `support.ts`), and earlier spec files only where a test opens the page without `openPage` and goes on to use the exhibition
  FR-020, FR-021, FR-022, FR-028, FR-031 · OQ-19

## US4 — Know the site is for desktops

- [x] **T012** `logic` The desktop notice.
  Tests:
  - `tests/web/visit.test.ts`, `isNoticeDue`: a fine pointer and 1024 px: not due; a fine pointer and 1023 px: due; a fine pointer and 1920 px: not due; no fine pointer and 1920 px: due; no fine pointer and 800 px: due.
  - `tests/e2e/visit-notice.spec.ts` (new). Touch-only (`test.use({ hasTouch: true })`) at 1280 × 720: "This exhibition is best viewed in a desktop browser." with the focus on "Continue anyway"; no heading, no intro, no room, no grid, no "Loading…"; after "Continue anyway" (click, and Enter) the intro and then the exhibition. With a mouse at 1023 × 800: the notice; at 1024 × 800: none.
  - Decided once: opened at 1280 × 720 and resized to 900 × 700, no notice appears; opened at 1000 × 700, continued and resized to 1280 × 720, nothing changes.
  - At 1000 × 700: "/" shows "Page not found" and a slug that cannot exist "Exhibition not found", both without the notice; an unknown slug that can exist shows the notice and, after "Continue anyway", "Exhibition not found".
  - Request check.
  - Changed earlier tests: those that open an exhibition in a window narrower than 1024 px (listed in `plan.md`, "Checked against reality") use "Continue anyway" through a helper of `support.ts`.
  Test helpers that exist: `openPage`, `isFocused`, `collectRequests`, `expectOnlyOwnGets` (`support.ts`).
  Files: `apps/web/src/visitor-experience/visit.ts`, `apps/web/src/visitor-experience/DesktopNotice.tsx` (new), `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/locales/en.json`, `tests/web/visit.test.ts`, `tests/e2e/visit-notice.spec.ts` (new), `tests/e2e/support.ts`, and the earlier spec files named in the plan's list
  FR-024, FR-025, FR-028, FR-031

## US6 — Keep it working

- [x] **T013** `logic` One browser scenario for the whole visit, and the README. It adds a test and a line of documentation; the test passes when it is written, because T003 to T012 built what it walks through, and the tests step says so.
  Tests (`tests/e2e/visit.spec.ts`, new; HLD §13.3 workflows 7 to 11 in one run): open the sample; pass the intro; click the artwork with a story; Start Story; the story plays; pause, seek, play; Close; the room shows the same artwork; "Grid view"; Start Story there; the story is left to reach its end and the grid is back; "Reduced motion" on; "3D room"; an artwork is reached by a cut; its story opens without a move. Over the whole run: every request is a GET to the page's own site, and no story-size image was requested before the first Start Story.
  Test helpers that exist: all of the above.
  Files: `tests/e2e/visit.spec.ts` (new), `README.md`, and, for helpers and constants that more than one test file uses, `tests/e2e/support.ts`, `tests/e2e/gallery-support.ts`, `tests/e2e/visit-reduced-motion.spec.ts`, `tests/e2e/visit-story.spec.ts`, `tests/e2e/story-player.spec.ts`
  FR-031, FR-032 · SC-003, SC-004 · AC-04, AC-08, AC-11, AC-14
