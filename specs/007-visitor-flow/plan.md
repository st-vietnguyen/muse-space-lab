# Plan 007 — `visitor-flow`

Spec: [spec.md](./spec.md) · Feature lane: reviewed by the agent `reviewer` (see the "Review log" in [notes.md](./notes.md)).

No new package and no new technology: everything is built with what the repo has (React, React Three Fiber, the story runtime, the browser's own Web Animations API and `<dialog>`).

## Approach

The page coordinates, as HLD §6.4 says; the engine and the player each learn one new thing and nothing about each other.

1. **The engine** (`packages/gallery-engine`) gives an artwork's frame as a calculation, can be told to stop drawing, and can be told to cut instead of move.
2. **The player** (`apps/web/src/ui/`) can be opened "from a box" and closed "to a box": it moves its own artwork picture between that box and its first place, and starts the story after the opening move. It closes at the story's end. It still knows nothing of the room.
3. **The page** (`apps/web/src/visitor-experience/`) decides which view is shown, holds the page's Reduced Motion state, asks the engine for the frame, opens the player with it, pauses the room while the player is open, and shows the intro and the desktop notice.

| Need | Choice | Why |
|---|---|---|
| The frame (FR-003) | `frameBoxOf({ template, artwork, viewBox })` in the new plain module `packages/gallery-engine/src/frame-box.ts`: `artworkPose(template, artwork, viewBox.width / viewBox.height)` from `gallery-layout`; that pose looks at the artwork's centre along its facing direction, so its four corners lie at one depth, and the box is the artwork's size scaled by the room's vertical field of view at that depth, centred in `viewBox` (the unit tests compare it with the four corners projected); the result is a `Box` (`left`, `top`, `width`, `height` in the page's pixels). Unit tests import the module by its file, as for `camera-move.ts` | HLD §6.4: the gallery engine gives the screen rectangle of the frame. A calculation, not a message from the running view: at rest the rig sets exactly that pose (006), and the browser tests of 006 find the drawn artwork within 2 px of the same projection. The page can ask at any moment, with the 3D view's box of that moment |
| `Box` | The type `Box` of `story-runtime` (`fit.ts`) is the shape; `gallery-engine` has no dependency on `story-runtime` and gets none (it would bring GSAP into the engine), so `frame-box.ts` declares its own `FrameBox` with the same four members and the page passes it on (the two are structurally the same type) | One shape for a rectangle on screen in the app; the engine keeps its dependencies |
| Stop drawing (FR-006) | `GalleryCanvas` gains the prop `isPaused`: `<Canvas frameloop={isPaused ? "never" : "demand"}>`; when it turns false again React Three Fiber draws a frame by itself (the frame loop changes from "never" to "demand"), so the rig asks for none | HLD §12.1 "throttle/stop the render loop". See the trial |
| Cut instead of move (FR-018) | `GalleryCanvas` gains the prop `isMotionReduced`: on a new goal the rig sets the goal's pose at once, asks for one frame and never reports a move | The rule "cut" needs no calculation; `poseDuring` is untouched |
| Start Story in the room (FR-001, FR-002) | `GalleryView` renders a fourth button. It is unavailable through `aria-disabled="true"` (not `disabled`, which would drop it from the Tab order and lose the focus), and its handler does nothing then. `useGalleryView` gains `canStartStory` (the room is shown, the camera rests, the viewed artwork has a story) and reports the start upwards with the frame: `onStartStory(artworkId, frame)`, where `frame = frameBoxOf(...)` with `getBoundingClientRect()` of the stage element (a ref on `.gallery-stage`) | The page holds the open story; the room view only says what was asked for |
| The player's new props | `StoryPlayerProps` gains four optional members: `lang?: string`; `initialReducedMotion?: boolean \| null`; `enterFrom?: Box \| null` (the frame at opening; without it the player opens at once, as today); `onLeave?: () => Box` (called once the story has stopped, only when the closing move will run; the opener resumes what is behind and answers with the box the picture goes back to; an opener with no move, the grid, gives no `onLeave`) | The player is told boxes, not rooms (004 FR-026). `onLeave` is a call, not a prop value: the frame must be the one for the window at the moment of closing |
| The player's states | `PlayerStatus` gains `Entering` (media loaded, the opening move runs, the clock does not exist yet) and `Leaving` (the story is disposed, the closing move runs). The effect that creates the clock runs for `Ready` only; `Ready` follows `Entering` when the move's animation has finished | The story's start stays one effect; the moves are states before and after it, so no timer orders the steps (CLAUDE.md §3 rule 8) |
| The moves (FR-004, FR-009) | The Web Animations API on the player's own artwork `<img>`: `element.animate([{ transform: from }, { transform: to }], { duration: MOVE_MS, easing: "ease-in-out", fill: "forwards" })`, with `MOVE_MS = 600`; the dialog's background is animated in the same way: from the dimmed colour to the player's black when it opens, and from the colour it has to `transparent` when it closes (the room is at full brightness when the dialog goes). Both moves run through one function of the hook. The player waits for `animation.finished`, and cancels the animations in the effect's clean-up. The two transforms come from the new pure module `apps/web/src/ui/picture-move.ts`: `transformOnto(box, artworkSize)` (the natural-size image placed on a box: `translate(left, top) scale(box.width / artwork.width)`, centred on the box when the proportions differ) and `firstPlace(windowSize, artworkSize)` (`fitView` of the whole artwork on `stageSize(windowSize, null)`, as `drawPicture` does at time 0), each with unit tests. The closing move starts from the transform the image has (`getComputedStyle(image).transform`) | No library (GSAP stays inside `story-runtime`, HLD §11) and no frame loop of ours: the browser runs the move, and a browser test can stop it at any time through `document.getAnimations()` and read the picture's box. See the trial |
| Dimmed room (FR-002) | A player opened with `enterFrom` has the class `story-player-over-room`: its background is `rgb(0 0 0 / 0.6)` while it loads, enters or shows a failure, its stage has no background of its own until the story plays, and its `::backdrop` is transparent (the browser's default would add a second, lighter dim) | The room behind a modal dialog stays visible when the dialog's background is not opaque. See the trial |
| The story's end (FR-008) | In `useStoryPlayer`'s frame loop: a reading with `ClockStatus.Finished` asks for the close (the same path as the Close button). `PLAY_PAUSE_KEYS[ClockStatus.Finished]` becomes `"player.pause"` (the control's text for the one frame before the close; a `Record` over the enum needs the member) and the key `player.replay` is removed from `en.json`; `TOGGLE_ACTIONS[Finished]` becomes `pause()`, which does nothing on a finished clock, so a press on "Pause" in that frame cannot restart the story behind it (T008 code review); the runtime's `restart` stays, with its own tests, no longer used by the player | The owner's decision of 2026-12-08. The clock and the playback are not changed |
| Close with a move (FR-009–FR-011) | Close and Escape no longer close the `<dialog>` at once: Escape is caught in a `keydown` handler on the window while the player is open (`preventDefault`, which keeps the browser from closing it; see the trial; on the window because once Close has gone with the closing move the focus is on no element of the dialog), and Close, Escape and the story's end call one `requestClose` of the hook, which does nothing once a close was asked for. Without `onLeave`, before the media loaded, after a failure or with Reduced Motion on in the player it calls `dialog.close()` directly. Otherwise it reads where the picture is, calls `onLeave` and sets `Leaving` (which disposes the story through the existing effect's clean-up); the closing move runs, then `dialog.close()`, whose `close` event calls `onClose` as before | One way out for every kind of close; the dialog stays modal during the move, so the page is not operable (FR-009) and the browser returns the focus to the control that opened the story (004 FR-023) |
| Reduced Motion state (FR-017, FR-019) | `useReducedMotion(initialChoice?: boolean \| null)`: the existing hook of `apps/web/src/ui/` with a starting value for the Visitor's choice. The page calls it once (`useExhibitionVisit`) and offers the control; the player calls it with `initialReducedMotion`, which the page sets to its own choice (`null` when the Visitor made none). The hook also returns `visitorChoice` | One hook for both; the player's own behaviour is unchanged when it is given nothing |
| Views (FR-012–FR-016) | New enum `ViewMode` (`Room`, `Grid`) in `apps/web/src/enums/`; the pure rule `initialViewMode(canDraw3d)` lives in the new module `apps/web/src/visitor-experience/visit.ts`, next to `isNoticeDue` and `isUnpublishedNotice` (below), with unit tests. `ArtworkGrid.tsx` is the list of `ExhibitionPage.tsx` as a component: `<section aria-label="Artworks" tabIndex={-1}>` with a `<ul>` (no list marker, no indent); `GalleryView` reports a failed room upwards (`onUnavailable`), and the page then shows the grid with the status text, and moves the focus to the grid's region when the focus was in the room view (FR-013). The room's status (`Failed`) is no longer rendered by `GalleryView` | The page coordinates; the two views are presentation components (`.claude/rules/react.md`) |
| The page's state | New hook `apps/web/src/visitor-experience/useExhibitionVisit.ts`: the view mode, whether 3D can be used, the Reduced Motion state, the open story (`{ artworkId, opening }` or `null`: each Start Story is a new opening, the player's `key`, and a close ends only its own opening, because a dialog closed by Escape reports its close a task later; T009 adds `enterFrom`; T010 keeps, for a story started in the room, `{ enterFrom, frameOf }` and whether its picture moves back), whether the room is paused, whether the intro is shown. `ExhibitionView` renders from it | `.claude/rules/react.md`: logic with several states lives in a hook |
| Loading the snapshot | New hook `useSnapshot(slug)` (T001), which holds the effect `ExhibitionView` has today | Roadmap "Process backlog": older code brought in line before the tasks that build on it |
| Intro (FR-020–FR-022) | `ExhibitionIntro.tsx`: a modal `<dialog>` opened with `showModal()` in an effect (as the player does). The button closes it; Escape closes it natively; a click whose target is the dialog element itself (the area around its panel) closes it. On `close` the page asks the view shown to take the focus: `GalleryView` and `ArtworkGrid` take `shouldTakeFocus` and focus their region (the room's `<section>` or the grid's); the page's `shouldFocusView` also serves FR-013 and is cleared by a switch of views | A modal dialog gives "not operable, not reachable with Tab" for free and is what the player uses |
| Desktop notice (FR-024, FR-025) | `isNoticeDue({ hasFinePointer, windowWidth })` in `visit.ts`; on an exhibition's address, `ExhibitionEntry` in `ExhibitionPage.tsx` reads `matchMedia("(any-pointer: fine)").matches` and `window.innerWidth` once (`useState` initialiser) and renders `DesktopNotice.tsx` instead of `ExhibitionView` until "Continue anyway" | Decided once per opening; `ExhibitionView`, and with it the snapshot's request, starts after the choice |
| Unpublished (FR-026) | `isUnpublishedNotice(input)` in `visit.ts`: a plain object with exactly one own key, `status`, equal to `SnapshotStatus.Unpublished` (new enum in `apps/web/src/enums/`, as `SnapshotReason` is); `loadSnapshot` asks it before `readSnapshot` and answers `LoadKind.Unavailable` (new member), which `STATE_KEYS` maps to `exhibition.unavailable`. New file `apps/web/public/snapshots/exhibitions/sample-unpublished.json` | HLD §9.4. The snapshot's check stays the one gate for everything else |
| Description (FR-023) | `Snapshot["exhibition"]` gains `description?: string` (`packages/contracts`); `snapshotSchema` gains `description: z.string().optional()`; both samples get one | Optional, so hand-written snapshots of earlier tests stay valid |
| Language (FR-029) | The player puts `lang={lang}` on the caption's `<p>` and passes it to `TranscriptPanel`; the page passes `exhibition.lang` | HLD §8.1 |
| Height (FR-030) | `.gallery-controls` is always rendered by `GalleryView` and holds the page's controls ("Grid view", "Reduced motion") from the start, so it is one button row high in every state without a `min-height`; the buttons inside appear as before | 006 FR-017 keeps its words ("offered while the room is shown"), and its tests that count the buttons stay |
| UI text (FR-028) | New keys in `apps/web/src/locales/en.json`: `exhibition.unavailable`, `exhibition.reducedMotion`, `gallery.gridView`, `grid.regionLabel`, `grid.roomView`, `grid.empty`, `intro.enter`, `intro.hintRoom`, `intro.hintGrid`, `notice.text`, `notice.continue`. The room's Start Story button reads the existing `exhibition.startStory` (one text, one key). `player.replay` is removed | `.claude/rules/i18n.md` |

### The sequence, in the page's terms

Opening from the room: `GalleryView` → `onStartStory(artworkId, frameOf)` (`frameOf()` works out the artwork's frame for the stage's box at the moment it is called) → `useExhibitionVisit` sets the open story with `enterFrom = frameOf()` and pauses the room → `StoryPlayer` mounts with `enterFrom = frame` (also with the page's Reduced Motion on: the player dims the room while it loads, and skips the move when its own Reduced Motion is on once the media have loaded), `initialReducedMotion`, `lang` → `Loading` (dimmed room) → `Entering` (the move) → `Ready` (the clock starts).

Closing: Close, Escape or the end → `requestClose` → `Leaving` (the story is disposed) → `onLeave()`: the page un-pauses the room and answers `frameOf()` for the stage's box now → the move → `dialog.close()` → `onClose()`: the page clears the open story. From the grid there is no `enterFrom` and no `onLeave`, and the player closes at once.

### Public API added

```ts
// packages/gallery-engine
type FrameBox = { left: number; top: number; width: number; height: number };
function frameBoxOf(input: { template: GalleryTemplate; artwork: HungArtwork; viewBox: FrameBox }): FrameBox;
type GalleryCanvasProps = /* as before, plus */ { isPaused: boolean; isMotionReduced: boolean };

// apps/web/src/ui
const MOVE_MS = 600;
function transformOnto(box: Box, artwork: Size): string;
function firstPlace(windowSize: Size, artwork: Size): Box;
type StoryPlayerProps = /* as before, plus */ {
  lang?: string;
  initialReducedMotion?: boolean | null;
  enterFrom?: Box | null;
  onLeave?: () => Box;
};

// apps/web/src/visitor-experience/visit.ts
function initialViewMode(canDraw3d: boolean): ViewMode;
function isNoticeDue(input: { hasFinePointer: boolean; windowWidth: number }): boolean;
function isUnpublishedNotice(input: unknown): boolean;
```

## Dependencies

None added, none updated.

## Checked against reality (trial of 2026-12-08, scratchpad copy of `main` with its own install)

The built app of the copy was driven with Playwright scripts in the repo's test browser, at 1280 × 720 unless said otherwise.

- **Pausing.** `<Canvas frameloop={isPaused ? "never" : "demand"}>` needs nothing else in React Three Fiber 9.8: the canvas element and its WebGL context stay, and the console shows nothing new. While paused the page made 0 draw calls and 0 frame requests, also across three window resizes. A resize while paused still resizes the drawing buffer, which clears it: the canvas is blank (the page's background) until the next draw, so the room must be drawn again before it is shown. Un-pausing draws by itself, 0.5 to 12 ms later, in the pose for the window's shape at that moment: at 900 × 600 and at 1280 × 500 the artworks' drawn edges were within 1.0 px of the calculation, for the whole room and for a viewed artwork.
- **Pausing in the middle of a camera move** leaves the 3D view marked busy and jumps to the move's end at un-pause. The plan never does it: Start Story is unavailable while the camera moves (FR-001).
- **The frame by calculation.** The drawn edges of the three sample artworks, each viewed, against the calculation of `frameBoxOf` (pose from `artworkPose`, corners projected, scaled to the canvas's box): at most 1.13 px at 1280 × 720, 1.20 px at 1000 × 900 and 1.0 px at 1280 × 500. The projected corners form an upright rectangle for every slot (0 px of skew).
- **The draw-call counter** (an init script around `drawElements`, `drawArrays` and their instanced forms on `WebGL2RenderingContext.prototype`) works in the test browser: 8 calls until the room is shown, 0 in a second at rest.
- **A transparent modal dialog over the room.** The room stays visible. The browser's default `::backdrop` is `rgb(0 0 0 / 0.1)` and darkens the wall from (227, 224, 218) to (203, 201, 195), so the player over the room and the intro set their own backdrop. `element.animate` on `backgroundColor` works on the dialog and on its backdrop (`{ pseudoElement: "::backdrop" }`). Opening the dialog costs no draw call and no frame request.
- **The move.** An `<img>` at natural size with `transform-origin: 0 0`, animated with `element.animate` between `translate(left, top) scale(s)` for the frame and for the story's first place, 600 ms, `ease-in-out`, `fill: "forwards"`: paused through `document.getAnimations()` and set to `currentTime` 0, 300 and 600, its box is the frame, the exact middle and the first place, each 0.000 px off. The first place calculated with `fitView` and `stageSize` is the box of the real player's picture at story time 0 (121.6, 36, 1036.8 × 648), 0 px off. A real run took 631 ms and made 0 frame requests of the kind `countFrames` counts and 0 draw calls.
- **Reduced Motion.** `page.emulateMedia({ reducedMotion: "reduce" })` flips `matchMedia("(prefers-reduced-motion: reduce)")` both ways while the page is open and fires `change`; a test polls for the result, because one reading straight after the call came too early.
- **Touch-only.** A browser context with `hasTouch: true` answers `(any-pointer: fine)` with false and `(any-pointer: coarse)` with true at 1280 px; the default desktop context answers true and false, also at a width of 1000 px.
- **Escape on a modal dialog** (second trial, after the spec review's question): `preventDefault` on the dialog's `cancel` event holds the dialog open for two presses of Escape in a row and no longer for the third (`cancelable` is then false and the browser closes it), however the dialog was opened (a click, Enter, or a script). `preventDefault` on the `keydown` of Escape held it open on every press (four in a row, in the same three cases), and no `cancel` event followed. So the player catches Escape at `keydown`.
- **Not tried:** the dialog over a paused room together (each half was tried alone); T009's browser tests are the first run of both.
- **How the earlier browser tests reach the page** (for T002, T011, T012): `story-player.spec.ts` (38 tests), `story-narration.spec.ts` (40) and `story-reduced-motion.spec.ts` (22, most through a local `openWith`) open through `support.ts`; `exhibition-page.spec.ts` (17), `gallery.spec.ts` (33, of which 25 through a local `openRoom`) and `gallery-no-webgl.spec.ts` (1) call `page.goto` themselves. **Opened narrower than 1024 px** (T012): three tests, all in `story-player.spec.ts`: "should keep the focus region inside the stage with a 5% margin at 1000 x 1200" (declared in a loop over sizes), "should move the picture when the window is resized while paused, without resuming" (1000 × 1200) and "should keep the page behind at its scroll position…" (800 × 300). `gallery.spec.ts` (900 × 900) and `story-reduced-motion.spec.ts` (1000 × 1200) become narrow only after the page is open.

## Tests

- **Vitest**, test-first: `tests/gallery-engine/frame-box.test.ts` (by file import, with `tests/gallery-layout/projection.ts` as the independent check), `tests/web/visit.test.ts`, `tests/web/picture-move.test.ts`, and additions to `tests/web/snapshot.test.ts` and `tests/web/load-snapshot.test.ts`.
- **Playwright**: new files `tests/e2e/visit-story.spec.ts` (Start Story in the room, the two moves, the paused room, the end, two stories), `tests/e2e/visit-grid.spec.ts`, `tests/e2e/visit-reduced-motion.spec.ts`, `tests/e2e/visit-intro.spec.ts`, `tests/e2e/visit-notice.spec.ts` (its touch-only tests stand in a `describe` of their own with `test.use({ hasTouch: true })`, so the tests with a mouse in the same file keep the default context), and additions to `exhibition-page.spec.ts` (unavailable) and `gallery-no-webgl.spec.ts` (the grid). New helpers go into `tests/e2e/support.ts` (the page, the player) or `tests/e2e/gallery-support.ts` (the room); `tasks.md` names per task the helpers that exist.
- **A move is tested without waiting on real time:** the test finds the running animations with `document.getAnimations()`, pauses them, sets `currentTime` to 0, to the middle and to the end, and reads the picture's box each time; it then lets them finish.
- **Draw calls** are counted by an init script around the drawing functions of `WebGL2RenderingContext.prototype`, next to the frame counter in `tests/e2e/support.ts`.
- **Earlier browser tests.** T002 first makes every test reach the page and the story through the helpers of `support.ts`. Later tasks then change those helpers once (the grid for a story from the list, "Enter exhibition", "Continue anyway"), and the tests of "Replay" are rewritten in T008 (the owner's answer). Each such change is listed in its task and goes through the tests review, which compares the changed files with the merged ones.
- **Coverage.** The `.tsx` files, the hooks and `web-gl.ts` run only in the browser, so `pnpm test:coverage` reports them as uncovered; each task's review checks them against the browser tests (`notes.md`, "For the reviewer").

## CLAUDE.md §3

Rule 1: one player; it gains optional props and loses "Replay", for every opener. Rule 2: title and description are rendered as text by React; nothing from a snapshot is executed. Rules 3–5: no Supabase, no database, no API; the page reads static files, and the request check runs in every new state. Rule 6: no pure package changes. Rule 7: `gallery-engine` gains a calculation and two props and no rule about exhibitions; `story-runtime` is not touched, emits nothing new and controls nothing; the page pauses and resumes the room. Rule 8: the story's clock starts in the effect of `Ready`; the moves are the browser's animations awaited by their `finished` promise; no timer. Rule 9: no room data, snapshot version or template changes; the snapshot gains an optional field (the format stays version 1, as in 006, because no snapshot is published before 016). Rule 10: no key.

## Docs touched

`README.md` (under "Checks": what the sample exhibition shows now, and the new sample address). No change to `docs/`: HLD §5, §6.4, §6.7, §9.4 and §12.1 already describe this design.

## Expected size

Hand-written lines; sample JSON is not counted.

| Task | Source | Tests | Files |
|---|---|---|---|
| T001 older source in line | 60 | 0 | 5 |
| T002 browser tests through the helpers | 0 | 150 | 7 |
| T003 unpublished | 40 | 120 | 9 |
| T004 description in the snapshot | 10 | 60 | 6 |
| T005 the frame | 40 | 150 | 3 |
| T006 Reduced Motion on the page | 80 | 220 | 8 |
| T007 the grid view | 150 | 300 | 12 |
| T008 the player: end, language, starting state | 50 | 250 | 9 |
| T009 Start Story and the opening move | 200 | 350 | 11 |
| T010 the closing move | 120 | 350 | 7 |
| T011 the intro | 80 | 200 | 7 |
| T012 the desktop notice | 60 | 180 | 7 |
| T013 the whole visit, README | 5 | 150 | 2 |
| **Total** | **about 900** | **about 2 500** | |
