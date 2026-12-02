# Tasks 005 — `player-audio`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

The first commit on branch `005-player-audio` holds `spec.md`, `plan.md`, this file and `notes.md`.

**The go/no-go (FR-027).** After T005 the timing check is handed to the owner, who runs it in the four browsers on macOS. T006 to T008 (transcript, Reduced Motion) do not depend on how the narration is timed and go on meanwhile. T009 (volume and mute, which act on the sound element) and the pull request wait for the results. If a browser misses a limit, work stops and the owner decides.

## Before the feature: older code brought in line

- [x] **T001** `logic` `story-runtime` follows `.claude/rules/code-conventions.md` where this feature changes it: the narration report types are the enum `NarrationReportType` and `clock.ts` compares with its members; the booleans of `clock.ts` are named `isPlaying`, `isFinished`, `isStalled`; `clamp` lives in one module and replaces the inline `Math.min(Math.max(…))` in `clock.ts` and `timeline.ts`; the choice of a scene's end view in `canvas.ts` is a `switch` that covers every effect type. No behaviour changes.
  Tests: none is added. The behaviour is pinned by the merged tests of `tests/story-runtime/` (`clock.test.ts`, `narration.test.ts`, `narration-position.test.ts`, `timeline.test.ts`, `fit.test.ts`, `canvas.test.ts`, `canvas-timers.test.ts`), which must pass. Changed, and reviewed for it: where `narration.test.ts` and the helper `simulated-narration.ts` write a report's type as a string, the string becomes the enum member; no expectation and no other line changes (`narration-position.test.ts` sends no report and stays as merged).
  Files: `packages/story-runtime/src/enums/narration-report-type.ts`, `packages/story-runtime/src/enums/index.ts`, `packages/story-runtime/src/clock.ts`, `packages/story-runtime/src/timeline.ts`, `packages/story-runtime/src/fit.ts`, `packages/story-runtime/src/clamp.ts`, `packages/story-runtime/src/canvas.ts`, `tests/story-runtime/narration.test.ts`, `tests/story-runtime/simulated-narration.ts`
  No FR (roadmap "Process backlog"; `.claude/rules/code-conventions.md`, "older code is brought in line by a task of its own") · AC-13

- [x] **T002** `logic` The player follows `.claude/rules/`: `StoryPlayer` is an arrow function assigned to a `const`; its handlers are named `handleXxx`; the ids of a story's archival images come from one helper, `archivalAssetIds(story)` in `story-schema`, used by the player and by the snapshot check, which had its own copy and still adds the narration's asset on top (it checks every asset a story names); in `story.ts`, which gets the helper, the run of `if`s in `ruleOf` becomes a lookup object. No behaviour changes.
  Tests (`tests/story-schema/asset-ids.test.ts`; new, because the helper is a new export):
  - A story with two Memory Reveal scenes on two assets and scenes of the other two effects gives the two ids in scene order.
  - Two Memory Reveal scenes on the same asset give the id once.
  - A story without a Memory Reveal gives an empty list; the narration's asset is not in the list.
  - The behaviour of the player, of the snapshot check and of `ruleOf` is pinned by the merged tests, which must pass unchanged: `tests/e2e/story-player.spec.ts`, `tests/e2e/exhibition-page.spec.ts`, `tests/web/snapshot.test.ts` (among them "should reject a narration asset that assets does not hold"), and `tests/story-schema/validate.test.ts` and `format.test.ts` (the rule each error names).
  - Pins added before the change (`tests/story-schema/error-rules.test.ts`; they pass already, because the behaviour exists: the tests phase found that no merged test would fail if `ruleOf` named another rule in these cases, and `format.test.ts` checks no rule name): a fault inside a narration field (`startAtMs` of −1; no `assetId`) names the rule `narration`; `scenes` that is not a list names `format`; a scene with an empty `id` names `scene-id`; an effect with a field the format does not define names `format`; an input whose `schemaVersion` reads 1 the first time and 2 the second (a getter: `migrate` reads it once, the schema again) names `schema-version`.
  - One more pin, in `tests/web/snapshot.test.ts` (a new test; it passes already): a narrated story whose narration asset `assets` holds and whose Memory Reveal asset it does not hold is refused as a missing asset. Without it, a check that looked at the narration's asset instead of the archival ones would pass every test.
  - The helper that reads a test story through `parseStory` and returns it typed has one home, `tests/story-schema/read-story.ts`: the new tests use it, and `tests/story-runtime/stories.ts`, which had it as a private function, imports it (no test of `tests/story-runtime/` changes).
  Files: `packages/story-schema/src/story.ts`, `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/visitor-experience/snapshot.ts`, `tests/story-schema/asset-ids.test.ts`, `tests/story-schema/error-rules.test.ts`, `tests/story-schema/read-story.ts`, `tests/story-runtime/stories.ts`, `tests/web/snapshot.test.ts`
  No FR (as T001) · AC-13

- [x] **T002b** `logic` The player's logic in a hook (added by the owner's answer of 2026-12-01, `notes.md`): in `StoryPlayer.tsx` the order inside the component is state and hooks, handlers, effects, the return; the playback logic (the states, the three effects, the frame loop and what the handlers do to the clock) moves into the custom hook `useStoryPlayer` in `apps/web/src/ui/useStoryPlayer.ts`, so that the component reads as markup (`.claude/rules/react.md`, "Components" and "Hooks"). What the hook decides without the DOM becomes pure functions in `apps/web/src/ui/player-seek.ts`, tested on their own (`react.md`, "Tests"); the hook itself only wires state, effects and the clock, and is tested through the player in the browser, because the repo has no tool that runs a hook outside one. The `useMemo` around the list of archival ids is kept only if the hook's image-loading effect needs a stable list, with that reason in a comment, and removed otherwise. No behaviour changes, and the player's props stay as they are.
  Tests (`tests/web/player-seek.test.ts`, new; on the reference timing: scenes of 15 000, 25 000 and 25 000 ms):
  - `skipTargetMs(story, sceneIndex)`: from scene 0 → 15 000; from scene 1 → 40 000; from the last scene → 65 000 (the story's length); a story of one scene → its length.
  - `keySeekTargetMs(key, timeMs, lengthMs)`: `ArrowRight` at 10 000 → 15 000; `ArrowLeft` at 10 000 → 5 000; `ArrowLeft` at 2 000 → −3 000 and `ArrowRight` at 63 000 → 68 000 (the clock limits a seek to the story, 003 FR-007; the function does not); `Home` → 0; `End` → the length; any other key (`ArrowUp`, `PageDown`, `a`, `Enter`, `""`) → `undefined`; a key named like an object property (`constructor`, `__proto__`, `toString`) → `undefined`.
  - Added after the code (code review): `isSeekKey(key)` says whether a key seeks: yes for `ArrowLeft`, `ArrowRight`, `Home` and `End`; no for the other keys of the list above and for the keys named like an object property. The component asks it before it stops the browser's own handling of the key, so the hook's `seekWithKey` only seeks.
  - The behaviour of the player is pinned by the merged browser tests, which must pass unchanged: every test of `tests/e2e/story-player.spec.ts` (opening, loading and failure, the frame loop, play and pause, seek, skip, the end and replay, close and focus, resize, the request check) and of `tests/e2e/exhibition-page.spec.ts`.
  Files: `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/ui/useStoryPlayer.ts`, `apps/web/src/ui/player-seek.ts`, `tests/web/player-seek.test.ts`
  No FR (as T001) · AC-09 (the one player the editor will reuse stays one piece)

## US1 — Hear the story

- [x] **T003** `logic` Narration control: `createStoryPlayback` in `story-runtime`.
  Tests (`tests/story-runtime/playback.test.ts`, with a simulated sound element in `tests/story-runtime/simulated-audio.ts` that runs on the same simulated time as the clock; stories from `tests/story-runtime/stories.ts`: `referenceTiming` (`S` 5 000, `D` 55 000), `withoutNarration`, `narrationFromZero`, `narrationToEnd`):
  - Lead-in: after `play()` and readings up to 4 999 ms the element was never played and is paused.
  - Start at `S`: the first reading at or after 5 000 ms sets the element's position to the reading's narration position and plays it, once; further readings do not call `play()` again.
  - Events reach the clock: after the element reports `playing`, `timeupdate` and `seeked` at a position `P`, the next reading's time is `S + P` (003b FR-003); after `waiting` the status is buffering and the time stands still while simulated time passes; after `playing` it continues from `S + P`.
  - In step: the element running 60 ms behind for 1 s: after its next `timeupdate` the gap is 0; before it the gap was at most 100 ms.
  - Pause inside the span: the element is paused in the same call; after 10 minutes of simulated time `play()` plays it from the same position: the position moved 0 ms (limit 50, AC-07, written in the test) and the reading's narration position equals the element's.
  - Seek inside the span while playing (to 30 000): the element's position is 25 s in the same call, it keeps playing; after `seeked` and `playing` the gap is 0 (limit 100, AC-07). Seek while paused (to 20 020): position 15.02 s, the element stays paused; `play()` starts it there.
  - Seek out of the span (to 2 000 and to 62 000) while playing: the element is paused in the same call. Seek from the lead-in into the span while playing: positioned and played.
  - The span's end: a reading at 60 000 ms pauses an element that is still playing (file longer than `D`); an element that ended at 54 988 ms is not played again by the readings up to 60 000 ms, and the clock runs on to the story's end.
  - The story's end and replay: at 65 000 ms the element is paused; `restart()` gives time 0, the element stays paused until a reading at `S`, then plays from position 0. With `narrationFromZero`, `restart()` positions the element at 0 and plays it in the same call.
  - `narrationToEnd`: when the element reports its last position the clock finishes, its listener is called once, and the element is paused at the next reading.
  - A refused start: an element whose `play()` rejects with `NotAllowedError` leaves the clock paused at its time once the rejection has been handled; a later `play()` on the control calls the element's `play()` in the same call and, with an element that now accepts, the story goes on. A rejection with `AbortError` does not pause the clock.
  - Close: `dispose()` pauses the element in the same call and removes its four listeners; events the element fires afterwards (`timeupdate`, `playing`, `waiting`) change no reading; no timer exists at any point (`vi.getTimerCount()` is 0 with fake timers).
  - Without narration (`withoutNarration`, and any story with `null` for the element): `read()` equals the clock's reading and every command has the clock's effect; with `withoutNarration` and an element given, the element is never touched.
  - No readings for a while (a tab in the background): with no reading from 3 000 ms to 25 000 ms of a playing story, the element is not started meanwhile; the first reading after it positions the element at 20 s and plays it. With no reading while the narration plays, its `timeupdate` reports still move the clock (the reading after 10 s without frames has the element's position). With no reading across the span's end (an element still playing at 61 000 ms), the first reading pauses it.
  - Seek while the clock is buffering: the element is moved, and after `playing` the story continues from the target.
  - Pause while buffering: the element is paused; its `playing` report does not resume the story.
  Files: `packages/story-runtime/src/playback.ts`, `packages/story-runtime/src/index.ts`, `tests/story-runtime/playback.test.ts`, `tests/story-runtime/simulated-audio.ts`, `tests/story-runtime/simulated-narration.ts` (its position keeping becomes a function the new helper shares; the merged tests that use it stay as they are)
  FR-001 (no sound without narration), FR-002–FR-006, FR-008, FR-010, FR-011 · SC-001 · AC-06, AC-07, AC-13

- [x] **T004** `logic` The player plays the narration: the narrated sample with its sound file; the player's sound element, loading and failure, the waiting text, close.
  Tests (`tests/web/snapshot.test.ts`, new tests only; `tests/e2e/story-narration.spec.ts`, on `/e/sample-narrated` at 1280 × 720; "the element" is the dialog's `<audio>`; "the gap" is |progress − (5 000 + `currentTime` × 1000)|):
  - Helpers moved, nothing else changed in `tests/e2e/story-player.spec.ts`: its inline frame counter (the init script around `requestAnimationFrame`, and `rafCalls`) becomes `countFrames(page)` and `frameCalls(page)` in `tests/e2e/support.ts`; its helpers that the new spec needs too move there unchanged in shape, so each is written once: `dialogOf`, `sliderOf`, `toolOf`, `artworkOf`, `transformOf(locator)`, `openPage(page, path)` and `startStory(page, path)` (the page's path a parameter, the sample of 004 by default), with the constants `TITLE` and `CAPTION_1`. Both spec files import them; in `story-player.spec.ts` only the definitions go, the import grows and the calls of the frame counter take its new name. Every test of `story-player.spec.ts` stays as merged and passes.
  - Unit: `sample-narrated.json` passes `readSnapshot`; its story equals the reference story fixture as a whole (scenes, narration, transcript); `assets` resolves `reference-narration` and the archival image to addresses under `/snapshots/media/`; it names the same artwork image as the sample of 004.
  - The narrated sample's page shows the artwork and "Start Story"; the sound file is requested only after "Start Story".
  - Lead-in: with the progress below 4 000 ms the element is paused at position 0.
  - Start: after a seek to 4 500 ms while playing, within 2 s the element is not paused and its position grows; over the next 2 s, sampled every 100 ms, the gap stays below 250 ms and both values grow.
  - Pause: the control reads "Play", the element is paused, and progress and position are equal in two readings 1 500 ms apart; after resume the position is at most 150 ms from the paused one at the first reading where the element plays again, and the gap is below 250 ms 1 s later.
  - Seek while playing to 30 000 ms: within 1 s the position is between 25.0 and 25.6 s, the element plays, the gap is below 250 ms; seek while paused to 20 020 ms: the position is 15.02 s (±0.05), the element stays paused.
  - Seek out of the span (to 2 000 ms and to 62 000 ms): the element is paused.
  - Skip from scene 1: the progress is at the second scene's start (15 000 ms, at most 300 ms later) and the position 10 s (same tolerance).
  - The end: when the story has ended ("Replay"), the element is paused; "Replay" then a seek to 4 800 ms: the element plays again from the start of its file (position below 1.5 s after 1 s).
  - Stall: with the sound file answered in two parts (plan, "Stall in the browser tests"), playing from 11 000 ms: at about 13.1 s of story time the dialog shows "Loading…" (found by its role `status`), the control still reads "Pause", and progress, position and the artwork's transform are equal in two readings 1 s apart; when the test releases the rest, the text goes away and progress and position grow again with a gap below 250 ms.
  - Close while playing: the dialog is gone, no `<audio>` element is left in the page, and the frame count does not grow in the 500 ms after close. Close while the sound file's answer is held back ("Loading story…" is shown, the progress is 0): the held request ends as aborted and no request for the file follows.
  - While the sound file's answer is held back the story does not start; let through, it starts near 0.
  - A sound file request the test aborts: "This story cannot be played", the close control works, the progress stays 0. A sound file answered with status 404: the same.
  - The file fails during the story: with the sound file answered in two parts and the request for the rest answered with a server error (status 500) by the test once the narration waits, the dialog shows "This story cannot be played", the picture, the play control and the first scene's caption (shown before the failure) are gone, the progress bar reads 0, no sound element plays, and the close control works.
  - The sample of 004 (`/e/sample-exhibition`): the dialog has no `<audio>` element, and no request goes to a sound file.
  - Every request of a run through start, pause, seek and close is a GET to the page's own site.
  Files: `apps/web/public/snapshots/exhibitions/sample-narrated.json`, `apps/web/public/snapshots/media/the-chair-by-the-window-narration.mp3`, `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/ui/useStoryPlayer.ts` (the player's logic since T002b), `apps/web/src/enums/player-status.ts`, `apps/web/src/locales/en.json`, `README.md`, `tests/web/snapshot.test.ts`, `tests/e2e/story-narration.spec.ts`, `tests/e2e/support.ts`, `tests/e2e/story-player.spec.ts` (the frame counter moves out, see above)
  FR-001–FR-009, FR-028, FR-030 · AC-06, AC-07, AC-11, AC-14

## US2 — Decide whether the timing approach holds

- [ ] **T005** `logic` The timing check: its page at `/timing-check`, the run, the measurements and their verdicts.
  Tests (`tests/web/timing-route.test.ts`, `tests/web/timing-measure.test.ts`, `tests/e2e/timing-check.spec.ts`):
  - `isTimingCheckPath`: `/timing-check` and `/timing-check/` → yes; `/`, `/timing-check/x`, `/e/timing-check`, `/Timing-Check`, `/timing-check.html` → no.
  - The largest gap of a list of records (story time, narration position, `S`): 0 for records in step; 101 for one record 101 ms apart among others at 20 ms, whichever side is ahead; an empty list is "not measured".
  - Verdicts, each limit as the spec writes it: a gap of 100 → pass, 100.5 → fail (start, in step, seek); a pause value of 50 → pass, 51 → fail, taking the larger of "moved while paused" and "distance from an unbroken continuation"; close 200 → pass, 201 → fail; a stall of 100 → pass, 101 → fail, with several waits the largest counts; no wait seen, or the step skipped → "not measured"; a refused start makes the start row "fail" whatever its gap, and the row says that the browser refused.
  - The seek row takes the largest gap of its three seeks and counts only records after the narration finished seeking.
  - The text to copy holds the browser's description and one line per row with value, limit and verdict; a "not measured" row has no value.
  - Browser: `/timing-check` shows a heading, the instructions and a "Start" control; `/e/sample-exhibition` is unchanged and `/timing-check/x` shows "Page not found".
  - Browser: after "Start" the main run finishes by itself within 40 s; the rows start, in step, pause, seek and close each show a number and a limit; with wider limits than the page's own (gaps below 250 ms, pause below 150 ms, close below 500 ms) every number is inside; then the page offers "Measure a stall" and "Skip"; after "Skip" the stall row reads "not measured"; the browser's description is shown and the text to copy contains every row.
  - Browser: "Measure a stall" requests the sound file again at an address the page has not used before (the same path with a `stall` query), although the file was loaded in the main run; with that request answered in two parts by the test, the step measures one wait and shows a number, and ends when the test uses its "End" control.
  - Browser: after the run no frame is requested, the sound element is paused, and every request was a GET to the page's own site.
  Files: `apps/web/src/timing-check/route.ts`, `apps/web/src/timing-check/measure.ts`, `apps/web/src/timing-check/TimingCheck.tsx`, `apps/web/src/main.tsx`, `apps/web/src/enums/timing-row.ts`, `apps/web/src/enums/timing-verdict.ts`, `apps/web/src/enums/index.ts`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `README.md`, `tests/web/timing-route.test.ts`, `tests/web/timing-measure.test.ts`, `tests/e2e/timing-check.spec.ts`
  FR-023–FR-026, FR-029 (the timing check's run), FR-030 · SC-003 · AC-07, AC-11
  After this task: hand-over to the owner with the address, the steps and where to paste the results (FR-027, SC-002).

## US4 — Read instead of listening

- [ ] **T006** `logic` Transcript: the control and the panel.
  Tests (`tests/e2e/story-narration.spec.ts`):
  - On the narrated sample a button "Transcript" is in the controls, not expanded (`aria-expanded="false"`); a click shows a region named "Transcript" whose text is the story's transcript, and the button is expanded; a second click hides it.
  - With the keyboard alone: Tab reaches the button, Enter shows the region and Space hides it; Tab from the button reaches the region when shown; the button shows a focus outline.
  - While shown: the progress keeps growing, the caption of the current scene is shown and is not covered (the element at the caption's centre is the caption), and the controls are not covered (the element at the centre of "Pause" is that button).
  - The captions at 2 000, 20 000 and 50 000 ms are the same with the transcript shown as with it hidden.
  - A story (served by the test) whose transcript has two paragraphs separated by a line break and contains `<img src=x onerror="window.__hit=1">`: both paragraphs are shown on separate lines, the markup literally, the page has no such `img` and `window.__hit` is not set.
  - A long transcript (served by the test, 200 lines): the region scrolls (its scroll height is above its height; after End on the focused region its scroll position is above 0), and it does not reach over the caption or the controls.
  - The sample of 004 (no transcript): no "Transcript" button. A story (served by the test) with a transcript and no narration: the button is there.
  Files: `apps/web/src/ui/TranscriptPanel.tsx`, `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `tests/e2e/story-narration.spec.ts`
  FR-015–FR-017, FR-030 · AC-08 (transcript)

## US5 — Watch without motion

- [ ] **T007** `logic` The Reduced Motion picture: `reducedFrameAt` and `sceneEndViews` in `story-runtime`.
  Tests (`tests/story-runtime/reduced-motion.test.ts`, with `referenceTiming` and small stories written in the test, each read through `parseStory`):
  - `sceneEndViews` of the reference story: the region, the region again (Memory Reveal holds), the whole artwork; they equal `frameAt` of a story canvas at each scene's end, value for value.
  - First scene (Cinematic Focus), at 0, 1, 7 000 and 14 999 ms: the still's view is the region, no overlay, `previous` is `null`, `mix` 1, the first caption.
  - Second scene (Memory Reveal, `beside`): at 15 000 ms `previous` is the first scene's still and `mix` 0; at 15 500 ms `mix` 0.5; at 16 000 ms and after, `previous` is `null` and `mix` 1; the still's view is the region and its overlay names the scene's asset and placement with opacity 1, at every tested time of the scene including its last millisecond.
  - Third scene (Final Reveal): at 40 000 ms `previous` is the second scene's still with its overlay; from 41 000 ms the still alone, view the whole artwork, no overlay.
  - A scene of 1 200 ms after another: the fade lasts 600 ms (`mix` 0.5 at 300 ms, `previous` `null` at 600 ms). A scene of 2 000 ms: 1 000 ms.
  - Memory Reveal as the first scene: the view is the whole artwork with the overlay at opacity 1 from time 0, no `previous`.
  - Two Cinematic Focus scenes in a row: the second scene's `previous` has the first region, its still the second.
  - Two Memory Reveal scenes in a row on two assets: during the second scene's fade `previous` has the first asset's overlay at opacity 1 and the still the second asset's; after the fade only the second is left (the exception to 004 FR-012 that FR-020 names).
  - `docs/HLD.md` §6.7 (no test; the owner's answer of 2026-12-01): the "Motion" row of the table says that a Memory Reveal shows its archival image for the whole scene.
  - Captions: the scene's own caption from its start, `null` for a scene without one, also during the fade.
  - Times below 0 and beyond the end give the frames at 0 and at the end; at the end the still is the last scene's, without `previous`.
  - Seek equals playback (SC-004): the frames at 14 times across scenes, boundaries and fades are the same taken in rising, falling and shuffled order.
  - The result is a new object each time and the story is not changed; the merged tests of `canvas.test.ts` pass unchanged.
  Files: `packages/story-runtime/src/reduced-motion.ts`, `packages/story-runtime/src/canvas.ts`, `packages/story-runtime/src/index.ts`, `tests/story-runtime/reduced-motion.test.ts`, `docs/HLD.md`
  FR-019, FR-020, FR-021 (seek equals playback), FR-022 · SC-004 · AC-08, AC-13

- [ ] **T008** `logic` Reduced Motion in the player: the control, the system setting, the two layers.
  Tests (`tests/e2e/story-reduced-motion.spec.ts`, on `/e/sample-exhibition` at 1920 × 1080 unless said; the system setting through Playwright's `reducedMotion`):
  - With the system setting on, the story opens with the button "Reduced motion" pressed (`aria-pressed="true"`); with it off, not pressed.
  - On: at 2 000 ms and at 12 000 ms of scene 1 (paused, set through the progress bar) the artwork's transform is the same, and it equals the transform that the moving mode shows at the scene's end (14 999 ms); while playing for 1 500 ms inside scene 1 the transform does not change and the progress grows.
  - On, scene 2 at 20 000 ms and at 39 000 ms: the archival image is fully visible (opacity 1), in the right part of the window, at the same box at both times; the artwork's clip is the left 60%.
  - On, the fade: at 15 500 ms two pictures are in the dialog, the upper one (scene 2's, with the archival image) at opacity 0.5 over the fully visible picture of scene 1; at 16 000 ms one picture is left; the boxes of both pictures are the same at 15 200 and 15 800 ms (nothing moves during the fade).
  - Off: the dialog has one artwork image (the check of 004 holds).
  - The control with the mouse during playback: pressing it at about 7 000 ms changes the transform to the region's at once and does not change the progress by more than the time that passed; pressing it again brings back a transform between the start and the region's. With the keyboard: Tab reaches it, Space and Enter switch it, it shows a focus outline.
  - The system setting changed while the story is open (through `emulateMedia`): the button follows; after the Visitor has used the button, a change of the system setting does not move it.
  - A new opening of the player starts from the system setting again.
  - Captions and progress with Reduced Motion on: the captions at 2 000, 20 000 and 50 000 ms are those of the moving mode; skip, the arrow keys and Home and End on the progress bar give the same progress values as in the moving mode.
  - Seek equals playback: paused at 15 500 ms reached from 0 and from 30 000 ms, the opacities and transforms of both pictures are equal.
  - Resize to 1000 × 1200 while paused in scene 1: the focus region is inside the window with its 5% margin and 900 px wide (004 FR-013 holds for the still picture).
  - On the narrated sample: with Reduced Motion on, while playing from 6 000 ms for 2 s the sound element's position grows and the gap stays below 250 ms.
  Files: `apps/web/src/ui/useReducedMotion.ts`, `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `tests/e2e/story-reduced-motion.spec.ts`, `tests/e2e/support.ts`
  FR-018–FR-021, FR-030 · AC-08 (Reduced Motion), AC-14

## US3, US6 — Volume, mute and the whole scenario (after the go, FR-027)

- [ ] **T009** `logic` Volume and mute; the scenario of FR-029.
  Tests (`tests/e2e/story-narration.spec.ts`):
  - On the narrated sample the controls have a button "Mute" (not pressed) and a slider "Volume" at 100%; the element's `volume` is 1 and `muted` false.
  - The slider set to 0.3 with the mouse: the element's `volume` is 0.3 at once while playing, and again when changed while paused; its `aria-valuetext` reads "30%".
  - With the keyboard: Tab reaches both; Left on the focused slider lowers the volume by 0.05 and Right raises it, not below 0 or above 1; Space and Enter on "Mute" switch it; both show a focus outline.
  - Mute: the button is pressed and named "Unmute", the element's `muted` is true and its `volume` unchanged; while muted for 2 s of playing, position and progress grow and the gap stays below 250 ms; the captions at 20 000 and 50 000 ms are those shown without mute. Unmute: `muted` false, the volume as set before.
  - Volume 0 without mute: `volume` 0, `muted` false, the story goes on. Mute and unmute at volume 0: `muted` is false again and `volume` is still 0.
  - Mute, then a seek and a pause and resume: the element stays muted.
  - A new opening of the player starts at volume 1, not muted.
  - The sample of 004: neither control is in the dialog.
  - The scenario of FR-029 in one test: open `/e/sample-narrated`, start, see the narration start at `S` and story time and position grow together, pause and see both still, seek inside the span and see both at the target, mute, show the transcript and read its text, turn Reduced Motion on and see a still picture that differs from the moving one, close, see no `<audio>` element and no frame requested, and every request a GET to the page's own site.
  Files: `apps/web/src/ui/SoundControls.tsx`, `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/locales/en.json`, `apps/web/src/styles.css`, `tests/e2e/story-narration.spec.ts`
  FR-012–FR-014, FR-029 (the scenario), FR-030 · SC-003 · AC-06, AC-08, AC-14

## The record (FR-027)

Not a task for an agent: the owner's results of the timing check in the latest Chrome, Edge, Firefox and Safari on macOS go into `notes.md` ("Timing check results") and the pull request, with the owner's decision.
