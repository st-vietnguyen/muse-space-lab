# Notes 007b — `realistic-room`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 6 / 1 / 1 / 4 | needs-owner (HLD edit rests on an answer given in the session) answered by quoting the answer on #91 and in this file; the owner confirms the HLD wording at the PR. The other findings are fixed; the question is confirmed and fixed (`onFrameRate` is passed only with the switch on) | reviewer 90 663 · 3 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 1 | Nit not taken up (no change after round 2): T006's first test bullet names no file; it belongs to `tests/e2e/dark-room-look.spec.ts` | reviewer 107 025 (continued) · under 1 |
| T001 tests | 1 | CHANGES, checked by the lead | 0 / 2 / 0 / 1 / 2 | 2 should-fix and 1 nit fixed (helper `roomOf` in `rooms.ts`, the minimal one reused because the reviewer asked; a dark@1 snapshot with `left-3` → `BadLayout`, fails today with `unknown-template`, would catch a room-specific skip of the layout check; roughness, metalness and frame size checked, would catch roughness 1.5 or depth 0). Nit not taken: the camera `describe.each` stays over both rooms as T001 words it. Question answered: FR-008's behaviour is T002's lightmap tests; T001 gives the data fields. Staged blobs: camera.test `ea86d53`, layout.test `7829904`, rooms `d90078f`, template.test `e186786`, snapshot.test `dcae05b` | implementer 97 971 · 5, fixes 106 311 (continued) · 1; reviewer 61 270 · 2 |
| T001 code | 1 | PASS | 0 / 0 / 0 / 0 / 2 | Nits not taken up (nothing changed after the review): each surface colour is written in both `surfaces` and `realism.surfaces.*.colour` (from the plan's type; T003 settles which field is read, see "Deviations"); a spotlight's `target` is its slot's own frozen `center` object. The lead's run: lint, typecheck, 3954 unit tests, coverage; no browser test (nothing in `apps/web` or `tests/e2e`) | implementer 118 168 (continued) · 4; reviewer 46 892 · 1 |

## Decisions while drafting

- 2026-12-23: the spec is drafted before the plan. HLD §5 makes the room from glTF assets, lightmaps baked in Blender and compressed textures, and leaves the post-processing and texture-compression packages to this plan. The dev container has no Blender and no texture encoder (`which blender toktx basisu gltf-transform`: none), and HLD §11 lists no tool for either. Three.js 0.187.0, already in the repo, brings what the browser needs: `EffectComposer` with `UnrealBloomPass` and `OutputPass`, `KTX2Loader` with its Basis transcoder, `GLTFLoader`, `Reflector`, `RoomEnvironment`. The way the room's assets are made, and who measures on the reference laptop, are handed over before the plan is written (start-feature step 4).

## Owner's answers

- 2026-12-23, to the hand-over on issue #91 (comment 7984005437), in the lead session: "Theo bạn đề xuất hết đi" ("take all your recommendations"). So:
  1. Option B with generated textures: the room's shape, frames and fittings are built in code; the surface textures and the brightness-only lightmaps are made by a script of the repo (seeded noise, the template's light data) and saved as WebP with `sharp`. No Blender, no glTF, no KTX2 tool.
  2. No new package: post-processing, environment and reflection come from Three.js's own modules.
  3. The owner measures on the reference laptop: the first corner (FR-020) and the finished room (FR-022), each after a hand-over. The laptop is named with the numbers.
  4. The draft spec's assumptions stand.
  HLD §5 ("Realism") and §11 ("3D Gallery") are updated in this branch on this answer. They are protected paths, so the merge gate refuses the PR and the owner merges it. The answer is quoted on #91 (comment 7984311859). The HLD wording goes beyond the hand-over's words in two places, both taken from what the owner accepted: the artworks are never lit, tone mapped or post-processed (the issue's "true colours" criterion), and the lower tier drops the floor reflection (assumption 4). The owner confirms the wording when the PR is handed over.

## Deviations

- T001: the values that the plan's draft of `dark@1` leaves open were chosen by the implementer: the light, the slot positions, the spotlights (cone 24°, softness 0.35, 4.1 m high, 1.2 m from the wall), the surface materials, `roomBrightness` 0.12, edge darkening 0.6 m / 0.45, environment 0.25, the frame (5 cm border, 4 cm deep), the reflection 0.25 and the glow. They are in `dark-1.ts`; T005 may change them, and T008 freezes them. Open for T003: the plan's type holds each surface colour twice (`surfaces` and `realism.surfaces.*.colour`). T003 settles which one the engine and the script read, and makes them one value.

## Outside this feature
