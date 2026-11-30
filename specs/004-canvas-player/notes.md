# Notes 004 — `canvas-player`

## Review log

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Tokens |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 5 / 2 / 1 / 2 | All taken up. Needs-owner: margin against clamping in HLD §6.6 → answered by the owner (below), HLD reworded in T001; `contracts` importing `story-schema` → removed (the story type is a type parameter). Should-fix: missing tests for page states (T004), for loading, a failing artwork image, a double start, the focus outline and the shared player's boundary (T005), for markup in captions and titles (T004, T005), for the archival image's place (`overlayBox`, T001), for skip and close by keyboard (T006). Question confirmed by a trial and fixed: a missing snapshot is answered by `vite preview` with the app page, status 200 (`isSnapshotAnswer`, T003). Nits fixed: a wrong reference to 003, a reference to the removed roadmap section | reviewer 81 161 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected | reviewer 101 234 (same agent continued; the count includes round 1) |
| T001 tests | 1 | CHANGES | 0 / 1 / 0 / 0 / 2 | Fixed: FR-013 point 3 for an artwork smaller than the stage with an off-centre region (two tests; a variant that centres the view passed all 43 before). Nit fixed: a concrete value in the determinism test. Nit not taken up: an artwork or view without area (see "Known limits") | implementer 34 737 · reviewer 51 101 |
| T001 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blob: `fit.test.ts` 7daa0cc | implementer 38 169 (continued) · reviewer 72 308 (continued) |
| T001 code | 1 | CHANGES | 0 / 1 / 0 / 0 / 1 | Both fixed: a guard in `fitView` for an artwork or view without area that no test ran and the spec does not ask for; a clamp of the opacity to 0–1, the same | implementer 42 462 (continued) · reviewer 35 840 |
| T001 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected | implementer 43 853 (continued) · reviewer 38 617 (continued) |
| T002 tests | 1 | CHANGES | 0 / 1 / 1 / 0 / 0 | Fixed: the "no timers" test could not fail, because other tests of the file had started GSAP on a real timer before fake timers were on (shown by the reviewer with an implementation without the sleeps); it moved to `canvas-timers.test.ts`. Needs-owner dropped in round 2: the reviewer had not been given the owner's answer on HLD §6.6 (T001) | implementer 37 574 · reviewer 67 793 |
| T002 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. The reviewer ran both files against a trial implementation: without a sleep after build or after a seek, a timers test fails. Staged blobs: `canvas-timers.test.ts` 912597f, `canvas.test.ts` 412c8d0 | implementer 43 389 (continued) · reviewer 73 134 (continued) |
| T002 code | 1 | PASS | 0 / 0 / 0 / 0 / 2 | Nits not fixed (see "Known limits"): no test can tell whether the `sleep()` in `dispose()` is there; the ease of the view tween in a Memory Reveal has no effect | implementer 54 128 (continued) · reviewer 49 258 |
| T003 tests | 1 | CHANGES | 1 / 2 / 0 / 0 / 3 | All fixed. Blocker: the test file failed lint (8 uses of `any`). Should-fix: no test for most required fields of the snapshot; every rejection changed only the first artwork. Nits: an unused table parameter; an asset keyed `__proto__` (zod drops it silently, shown by the reviewer); the rule that tells "not an exhibition address" from "not found" was unwritten (now in `tasks.md`) | implementer 34 000 · reviewer 59 662 |
| T003 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blobs: `route.test.ts` 9f3ab47, `snapshot.test.ts` 585547b | implementer 43 255 (continued) · reviewer (continued) |
| T003 tests corrected after the code | 1 | PASS | 0 / 0 / 0 / 0 / 1 | `snapshot.test.ts` no longer uses `node:fs` (typecheck failed on it); the "file exists" check is dropped by the owner's answer ("Owner's answers") and taken over by the browser tests; two tests added for lines coverage showed as not run (an address that cannot be parsed, a narration asset). The reviewer compared with the staged blob: nothing else loosened. Nit taken up: T005 now names the check that the archival image has loaded. Staged blob: `snapshot.test.ts` 5185a6b | implementer 62 489 (continued) · reviewer 81 985 (continued) |
| T003 code | 1 | PASS | 0 / 0 / 0 / 0 / 1 | Nit not fixed (see "Known limits"): the explicit `__proto__` check in `readSnapshot` cannot be told apart by a test | implementer 56 969 (continued) · reviewer 63 500 |
| T004 tests | 1 | CHANGES | 1 / 1 / 0 / 0 / 4 | All fixed. Blocker: `node:fs` again broke the typecheck (JSON import now). Should-fix: no test showed that the page runs a snapshot through the check before using it (two tests with valid JSON the check rejects). Nits: a 404 answer, a second "Page not found" address, the request list read too early, a needless wrapper | implementer 23 718 · reviewer 41 389 |
| T004 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blob: `exhibition-page.spec.ts` e5567d8 | implementer 31 568 (continued) · reviewer 47 248 (continued) |
| T004 code | 1 | CHANGES | 0 / 1 / 0 / 0 / 1 | No change to the code. Should-fix: the cleanup of the loading effect in `ExhibitionPage.tsx` is run by no browser test, against what these notes said; kept and explained under "For the reviewer". Nit: `if (root)` in `main.tsx`, the same | implementer 45 831 (continued) · reviewer 59 754 |
| T004 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open, none rejected | reviewer (continued) |

## State (2026-11-30)

The size rule was removed from the roadmap, CLAUDE.md, the skill `start-feature` and the agent `reviewer` by PR #46 (merged 2026-11-30), as the owner decided ("Owner's answers"). The branch was then brought up to `origin/main` and #17 labelled `in-progress` again. This feature is one feature and one pull request for the whole of issue #17: T001–T006.

Checked before starting, as the owner's answer of 2026-11-29 asks: PR #43 (`process-browser-tests`) is merged, and `pnpm test:e2e` passes in the dev container (1 test, 2026-11-30).

## Decisions of the lead

Taken while drafting (2026-11-30). Each is also an "Assumption" in `spec.md`, so the owner can overturn it.

- **The sample story has no narration and no transcript.** The snapshot resolves every asset a story names (HLD §8.5), and there is no audio file before 005. The scenes equal the reference story's.
- **The sample's pictures are two SVG drawings** written by hand: text files, reviewable, sharp at any zoom. The upload rule "no SVG" (HLD §9.2) is about Creator uploads; these are shown through `<img>`, which runs no script.
- **The archival image's place is a pure calculation** (`overlayBox`): `over` as large as fits in 70% of the window, `beside` as large as fits in 90% of the right part. Added after the spec review, so the rule is unit-tested and stays out of the component.
- **`contracts` imports nothing.** The snapshot type takes the story's type as a parameter; HLD §10 gives `contracts` no outgoing arrow.
- **A boundary rule `ui-no-pages`** keeps `apps/web/src/ui/` from importing a page (FR-026). It adds a check; the PR description lists it as a change to the check configuration.
- **No snapshot file** means: an error status, or an answer not declared as JSON. A static host (Vite's preview, Cloudflare Pages) answers an unknown address with the app's page and status 200.
- **Memory Reveal:** the view holds; fades of 1 500 ms (a quarter of a scene shorter than 6 s); `over` at most 70% of the stage; `beside` takes up to 40% of the window on the right while the stage narrows.
- **The view is kept in artwork coordinates** and fitted to the window at every frame, so one timeline serves every window size and a resize needs no rebuild.
- **Snapshot format version 1 holds only what this feature shows** (plan "Snapshot format"); a field the format does not define is rejected.
- **The player lives in `apps/web/src/ui/`,** the shared place of HLD §10, so the editor can import it without the Visitor page.
- **No DOM test library.** The React components are tested in the browser; Vitest's coverage report shows them as uncovered (see "For the reviewer").
- **Not added although HLD §11 lists them:** Tailwind CSS, shadcn/ui, Zustand, TanStack Query. One page and one player do not need them.
- **Messages:** "Exhibition not found" and one message for everything else that cannot be shown; 007 owns these states.

## Owner's answers

- **2026-11-29, browser tests (hand-over on issue #17, answered in the lead's session, where the three options were offered).** The owner chose "A. Process PR trước (Recommended)" ("A. A process PR first"): the system libraries for Chromium in the dev container, `@playwright/test` with a config, `pnpm test:e2e` and a smoke test, and a CI job, in a process-lane PR before this feature. 004 is not started until that PR is merged and Chromium starts in the dev container. Done: PR #43, merged.

- **2026-11-30, size and new packages (hand-over on issue #17, answered in the lead's session, where the options were offered).**
  - Size: asked how to split a feature of about 1 600 hand-written lines, 27 files and 6 tasks, the owner chose "A. Ba feature (Recommended)" ("A. Three features"): `story-canvas` (T001, T002) and `exhibition-page` (T003, T004) as new features that can run in parallel, then `canvas-player` (this issue, unchanged; T005, T006), which depends on both. Two new roadmap rows and two new issues, drafted by the agent.
  - New packages: asked whether to approve `gsap` 3.15.1, `react` 19.3.1, `react-dom` 19.3.1, `vite` 8.3.6, `@vitejs/plugin-react` 6.2.1, `@types/react` 19.3.0 and `@types/react-dom` 19.3.0 (with `zod`, already in the repo, used in `apps/web` too), the owner chose "Duyệt cả 7" ("Approve all 7"). The other option offered, the same without GSAP (a plain calculation in its place, a change to the HLD), was not chosen: GSAP stays, as HLD §6.5 and §11 say.
  - Done: issues #44 (`[004a] Story canvas`) and #45 (`[004b] Exhibition page`) drafted with `needs-review`; the answer recorded on #17; `needs-owner` and `in-progress` removed from #17.

- **2026-11-30, later the same day (in the lead's session, after the agent had proposed the roadmap rows for the split).** The owner wrote: "Không đổi roadmap, implement 004 trong 1 PR, xoá giới hạn trong readme" ("No roadmap change, implement 004 in one PR, remove the limit in the readme"). This replaces the choice of three features above. Asked what to do with the size rule, which is in the "Feature size" section of `docs/ROADMAP.md` and not in the README, the owner chose "Xoá quy tắc ngay bây giờ" ("Remove the rule now": a process pull request of its own, before 004; 004 waits for it to be merged).
  - Done: the uncommitted roadmap edit and its branch discarded; issues #44 and #45 closed; the decision recorded on #17. The approval of the seven packages stands.
  - 004 is one feature of 6 tasks, about 27 files and about 1 600 hand-written lines.

- **2026-11-30, margin or clamping (finding of the spec review, asked in the lead's session).** HLD §6.6 says both "contain with a 5% safe margin" and "the view is clamped to the image bounds"; for a focus region at the artwork's edge both cannot hold. Offered: "Lề 5% thắng (Recommended)" (the region always keeps 5% from the window's edges; a band of plain background shows on that side) or "Kẹp biên ảnh thắng" (never background while the artwork can cover the window; the region then touches the window's edge). The question said that either way one sentence of HLD §6.6 is changed in this feature's PR. The owner chose **"Lề 5% thắng (Recommended)"**. So `docs/HLD.md` §6.6 is reworded in T001 (text in `plan.md`, "Docs touched"); no other line of `docs/` is touched.

- **2026-11-30, a reviewed test of T003 loosened (asked in the lead's session).** The reviewed `tests/web/snapshot.test.ts` read the sample with `node:fs` and checked that each media file exists on disk; `pnpm typecheck` fails on it, because the repo has no Node.js types. Offered: "Sửa test, không thêm package (Recommended)" (the test reads the sample with a JSON import, as the tests of 002 do, and drops the "file exists" check, which the browser tests of T004 and T005 take over: the images must really load; the changed test is reviewed again) or "Thêm @types/node 24.19.2" (a new dev dependency, published 2026-10-09; with one `tsc` program the Node.js globals would then type-check in browser code and the pure packages too). The owner chose **"Sửa test, không thêm package (Recommended)"**.

## Deviations

- **T003, implementation details** (`plan.md` did not fix them): `slugFromPath` returns `exhibition` with the slug, `not-exhibition` or `not-found`; `readSnapshot` returns the snapshot or a reason (`not-object`, `version`, `unknown-field`, `invalid-field`, `invalid-story` with the story format's errors, `missing-asset`, `bad-address`) and a path. A media address is accepted when it resolves, against the page's address, to `http:` or `https:`; so a relative address and one starting with `//` are accepted. `apps/web/package.json` gets only what each task needs: the link to `story-runtime`, React and Vite come with T004 and T005.
- **T003, a reviewed test corrected** by the owner's answer of 2026-11-30 (above): no `node:fs`, no "file exists" check in the unit test.

## Known limits

- **T003, nit of the code review, not taken up:** `readSnapshot` refuses the asset id `__proto__` explicitly. Zod 4.6.7 already drops such a key from a record, so the test for it passes with or without that half of the condition; it stays as a guard should Zod change.
- **T002, nits of the code review, not taken up** (optional; also for the PR description): the `gsap.ticker.sleep()` in `dispose()` is asked for by the plan but no test fails without it, because `kill()` does not wake GSAP's ticker and the last seek has already put it to sleep; it stays as a safeguard. In a Memory Reveal the view tween runs from a view to the same view, so its `ease: "none"` branch changes nothing and one ease for all scenes would do.
- **T001:** `fitView` does not guard against an artwork or a view without area (it would divide by zero). Neither can reach it: the story format rejects a region with a width or height of 0 (002), and the snapshot check rejects an image size of 0 (FR-004).

## For the reviewer

- **Coverage of the React files.** `apps/web/src/ui/StoryPlayer.tsx`, `apps/web/src/visitor-experience/ExhibitionPage.tsx` and `apps/web/src/main.tsx` cannot be run by Vitest (no DOM), so `pnpm test:coverage` reports their lines as uncovered. They are covered by the browser tests in `tests/e2e/`; a code review checks each branch of these files against a browser test.
- **Branches of the React files that no browser test runs** (T004): in `ExhibitionPage.tsx` the cleanup of the loading effect (`controller.abort()`) and the check that skips a result after it. They run when the view is unmounted or the slug changes, and under React's StrictMode in development; the built page the browser tests use has neither, because the slug is read once from the address. The cleanup stays: an effect that starts a request must be able to stop it. In `main.tsx` the `if (root)` has no false side in practice: `index.html` always has the `root` element.

## Trial (2026-11-30, scratchpad)

Results are in `plan.md` ("Checked against reality"). Two that the code must respect:

- **GSAP's ticker.** Once a timeline exists, GSAP keeps one timer alive (in a browser: one frame request after another) for as long as the page lives, also when every timeline is paused and after `kill()`. `gsap.ticker.sleep()` stops it; a later tween or seek wakes it again, so it is called after building, after every seek and in `dispose()`. With that, a paused timeline still renders at once on `seek` and no timer is left.
- **GSAP marks its targets:** it adds a `_gsap` field to the animated object.

## Outside this feature

- HLD §11 says GSAP is used "only in `story-runtime`", but no boundary rule checks it. A rule in `.dependency-cruiser.mjs` with its fixture would; it is in the roadmap's process backlog since PR #46.
- GSAP serves here as a calculator of eased values on a paused timeline, and needs the ticker workaround above. A pure function (linear interpolation with an easing formula, about 40 lines) would give the same frames with no package. That would differ from HLD §6.5 and §11, so the plan does not do it; mentioned to the owner in the hand-over.
- The zoom cap by image resolution (HLD §9.2, OQ-02) has no roadmap row that names it.
