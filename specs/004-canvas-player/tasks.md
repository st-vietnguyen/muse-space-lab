# Tasks 004 — `canvas-player`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

By the owner's decision of 2026-11-30 (`notes.md`) the six tasks are one feature and one pull request.

The first commit on branch `004-canvas-player` holds `spec.md`, `plan.md`, this file and `notes.md`.

## US1 — Watch a story: what a story shows at a time

- [x] **T001** `logic` Focus fit and the archival image's place: `fitView`, `stageSize` and `overlayBox` in `story-runtime`; HLD §6.6 reworded (owner's answer of 2026-11-30).
  Tests (`tests/story-runtime/fit.test.ts`; each row gives view, artwork size, stage size and the expected scale, left and top):
  - Whole artwork, 1600 × 1000 in a 1920 × 1080 stage: scale 0.972 (height decides: 1080 × 0.9 / 1000), artwork centred, background left and right.
  - A region in the middle of the artwork at 16:9, 4:3, 21:9, 9:16 and 1 000 × 300: the region's four edges are at least 5% from the stage's edges and touch the margin in the deciding direction; the scale is the same in both directions.
  - A wide region in a tall stage and a tall region in a wide stage: the other direction decides.
  - A region at the artwork's left edge, and one in a corner, in a stage the scaled artwork overflows: the region keeps its 5% margin, background shows on that side only as far as the margin needs.
  - A region off-centre where the centred position would show background but a shift hides it: the artwork is shifted exactly to the stage's edge, the region stays inside the margin.
  - The scaled artwork is narrower than the stage: it is centred; with a region that would then enter the margin, it is shifted only until the margin holds.
  - A region as large as the artwork with the artwork's own proportions: same result as the whole artwork.
  - A stage of width 0, of height 0 and of negative size: scale 0, left 0, top 0.
  - The same inputs twice give equal results; frozen inputs are accepted.
  - `stageSize`: no overlay → the window; `over` at any opacity → the window; `beside` at opacity 0, 0.5 and 1 → width × 1, × 0.8, × 0.6, height unchanged.
  - `overlayBox`, `over`, window 1920 × 1080: a 1000 × 500 image → 1344 × 672 (width decides, 70% of 1920), centred; a 500 × 1000 image → 378 × 756 (height decides), centred; a small 100 × 100 image is enlarged to 756 × 756; the same box at opacity 0.3 and 1.
  - `overlayBox`, `beside`, window 1920 × 1080: at opacity 1 the right part is x 1152–1920; a 600 × 800 image → 691.2 wide (90% of 768), 921.6 high, centred in the part; a 1600 × 400 image → width decides; at opacity 0.5 the part is x 1536–1920 and the box lies inside it; at opacity 0 the box has width and height 0. In every `beside` row the box's left edge is at or right of the stage's width from `stageSize`, and width / height equals the image's proportions.
  - `overlayBox` with a window or an image without area: width 0, height 0.
  Files: `packages/story-runtime/src/fit.ts`, `packages/story-runtime/src/index.ts`, `tests/story-runtime/fit.test.ts`, `docs/HLD.md`, `packages/story-schema/src/story.ts`, `packages/story-schema/src/enums/` (effect type, placement, story rule)
  FR-010 (stage, place of the archival image), FR-013 · SC-002 · AC-13

- [x] **T002** `logic` Story canvas: `createStoryCanvas` with the paused GSAP timeline; adds `gsap`.
  Tests (`tests/story-runtime/canvas.test.ts`, with the reference timing of `tests/story-runtime/stories.ts` and small stories written in the test, each read through `parseStory`):
  - Time 0: the view is the whole artwork, no overlay, the first scene's caption.
  - Cinematic Focus: at the scene's end the view equals the region exactly; at the middle each of x, y, width and height is exactly halfway (the ease is symmetric); at a quarter each is between the start and the halfway value and closer to the start (slow start); over 20 steps each value moves in one direction only.
  - Memory Reveal (25 s): the view equals the view at the scene's start at five times in the scene; opacity 0 at the start, 0.5 at 750 ms, 1 at 1 500 ms, 1 in the middle, 0.5 at 750 ms before the end, 0 at the end; the overlay names the scene's asset and placement.
  - Memory Reveal of 4 000 ms: opacity 1 at 1 000 ms and at 3 000 ms, 0.5 at 500 ms.
  - Final Reveal: at the scene's end the view is exactly the whole artwork; halfway each value is halfway.
  - Boundaries: at 15 000 and 40 000 ms the view equals the view 0.001 ms before, to 1e-6; the caption and the overlay are those of the scene that starts.
  - Outside Memory Reveal the overlay is `null`; in a story with two Memory Reveals each scene shows its own asset.
  - Memory Reveal as the first scene: the view is the whole artwork throughout. Two Cinematic Focus scenes in a row: the second starts at the first region and ends at its own.
  - A scene without a caption: `caption` is `null` during it.
  - Seek equals playback: the frames at 12 times taken in rising order equal, value for value, the frames at the same times taken in a shuffled order and in falling order, on one canvas and on a new one.
  - Times below 0 and beyond the end give the frames at 0 and at the end.
  - The returned frame is a copy: changing it does not change the next frame, and it has no field besides `view`, `overlay` and `caption`.
  - No timers (`tests/story-runtime/canvas-timers.test.ts`, a file of its own: GSAP starts its ticker at its first use in a file, so fake timers must be on before any canvas exists there): with Vitest fake timers, after creating a canvas, after seeks and after `dispose()`, `vi.getTimerCount()` is 0.
  Files: `packages/story-runtime/src/canvas.ts`, `packages/story-runtime/src/index.ts`, `packages/story-runtime/package.json`, `pnpm-lock.yaml`, `tests/story-runtime/canvas.test.ts`, `tests/story-runtime/canvas-timers.test.ts`, `packages/story-runtime/src/clock.ts`, `packages/story-runtime/src/enums/`
  FR-007–FR-012, FR-015, FR-016, FR-017 (no timers) · SC-003 · AC-06 (part), AC-13

## US1 — Watch a story: the exhibition and its page

- [x] **T003** `logic` Snapshot: the type in the new package `contracts`; in the new package `apps/web` the slug from the address, the snapshot's address and `readSnapshot`; the sample exhibition.
  Tests (`tests/web/route.test.ts`, `tests/web/snapshot.test.ts`):
  - `slugFromPath`: `/e/sample-exhibition` and the same with a trailing slash → the slug; `/`, `/e`, `/e/`, `/x/abc`, `/e/abc/def`, `/e/a/../b` → not an exhibition address (the rule: exactly `/e/`, one segment without a slash, and an optional trailing slash; the segment is never decoded); a slug of 2 and of 61 characters, upper case, `a--b`, `-ab`, `ab-`, `..`, `%2e%2e`, `a%2Fb`, a slug with a dot, a space or a query-like `?` → not found. A slug of 3 and of 60 characters → accepted.
  - `snapshotUrl("sample-exhibition")` → `/snapshots/exhibitions/sample-exhibition.json`.
  - `isSnapshotAnswer`: OK with `application/json` and with `application/json; charset=utf-8` (any letter case) → yes; OK with `text/html`, with no content type, with `text/json-like`; not OK (404, 500) with `application/json` → no.
  - `readSnapshot`, valid: the sample file is accepted and returned with its story parsed; an artwork without a story is accepted; an `https:` and a same-site address are accepted.
  - `readSnapshot`, rejected for a field that is missing or of the wrong type, one row each: `exhibition`, `exhibition.title`, `exhibition.lang`, `artworks` (missing, not a list), an artwork's `id`, `title` (missing, a number), `image`, `image.url` (missing, not a string), `assets`, an asset's `url`.
  - `readSnapshot` checks every artwork, not only the first: two artworks with the same id (adjacent, or apart) are rejected as an invalid field, three different ids are accepted; a second artwork with a `javascript:` image address, with an invalid story, and with a story naming an asset that `assets` does not hold, are each rejected. An asset keyed `__proto__` in parsed JSON, named by a story, is rejected.
  - `readSnapshot`, rejected, one test per reason, each naming the reason in its result: not an object; `snapshotVersion` 2, missing, `"1"`; an unknown field at the top, in `exhibition`, in an artwork, in an image, in an asset; a missing title; an image width of 0, of 1.5 and as a string; an invalid story (an unknown effect) with the story format's error passed on; a Memory Reveal asset that `assets` does not hold; an address with `javascript:`, with `data:`, and one on another scheme hidden by upper case or leading spaces.
  - The sample: its story's scenes equal the scenes of `tests/fixtures/stories/the-chair-by-the-window.json`; it has no narration; each media address it names starts with `/snapshots/media/`. (That the files exist and load is checked in the browser: T004 for the artwork image, T005 for the archival image; owner's answer of 2026-11-30, `notes.md`.)
  - `readSnapshot`: an address the page cannot parse at all (`http://`) is rejected as a bad address; a story with narration whose asset `assets` does not hold is rejected, and one whose asset it holds is accepted.
  Files: `packages/contracts/package.json`, `packages/contracts/src/snapshot.ts`, `apps/web/package.json`, `apps/web/src/visitor-experience/route.ts`, `apps/web/src/visitor-experience/snapshot.ts`, `apps/web/public/snapshots/exhibitions/sample-exhibition.json`, `apps/web/public/snapshots/media/the-chair-by-the-window.svg`, `apps/web/public/snapshots/media/her-reading-letters.svg`, `pnpm-lock.yaml`, `tests/web/route.test.ts`, `tests/web/snapshot.test.ts`, `apps/web/src/enums/`
  FR-003, FR-004, FR-005 (slug) · AC-11, AC-13

- [x] **T004** `logic` App shell and exhibition page: Vite and React in `apps/web`, the UI text file (`locales/en.json`, read through i18next), the page at `/e/{slug}` with its states, the web server for the browser tests; adds React and Vite.
  Tests (`tests/e2e/exhibition-page.spec.ts`):
  - `/e/sample-exhibition` shows the exhibition's title as the page heading and the artwork with its title, its image (loaded: natural width above 0) and a button "Start Story".
  - Every request from opening the link is a GET to the page's own site; none goes anywhere else.
  - `/e/no-such-exhibition` shows "Exhibition not found" and no artwork.
  - `/e/..%2Fsecret` shows "Exhibition not found", and no request other than the page and its own files was made.
  - `/` and `/e/sample-exhibition/extra` show "Page not found".
  - A snapshot request answered with status 404 and content type JSON shows "Exhibition not found".
  - A snapshot (served by the test) that is valid JSON but fails the check (`snapshotVersion` 2; an image address `javascript:alert(1)`) shows "This exhibition cannot be shown", no "Start Story" button and no `img` with a `javascript:` address: the page uses nothing from a snapshot before the check.
  - A snapshot answered (by the test, through request interception) with invalid JSON content shows "This exhibition cannot be shown"; so does a snapshot request the test aborts (network failure).
  - While the test holds the snapshot's answer back, the page shows "Loading…"; when it lets it through, the exhibition appears.
  - A snapshot (served by the test) with a second artwork that has no story: that artwork is shown with its title and without a "Start Story" button.
  - A snapshot (served by the test) whose exhibition title and artwork title contain `<img src=x onerror="window.__hit=1">`: the text is shown literally, the page has no such `img` element and `window.__hit` is not set.
  Files: `apps/web/package.json`, `apps/web/index.html`, `apps/web/vite.config.ts`, `apps/web/src/main.tsx`, `apps/web/src/vite-env.d.ts`, `apps/web/src/styles.css`, `apps/web/src/locales/en.json`, `apps/web/src/i18n.ts`, `apps/web/src/i18next.d.ts`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `tsconfig.json`, `playwright.config.ts`, `README.md`, `pnpm-lock.yaml`, `tests/e2e/exhibition-page.spec.ts`, `tests/e2e/support.ts` (the helpers both browser test files use; added by the branch review)
  FR-001, FR-002, FR-005, FR-025 · SC-004 · AC-11, AC-14

## US1, US2 — The player

- [x] **T005** `logic` Player, part 1: `StoryPlayer` opens from "Start Story", loads the story's images, runs the frame loop and draws the canvas and captions; play/pause; close.
  Tests (`tests/e2e/story-player.spec.ts`, on the sample at 1920 × 1080 unless said):
  - Once the story plays, the artwork image and the archival image in the player have loaded (natural width above 0): the sample's media files exist.
  - Start Story opens a dialog; the first caption is shown; within 2 s the progress bar's value is above 0 and the artwork's transform has changed from its first value.
  - The artwork image element is the same one after a seek into each scene (one canvas).
  - Pause (mouse): the control's name becomes "Play"; progress, transform and caption are equal in two readings 1 500 ms apart. Play again: progress grows from the paused value (the first reading after resume is less than 500 ms of story time beyond it). Paused in the middle of the archival image's fade-in (15 750 ms): its opacity and the progress are equal in two readings 500 ms apart.
  - After a seek into each scene exactly that scene's caption is shown: the other two are not in the dialog.
  - Pause and resume with the keyboard alone (Tab to the control; once with Space, once with Enter).
  - With the window at 1000 × 1200 and at 2400 × 800, paused at the end of the first scene (set through the progress bar): the focus region's rectangle on screen, calculated from the artwork's bounding box, is inside the window with 5% margin (1 px tolerance) and touches the margin in the deciding direction: 900 px wide at 1000 × 1200, 720 px high at 2400 × 800 (the stage is the whole window and the scale the largest possible). Resizing while paused moves the picture without resuming.
  - Close with the close control and with Escape: the dialog is gone, the page's heading is visible, the focus is on "Start Story"; the count of `requestAnimationFrame` calls grows while the story plays and does not grow in the 500 ms after close. Closed at 30 000 ms and started again: the progress starts near 0.
  - While open, Tab and Shift+Tab never put the focus on "Start Story" or any other element outside the dialog (the focus may be on no element of the page while it is in the browser's own controls).
  - An archival image that fails to load (request aborted by the test): "This story cannot be played", the close control works, the progress stays 0. The same when the artwork image fails to load (its request is aborted from the start, because the browser reuses an image the page has already loaded). In both states the progress bar is shown at 0.
  - While the test holds an image's answer back: "Loading story…" is shown and the progress stays 0; closing then works and the page is back; when the image is let through after 2 s instead, the story starts below 1 s: the clock starts when the images have loaded, not at the click.
  - "Start Story" double-clicked: exactly one dialog and one artwork image exist, and the progress after 1 s is about 1 s, not 2.
  - Each control (found by role and accessible name), focused with Tab, shows a focus outline (a computed outline width above 0).
  - A snapshot (served by the test) whose caption contains `<img src=x onerror="window.__hit=1">`: the caption shows that text literally, the player has no such `img` element and `window.__hit` is not set.
  - Added after the code (the sample always has one archival image and a caption in every scene): a story (served by the test) with only Cinematic Focus and Final Reveal, one scene without a caption, plays with no archival image in the dialog and shows no caption during that scene; a story with two Memory Reveals on different assets shows, in each, the image of its own asset.
  - Added by the branch review: right after a seek from the visible middle of one Memory Reveal into that of another (two assets, the second one's requests held back from then on), the only archival image that is visible and loaded is the target's, and the dialog holds one archival image element per asset.
  - Added by the branch review (FR-010, placement `over`, a story served by the test): at full fade the artwork's clip is as wide as the window, and the archival image is centred, at most 70% of the window in each direction with one side at 70%, keeps its proportions and is the element at its centre.
  - Added by the branch review (FR-024): in an 800 × 300 window with the page scrolled, the page behind keeps its scroll position for the mouse wheel and the scrolling keys while the player is open, and scrolls again after close.
  - Added by the branch review (FR-024): once the story plays the focus is on "Pause", and Space pauses with the dialog still open; a focus the Visitor moved off the close control while the images loaded is not moved.
  - Boundary (`tests/boundaries/dependency-cruiser.test.ts`): a fixture file in `apps/web/src/ui/` that imports from `visitor-experience/` is reported by the rule `ui-no-pages`; the existing fixture `ui/button.ts` (it imports from `creator-studio/`, which the rule leaves out, see `plan.md`) is not.
  Files: `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/visitor-experience/ExhibitionPage.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/i18n.ts`, `apps/web/src/styles.css`, `apps/web/package.json`, `pnpm-lock.yaml`, `.dependency-cruiser.mjs`, `tests/boundaries/dependency-cruiser.test.ts`, `tests/fixtures/boundaries/apps/web/src/ui/imports-page.ts`, `tests/e2e/story-player.spec.ts`, `tests/e2e/support.ts`
  FR-006, FR-007, FR-014, FR-015, FR-017, FR-018 (play/pause, close), FR-019, FR-023, FR-024, FR-025, FR-026 · SC-001 · AC-06 (part), AC-07 (part), AC-09 (setup)

- [x] **T006** `logic` Player, part 2: seek on the progress bar, skip, the end and "Replay", the keys; the full scenario.
  Tests (`tests/e2e/story-player.spec.ts`):
  - A click in the middle of the progress bar while playing: the second scene's caption, the archival image visible (opacity 1) in the right part of the window and not overlapping the artwork's stage; still playing.
  - In that state the artwork is not drawn in the right part: the element at a point of the right part outside the archival image is not the artwork, and at a point inside it is the archival image (FR-010: the stage is the left part; T005's player clipped the artwork to the window, not to the stage, found by the tests review of T006 and fixed in this task).
  - The story reaches its end by playing (from 63 500 ms, untouched): within 3.5 s "Replay" shows, "Pause" is gone, the last caption stays, and progress and picture do not move.
  - A Right arrow while playing keeps the story playing.
  - A seek while paused stays paused; the picture changes to the target's.
  - Seek equals playback: paused at 14 000 ms reached by seeking forward from 0 and by seeking back from 30 000 ms, the transform, caption and overlay opacity are equal.
  - Right and Left arrow on the focused progress bar move 5 s forward and back; Home goes to 0; End ends the story.
  - Skip from the first scene: the progress is the second scene's start (15 s) and its caption shows; skip in the last scene ends the story.
  - With the keyboard alone: Tab to Skip and Enter → 15 s and the second caption; Tab to the close control and Enter → the dialog is gone.
  - At the end: the control's name is "Replay", the last caption stays, the progress is at its maximum and does not move; Replay plays from 0. A seek back from the end leaves the story paused at the target.
  - Added by the branch review (FR-013 with FR-010): at 30 000 ms, beside the archival image, the focus region lies inside the narrowed stage (the left 60% of the window) with its 5% margin, and its width is 90% of that stage.
  - Added by the branch review (FR-020): a drag on the progress bar while playing (press at 25%, move to 50%, then to 75%, release) seeks to the position under the pointer during the drag and at the release, and the story keeps playing.
  - The scenario of FR-027 in one test: open the link, start, see it play, pause, seek into the second scene, skip to the third, close, the page is back, no frame requested after close, and every request was a GET to the page's own site.
  Files: `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `tests/e2e/story-player.spec.ts`
  FR-010 (the stage beside the archival image), FR-016, FR-018, FR-020, FR-021, FR-022, FR-027 · SC-004 · AC-07 (part), AC-14
