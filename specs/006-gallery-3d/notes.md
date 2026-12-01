# Notes 006 — `gallery-3d`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 5 / 0 / 1 / 2 | All taken up. Should-fix: the camera settings were outside the room's versioned data (now in the data, and the views of `minimal@1` are written out in a test of T004; FR-001 and FR-003 reworded); the projection helper planned twice (the browser helper uses the one of T004); the frame counter would have been copied (it moves to `tests/e2e/support.ts` in T007); the duplicate `assetIds` / `archivalIds` in `snapshot.ts` (005 takes it as its T002; "Decisions of the lead"); "For the reviewer" was empty (written, with every file that runs only in the browser). Question taken as confirmed without a trial: the side walls' artworks are a few pixels wide in the overview, so T007 checks them by the nearest colour and T008 exactly when they are viewed. Nits fixed: a resize during a move (FR-020, a test in T008); T001's tests step said | reviewer 106 980 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 2 | None open, none rejected. Two nits on the fixes, not put into the files after the last round (see "Known limits"): FR-020 says a move goes on "without a jump" after a resize, but the planned rig can shift the camera in the frame of a sudden resize and T008 checks only the end; the test of T002 that the data cannot be changed does not name the new `camera` object | reviewer 124 809 (same agent continued; the count includes round 1) |
| T001 tests | — | no review | 0 / 0 / 0 / 0 / 0 | The task writes and changes no test file, so there was nothing to review. The implementer ran the pinning tests before the change (54 passed) and named, for each part of the page, the tests that would fail; checked by the lead: `git diff origin/main -- tests/` is empty | implementer 48 624 (tests and code in one run) |
| T001 code | 1 | PASS | 0 / 0 / 0 / 0 / 1 | None open. Nit about older lines the task does not touch (`ExhibitionView` keeps its states and its loading effect instead of a hook): see "Outside this feature" | reviewer 32 842 |
| T002 tests | 1 | PASS | 0 / 0 / 0 / 0 / 1 | None open. Nit not taken up (the reviewer calls keeping it fine): the five tests that the named parts of the data are frozen repeat what the test over every nested object checks; they stay for the clearer failure message. The `camera` object is covered (spec review, round 2). Staged blob: `template.test.ts` e648680 | implementer 59 905 · reviewer 58 255 |
| T002 code | 1 | CHANGES | 0 / 1 / 0 / 0 / 1 | Should-fix, fixed: the package index re-exported by name, the neighbouring packages re-export whole modules (`export * from "./template.js"` now). Nit not taken up: the room's types are not `readonly`, so a write to the frozen data passes the typecheck and fails only when it runs; the types follow `plan.md`, and a test covers the run-time refusal | implementer 67 395 (continued) · reviewer 48 438 |
| T002 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected | implementer 68 588 (continued) · reviewer 50 773 (continued) |
| T003 tests | 1 | CHANGES | 0 / 2 / 0 / 0 / 1 | All taken up. Should-fix: `minimal()` written a second time (one home, `tests/gallery-layout/rooms.ts`, also for `template.test.ts`); a deep-freeze helper written a third time in the repo's tests (one shared `tests/deep-freeze.ts`; the two older copies: "Outside this feature"). Nit: no artwork id named like an object property (rows added) | implementer 68 223 · reviewer 59 326 |
| T003 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected. Staged blobs: `layout.test.ts` a07832d, `rooms.ts` 17ccd00, `tests/deep-freeze.ts` e3b4882, `template.test.ts` fa94809 | implementer 82 537 (continued) · reviewer 66 405 (continued) |
| T003 code | 1 | PASS | 0 / 0 / 0 / 0 / 1 | None open. Nit not taken up in the code (see "Known limits"): a hung artwork's `center` and `normal` are the room's own objects, not copies. Every line and branch of the package's files runs | implementer 91 328 (continued) · reviewer 38 470 |

## State (2026-12-01)

Started from issue #19 (`ready`, opened by the owner) on `origin/main` at `d07e3e1`, in parallel with 005 `player-audio` (issue #18). "Depends on" 004 is merged (PR #47).

## Decisions of the lead

Taken while drafting (2026-12-01). Each is also an "Assumption" in `spec.md`, so the owner can overturn it.

- **The room's data lives in `gallery-layout`,** not in `gallery-engine`: the places are needed by the pure rules here, and later by `domain` (013: assigning artworks to places), which may import `gallery-layout` but never `gallery-engine` (HLD §10). The engine draws what the data says.
- **`minimal@1`:** 12 m × 8 m × 4 m, open at the front, five places (left wall, three on the back wall, right wall), each 2.4 m × 1.8 m at 1.6 m. The overview looks in through the open front, so the side walls' places are in view too.
- **The place is per artwork in the snapshot** (`slotId`), as HLD §8.1 and §8.5 describe it; the check refuses a place named twice. The browser and unit tests of 004 that build their own artworks get the new fields in their test data (no check of theirs changes); that change goes through the tests review of the task that makes it.
- **The snapshot format stays version 1 and gains fields** (`template`, `slotId`, `galleryImage`): no snapshot is published before 016, and the plan of 004 foresaw this ("Snapshot format").
- **The list of artworks stays on the page** below the 3D view and shows the gallery images. The player of 004 and its browser tests keep their entry ("Start Story"); 007 moves the entry into the room.
- **The 3D view draws only when something changes.** The browser tests of 004 count the frames the page requests after a story is closed (004 FR-023); a room that draws all the time would break that check and cost power at rest.
- **Artworks are drawn with their own colours, unlit;** walls and floor are lit. A browser test can then read an artwork's colour from the screen, and a painting is not tinted by the room's light.
- **One failed gallery image or no WebGL replaces the 3D view by a message.** The list keeps working; the grid view is 007.
- **`ExhibitionPage.tsx` is brought in line with `.claude/rules/` by a task of its own** before the tasks that change it (roadmap "Process backlog": two components written as function declarations, `ExhibitionView` without a props type). `StoryPlayer.tsx` is not changed by this feature; 005 brings it in line.
- **The duplicate `assetIds` / `archivalIds` is 005's item, not this feature's** (roadmap "Process backlog"; one copy is in `snapshot.ts`, which T005 changes, the other in `StoryPlayer.tsx`). Removing it means changing `StoryPlayer.tsx` and adding a helper to `story-schema`; 005, which runs in parallel and changes the player, has that as its task T002 (`specs/005-player-audio/tasks.md`, on branch `005-player-audio`). Doing it here too would make the two branches change the same lines. T005 of this feature changes other lines of `snapshot.ts` (the schema and the checks) and leaves `assetIds` as it is. If 005 is not merged before this feature's PR, the PR description says so.
- **The camera settings are part of the room's data** (angle of view, fill, wall margin), and the views they give are written out in a test for `minimal@1` (spec review, round 1): a change to the numbers or to the shared formulas then fails a test, as FR-003 asks.
- **The frame counter of the browser tests moves to `tests/e2e/support.ts`** (spec review, round 1), named `countFrames` and `frameCalls`. 005 needs the same counter in its new spec files; both features use these names so that the second one to merge finds the helper as it expects it.

## Owner's answers

- **2026-12-01, new packages (asked in the lead's session, after spec, plan and tasks were drafted and before the spec review).** Asked: "Feature 006 (phòng 3D, issue #19) cần 3 package mới trong packages/gallery-engine, đều là bản mới nhất và đã phát hành hơn 21 ngày: three 0.187.0 (2026-10-30, MIT), @react-three/fiber 9.8.2 (2026-10-14, MIT; peer react >=19 <19.4) và @types/three 0.187.0 (2026-10-30, MIT, dev). Three.js và React Three Fiber đã có trong HLD §11. Bạn duyệt không?" The options: "Duyệt cả 3 (Recommended)" (with the note that the lockfile gains 19 packages, among them zustand 5.1.0, its-fine, suspend-react, react-use-measure, use-sync-external-store, @babel/runtime and buffer, that install, typecheck, lint and `audit --prod` were clean in the trial, and that the built script grows from 145 kB to 391 kB gzipped), "Không dùng React Three Fiber" (plain Three.js, a change to HLD §11) and "Chưa duyệt". The owner chose **"Duyệt cả 3 (Recommended)"** ("approve all 3").

## Deviations

- **T002, implementation details** (`plan.md` did not fix them): the room's data file `templates/minimal-1.ts` holds plain data, and `template.ts` freezes every room of its list at every depth once, so a later room is frozen the same way. The colours the plan left to the data file: walls `#e9e5de`, floor `#9a8470`, ceiling `#f4f2ee`; light sky `#fffbf2`, ground `#8c7f70`, intensity 2. The lockfile gains the workspace entry `packages/gallery-layout` and nothing from the registry.
- **T003, implementation details:** `hangArtworks` checks each entry against the room and the entries before it, in this order: unknown slot, slot taken, artwork twice, image size; the first refusal in the list's order is the result. An image side must be a finite number above 0. The refusal's two fields have a name inside the module (`LayoutRefusal`); the returned shape is the plan's.

## Known limits

- **T003, nit of the code review, not taken up:** a hung artwork shares its `center` and `normal` with the room's slot (the same objects). For a room from `findTemplate` they are frozen, so nothing can change them. A caller that builds a room of its own and writes to a hung artwork's points would change that room; no code does.

- **Spec review, round 2, nits left as they are** (nothing changes after the last round). For the tasks that reach them:
  - FR-020, "without a jump" after a resize during a move: with the planned rig the camera shifts, in the frame of a sudden resize, by the eased share of the change of the goal. T008 tests that the move goes on and ends at the pose for the new shape, not the size of that shift. If the tests review of T008 asks for it, the wording of FR-020 or a limit is settled there.
  - T002 lists the frozen parts of the room's data without the `camera` object added in round 1. The implementer of T002 is told to include it; the tests review checks it.

## For the reviewer

- **Files that run only in the browser.** Vitest has no DOM and no WebGL, so `pnpm test:coverage` reports these as uncovered; a code review checks each of their branches against the browser test named here.
  - `packages/gallery-engine/src/GalleryCanvas.tsx`: `tests/e2e/gallery.spec.ts` (drawing, loading, failure, clicks, the move, frames at rest).
  - `packages/gallery-engine/src/web-gl.ts`: the "yes" answer by every test of `gallery.spec.ts`, the "no" answer by `tests/e2e/gallery-no-webgl.spec.ts`. Its `catch` (a browser that throws instead of answering `null`) is reached by no test: Chromium answers `null`.
  - `packages/gallery-engine/src/enums/gallery-status.ts` and `packages/gallery-engine/src/index.ts`: loaded by the page in every test of `gallery.spec.ts`. The unit test of `camera-move.ts` imports that module by its file, because the index would load Three.js in Node.
  - `apps/web/src/visitor-experience/GalleryView.tsx` and `ExhibitionPage.tsx`: `gallery.spec.ts`, `gallery-no-webgl.spec.ts`, `exhibition-page.spec.ts`.
- **Clean-up code** (disposing textures when the canvas is removed, `.claude/rules/react.md`) runs when the 3D view leaves the page. In this feature that happens only when a gallery image fails after others loaded; a review reads it instead.

## Outside this feature

- Two older tests have their own deep-freeze helper: `deepFreeze` in `tests/story-schema/migrate.test.ts` and an inline `freeze` in `tests/story-runtime/timeline.test.ts`. Since T003 there is a shared one, `tests/deep-freeze.ts`; the two older copies move to it in the task that next changes those files.

Older code in `apps/web/src/visitor-experience/ExhibitionPage.tsx` that differs from `.claude/rules/` and that T001 does not cover (T001, implementer and code review); for the roadmap's process backlog at the retro:

- `ExhibitionView` keeps two states, a `useMemo` and the loading effect in the component; `react.md` ("Hooks") would move the loading into a hook, for example `useSnapshot(slug)`.
- The state `playing` holds an artwork's id; a name such as `playingArtworkId` would say so (`code-conventions.md`, "Names").
- No browser test finds the loading text by its role `status`, and none checks the `lang` attribute of the page's heading.
