# Notes 007 — `visitor-flow`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 1 / 0 / 2 / 4 | All taken up, to be closed by round 2. Should-fix: `tasks.md` T006, T009, T010 named no test for a resize during a move, Reduced Motion switched on during a move, and the closing move after Reduced Motion was switched off in the player. Question, confirmed by a trial: `plan.md` caught Escape on the dialog's `cancel` event, which the browser lets a page hold back only twice in a row. Question, confirmed: `tasks.md` T010 "no further story frame" could not be told from the room's frames. Nits: `tasks.md` T002 named a constant that no longer exists; `plan.md` gave a wrong reason for `FrameBox`; `plan.md` put the touch option at the top of a file that also has mouse tests; `tasks.md` T011 checked "no animation" only with Reduced Motion on | trial agent 161 502 · 9; reviewer 106 687 · 3 |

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

None yet.

## Known limits

None yet.

## For the reviewer

- **Files that run only in the browser.** Vitest has no DOM and no WebGL, so `pnpm test:coverage` reports these as uncovered; a code review checks each of their branches against the browser tests named here.
  - `packages/gallery-engine/src/GalleryCanvas.tsx` (`isPaused`, `isMotionReduced`): `tests/e2e/visit-story.spec.ts`, `tests/e2e/visit-reduced-motion.spec.ts`, and `gallery.spec.ts` for what 006 built.
  - `apps/web/src/visitor-experience/`: `ExhibitionPage.tsx`, `useExhibitionVisit.ts`, `useSnapshot.ts`, `GalleryView.tsx`, `useGalleryView.ts`, `ArtworkGrid.tsx`, `ExhibitionIntro.tsx`, `DesktopNotice.tsx`: the `visit-*.spec.ts` files, `exhibition-page.spec.ts`, `gallery-no-webgl.spec.ts`.
  - `apps/web/src/ui/`: `StoryPlayer.tsx`, `useStoryPlayer.ts`, `useReducedMotion.ts`, `TranscriptPanel.tsx`: `visit-story.spec.ts` and the three `story-*.spec.ts` files.
- **Pure modules with unit tests:** `packages/gallery-engine/src/frame-box.ts`, `apps/web/src/visitor-experience/visit.ts`, `apps/web/src/ui/picture-move.ts`, and the changed `snapshot.ts` and `load-snapshot.ts`.
- **Trial of the plan** (2026-12-08): run by an agent in a scratchpad copy of `main`; its numbers are in `plan.md`, "Checked against reality".

## Outside this feature

None yet.
