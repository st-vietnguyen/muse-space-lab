# Plan 004 — `canvas-player`

Spec: [spec.md](./spec.md) · Feature lane: reviewed by the agent `reviewer` (see the "Review log" in [notes.md](./notes.md)).

On 2026-11-30 the owner approved the new packages (see "Dependencies") and decided that this stays one feature and one pull request (`notes.md`, "Owner's answers").

## Approach

Three layers, each testable on its own:

1. **What to show at a story time** is calculated in `packages/story-runtime`, without a DOM: the focus fit as a pure function, and the frame (view, archival image, caption) from a paused GSAP timeline that is seeked to the clock's time (HLD §6.5). Unit tests in Vitest.
2. **Which exhibition** is read in `apps/web/src/visitor-experience/`: the slug from the address, the snapshot from a static file, checked before use. Plain TypeScript, unit tests in Vitest.
3. **Drawing and controls** are React components in `apps/web`: the exhibition page and the player. They hold no rule of their own: each frame they read the clock, ask layer 1 and write the result to the page. They are tested in the browser (Playwright).

| Need | Choice | Why |
|---|---|---|
| Focus fit (FR-013), stage and archival image place (FR-010) | `fitView(view, artwork, stage)`, `stageSize(window, overlay)` and `overlayBox(window, overlay, image)` in `packages/story-runtime/src/fit.ts` | HLD §13.1 lists the focus fit under `story-runtime` (pure timeline). Per direction: centred offset, then the two limits of FR-013 point 3, the margin applied last so it always wins |
| Frame at a time (FR-007–FR-012, FR-015, FR-016) | `createStoryCanvas(story)` in `src/canvas.ts`: one paused GSAP timeline over a plain object `{ x, y, width, height, opacity }`; `frameAt(timeMs)` seeks it and returns a copy; which archival image and which caption come from `positionAt` (003) | HLD §6.5 and §11: GSAP, only in `story-runtime`, paused and seeked to the clock. Animating a plain object keeps the DOM out of the package and makes the frame testable in Node (trial). The view is in artwork coordinates, so a window resize needs no new timeline |
| Continuity and seek (FR-007, FR-016) | Every tween is a `fromTo` with both ends calculated when the timeline is built (the end view of scene n is the start view of scene n+1) | A `to` tween takes its start value when it first renders, which depends on the order of seeks |
| Easing (FR-009, FR-011) | `power2.inOut` for the view; `none` (linear) for the fades | Slow at both ends; a fade reaches exactly 1 and 0 |
| No timers (FR-017, FR-023) | `gsap.ticker.sleep()` after the timeline is built, after every seek and in `dispose()` | Trial: GSAP's own ticker keeps one timer (in a browser: a frame request) alive for as long as the page lives, also when every timeline is paused. Asleep, seeks still render at once and `vi.getTimerCount()` stays 0 |
| Snapshot type | New package `packages/contracts`, `src/snapshot.ts`: types only, importing nothing. The story's type is a type parameter (`Snapshot<TStory>`), so `contracts` does not import `story-schema` | HLD §10: the snapshot type lives in `contracts`, which has no outgoing arrow in the dependency diagram; this is the first feature that needs it |
| Snapshot check (FR-004) | `readSnapshot(input, pageUrl)` in `apps/web/src/visitor-experience/snapshot.ts`: a strict Zod schema typed against the `contracts` type, each story through `parseStory`, asset ids and addresses checked | `contracts` holds no logic (HLD §10). Zod is the validation library (HLD §11), already in the repo |
| Slug and address (FR-005) | `slugFromPath(pathname)` and `snapshotUrl(slug)` in `apps/web/src/visitor-experience/route.ts`; no router library | One route. The slug pattern of HLD §9.4 is checked before the slug is put into an address |
| Missing snapshot (FR-005) | `isSnapshotAnswer(ok, contentType)` in `snapshot.ts`: a snapshot file exists only when the answer is OK and its `Content-Type` is `application/json` | Trial: `vite preview` answers a missing JSON file with the app's `index.html`, status 200, `text/html`; a real JSON file comes as `application/json` |
| Player stays shared (FR-026) | A new rule `ui-no-pages` in `.dependency-cruiser.mjs`: `apps/web/src/ui/` may not import `apps/web/src/visitor-experience/` (the page that opens the player). The Creator folders are left out: a fixture of feature 001 (`ui/button.ts`) imports the Creator API client from `ui/`, and whether shared components may do that is not this feature's question; a fixture and a test in `tests/boundaries/` as for the other rules | A check is added, none is loosened; listed in the PR description as a change to the check configuration |
| Sample (FR-003) | `apps/web/public/snapshots/exhibitions/sample-exhibition.json` and two SVG drawings in `apps/web/public/snapshots/media/`; link `/e/sample-exhibition` | Mirrors `media-public/exhibitions/{slug}.json` (HLD §9.4), so 016 changes only the base address. SVG: text, reviewable, sharp at any zoom |
| App shell | `apps/web`: Vite, React, `index.html`, `src/main.tsx`; plain CSS in one file | HLD §11. Tailwind and shadcn/ui are not needed for one page and one player; they come with the Creator pages |
| Exhibition page (FR-001, FR-005) | `apps/web/src/visitor-experience/ExhibitionPage.tsx` | HLD §10 |
| Player (FR-006, FR-014, FR-018–FR-026) | `apps/web/src/ui/StoryPlayer.tsx`: a native `<dialog>` opened with `showModal()`; inside it the artwork `<img>`, one archival `<img>` per archival asset of the story (all kept in the page; per frame only their box and opacity are written, opacity 0 for all but the frame's), the caption, and the controls (`<button>`s and an `<input type="range">`) | `ui/` is the shared place both the Visitor page and the Creator studio may import (HLD §10; the boundary rule keeps `visitor-experience` away from `creator-studio`). `<dialog>` keeps the focus off the page behind, makes that page inert, closes on Escape and returns the focus, without code or a library |
| Progress bar | `<input type="range">` named "Progress", `min` 0, `max` the story's length in milliseconds, `step` "any"; its value is the story time in milliseconds. It is shown, at 0, also while the story's images load and when they failed | The browser tests read and set the story time through it |
| Frame loop (FR-014, FR-017) | One `requestAnimationFrame` loop in the player while it is open: `clock.read()` → `canvas.frameAt()` → `fitView()` → `style.transform`, `style.opacity`, caption text, range value. The stage is measured from the dialog (`clientWidth`, `clientHeight`), not from the window. React state changes only when the status, the clock status or the caption changes | HLD §12.1: transform/opacity, no re-render per frame. Cancelled on close together with `canvas.dispose()` |
| Named values | A string that names a kind, status, reason, effect or placement is a member of a TypeScript string `enum` (the enum is also the type), one enum per file, in an `enums/` folder of the owner: `packages/story-schema/src/enums/` (`EffectType`, `RevealPlacement`, `StoryRule`; the Zod schema is built from the first two, so the inferred `Story` type carries the enum types), `packages/story-runtime/src/enums/` (`ClockStatus`), `apps/web/src/enums/` (`LoadKind`, `RouteKind`, `PlayerStatus`, `SnapshotReason`; in `apps/web`, not in a page folder, because `ui/` may not import a page). The string values are those of the JSON format. Where a state decides what is shown, a `Record<Enum, …>` lookup replaces a row of `if`s | The owner's convention (PR #47; the owner chose the `enum` keyword over `as const` objects) |
| UI text (FR-025) | `apps/web/src/locales/en.json` through i18next and react-i18next: `apps/web/src/i18n.ts` starts i18next at once from that file (`lng` and `fallbackLng` `en`, no detection, no network loading, no Suspense, `escapeValue: false` because React escapes), `main.tsx` imports it first; the components read texts with `useTranslation()`; `apps/web/src/i18next.d.ts` types the keys from `en.json`, so a missing key is a compile error | OQ-22: one place per app; the owner's decision of 2026-11-30 (second approval, `notes.md`) |
| Browser scenario (FR-027) | `tests/e2e/story-player.spec.ts` and `tests/e2e/exhibition-page.spec.ts`, with their shared helpers in `tests/e2e/support.ts`; `playwright.config.ts` gets `webServer` (build, then `vite preview`) and `baseURL` | The CI job `e2e` runs `pnpm test:e2e` unchanged (trial) |

### Public API added to `story-runtime`

```ts
type Rect = { x: number; y: number; width: number; height: number }; // artwork-relative, 0–1
type Size = { width: number; height: number }; // pixels
type Placement = { scale: number; left: number; top: number }; // artwork drawn at (left, top), size × scale
function fitView(view: Rect, artwork: Size, stage: Size): Placement;

type Overlay = { assetId: string; placement: "over" | "beside"; opacity: number };
function stageSize(window: Size, overlay: Overlay | null): Size;

type Box = { left: number; top: number; width: number; height: number }; // window pixels
function overlayBox(window: Size, overlay: Overlay, image: Size): Box;

type Frame = { view: Rect; overlay: Overlay | null; caption: string | null };
type StoryCanvas = { frameAt(timeMs: number): Frame; dispose(): void };
function createStoryCanvas(story: Story): StoryCanvas;
```

`overlay` is `null` outside Memory Reveal scenes; inside one it is that scene's image with its opacity (0 at both ends).

### Snapshot format, version 1 (`contracts`)

```ts
type Snapshot<TStory = unknown> = {
  snapshotVersion: 1;
  exhibition: { title: string; lang: string };
  artworks: { id: string; title: string; image: { url: string; width: number; height: number }; story?: TStory }[];
  assets: Record<string, { url: string }>;
};
```

The parts of HLD §8.5 this feature does not show (template, gallery configuration, slots, variants per size, audio with `durationMs`) are added by 005, 006 and 016, each with a `snapshotVersion` step if it breaks this shape. The sample is the only snapshot until 016, so nothing published depends on version 1.

## Dependencies

New packages, each the newest version that `minimumReleaseAge` (21 days) allows on 2026-11-30. **Approved by the owner on 2026-11-30** (`notes.md`, "Owner's answers").

| Package | Version | Published | Where | For | Checked |
|---|---|---|---|---|---|
| `gsap` | 3.15.1 | 2026-11-04 | `packages/story-runtime` | The paused timeline of HLD §6.5 | No dependencies, no install script. Licence: GSAP "standard no charge" licence, not an open-source one |
| `react` | 19.3.1 | 2026-10-14 | `apps/web` | The page and the player | No dependencies |
| `react-dom` | 19.3.1 | 2026-10-14 | `apps/web` | Rendering React in the browser | Peer `react ^19.3.0`; brings `scheduler` 0.28.0 |
| `vite` | 8.3.6 | 2026-11-05 | `apps/web` (dev) | Dev server and build | Node.js `^20.19.0 \|\| >=22.12.0` (`.nvmrc` fits). Vitest already brings Vite 8.3.5; the lockfile moves it to 8.3.6 for both. 8.3.8 and 8.4.0 are too new |
| `@vitejs/plugin-react` | 6.2.1 | 2026-11-02 | `apps/web` (dev) | JSX and fast refresh in Vite | Peer `vite ^8.0.0`; 6.3.0 is too new |
| `@types/react` | 19.3.0 | 2026-09-09 | `apps/web` (dev) | Types | Brings `csstype` 3.2.3; 19.3.1–19.3.3 are too new |
| `@types/react-dom` | 19.3.0 | 2026-09-09 | `apps/web` (dev) | Types | Peer `@types/react ^19.3.0` |
| `i18next` | 27.0.1 | 2026-11-07 | `apps/web` | The app's texts (FR-025) | MIT; no dependencies; Node.js >= 22. Approved by the owner on 2026-11-30 (second approval, `notes.md`) |
| `react-i18next` | 18.0.1 | 2026-11-08 | `apps/web` | `useTranslation()` in the components | MIT; peers `react >= 18` and `i18next >= 27.0.1`; brings `html-parse-stringify` 4.0.1 (no dependencies). Approved by the owner on 2026-11-30 (second approval, `notes.md`) |

Already in the repo, used in one more place: `zod` ^4.6.7 (in `story-schema` since 002) becomes a dependency of `apps/web` too. Workspace links (`workspace:*`, nothing downloaded): `apps/web` → `story-runtime`, `story-schema`, `contracts`. `contracts` depends on nothing; `apps/web` uses `Snapshot<Story>`.

Not added: a router, Tailwind CSS, shadcn/ui, Zustand, TanStack Query (nothing here needs them yet), a DOM test library or `jsdom` (the React parts are tested in the browser), an ESLint plugin for React.

## Checked against reality (trial of 2026-11-30, scratchpad copy of the repo with its `pnpm-workspace.yaml` and `.npmrc`)

- `pnpm install` with the packages above: no peer warning; the lockfile gains the seven packages plus `scheduler` and `csstype` and moves Vite from 8.3.5 to 8.3.6. `pnpm install --frozen-lockfile` passes afterwards. `pnpm audit --prod`: no known vulnerabilities.
- `pnpm typecheck` (the repo's single `tsc` program) accepts `.tsx` once `tsconfig.json` has `"jsx": "react-jsx"`. A CSS import needs `apps/web/src/vite-env.d.ts` (`/// <reference types="vite/client" />`); without it `tsc` reports TS2882. Imports written with `.js` (NodeNext) resolve to `.ts`/`.tsx` in Vite and in `tsc`.
- GSAP in Node, under Vitest: a paused timeline over a plain object seeks forwards and backwards to exact values. GSAP adds a `_gsap` field to the object, so `frameAt` copies the fields it returns. The ticker behaves as the table above says.
- `pnpm lint` passes with `apps/web` and `packages/contracts` present (Prettier, ESLint on `.tsx`, dependency-cruiser: 38 modules, no violation); `apps/web/dist/` is ignored by all three already.
- `pnpm test:e2e` with `webServer: { command: "pnpm -C apps/web build && pnpm -C apps/web preview", url: "http://localhost:4173" }`: the build runs, `/e/<slug>` is served the app, a static JSON under `public/` is fetched, a test sees a value driven by the clock and GSAP change in the page. The requests seen: the page, one script, one stylesheet, the JSON.
- `pnpm test:coverage` lists `apps/web/src` at 0% for files no Vitest test imports: the `.tsx` files will show as uncovered there (see "Tests").

## Tests

- **Vitest** (`tests/story-runtime/`, `tests/web/`): `fitView`, `stageSize`, `createStoryCanvas`, `slugFromPath`, `snapshotUrl`, `readSnapshot`, and the sample against the reference story. Test-first (CLAUDE.md §4).
- **Playwright** (`tests/e2e/`): the exhibition page and the player. The tests read what a Visitor sees: text, the progress bar's value, the computed transform and opacity of the images, the focused element. To see that no frame is requested after close, a script added before the page loads counts the calls to `requestAnimationFrame`. Written before the component code, as the tests of their task.
- **Coverage.** `StoryPlayer.tsx`, `ExhibitionPage.tsx` and `main.tsx` run only in the browser, so `pnpm test:coverage` (Vitest) reports them as uncovered. Each task's review checks them against the browser tests instead; `notes.md` records this for the reviewer. Rules stay out of these files: a condition that can be a pure function goes to layer 1 or 2.

## CLAUDE.md §3

Rule 1: the canvas and the clock in `story-runtime` and the one `StoryPlayer` in `ui/` are what the editor will use; nothing is specific to the Visitor page. Rule 2: captions and titles are rendered as text by React; addresses are checked (FR-004); nothing from a story is executed. Rules 3–5: no Supabase, no database, no API; the Visitor page fetches one static file. Rule 6: `contracts` holds types only; `story-schema` is unchanged. Rule 7: `story-runtime` gets no network call and no gallery; GSAP stays inside it. Rule 8: one clock, one frame loop, GSAP's ticker asleep, no `setTimeout`. Rule 9: nothing published exists yet. Rule 10: no key.

## Docs touched

`README.md` ("Checks": how to start the web app and open the sample). `docs/HLD.md` §6.6, one sentence, by the owner's answer of 2026-11-30 (`notes.md`): "the view is clamped to the image bounds, and beyond them the Atmosphere background shows" becomes "the view is moved towards the image so that as little background as possible shows, but never so far that the region loses its margin; beyond the image bounds the Atmosphere background shows". HLD §6.5, §10 and §11 already describe this design.

## Expected size

Counted per test case, about 10 lines each (the lesson of 003, `specs/003-story-clock/notes.md`). Hand-written lines; the lockfile, the sample JSON and the two drawings are not counted.

| Task | Source | Tests | Lines | Files |
|---|---|---|---|---|
| T001 focus fit and archival image place | 65 | 230 | 295 | 4 |
| T002 story canvas (GSAP) | 85 | 250 | 335 | 4 |
| T003 snapshot: type, check, slug, sample | 135 | 240 | 375 | 9 |
| T004 app shell and exhibition page | 165 | 100 | 265 | 11 |
| T005 player: canvas, play/pause, close | 230 | 170 | 400 | 8 |
| T006 player: seek, skip, end, keyboard | 80 | 100 | 180 | 4 |
| **Total** | **760** | **1 090** | **about 1 850** | **about 32** |

No size limit applies: the owner decided on 2026-11-30 to keep this one feature and one pull request, and the size rule was removed by PR #46 (`notes.md`, "Owner's answers").
