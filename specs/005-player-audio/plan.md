# Plan 005 — `player-audio`

Spec: [spec.md](./spec.md) · Feature lane: reviewed by the agent `reviewer` (see the "Review log" in [notes.md](./notes.md)).

No new package (see "Dependencies").

## Approach

The layers of 004 stay; each gets one addition:

1. **`packages/story-runtime`** (no DOM): the narration control, which keeps a sound element in line with the clock and passes the element's events to the clock (HLD §6.5, §10: "audio, cleanup" belong to this package), and the Reduced Motion picture as a pure function of story and time. Unit tests in Vitest with a simulated time source and a simulated sound element, written first.
2. **`apps/web/src/ui/`**: the player gets the `<audio>` element, the sound controls, the transcript and the Reduced Motion control. It holds no rule: it creates the element, hands it to the narration control and draws what the runtime calculates. Browser tests (Playwright).
3. **`apps/web/src/timing-check/`**: the timing check, a page of its own that drives the same runtime pieces through a fixed run and measures; how a measurement becomes a verdict is a pure module with unit tests.

| Need | Choice | Why |
|---|---|---|
| Named report types | `NarrationReportType` enum in `packages/story-runtime/src/enums/` (`Playing`, `Seeked`, `TimeUpdate`, `Waiting`; the values stay the audio event names); `clock.ts` compares with it | `.claude/rules/code-conventions.md`; listed in the roadmap's process backlog for the feature that next changes `clock.ts`. T001 |
| Narration control (FR-001–FR-008, FR-010, FR-011) | `createStoryPlayback(story, clock, narration)` in `packages/story-runtime/src/playback.ts`. It takes the clock's commands (`play`, `pause`, `seek`, `restart`), has `read()` for the frame loop and `dispose()` for close. `narration` is a small structural type the browser's `HTMLAudioElement` fits, or `null` | The player talks to one object; a story without narration gets the same object, which then only passes commands through. The element is passed in, so the package needs no DOM and the tests need no browser |
| Events to the clock (FR-003) | Four listeners on the element: `playing`, `seeked`, `timeupdate` → `clock.report` with the type and `currentTime × 1000`; `waiting` → the waiting report. The position is read when the event is handled | HLD §6.5 as written. Trial: in Chromium a seek while playing fires `seeking`, `waiting`, `timeupdate`, `seeked`, `canplay`, `playing` within 6 ms, so the clock holds while the element seeks and continues at `playing`; `timeupdate` comes every 265 ms |
| Starting and silencing (FR-002, FR-006) | In `read()`: after reading the clock, the narration is *wanted* when the reading has a narration position, the status is playing or buffering, and the element has not ended. Wanted and paused → `play()`; before it, `currentTime` is set to the reading's position only when the element stands more than 50 ms from it (T005b, the owner's answer of 2026-12-02: a write is a seek, after which the test browser holds the position for about 80 ms, so a write before every `play()` put that hold into every start and resume; within the tolerance the element starts where it stands and its `playing` report brings the clock to it. 50 ms is half of AC-07's limit for narration and picture in step). Not wanted and not paused → `pause()`. A file that ended stays ended until its `currentTime` is set, so `restart()` moves the element back to position 0 before the rule; the narration then sounds again at `S` after a Replay | One rule, checked once per frame and right after every command; no timer waits for `S` (CLAUDE.md §3 rule 8). `play()` sets `paused` to false at once, so it is called once. A tab in the background gets no frames: a narration that is playing goes on and keeps reporting to the clock by its events; one that should start or stop meanwhile does so at the first reading after the return, at the position of that reading (spec, "Edge cases") |
| Seek (FR-005) | `seek(t)`: `clock.seek(t)`; if the new reading is inside the span, `currentTime = narrationMs / 1000`; then the rule above. `restart()`: `clock.restart()`, `currentTime = 0` whether time 0 is inside the span or not (see the row above), then the rule | The Visitor's seek goes through the control, so the element is moved before any of its events can report its old position. Trial: Chromium's `currentTime` at `seeked` equals the target exactly for MP3 |
| Refused start (FR-010) | The promise of `play()` rejecting with `NotAllowedError` → `clock.pause()`. `play()` of the control calls the element's `play()` in the same call stack, so the Visitor's click counts as the user action | Trial: a never-clicked page rejects with that name; after a click, a `play()` five and eight seconds later is allowed in Chromium. Other rejections (`AbortError` when a pause interrupts) are ignored |
| Close (FR-008) | `dispose()`: remove the four listeners, then `pause()` the element. It does not touch the clock, which the caller created and owns. The player then drops the file: `removeAttribute("src")` and `load()` | Trial: `paused` is true at once, the three calls take 1.4 ms; `load()` fires `abort`, `emptied` and one `timeupdate`, which reach nothing because the listeners are gone first; a download in progress ends as aborted |
| Loading and failure (FR-009) | The player renders `<audio preload="auto">` for a story with narration and becomes ready when the images have loaded and the element has fired `canplay`; an `error` event at any time sets the failed state | Trial: `canplay` and `canplaythrough` arrive within 30 ms of the data; with the first part of the file only, `canplay` still fires and the rest can stall later |
| Waiting text (FR-007) | The frame loop already mirrors the clock's status into React state; status `Buffering` shows a `role="status"` text | The clock decides; the component maps a status to a key |
| Volume and mute (FR-012–FR-014) | `apps/web/src/ui/SoundControls.tsx`: a button with `aria-pressed` and an `<input type="range">` from 0 to 1 in steps of 0.05 with `aria-valuetext` in percent; the player keeps `volume` and `isMuted` in state and writes them to the element | Trial: `volume` and `muted` apply at once; a muted element keeps advancing and reporting. No rule to test without a browser |
| Transcript (FR-015–FR-017) | `apps/web/src/ui/TranscriptPanel.tsx`: a `<section>` named "Transcript" with `tabIndex={0}`, the text in an element with `white-space: pre-wrap`; a button with `aria-expanded` and `aria-controls` in the controls row. The panel lies over the left part of the stage, above the caption and the controls | Plain text through React; the browser scrolls a focused area with the arrow keys |
| Reduced Motion picture (FR-019–FR-022) | `reducedFrameAt(story, timeMs)` in `packages/story-runtime/src/reduced-motion.ts`; the views each scene ends on come from `sceneEndViews(story)`, taken out of `createStoryCanvas` in `canvas.ts` and used by both | A pure function, no GSAP: nothing is tweened but one opacity. `frameAt` and its `Frame` type do not change, so the reviewed canvas tests stay as they are |
| Reduced Motion in the player (FR-018, FR-020) | `apps/web/src/ui/useReducedMotion.ts`: `matchMedia("(prefers-reduced-motion: reduce)")` with its `change` listener, and the Visitor's choice on top; a button with `aria-pressed`. The frame loop asks `reducedFrameAt` instead of `canvas.frameAt` and writes two layers: the scene's still picture, and during a fade the picture of the scene before underneath. A layer is a whole-window box with its own background (T008: the player's colour, so the upper layer covers the picture underneath evenly as it fades in, also where it draws nothing, FR-020) with its clipped artwork image and its archival images, so a `beside` stage fades as a whole. T008: the system's setting is read with `useSyncExternalStore` and the Visitor's choice is a state on top of it; a layer is the component `apps/web/src/ui/PictureLayer.tsx`, used for both pictures (the one underneath `aria-hidden`), and one function of `useStoryPlayer.ts`, `drawPicture`, places a view and overlay in a layer for the moving picture and both stills; the fade is the upper layer's opacity, set per frame to `mix`; the layer underneath is `hidden` outside a fade; a switch is drawn in a layout effect, in the commit that mounts or removes the layer underneath | Trial: Playwright's `emulateMedia` switches the media query and fires `change` at the next frame. The second layer exists only while Reduced Motion is on, so the player of 004 keeps one artwork image otherwise. Drawn in the same commit, the layer underneath is never seen unplaced between the switch and the next frame |
| Narrated sample (FR-028) | `apps/web/public/snapshots/exhibitions/sample-narrated.json` (link `/e/sample-narrated`): the artwork and archival image of the sample, the story of `tests/fixtures/stories/the-chair-by-the-window.json`, and the asset `reference-narration` → `/snapshots/media/the-chair-by-the-window-narration.mp3`. The snapshot format and its check do not change: the narration's asset is resolved through `assets` like an image (004). Since the merge of `main` after 006 the snapshot also names the room, the artwork's place and its gallery image, which 006 requires of every snapshot: the values the sample gives the same artwork (`notes.md`, "Deviations") | `sample-exhibition.json` and every test of 004 stay untouched |
| The sound file | MP3, mono, 44.1 kHz, 64 kbit/s constant, 2 105 frames = 54.988 s, about 440 kB: a 220 Hz tone with a 1 kHz click every second and a 2 kHz click every tenth second. Made once, outside the repo, by a script that writes the samples and encodes them with LAME (`notes.md`, "The sound file") | Trial: MP3 is what makes a mid-file stall testable (a WAV does not start playing from a partial answer), and its length without a header is frames × 1152 / 44100, so 2 105 frames stay within `D` |
| Timing check (FR-023–FR-026) | `apps/web/src/timing-check/TimingCheck.tsx`, shown by `main.tsx` when the address is `/timing-check` (`isTimingCheckPath` in `apps/web/src/timing-check/route.ts`); it reads `sample-narrated.json` through `readSnapshot`, creates the clock, an `Audio` element and `createStoryPlayback`, and runs its steps from one `requestAnimationFrame` loop that compares `performance.now()` with each step's planned time. Every frame it records story time and narration position; `apps/web/src/timing-check/measure.ts` turns the records into rows (`TimingRow`, `TimingVerdict` enums in `apps/web/src/enums/`) | The check measures the same pieces the player uses. A page inside the app needs no second build entry; a static host answers `/timing-check` with the app's page, as it does for `/e/{slug}`. The address is matched by a function of its own in `timing-check/`, not by a new `RouteKind` in `visitor-experience/route.ts`: that module turns an address into an exhibition route, every kind of it is handled inside `ExhibitionPage` (its lookup object needs an entry per kind), and the timing check is no part of the Visitor's exhibition page. `main.tsx` asks `isTimingCheckPath` first and renders `ExhibitionPage` otherwise. The snapshot's loader, which `ExhibitionPage.tsx` had as a private function, moves to `apps/web/src/visitor-experience/load-snapshot.ts`, used by the page and the timing check; nothing else changes in `ExhibitionPage.tsx`, which 006 changes at the same time. The run takes the browser's pieces (sound elements, frames, time, the page's address, a value for the stall address) as one parameter, so `timing-run.ts` is tested without a browser |
| Stall in the browser tests (FR-007, FR-029) | `page.route` on the sound file: the first answer is the file's first 65 536 bytes as a 206 with its `Content-Range`, the browser's next request (`Range: bytes=65536-`) is held until the test lets it go | Trial: Chromium then plays to 8.1 s, fires `waiting`, stands still, and continues within 31 ms of the release; passed 3 of 3. The number of bytes must be a multiple of 32 768 |
| Stall in the four browsers (FR-025) | A step of its own after the main run, started by the tester with its own control once the connection is slowed: the instructions name the browser's network throttling (Chrome, Edge and Firefox developer tools; a rate below the file's 64 kbit/s) and, for Safari, macOS's Network Link Conditioner. The step gives the sound element the file's address with a query that was not used before (`?stall=` and a number), so the browser cannot answer from its cache, plays from `S` for up to 60 s (or until the tester ends it) and measures every wait it sees. "Skip" leaves the row "not measured" | The app has no server of its own to slow a file down, and a tool of the test browser does not exist in the others. The file is about 440 kB and has long finished loading when the main run ends, so only a fresh load can stall. A static host ignores the query. A row that stays "not measured" goes to the owner (FR-027) |
| UI text (FR-030) | New keys under `player.*` and `timingCheck.*` in `apps/web/src/locales/en.json` | `.claude/rules/i18n.md` |
| Older code in line with the rules | T001 (`clock.ts`, `timeline.ts`, `fit.ts`, `canvas.ts`) and T002 (`StoryPlayer.tsx`, `snapshot.ts`, one helper for a story's archival asset ids in `story-schema`, and in `story.ts`, which gets that helper, the run of `if`s in `ruleOf` as a lookup object) and T002b, added by the owner's answer of 2026-12-01 (`StoryPlayer.tsx`: handlers above the effects; the playback logic in the hook `apps/web/src/ui/useStoryPlayer.ts`; where Skip and the keys of the progress bar seek to as pure functions in `apps/web/src/ui/player-seek.ts`, with unit tests) | `.claude/rules/code-conventions.md` and the roadmap's process backlog: each file this feature changes is brought in line by a task of its own first |

### Public API added to `story-runtime`

```ts
enum NarrationReportType { Playing = "playing", Seeked = "seeked", TimeUpdate = "timeupdate", Waiting = "waiting" }

type NarrationElement = {
  currentTime: number; // seconds
  readonly paused: boolean;
  readonly ended: boolean;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};
type StoryPlayback = {
  read(): Reading; // the clock's reading; also starts or silences the narration as the reading asks
  play(): void;
  pause(): void;
  seek(timeMs: number): void;
  restart(): void;
  dispose(): void;
};
function createStoryPlayback(story: Story, clock: StoryClock, narration: NarrationElement | null): StoryPlayback;

function sceneEndViews(story: Story): Rect[]; // the view each scene ends on (004 FR-009 to FR-011)
// a Memory Reveal's archival image at an opacity, null for every other effect; the moving picture gives it the
// tweened opacity and the still one 1, so the object has one home (T007)
function overlayOf(effect: Effect, opacity: number): Overlay | null;

type Still = { view: Rect; overlay: Overlay | null }; // overlay: opacity 1 in a Memory Reveal scene, null otherwise
type ReducedFrame = { still: Still; previous: Still | null; mix: number; caption: string | null };
function reducedFrameAt(story: Story, timeMs: number): ReducedFrame;
```

- `createStoryPlayback` with a story without narration, or with `null`, passes `read` and the commands to the clock and touches no element. The clock is created by the caller and handed in, as the player does today.
- `reducedFrameAt`: `still` is the picture of the scene the time is in (a boundary belongs to the scene that starts there, 003 FR-002). During a fade (`start ≤ time < start + fade`, scenes after the first, `fade = min(1 000, durationMs / 2)`) `previous` is the still of the scene before and `mix = (time − start) / fade`; otherwise `previous` is `null` and `mix` is 1. Times outside the story are limited to it. `caption` as in `frameAt`.
- `Rect`, `Overlay`, `Reading`, `StoryClock`, `Story` are the existing types.

### The timing check's run

Driven by the frame loop; every step ends when its planned time has passed on `performance.now()`. The story is the narrated sample's (`S` = 5 000, `D` = 55 000).

| Step | What happens | What is measured |
|---|---|---|
| start | seek to `S − 1 000`, play; the narration starts by itself at `S` | whether the browser refused (then the row is a "fail", and the check waits for the tester to use "Continue", a user action: it plays on from where the clock stands, measures the narration's first second again as the start row's value, which stays "fail" and "refused" whatever it is, and only then goes on with the other rows); the largest gap in the first second of the narration |
| in step | 10 s undisturbed | the largest gap |
| pause | pause for 3 s, resume, wait 1 500 ms | the narration position's change while paused; its distance, 1 500 ms after resume, from paused position + 1 500 |
| seek | seek to `S` + 20 020, to `S` + 41 000 and back to `S` + 7 500; 1 500 ms each | the largest gap from the moment the narration finished seeking; a seek without a record after it finished seeking, or fewer than three seeks, leaves the row "not measured" |
| close | dispose and drop the file | the time until the narration is silent, checked for 300 ms more. Each check reads the element's `paused` and position; a check is silent when the element is paused **and** its position is not ahead of the check before it (the first check: of the position at close), so a position that fell back to 0 because the file was dropped is silent. The value is the time since close of the first check from which every check is silent, if the last check is at least 300 ms after it; a last check less than 300 ms after it leaves the row "not measured" without a value (the check did not look long enough to see that it stays silent); a narration that never went silent, or sounds again at the last check, is a "fail" without a value |
| stall | after the main run, on the tester's "Measure a stall" (or "Skip"): a new clock, element and control with the file loaded afresh (its address with a `stall` query of a value not used before); play from `S` at the tester's click for up to 60 s, or until the tester ends it; then dispose | only waits after the narration has played once in the step count (the browser reports `waiting` at once for a file not loaded yet, a wait the player never has, since it starts when the file can play); a `waiting` in the same frame as the `playing` before it keeps the wait open. Per wait of the narration: how far the story time moved until it played again, from the story time the frame loop read last **before** the element's `waiting` report (the last picture before the wait) to the story time read on the first frame after its `playing` report |

The **gap** is |story time − (`S` + narration position)|, taken once per frame from one clock reading and the element's `currentTime`. Start and in step count every record of their step, also one taken while the narration was seeking; only the seek row leaves those out. Limits as in FR-024 and FR-025. The page shows `navigator.userAgent`, the rows, and one text area with everything.

## Dependencies

No new package and no change to a version. `packages/story-runtime` and `apps/web` keep their dependencies.

The sound file is made with a tool that is not part of the repo (`notes.md`, "The sound file"): only the `.mp3` is committed.

## Checked against reality (trial of 2026-12-01, scratchpad copy of the repo with its `pnpm-workspace.yaml` and `.npmrc`; test browser chromium-headless-shell 158, started by Playwright with `--mute-audio`, no sound device)

- An `<audio>` element plays in the test browser: `play()` resolves in 10–17 ms after a click; `currentTime` changes every frame; over 10 s it stays within 3.3 ms of elapsed time at the end, the worst single frame 17 ms off.
- After a first `play()`, a resume or a seek, `currentTime` stands almost still for about 100 ms and then runs at normal speed; at the `playing` event after a resume it reads 76–92 ms ahead of the paused position, and the net change over 1.5 s is −17 to +13 ms. So right after a start the clock, running on from the `playing` report, can be up to about 100 ms ahead until the next `timeupdate`. This is what the timing check measures in the real browsers; the browser tests here use wider limits (HLD §13.1).
- Pause: `currentTime` is the same right after `pause()` and 3 s later (0 ms).
- Seek, stall, close, volume, mute and the reduced-motion media query behave as the table above says.
- Playwright runs `page.evaluate` and locator assertions as a user action in Chromium, so a browser test cannot produce a refused start; FR-010 is tested without a browser (a simulated element whose `play()` rejects).
- Firefox and WebKit builds for Playwright download into this container but do not start (system libraries are missing), so the four-browser run cannot be done from here (spec, "Assumptions").
- Safari, from its documentation and not tested: `play()` is expected to be refused unless it comes from the user action itself. Then FR-010 applies (the story pauses at `S` and "Play" starts it), and the timing check's first row says so.

## Tests

- **Vitest**, test-first (CLAUDE.md §4): `tests/story-runtime/playback.test.ts` with `tests/story-runtime/simulated-audio.ts` (a sound element on simulated time: it can start late, wait for data, end, refuse to start, and fires the element's events; how a narration keeps its position on simulated time is already written in `tests/story-runtime/simulated-narration.ts`, and the new helper uses that part, taken out into a function both share, instead of writing it again); `tests/story-runtime/reduced-motion.test.ts`; `tests/story-schema/` for the archival asset ids; `tests/web/snapshot.test.ts` (the narrated sample), `tests/web/timing-measure.test.ts`, `tests/web/timing-route.test.ts`, `tests/web/timing-run.test.ts` (the run on simulated frames, time and sound elements), `tests/web/load-snapshot.test.ts`, `tests/web/narrated-sample.test.ts`.
- **Playwright**: `tests/e2e/story-narration.spec.ts` (narration, sound controls, transcript, the scenario of FR-029), `tests/e2e/story-reduced-motion.spec.ts`, `tests/e2e/timing-check.spec.ts`. They read what a Visitor sees and, for the sound, the `<audio>` element's `currentTime`, `paused`, `volume` and `muted`. Limits are wider than AC-07's: 250 ms where the spec says 100, 150 ms where it says 50.
- **The frame counter** that `tests/e2e/story-player.spec.ts` has inline (an init script around `requestAnimationFrame`, and `rafCalls`) moves to `tests/e2e/support.ts` as `countFrames(page)` and `frameCalls(page)` in T004, because the new spec files need it too; 006 plans the same move with the same names. In `story-player.spec.ts` only the place of that helper changes.
- **The tests of 004 and 003b** are otherwise not changed, with one exception in T001: where a test or test helper writes a narration report's type as a string (`tests/story-runtime/narration.test.ts`, `narration-position.test.ts`, `simulated-narration.ts`), the string becomes the enum member, because a string no longer fits the type. No expectation changes; the tests review compares them with the merged ones.
- **Coverage.** The `.tsx` files run only in the browser and show as uncovered in `pnpm test:coverage`; reviews check them against the browser tests (`notes.md`, "For the reviewer").

## CLAUDE.md §3

Rule 1: the narration control and the Reduced Motion picture live in `story-runtime` and the controls in the shared player, so the editor's preview gets them unchanged. Rule 2: the transcript is rendered as text by React; nothing from a story is executed. Rules 3–5: no Supabase, no database, no API; the sound file is a static file. Rule 6: `story-schema` gains one pure helper. Rule 7: `story-runtime` gets no network call (the element is created and loaded by the app) and no gallery. Rule 8: the narration is started by the frame's reading of the one clock; the timing check's steps are read from the same frame loop; no `setTimeout`. Rule 9: nothing published exists. Rule 10: no key.

## Docs touched

`README.md` ("Checks": the narrated sample's link, the timing check's address and how to run it in a browser). `docs/HLD.md` §6.7, by the owner's answer of 2026-12-01 (`notes.md`): in the table's "Motion" row, "each scene shows the effect's final view" gets the addition "(a Memory Reveal shows its archival image for the whole scene)"; done in T007. No other line of `docs/` is touched. If the four-browser results are a "go", the sentence in HLD §11 "Chromium only until the browser spike of ROADMAP feature 005" and the go/no-go in HLD §6.5 and ADR-010 can be updated; that is the owner's decision with the results (FR-027), not part of this plan.

## Expected size

Hand-written lines; the sample JSON and the sound file are not counted.

| Task | Source | Tests | Files |
|---|---|---|---|
| T001 `story-runtime` in line with the rules | 40 | 20 (changed) | 10 |
| T002 the player in line with the rules | 40 | 30 | 6 |
| T002b the player's logic in a hook | 60 (new lines; about 150 moved) | 60 | 4 |
| T003 narration control | 90 | 330 | 4 |
| T004 the player plays the narration | 90 | 260 | 9 |
| T005 timing check | 260 | 240 | 12 |
| T006 transcript | 60 | 110 | 5 |
| T007 Reduced Motion picture | 60 | 200 | 5 |
| T008 Reduced Motion in the player | 140 | 180 | 6 |
| T009 volume, mute and the full scenario | 70 | 160 | 5 |
| **Total** | **about 850** | **about 1 530** | **about 50** |
