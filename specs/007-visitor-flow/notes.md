# Notes 007 — `visitor-flow`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 1 / 0 / 2 / 4 | None open, none rejected: 7 fixed (both questions confirmed, the one about Escape by a trial: `plan.md`, "Checked against reality") | trial agent 161 502 · 9; reviewer 106 687 · 3 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected | reviewer 115 522 (continued) · under 1 |
| T001 tests | – | no test written (`tasks.md`) | – | The implementer ran the pinning tests on the unchanged code: 151 unit and 159 browser tests pass. Four behaviours of the touched lines are pinned by no test ("Known limits") | implementer 48 490 · 5 |
| T001 simplify | – | 1 proposal, applied | – | `ExhibitionPage.tsx`, `useSnapshot.ts`: the hook's result is named `snapshotLoad`, not `state` (altitude). Reuse, simplification, efficiency: nothing | four agents 19 695 · 20 025 · 21 291 · 30 338, each under 1 |
| T001 code | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected. The lead's run on the reviewed state: lint, typecheck, 2162 unit tests, 169 of 169 browser tests | implementer 75 956 (continued) · 9; reviewer 38 394 · 3 |
| T002 tests | 1 | PASS | 0 / 0 / 0 / 0 / 2 | Nits not taken up: `goToPage` also serves the empty exhibition ("Deviations"); `timing-check.spec.ts` repeats two helpers ("Outside this feature"). Staged blobs: support `afd9999`, gallery-support `d372262`, exhibition-page `14991c3`, gallery `75740f7`, gallery-no-webgl `4411845`, story-player `3acdd7f`, story-narration `6668b66`, story-reduced-motion `55bde2c` | implementer 77 021 · 8 (an earlier run ended without a report); reviewer 72 352 · 6 |
| T002 code | – | tests only: no source change, no `/simplify`, no code review | – | The lead's run: lint, typecheck, unit tests, 169 of 169 browser tests | – |
| T003 tests | 1 | CHANGES, checked by the lead (wording: the one fix is this line) | 0 / 1 / 0 / 0 / 2 | Should-fix fixed: four new tests pass before the code, and why. `load-snapshot` "one more member" (Error) and "404 with the notice" (NotFound), and the browser tests "one more member" ("cannot be shown") and "unknown slug" ("not found"), pin that any other content goes through the check as before (FR-026) and a missing file stays "not found" (FR-027); each would fail on a loose rule (status alone) or one read before the 404 check. Nits not taken up: the unknown-slug browser test repeats an older one; a literal title where `TITLE` exists. Staged blobs: visit.test `a911453`, load-snapshot.test `ea8f2b5`, exhibition-page `0661d78` | implementer 57 146 · 3; reviewer 59 137 · 2 |
| T003 simplify | – | nothing applied | – | Not applied: move `isUnpublishedNotice` into `snapshot.ts` (moves a file; `plan.md` places it in `visit.ts`, which later tasks grow); a Zod `strictObject` (may read `status` through the prototype, which a reviewed test pins); `Object.keys` instead of `Object.entries` (no gain). The notice's type in `contracts`: "Outside this feature" | four agents 22 341 · 17 113 · 19 169 · 23 308, each under 1 |
| T003 code | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected. The lead's run: lint, typecheck, 2178 unit tests, 173 of 173 browser tests | implementer 73 054 (continued) · 5; reviewer 42 338 · 3 |
| T004 tests | 1 | CHANGES, checked by the lead (wording: the one fix is this line) | 0 / 1 / 0 / 0 / 0 | Should-fix fixed: "without a description … return none" passes before the code, because today's check already accepts such a snapshot; it stays as a guard and fails if the code adds a default or an empty `description` key (`not.toHaveProperty`). Staged blob: snapshot.test `2b6106d` | implementer 58 279 · 1; reviewer 29 448 · 1 |
| T004 simplify | – | nothing | – | Reuse, simplification, efficiency, altitude: nothing (one nit, the FR-023 comment in `contracts`, kept as the file cites specs) | four agents 16 639 · 16 624 · 15 087 · 20 661, each under 1 |
| T004 code | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected. The lead's run: lint, typecheck, 2187 unit tests, 173 of 173 browser tests | implementer 67 151 (continued) · 7; reviewer 32 023 · 8 |
| T005 tests | 1 | CHANGES | 0 / 2 / 0 / 0 / 1 | 2 fixed (shared helpers in `projection.ts` and `rooms.ts`; T005 "Files" grew). Nit not taken up: two purity tests repeat the frozen-input one (the task names each) | implementer 40 601 · 2; reviewer 42 360 · 1 |
| T005 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blobs: frame-box.test `d7ec110`, projection `3e465bb`, rooms `fad8a39`, layout.test `8240b81`, gallery-support `bfbd53a` | implementer 71 860 (continued) · 4; reviewer 56 164 (continued) · 1 |
| T005 simplify | – | 1 applied | – | `frame-box.ts`: width and height from one `pixelsPerMetre` (the aspect cancels). Not applied: export `halfFovTangent` of `gallery-layout` (another file; "Outside this feature"); a shared length helper (another file); the module in `gallery-layout` (moves a file; HLD §6.4 and `plan.md` put it in the engine); `FrameBox` renamed (a reviewed test imports it) | four agents 20 530 · 19 076 · 16 052 · 21 516, each under 1 |
| T005 code | 1 | CHANGES | 0 / 1 / 0 / 0 / 0 | 1 fixed (`halfFovTangent` exported and reused; "Deviations") | implementer 77 218 (continued) · 2; reviewer 32 556 · 2 |
| T005 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected. The lead's run: lint, typecheck, 2375 unit tests; 173 of 173 browser tests before the fix, which touches neither `apps/web` nor `tests/e2e` | implementer 81 095 (continued) · 1; reviewer (continued) |

## State (2026-12-08)

Started from issue #20 (`ready`, opened by the owner) on `origin/main` at `a2e0540`. "Depends on" 005 (PR #64) and 006 (PR #52) are merged. 008 was not started: its row needs protected paths, so it was handed over on issue #21 with a proposed split.

## Owner's answers

- **2026-12-08, the story's end (asked in the lead's session before the spec was written).** Asked: "Feature 007 (issue #20): khi story chạy hết, trang Visitor làm gì? Issue #20 và HLD §6.4 nói "story ends or I close it → ảnh trượt về khung, người xem đứng trong phòng". Nhưng spec 004 FR-022 (đã duyệt, có khoảng 8 browser test đã review) nói story dừng ở hình cuối và nút play thành "Replay"." The options: "Tự quay về phòng (Recommended)" (as issue #20 and HLD §6.4 say; no "Replay" on the Visitor page, the Visitor uses Start Story again; about 8 reviewed browser tests of 004 and 005 that use Replay are rewritten to "the story's end returns to the room", which the owner approves with this answer) and "Dừng ở hình cuối, có Replay" (004 FR-022 and every test stay; the picture returns only on Close or Escape). **Answer: "Tự quay về phòng (Recommended)".** So FR-008 replaces 004 FR-022, and the tests of "Replay" are changed in the task that removes it, through the tests review.
- **2026-12-08, Reduced Motion outside the player (same session).** Asked: "Feature 007: Reduced Motion ngoài player (camera trong phòng, chuyển cảnh vào/ra story) lấy lựa chọn từ đâu? Hiện player có nút "Reduced motion" riêng, và lựa chọn chỉ giữ cho một lần mở player (005 FR-018). Issue #20 không nói phòng có nút riêng hay không." The options: "Nút ở phòng, làm giá trị đầu cho player (Recommended)" (the room follows the system's setting and has its own control; a story opens with the room's choice; a change in the player lasts for that opening as today; no reviewed test of 005 changes), "Một lựa chọn cho cả lượt xem" (one choice for the whole visit; changes 005 FR-018 and its tests) and "Phòng chỉ theo cài đặt hệ thống" (no control in the room). **Answer: "Nút ở phòng, làm giá trị đầu cho player (Recommended)".** So FR-017 to FR-019.

## Decisions of the lead

Taken while drafting (2026-12-08). Each is also an "Assumption" in `spec.md`, so the owner can overturn it.

- **"Replay" leaves the player itself,** not only the Visitor page: the player closes when its story reaches the end. A control no page can reach would be code without a test; the story editor's preview (014) decides what its own end looks like.
- **A seek or a Skip to the end closes the story too.** The clock has one "finished" state; telling "played to the end" from "sought to the end" would be a second rule for the same moment.
- **Start Story is always in its place in the room's controls** and unavailable when there is nothing to start. A control that came and went would shift the others and lose the keyboard focus, and with it the arrow keys (006 FR-017 binds them to the focus).
- **The opening move waits for the story's media and moves the story-size picture.** Gliding the room's own (gallery) image first would start sooner but swap pictures when the story starts; with the sample's test patterns the swap would be in the middle of the screen.
- **Reduced Motion is a cut everywhere outside the story** (HLD §6.7 allows a cut or a crossfade).
- **One view at a time.** The list of 004 and 006 becomes the grid view and is no longer below the room. The browser tests of 004 to 006 that start a story from the list reach it through the grid view (their helpers `openPage` and `startStory`), so what they test, the player, opens as it did.
- **The desktop notice is decided when the page opens** and only on an exhibition's address. Tests of 006 and bug 59 that resize the window after the page opened are not touched by it; those that open the page narrower than 1024 px use "Continue anyway" through the helper.
- **`exhibition.description` is optional in the snapshot,** so the snapshots the tests of 004 to 006 write by hand stay valid.
- **The frame is a calculation of the engine package,** not a message from the running 3D view: at rest the camera has exactly the pose the layout gives (006), and 006's browser tests already find the drawn artwork within 2 px of that calculation. The page asks for the frame with the 3D view's box at the moment it needs it, so nothing has to wait for a drawn picture.
- **Two items of the roadmap's process backlog marked "for the planning of 007" are requirements here:** captions and transcript marked with the content language (FR-029), and the room view keeping its height when its controls appear (FR-030).

## Deviations

- **T002:** the helper `goToPage` (goes to the address only) also opens the exhibition with no artworks in `gallery.spec.ts`, beyond the task's "held-back snapshot or image": that exhibition loads but has no Start Story, which `openPage` waits for. T011 and T012, which change `openPage`, keep this case in mind.
- **T005 (implementation detail, decided by the lead):** `frameBoxOf` does not project the four corners as `plan.md` first said: the pose of `artworkPose` looks at the artwork's centre along its facing direction, so the corners lie at one depth and the box is the artwork's size scaled at that depth, centred. The reviewed tests compare it with the projected corners to 1e-6 px in 60 cases and the narrow view. `plan.md`, "The frame (FR-003)", updated. The T005 tests review also moved two helpers into `tests/gallery-layout/projection.ts` and `rooms.ts`, and T005's "Files" grew by four test files. The code review made `halfFovTangent` of `packages/gallery-layout/src/camera.ts` exported, for `frameBoxOf` to use; that file joined T005's "Files".

## Known limits

- **T001, behaviour that no test pins** (found by the implementer before the change; each line is kept as it was, and the code review reads it against the old one):
  - the guard against a late answer in `useSnapshot` (the `aborted` check and the clean-up's `abort()`): the page has no client-side routing, and the browser tests run the production build, where React's StrictMode does not run an effect twice;
  - `role="status"` on the page's "Loading…": the browser test finds the text, not the role;
  - a second Start Story while a story is open is ignored (`current ?? artwork.id`): the open player makes the page behind inert, so no test can press it. T007 replaces this line;
  - the artwork to play is found by its id: every sample has one story, on the first artwork. T010's test of two stories pins it.
- **`useSnapshot` has no test of its own** (`.claude/rules/react.md`, "Logic taken out into a hook … is tested on its own"): a hook runs in Vitest only with a rendering library, which would be a new package; every branch but the late-answer guard is reached by a browser test. The same holds for the hooks this feature adds (as for `useGalleryView` in 006).

## For the reviewer

- **Files that run only in the browser.** Vitest has no DOM and no WebGL, so `pnpm test:coverage` reports these as uncovered; a code review checks each of their branches against the browser tests named here.
  - `packages/gallery-engine/src/GalleryCanvas.tsx` (`isPaused`, `isMotionReduced`): `tests/e2e/visit-story.spec.ts`, `tests/e2e/visit-reduced-motion.spec.ts`, and `gallery.spec.ts` for what 006 built.
  - `apps/web/src/visitor-experience/`: `ExhibitionPage.tsx`, `useExhibitionVisit.ts`, `useSnapshot.ts`, `GalleryView.tsx`, `useGalleryView.ts`, `ArtworkGrid.tsx`, `ExhibitionIntro.tsx`, `DesktopNotice.tsx`: the `visit-*.spec.ts` files, `exhibition-page.spec.ts`, `gallery-no-webgl.spec.ts`.
  - `apps/web/src/ui/`: `StoryPlayer.tsx`, `useStoryPlayer.ts`, `useReducedMotion.ts`, `TranscriptPanel.tsx`: `visit-story.spec.ts` and the three `story-*.spec.ts` files.
- **Pure modules with unit tests:** `packages/gallery-engine/src/frame-box.ts`, `apps/web/src/visitor-experience/visit.ts`, `apps/web/src/ui/picture-move.ts`, and the changed `snapshot.ts` and `load-snapshot.ts`.
- **Trial of the plan** (2026-12-08): run by an agent in a scratchpad copy of `main`; its numbers are in `plan.md`, "Checked against reality".

## Outside this feature

- `tests/e2e/timing-check.spec.ts`: `expectNoFrameRequested` repeats `expectNoFramesFor` of `support.ts`, and `foreignRequests` the GET and own-site part of `expectOnlyOwnGets` (found in the T002 tests review).
- The unpublished notice `{ "status": "unpublished" }` is a second shape of the snapshot file (HLD §9.4), but only `apps/web` knows it (`SnapshotStatus`); `packages/contracts/src/snapshot.ts`, which types that file, has no type for it. The publisher of 016 writes it: a shared type there then (found by `/simplify` in T003).