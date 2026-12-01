# Notes 005 — `player-audio`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 7 / 1 / 0 / 5 | All taken up. Needs-owner: a Memory Reveal in Reduced Motion differs from the literal "final view" of the issue and HLD §6.7 → answered by the owner ("Owner's answers"), FR-019 stands, HLD §6.7 gets one addition in T007. Should-fix: a tab in the background (no frames) would never start the narration (edge case reworded: it starts at the first frame after the return; tests in T003); a refused start passed the go/no-go (it now fails the start row, FR-024); the stall row could never be measured with a file already loaded (a step of its own that loads the file afresh, FR-025); `ruleOf` in `story.ts` not brought in line (added to T002); a second way to match routes (kept, with the reason in `plan.md`: back to the reviewer in round 2); the crossfade against 004 FR-007 and FR-012 (the exception named in FR-020, the edge case and a test for two Memory Reveals in a row); no test for a file that fails during the story (added to T004). Nits fixed: the status role, T002's wording on the narration's asset, `simulated-audio.ts` shares the position keeping of `simulated-narration.ts`, the sound's description, unmute at volume 0. Also, from the review of 006: the frame counter moves to `tests/e2e/support.ts` (T004) | reviewer 95 957 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 2 | None open. The reviewer accepted the kept finding (the timing check's address is matched outside `route.ts`) with the reason now in `plan.md`. Two nits on the fixes, not put into the files after the last round (see "Known limits"): SC-005 says the browser tests of 004 pass "unchanged" although T004 moves the frame counter out of `story-player.spec.ts`; both features move that helper, so the second to merge gets a conflict in two test files | reviewer 114 292 (same agent continued; the count includes round 1) |
| T001 tests | 1 | PASS | 0 / 0 / 0 / 0 / 2 | None open. No test added; in two merged test files the report types became enum members, and the reviewer compared them with the merged ones: no expectation, name or other line changed, and every part the code will touch has a pinning test. Nits: `tasks.md` named `narration-position.test.ts` as changed, but it sends no report (see "Deviations"); an inline clamp in `simulated-narration.ts` (for T003, which reworks that helper). Staged blobs: `narration.test.ts` 3cec381, `simulated-narration.ts` 46fa44f | implementer 65 327 · reviewer 58 307 |
| T001 code | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None. Every changed file of `story-runtime` has all its lines and branches run; the reviewer named the pinning test for three key lines | implementer 78 942 (continued) · reviewer 50 092 |

## State (2026-12-01)

Started from issue #18 (`ready`, opened by the owner) on `origin/main` at `d07e3e1`, in parallel with 006 `gallery-3d` (issue #19). "Depends on" 003b and 004 are merged (PR #48, PR #47). No new package.

## Decisions of the lead

Taken while drafting (2026-12-01). Each is also an "Assumption" in `spec.md`, so the owner can overturn it.

- **A second sample, `sample-narrated`, carries the reference story with its narration; the sample of 004 stays silent.** The merged browser tests of 004 set the story time through the progress bar and expect it back to the millisecond; with a narration the clock takes its time from the sound element after every seek (003b FR-003), which those tests were not written for. Two samples leave every reviewed test as it is and keep a real story that plays with captions only. 016 and 017 replace both.
- **The narration is a made sound, an MP3** (see "The sound file"). MP3 is what Creators will upload, and only a compressed file can be made to stall in the middle in a browser test (trial).
- **The owner runs the timing check in the four browsers on macOS.** The issue asks for the latest Chrome, Edge, Firefox and Safari on macOS; the dev container is Linux, and even Playwright's Firefox and WebKit builds do not start in it (trial). The check runs by itself and ends with a text to copy.
- **The stall in the four browsers is produced with the browser's or the system's network throttling.** The app has no server of its own that could slow a file down, and the trick the browser tests use (answering the file in two parts) exists only in the test browser. A row left "not measured" goes to the owner with the results.
- **The narration control passes the element's events to the clock unchanged** (`playing`, `seeked`, `timeupdate`, `waiting`), as HLD §6.5 says. The trial showed what that costs in Chromium: right after a start the clock can run up to about 100 ms ahead until the next `timeupdate`. Whether that holds in the real browsers is exactly what the timing check answers; changing the anchoring rule before the results would be deciding the go/no-go alone.
- **No "unlock" of the sound element inside the click.** Chromium does not need it, and there it fires events of its own. If Safari refuses the start (expected from its documentation), the story pauses at `S` and "Play" starts it (FR-010), and the timing check reports the refusal. What to do about it is part of the owner's decision on the results.
- **A narration file that cannot be loaded fails the story,** like an image.
- **Volume, mute and the Reduced Motion choice last for one opening of the player.**
- **The transcript and the captions are not marked with the exhibition's language.** That needs the page to pass the language to the player, and `ExhibitionPage.tsx` is changed by 006 at the same time; it stays the known limit it is since 004.
- **Order of the tasks:** the narration and the timing check first, so the go/no-go is asked as early as possible; transcript and Reduced Motion while the owner measures; volume and mute last.
- **The timing check is a page of the app** (`/timing-check`), not a second build entry: no change to the build, and a static host serves it like `/e/{slug}`.
- **A refused start fails the timing check's start row** (spec review, round 1): the issue's first criterion is that the narration starts at its set time, so a browser that makes the Visitor press "Play" at `S` does not pass, and the owner sees it with the results.
- **The stall step loads the sound file afresh,** with a query the page has not used, after the tester slowed the connection (spec review, round 1): after the main run the file is in the browser's memory and cache and could never stall.
- **A tab in the background:** a playing narration goes on and keeps the clock; a narration that should start or stop while no frame is drawn does so at the first frame after the return (spec review, round 1). Starting it from a timer instead would break CLAUDE.md §3 rule 8.
- **The timing check's address is matched outside `visitor-experience/route.ts`** (`plan.md` says why); `ExhibitionPage.tsx` stays untouched by this feature.
- **The frame counter of the browser tests moves to `tests/e2e/support.ts`** as `countFrames` and `frameCalls` (T004); 006 plans the same move with the same names, so the second feature to merge finds the helper as it expects it.
- **`sceneEndViews` is taken out of `createStoryCanvas`,** so the moving and the still picture end each scene on the same view by construction.

## The sound file

`apps/web/public/snapshots/media/the-chair-by-the-window-narration.mp3`: mono, 44.1 kHz, 64 kbit/s constant bit rate, 2 105 frames = 54.988 s, about 440 kB, no Xing or Info header. Content: a 220 Hz tone, a 1 kHz click every second and a 2 kHz click every tenth second.

Made once on 2026-12-01 in the scratchpad, outside the repo: a Node.js script writes the samples and encodes them with LAME 3.100 as WebAssembly (`wasm-media-encoders` 0.7.0, published 2024-05-24, MIT; it brings `@swc/helpers` 0.5.24). The package was installed only in the scratch folder, under the repo's install rules; the repo gains the `.mp3` and nothing else. The same input gives the same bytes again.

The file is binary, so a review cannot read it. What can be checked: its size, that the browser reports a duration of 54.988 s, and that it plays (browser tests of T004).

## Owner's answers

- **2026-12-01, a Memory Reveal in Reduced Motion (a `[needs-owner]` finding of the spec review, asked in the lead's session).** Asked: "Feature 005, chế độ Reduced Motion: issue #18 và HLD §6.7 nói "mỗi scene hiện khung hình cuối của hiệu ứng". Với Memory Reveal, khung hình cuối theo đúng chữ là lúc ảnh tư liệu đã mờ hết, tức người xem Reduced Motion không bao giờ thấy ảnh tư liệu. Spec nháp chọn khác đi (reviewer đánh dấu cần owner quyết). Bạn chọn cách nào?" The options: "Hiện ảnh suốt scene (Recommended)" (the archival image fully shown for the whole scene, no sliding and no fading inside the scene, scene changes by crossfade like the others; "Tôi thêm một câu làm rõ vào HLD §6.7 trong PR của 005": one clarifying sentence is added to HLD §6.7 in this feature's PR), "Đúng chữ: không hiện ảnh" (literal: no archival image, no HLD change) and "Hiện rồi ẩn trong scene" (fade in and out inside the scene). The owner chose **"Hiện ảnh suốt scene (Recommended)"**. So FR-019 stands as drafted, and `docs/HLD.md` §6.7 gets the one addition named in `plan.md` ("Docs touched"), in T007; no other line of `docs/` is touched.

## Timing check results

(After T005: the owner's results per browser, and the decision.)

## Deviations

- **T001, a file that needed no change:** `tasks.md` listed `tests/story-runtime/narration-position.test.ts` among the test files in which a report type is written as a string. It sends no report (it only calls `narrationMsAt`) and stays as merged; `tasks.md` is corrected in the task's commit.
- **T001, implementation detail:** the `switch` over the effect types in `canvas.ts` is a function of its own, `endViewOf(effect, startView)`, not code inside the loop; T007 builds `sceneEndViews` on it. The chained condition that gives the clock's status in `clock.ts` stays: it tests three different flags, not one value, so the rule on lookup objects does not apply.
- **For T003:** `tests/story-runtime/simulated-narration.ts` limits a position with its own `Math.min(Math.max(…))` in two places. T003 takes its position keeping out into a function shared with the new sound element; that function uses the `clamp` of `story-runtime` (T001) if the package exports it, and otherwise one helper in the tests.

## Known limits

- **Spec review, round 2, nits left as they are** (nothing changes after the last round):
  - SC-005 reads "the browser tests of 004 pass unchanged". Meant, since round 1's fixes: no test and no expectation of 004 changes; in `story-player.spec.ts` only the frame counter moves to `tests/e2e/support.ts` (T004).
  - 005 and 006 both move the frame counter to `tests/e2e/support.ts` under the same names. The branch that merges second takes `main`'s helper when it merges `main` (a conflict in `support.ts` and `story-player.spec.ts` is to be expected); if the first feature is merged before the second reaches that task, the second finds the helper there and moves nothing.

- **A refused start cannot be shown in a browser test.** Playwright runs its page calls as a user action in Chromium, so `play()` is never refused there (trial). FR-010 is tested without a browser (T003).
- **Start latency of the sound element** (trial, Chromium without a sound device): about 100 ms in which `currentTime` hardly moves after a start, a resume or a seek. See "Decisions of the lead".

## For the reviewer

- **Coverage of the React files.** `apps/web/src/ui/*.tsx`, `apps/web/src/ui/useReducedMotion.ts`, `apps/web/src/timing-check/TimingCheck.tsx` and `apps/web/src/main.tsx` cannot be run by Vitest (no DOM), so `pnpm test:coverage` reports their lines as uncovered. They are covered by the browser tests in `tests/e2e/` (`story-player.spec.ts`, `story-narration.spec.ts`, `story-reduced-motion.spec.ts`, `timing-check.spec.ts`); a code review checks each branch of these files against a browser test. The notes of 004 list the branches of `StoryPlayer.tsx` that no browser test can reach.

## Outside this feature

- Marking captions and the transcript with the exhibition's content language (`lang`): for 007, which reworks the Visitor's page.
- Adding Firefox and WebKit to the automated browser tests needs system libraries in the dev container and in CI (control plane): a process change, to be decided with the timing check's results.
