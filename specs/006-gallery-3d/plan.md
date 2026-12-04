# Plan 006 — `gallery-3d`

Spec: [spec.md](./spec.md) · Feature lane: reviewed by the agent `reviewer` (see the "Review log" in [notes.md](./notes.md)).

On 2026-12-01 the owner approved the three new packages (see "Dependencies"; `notes.md`, "Owner's answers").

## Approach

Three layers, each testable on its own, as in 004:

1. **Where things are** is calculated in the new package `packages/gallery-layout`, pure TypeScript without a 3D library: the room's data, the hung artworks, the camera poses, the visiting order. Unit tests in Vitest, written first.
2. **Drawing** is the new package `packages/gallery-engine`: React Three Fiber components that draw the room and the hung artworks they are given and move the camera to the pose the layout gives. It decides nothing about the exhibition. Its one calculation, the pose during a move, is a plain module with unit tests; the components are tested in the browser.
3. **The page** (`apps/web/src/visitor-experience/`) reads the room and the places from the snapshot, keeps what is viewed, shows the controls and the status text, and hands the engine what to draw.

| Need | Choice | Why |
|---|---|---|
| Room data (FR-001–FR-003) | `packages/gallery-layout/src/templates/minimal-1.ts`: one frozen object; `findTemplate(id, version)` in `src/template.ts` looks it up in a list of all rooms | HLD §5: templates live in code and are versioned. In `gallery-layout`, not in the engine, because `domain` (013) needs the places and may import `gallery-layout` only (HLD §10) |
| Hanging (FR-004–FR-006) | `hangArtworks(template, placements)` in `src/layout.ts`: checks the whole list first, then gives each artwork `scale = min(maxWidth / width, maxHeight / height)` | HLD §5 "Artwork placement"; one function that either hangs everything or names the fault |
| Faults (FR-004) | `LayoutFault` enum in `src/enums/layout-fault.ts` | `.claude/rules/code-conventions.md`: a named reason is an enum of the package that owns it |
| Poses (FR-007, FR-008) | `artworkPose(template, hung, aspect)` and `overviewPose(template, aspect)` in `src/camera.ts`: distances from the vertical field of view of the room's data and the view's width ÷ height | HLD §5: the Layout Engine computes the camera focus target. A function of the aspect, so a resize needs no state |
| Order (FR-009) | `visitOrder(template, hung)` (artwork ids in the order of their places) and `neighbour(order, current, step)` in `src/navigation.ts` | The rule "what Next leads to" is tested without a browser and stays out of the component |
| Pose during a move (FR-018) | `poseDuring({ from, to, elapsedMs, through })` and `MOVE_MS` in `packages/gallery-engine/src/camera-move.ts`: an ease-in-out curve, smoothstep (`e = t² × (3 − 2t)`, with `t` the elapsed share of `MOVE_MS` from 0 to 1: a polynomial, so the halfway point is exact, which a cosine curve misses by one rounding step), each coordinate of the position `from × (1 − e) + to × e`. Since T009 the looked-at point is not blended the same way: the direction of view turns from the start's to the goal's by the shorter arc, `e` of the angle; when the two are opposite within 1°, it turns instead by a quarter turn to the direction at right angles to the start's that lies towards `through` (the rig passes the overview's direction of view, its target minus its position), or to the start's left (world up × direction) when `through` lies within 1° of the start's line, and then on to the goal's, `e` of the two arcs together; the distance to the looked-at point is the start's and the goal's blended with `e`, and the looked-at point is the position plus that direction times that distance. At `e` = 0 and 1 the looked-at point is blended like the position, so the ends are the start's and the goal's by value | Trial: this form is exact at both ends (`from + (to − from) × e` gave 5.999999999999999). No GSAP: HLD §11 keeps it inside `story-runtime`. T009, from the review of the whole branch: with position and looked-at point each on a straight line, the two pass through each other in a move between mirror-image poses (the sample's two side walls), and the view cut by 180° between two frames |
| Drawing (FR-013) | `GalleryCanvas` in `packages/gallery-engine/src/GalleryCanvas.tsx`: R3F `<Canvas>`; walls, floor and ceiling as planes with a lit material and a hemisphere light from the room's data; each artwork a plane of its hung size with `meshBasicMaterial`, `toneMapped={false}` and its gallery image as texture, set 1 cm off the wall | HLD §11: Three.js through React Three Fiber. Trial: with `toneMapped={false}` the image's colours reach the screen unchanged (difference 0), so a browser test can read them |
| Textures (FR-015) | Loaded by the engine with Three's `TextureLoader` in an effect, all before the room is shown; disposed in the effect's clean-up; the engine reports `GalleryStatus` (`Loading`, `Ready`, `Failed`, an enum of the engine) through `onStatusChange` | Trial: R3F does not dispose a texture when its mesh is removed, and `useLoader` keeps its cache for the page's lifetime; `.claude/rules/react.md` asks for disposal |
| Drawing only on change (FR-021) | `<Canvas frameloop="demand">`; the camera rig calls `invalidate()` while a move runs | Trial: at rest 0 frames and 0 `requestAnimationFrame` calls in 1 s; during a move 38–41 frames, then 0 again. The browser tests of 004 count the frames after a story is closed |
| Camera move (FR-018, FR-020) | A rig component inside the canvas: on a new goal it keeps the pose it has and the time of the move's first frame (`performance.now()`), and sets the camera to `poseDuring({ from: start, to: goal, elapsedMs: elapsed, through })` every frame until `MOVE_MS` has passed, where `goal` is the goal's pose and `through` the overview's direction of view for the view's shape at that frame (so a resize during a move bends the path instead of ending in a jump); at rest it sets the goal's pose for the current aspect | Trial: under `frameloop="demand"` the `delta` R3F passes after a rest is the length of the rest, so adding up `delta` ends a move in two frames. No timer is used |
| Clicks (FR-016) | `onClick` on the artwork meshes, reported as `onSelect(artworkId)` | Trial: R3F's `onClick` fires for a mouse click at the artwork's projected position, 2 px inside the edge hits, 2 px outside misses |
| No WebGL (FR-015) | `canUseWebGl()` in `packages/gallery-engine/src/web-gl.ts` (`document.createElement("canvas").getContext("webgl2") !== null`, in a `try`), asked by the page before it mounts `GalleryCanvas` | Trial: without a context R3F throws while rendering and React empties the whole page; the `fallback` prop of `<Canvas>` does not show; an error boundary would have to be a class component, which `.claude/rules/react.md` rules out |
| Snapshot (FR-011) | `packages/contracts/src/snapshot.ts` gains `template: { id; version }` and, per artwork, `slotId` and `galleryImage: { url; width; height }`; `readSnapshot` gains the checks: shape (Zod, long edge at most 2048), `findTemplate`, `hangArtworks`, addresses; two new `SnapshotReason` members (`UnknownTemplate`, `BadLayout`) | The check of 004 stays the one gate; `apps/web` may import `gallery-layout` (HLD §10) |
| Page (FR-013–FR-015, FR-017, FR-019) | `apps/web/src/visitor-experience/GalleryView.tsx`: a `<section>` named "3D gallery" that can take the keyboard focus, with the canvas, the three buttons and a `role="status"` text; it keeps the viewed artwork's id (`null` = the whole room), whether the camera moves (`aria-busy`) and the engine's status, in the hook `useGalleryView.ts` (review of the whole branch), so the component is markup; the buttons are rendered while the room is shown; the arrow keys are looked up by the browser's key name and left alone when a modifier is held; the stage is 16:9 at the page's width and at most 80% of the window's height; `ExhibitionPage.tsx` shows it above the list | A page component coordinates; the engine gets data and callbacks (`.claude/rules/react.md`) |
| Keys (FR-017, FR-021) | One `onKeyDown` on the section for the Left and Right arrows | Focus inside the section or on its buttons bubbles there. The story player is a modal dialog: while it is open the page behind is inert, so neither keys nor clicks reach the room |
| Sample (FR-012) | `sample-exhibition.json` names `minimal` version 1 and three artworks: "The Chair by the Window" (1600 × 1000, with its story) in `back-2`, "Harbour at Dawn" (1000 × 1400) in `left-1`, "Three Pears" (1200 × 1200) in `right-1`. Five new SVG drawings in `apps/web/public/snapshots/media/` (a gallery image for each artwork at half the story size, a story-size image for the two new ones). Each gallery drawing has `width` and `height` attributes, a band of one flat colour along its four edges (a fifth of each side), a block of another flat colour in its middle and, since the review of the whole branch, a mark of a third flat colour over the band's top-left corner (a fifth of each side), so a mirrored or upside-down artwork shows; no two gallery drawings share a colour, and none is the wall's or the floor's | Trial: an SVG without `width`/`height` cannot be used as a texture (it draws black). The flat colours are what the browser tests read from the screen |
| UI text (FR-023) | New keys `gallery.*` in `apps/web/src/locales/en.json`; the status text uses `{{title}}`, `{{number}}` and `{{total}}` (not `{{count}}`, which is i18next's plural option) | `.claude/rules/i18n.md` |
| Browser tests (FR-024) | `tests/e2e/gallery.spec.ts`, helpers in `tests/e2e/gallery-support.ts`: the screen position of a point for a pose, which is the projection helper of the layout tests (`tests/gallery-layout/projection.ts`, T004; plain math, checked in the trial against Three's own projection to 1.5e-8 px) scaled to the canvas's box, and the colours at screen points read from a screenshot decoded in the page (`createImageBitmap`, a 2D canvas). The frame counter that `story-player.spec.ts` has inline (an init script around `requestAnimationFrame`, and `rafCalls`) moves to `tests/e2e/support.ts` as `countFrames(page)` and `frameCalls(page)`, used by both spec files | Trial: both work in the repo's test browser with `playwright.config.ts` unchanged; no image library and no `preserveDrawingBuffer` needed |

### Coordinates and the room `minimal@1`

Metres. `x` runs from left to right as seen from the overview, `y` up from the floor, `z` towards the Visitor: the back wall is at `z = −depth / 2`, the open front at `z = +depth / 2`.

```ts
type Point3 = { x: number; y: number; z: number };
type Slot = { id: string; center: Point3; normal: Point3; maxWidth: number; maxHeight: number };
type GalleryTemplate = {
  id: string;
  version: number;
  room: { width: number; depth: number; height: number };
  surfaces: { wall: string; floor: string; ceiling: string }; // colours
  light: { sky: string; ground: string; intensity: number }; // one hemisphere light
  camera: { verticalFovDegrees: number; fill: number; wallMargin: number }; // fill: share of the view an artwork may take
  slots: readonly Slot[]; // in visiting order
};
```

`minimal@1`: room 12 × 8 × 4; camera: field of view 50°, fill 0.7, wall margin 0.5; slots, in order: `left-1` at (−6, 1.6, 0) facing (1, 0, 0); `back-1` at (−4, 1.6, −4), `back-2` at (0, 1.6, −4), `back-3` at (4, 1.6, −4), each facing (0, 0, 1); `right-1` at (6, 1.6, 0) facing (−1, 0, 0); each 2.4 wide and 1.8 high at most. Light walls and ceiling, a wooden-coloured floor; the exact colours are in the data file and in the test that freezes it.

### Public API of `gallery-layout`

```ts
function findTemplate(id: string, version: number): GalleryTemplate | undefined;

type Placement = { artworkId: string; slotId: string; image: { width: number; height: number } };
type HungArtwork = { artworkId: string; slotId: string; width: number; height: number; center: Point3; normal: Point3 };
enum LayoutFault { UnknownSlot = "unknown-slot", SlotTaken = "slot-taken", ArtworkTwice = "artwork-twice", ImageSize = "image-size" }
function hangArtworks(
  template: GalleryTemplate,
  placements: readonly Placement[],
): { ok: true; artworks: HungArtwork[] } | { ok: false; fault: LayoutFault; artworkId: string };

type Pose = { position: Point3; target: Point3 };
function artworkPose(template: GalleryTemplate, hung: HungArtwork, aspect: number): Pose;
function overviewPose(template: GalleryTemplate, aspect: number): Pose;

function visitOrder(template: GalleryTemplate, artworks: readonly HungArtwork[]): string[];
function neighbour(order: readonly string[], current: string | null, step: 1 | -1): string | null;
```

- `hangArtworks` reports the first fault in the list's order; an image size is at fault when a side is not a number above 0. The result's artworks are in the list's order.
- `artworkPose`: with `t = tan(fov / 2)`, `fill` and `wallMargin` from the room's `camera`, the distance is `max(height / 2 / (fill × t), width / 2 / (fill × t × aspect))`, never less than `wallMargin` (the camera keeps that distance from the wall the artwork hangs on, too: a very flat artwork in a very wide view would otherwise bring it nearer), and limited so that the camera stays `wallMargin` from the wall it would reach and does not pass the open front; position = centre + normal × distance; target = centre.
- The numbers are the room's data; the two formulas are shared by all rooms. Both are frozen for `minimal@1`: the data by the test of T002, the views they give by a test of T004 that writes out the overview pose and the pose facing a 2.4 × 1.8 artwork in each slot at 16:9 (FR-003).
- `overviewPose`: distance from the front opening `max(height / 2 / t, width / 2 / (t × aspect))`; position (0, height / 2, depth / 2 + distance); target (0, height / 2, −depth / 2).
- `neighbour`: `null` is the overview; from `null`, step 1 gives the first and step −1 the last; otherwise the next or previous in a circle; an empty order gives `null`.

### Public API of `gallery-engine`

```ts
const MOVE_MS = 1200;
function poseDuring(input: { from: Pose; to: Pose; elapsedMs: number; through: Point3 }): Pose; // from at 0 and before, to at MOVE_MS and after
function directionOf(pose: Pose): Point3; // target minus position

function canUseWebGl(): boolean;

enum GalleryStatus { Loading = "loading", Ready = "ready", Failed = "failed" }
type GalleryArtwork = HungArtwork & { imageUrl: string };
type GalleryCanvasProps = {
  template: GalleryTemplate;
  artworks: readonly GalleryArtwork[];
  viewedArtworkId: string | null; // null = the whole room
  onSelect: (artworkId: string) => void;
  onMovingChange: (isMoving: boolean) => void;
  onStatusChange: (status: GalleryStatus) => void;
};
const GalleryCanvas: (props: GalleryCanvasProps) => ReactElement;
```

The engine imports `gallery-layout` for the types and the two pose functions, and nothing from `apps/`, `domain` or `story-runtime`. The canvas has no text of its own: the page names it.

### Snapshot format, version 1, extended (`contracts`)

```ts
type Snapshot<TStory = unknown> = {
  snapshotVersion: 1;
  exhibition: { title: string; lang: string };
  template: { id: string; version: number };
  artworks: {
    id: string;
    title: string;
    slotId: string;
    image: { url: string; width: number; height: number }; // the story-size image (004)
    galleryImage: { url: string; width: number; height: number }; // long edge at most 2048
    story?: TStory;
  }[];
  assets: Record<string, { url: string }>;
};
```

The version stays 1: no snapshot is published before 016, and the plan of 004 foresaw that 005, 006 and 016 add the parts they show. The tests of 004 that build their own artworks get the new fields in their data (`tasks.md`, T005).

## Dependencies

New packages, each the newest version on 2026-12-01; all are older than `minimumReleaseAge` (21 days), so none is held back. **Approved by the owner on 2026-12-01** (`notes.md`, "Owner's answers").

| Package | Version | Published | Where | For | Checked |
|---|---|---|---|---|---|
| `three` | 0.187.0 | 2026-10-30 | `packages/gallery-engine` | The 3D library of HLD §11 | MIT; no dependencies, no `engines`, no install script. Ships no types |
| `@react-three/fiber` | 9.8.2 | 2026-10-14 | `packages/gallery-engine` | Three.js as React components (HLD §11) | MIT; peers `react >=19 <19.4` (the repo has 19.3.1; a later move to React 19.4 needs a newer fiber) and `three >=0.156`; brings `zustand` 5.1.0, `its-fine` 2.1.1 (with `@types/react-reconciler` 0.28.9), `suspend-react` 0.1.3, `react-use-measure` 2.1.7, `use-sync-external-store` 1.7.0, `@babel/runtime` 7.29.13, `buffer` 6.0.3 (with `base64-js` 1.5.1 and `ieee754` 1.2.1) and `@types/webxr` 0.5.24; `scheduler` 0.28.0 is in the lockfile already |
| `@types/three` | 0.187.0 | 2026-10-30 | `packages/gallery-engine` (dev) | Types for `three`, which has none | MIT; brings, as types only, `@dimforge/rapier3d-compat` 0.12.0, `@tweenjs/tween.js` 23.1.3, `@types/stats.js` 0.17.4, `fflate` 0.8.3, `meshoptimizer` 1.1.1 |

Already in the repo, used in one more place: `react` ^19.3.1 as a peer dependency and `@types/react` ^19.3.0 as a dev dependency of `packages/gallery-engine`. Workspace links (`workspace:*`, nothing downloaded): `gallery-engine` → `gallery-layout`; `apps/web` → `gallery-layout`, `gallery-engine`. `gallery-layout` depends on nothing.

Not added: `@react-three/drei` (nothing here needs it), a tween library (the move is one formula), an image library for the tests (the page decodes the screenshot), Tailwind CSS, shadcn/ui, Zustand as a direct dependency, TanStack Query.

## Checked against reality (trial of 2026-12-01, scratchpad copy of the repo with its `pnpm-workspace.yaml` and `.npmrc`)

- `pnpm install` with the three packages: 19 new packages in the lockfile, no peer warning; `pnpm install --frozen-lockfile` passes afterwards; `pnpm audit --prod`: no known vulnerabilities.
- `pnpm typecheck` and `pnpm lint` pass with an R3F component in `packages/gallery-engine/src/` and no change to `tsconfig.json`, `eslint.config.js` or `.dependency-cruiser.mjs`: R3F's JSX elements (`<mesh>`, `<planeGeometry>`) are typed as soon as a file imports from `@react-three/fiber`, and a wrong prop is a compile error.
- The repo's test browser (chromium-headless-shell, default options) gives the canvas a WebGL 2 context drawn in software (SwiftShader); about 40 frames per second for a small scene at 1280 × 720, so no test asserts a frame rate.
- Colours: an SVG's `#c0392b` is read back from a screenshot as exactly (192, 57, 43) with `toneMapped={false}`; with the default tone mapping it is (206, 47, 37).
- `frameloop="demand"`, the `delta` after a rest, clicks, clean-up on unmount (one context-lost event, no geometry or texture left) and the missing-WebGL case behave as the table above says. A test without WebGL needs its own browser options (`--disable-webgl`), which Playwright allows only at the top of a test file: `tests/e2e/gallery-no-webgl.spec.ts`.
- Size: the built script grows from 450 kB to 1 378 kB (145 kB to 391 kB gzipped), because R3F registers the whole of Three.js. Vite prints its "chunk larger than 500 kB" warning; the build passes. Loading the room's code separately (`React.lazy`) would keep the first script at 453 kB; not done here, see `notes.md`.
- With R3F 9.8.2 and three 0.187 the browser console shows "THREE.Clock: This module has been deprecated" once per canvas; it comes from R3F.
- `pnpm test:coverage` lists the `.tsx` files of `gallery-engine` at 0%, as it does for the React files of `apps/web` (see "Tests").

## Tests

- **Vitest**, test-first (CLAUDE.md §4): `tests/gallery-layout/` (`template.test.ts`, `layout.test.ts`, `camera.test.ts`, `navigation.test.ts`), `tests/gallery-engine/camera-move.test.ts` (it imports the module by its file, not the package's index, which would load Three.js in Node), `tests/web/snapshot.test.ts`.
- **Playwright**: `tests/e2e/gallery.spec.ts` and `tests/e2e/gallery-no-webgl.spec.ts`. They read what a Visitor sees: the status text, the buttons by role and name, `aria-busy`, and the colours on screen at points calculated from the layout's poses. Frames are counted with the helper moved from `story-player.spec.ts` to `tests/e2e/support.ts` (T007); in `story-player.spec.ts` only the place of that helper changes, which the tests review of T007 checks against the merged file.
- **Tests of 004 whose data changes** (T005): the helper `artwork()` and `base()` of `tests/web/snapshot.test.ts`, the type of `sample` in `tests/e2e/support.ts`, and the artworks that `exhibition-page.spec.ts` writes by hand. Each gets the new fields; no expectation changes. The tests review of T005 compares them with the merged ones.
- **Coverage.** `GalleryCanvas.tsx`, `GalleryView.tsx`, `web-gl.ts`, the engine's `enums/gallery-status.ts` and its `index.ts` run only in the browser, so `pnpm test:coverage` reports them as uncovered; each task's review checks them against the browser tests, as for the player (`notes.md`, "For the reviewer", names the browser test for each). Rules stay out of these files.

## CLAUDE.md §3

Rule 2: titles are rendered as text by React; addresses are checked before use. Rules 3–5: no Supabase, no database, no API; the page reads static files. Rule 6: `gallery-layout` imports nothing and uses no I/O; the existing boundary rules `pure-no-node-builtins` and `pure-allowlist` and the ESLint network rule already cover its folder. Rule 7: `gallery-engine` imports `gallery-layout`, React, R3F and Three.js only (`engine-no-business-rules` already forbids `domain`); `story-runtime` neither imports the engine nor is imported by it, and gains one line: GSAP's ticker sleeps from the moment its canvas module loads, so that the page requests no frame at rest (T007; the owner's decision of 2026-12-02, `notes.md`). Rule 8: the camera move reads the time of its first frame and the current time; no timer. Rule 9: `minimal@1` is frozen by a test. Rule 10: no key.

## Docs touched

`README.md` (one line under "Checks": the sample exhibition now opens with the room). No change to `docs/`: HLD §5, §8.5, §10 and §11 already describe this design.

## Expected size

Hand-written lines; the lockfile, the sample JSON and the drawings are not counted.

| Task | Source | Tests | Files |
|---|---|---|---|
| T001 `ExhibitionPage.tsx` in line with the rules | 20 | 0 | 1 |
| T002 room data and lookup | 70 | 120 | 6 |
| T003 hanging | 60 | 180 | 4 |
| T004 poses and order | 70 | 200 | 5 |
| T005 snapshot and sample | 70 | 200 | 14 |
| T006 pose during a move | 30 | 100 | 4 |
| T007 the room on the page | 260 | 200 | 12 |
| T008 moving between artworks | 110 | 220 | 6 |
| **Total** | **about 690** | **about 1 220** | **about 45** |
