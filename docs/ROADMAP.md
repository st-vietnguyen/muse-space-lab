# Roadmap — MuseSpace

**Version:** 1.1 · **Status:** Draft

> Feature order for the MVP. Scope per milestone: [`00-vision.md`](./00-vision.md) §4 (OQ-01). Architecture: [`HLD.md`](./HLD.md). Each feature becomes `specs/00X-<name>/` and one pull request.
>
> OQ-01 to OQ-23 are decided; "Related OQs" lists the decisions each feature must follow (see [`OPEN-QUESTIONS.md`](./OPEN-QUESTIONS.md)).

## Current status

Holds only what GitHub labels cannot show (CLAUDE.md §2.1): the state of each feature is on its issue and PR (`in-progress`, `needs-owner`, `to-merge`). Rewritten in the process lane; history is in git and the PRs.

- **Now (2026-11-29):** process change `process-browser-tests` (the owner's answer to the hand-over on issue #17; plan approved 2026-11-29; the approved proposal is in the message of the branch's first commit until the PR is open), so that 004 can add the first browser test. Steps: (1) `@playwright/test`, `playwright.config.ts`, a smoke test in `tests/e2e/` and `pnpm test:e2e`: committed; it fails in the dev container until step 4, because Chromium's system libraries are missing there; (2) a CI job `e2e` that installs Chromium and runs `pnpm test:e2e` on every push: committed; (3) docs and rules (README "Checks", HLD §11, the CI list and a `pnpm test:e2e` line in CLAUDE.md and the skills, the rest of this section, the roadmap rows for the split of 003, issue #41): committed; (4) the owner adds the libraries to `.devcontainer/Dockerfile` (text in the proposal) and rebuilds the container; a new session then checks that `pnpm test:e2e` passes there and opens the PR (label `process`). Next: step 4.
- **Next:** 004 `canvas-player` (issue #17) once this PR is merged and `pnpm test:e2e` passes in the dev container. 003b `story-clock-narration` (issue #41) once this PR is merged too: its roadmap row reaches `main` with it. The two do not depend on each other, so they can run in parallel. Then 005, which needs both. Phase B retro after 005.
- **Waiting on owner:** step 4 above, then review and merge of the `process-browser-tests` PR. The dev container differs from README "Sandbox" (seen 2026-11-29): `git config --show-origin --get-regexp credential` shows a `gh` path of the host (`/opt/homebrew/bin/gh`) for `https://github.com` and the credential helper of VS Code, where step 3 expects no host file or helper, and a push used a sign-in passed on from the host; the `gh` sign-in in the container is not the repo-scoped token of step 4 (it has the scopes `gist`, `read:org`, `repo` and, since the agent wrongly proposed it on 2026-11-29, `workflow`). To do after the rebuild of step 4, which ends the sign-ins anyway: the forwarding settings of step 1, a fine-grained token and `gh auth setup-git` (step 4), then the checks of step 3. Workflow changes stay pushed by the owner, as step 4 says. Before a run without supervision: a permission allow-list in `.claude/settings.json` (proposed in the PR) or a session in auto mode. Recommended: a ruleset on `main` (pull request and the CI checks required, no force push). Decision on the boundary finding in `specs/002-story-schema/notes.md` (imports of installed libraries are not checked; a separate `bug` PR is proposed). `minimatch` Dependabot alert (moderate, dev only): fixed by ESLint ≥ 10.15 and typescript-eslint ≥ 8.73 once Dependabot proposes them (about 2026-12-07).
- **Process backlog:** a bot account or GitHub App for the agent (before real projects); a scheduled, headless lead session (needs the `claude` CLI and cron in the dev container, and a claim per feature so two sessions never take the same one); the coverage report in CI; the guard gap for `-C` into owner-only folders (PR #39, Known limits): patch or accept; count the real findings the Claude review on CI still finds after `self-review` (PR descriptions) and decide at the phase B retro whether CI keeps 2 rounds, 1 round or security only; `claude-review.yml` takes its criteria from the `self-review` skill so both check the same things (read from `main`, never the PR's copy, so a PR cannot weaken its own review); Dependabot for the `.devcontainer/` base image, features and gitleaks image; a network firewall in the dev container if agents later run with fewer permission prompts; for the CI job `e2e`, a browser cache and the Playwright report as an artifact when a test fails (each needs a new action).

## Sequencing principle

The biggest risks are the cinematic experience itself: the 3D↔2D handoff (HLD §6.4) and the audio clock across desktop browsers (HLD §6.5). They are proven first, with a vertical slice that plays a hand-written snapshot, before auth, uploads or publishing are built. Everything after that replaces hand-written data with data created by the product.

## Feature size

Each feature is one pull request that a reviewer can read in one sitting:

- About **6 tasks or fewer**, about **15 changed files or fewer**, and about **400 hand-written lines or fewer** (lockfiles, generated files and test fixtures excluded).
- A package or app is created by the first feature that needs it; no empty scaffolding "for later".
- Each feature that adds a user-visible flow adds its Playwright scenario (HLD §13.3), so AC-14 grows with the product instead of arriving at the end.
- If `plan.md`/`tasks.md` exceed the size above, split the feature (and update this roadmap) before implementing.

## Phases and process

Features are grouped into phases. After each phase there is a short retro; lessons go into `CLAUDE.md`, skills or CI before the next phase starts. Early phases are deliberately small so the workflow is tested on low-risk work first.

| Phase | Features | Process focus |
|---|---|---|
| A — Tooling | 000–001 | Run the manual workflow end to end (000: per-task approval; from 001: owner approves the plan and reviews the PR) |
| B — Living Canvas | 002–005 | Test-first on pure packages. 002: owner reviews each task's tests, then its code. From 003: the feature lane (agent reviews of spec, tests and code; the owner reads and merges the PR), 003b and 004 both follow 003 and can run in parallel; 005 needs both |
| C — Visitor gallery | 006–007 | First 3D work; Playwright scenarios in CI |
| D — Creator backend | 008–013 | Local Supabase in CI, integration tests |
| E — Director and launch | 014–017 | Public demo |
| MVP-1 | 018–021 | Features re-split to the size rule when planned |

## MVP-0

| # | Phase | Feature | Scope | AC | Depends on | Related OQs |
|---|---|---|---|---|---|---|
| 000 | A | `workspace` | pnpm workspace, Node.js version in `.nvmrc`, strict TypeScript, ESLint, Vitest, root `lint`/`typecheck`/`test` scripts, GitHub Actions CI running them | — | — | — |
| 001 | A | `boundary-rules` | Choose dependency-cruiser or `eslint-plugin-boundaries` (HLD §10); encode CLAUDE.md §3 rules 3–7 by path; a fixture per rule proves CI fails on a violation | AC-11 (setup) | 000 | — |
| 002 | B | `story-schema` | Story types + Zod schema with the MVP-0 effects, `narration.durationMs`, `startMs`/total duration, validation and limits, `migrate()`; the reference story (HLD §8.2) as a valid fixture | AC-13 | 001 | OQ-09, OQ-11, OQ-23 |
| 003 | B | `story-clock` | Pure timeline and master clock in `story-runtime` (HLD §6.5), without narration: scene at time, seek, pause/resume, restart, completion; fake-clock tests with the AC-07 pause threshold | AC-07 (part), AC-13 | 002 | — |
| 003b | B | `story-clock-narration` | The clock follows the narration (HLD §6.5): lead-in, re-anchoring, buffering, drift, narration that ends before the story; tests with a fake clock and simulated narration at the AC-07 thresholds; a simulated run of the reference story. Split from 003 (issue #41) | AC-07 (part), AC-13 | 003 | — |
| 004 | B | `canvas-player` | `apps/web` (Vite) with `/e/{slug}` playing a **hand-written snapshot fixture**: GSAP driven by the clock, the 3 MVP-0 effects with focus fit (HLD §6.6), Memory Reveal overlay, captions, play/pause/seek/skip/close; first Playwright scenario | AC-06 (part), AC-09 (setup) | 003 | OQ-09, OQ-22 |
| 005 | B | `player-audio` | Narration via `<audio>` anchored to the clock, volume/mute, transcript, Reduced Motion in the player; **clock spike on the supported desktop browsers (go/no-go for ADR-010)** | AC-06, AC-07, AC-08 | 003b, 004 | OQ-10, OQ-22, OQ-23 |
| 006 | C | `gallery-3d` | `gallery-layout`, `gallery-engine` with template `minimal@1` (≥ 5 slots), Visitor 3D tour with mouse and keyboard, from the fixture | AC-04 | 004 | — |
| 007 | C | `visitor-flow` | 3D↔2D transition (HLD §6.4), Reduced Motion for 3D, grid view, intro overlay, "desktop only" notice (HLD §12.1), not-found / unavailable states | AC-08, AC-11 | 005, 006 | OQ-10, OQ-19, OQ-22 |
| 008 | D | `db-foundation` | `apps/api` (Fastify) with a health route, local Supabase in dev and CI, Drizzle + first migration, Data API lockdown + its integration test (HLD §9.1) | — | 001 | — |
| 009 | D | `creator-auth` | Invite-only sign-in, `/me` with the email allowlist, `users` table | — | 004, 008 | OQ-21 |
| 010 | D | `exhibitions-crud` | Creator dashboard, exhibition CRUD with `revision` and `lang`, deletion rules | AC-01 (part) | 009 | OQ-17 |
| 011 | D | `image-upload` | Presigned upload, inline processing (ADR-012) with caps, mutex, timeout and retry, image variants, quota, bucket CORS/cache headers; memory spike for the 50 MP cap | AC-01 (part) | 010 | OQ-02, OQ-03, OQ-11 |
| 012 | D | `audio-upload` | MP3/M4A upload stored as uploaded, duration from music-metadata, audio limits | — | 011 | OQ-11 |
| 013 | D | `artworks-slots` | Artwork management, assigning artworks to `minimal@1` slots (unique slot constraint) | AC-01, AC-03 | 006, 011 | — |
| 014 | E | `story-director` | Stories API with `revision` autosave; editor: add/remove/reorder scenes, choose effect, parameters, duration; 16:9 preview with the same runtime | AC-05 (MVP-0 effects), AC-09 | 005, 013 | OQ-06, OQ-09, OQ-22 |
| 015 | E | `director-media` | Focus region picker, attaching images and narration, "Start from template" on the artwork's own image, empty-dashboard link to the demo exhibition | AC-05 | 012, 014 | OQ-19 |
| 016 | E | `publishing` | Snapshot building in `domain` (`snapshotVersion`, `assets` map, `lang`), slug rules, publish/unpublish in the order of HLD §9.4, resync script, `/e/{slug}` switches from fixture to real snapshots | AC-10, AC-11, AC-13 | 007, 015 | OQ-05, OQ-07, OQ-14, OQ-17 |
| 017 | E | `demo-launch` | `pnpm seed` with the reference story and demo exhibition, deploy (Cloudflare Pages + Render), generic OG tags, Web Analytics beacon, Supabase keep-alive (HLD §9.6), abuse-report link and takedown script, performance measured and recorded | AC-14, AC-15 | 016 | OQ-08, OQ-15, OQ-16, OQ-18, OQ-20, OQ-23 |

MVP-0 exit: AC-15 passes at MVP-0 scope; performance is measured and recorded (OQ-08).

## MVP-1

| # | Feature | Scope | AC | Depends on | Related OQs |
|---|---|---|---|---|---|
| 018 | `gallery-customization` | Second template (`dark@1`), wall color, floor, lighting, frames, live 3D preview | AC-02 | 017 | — |
| 019 | `story-effects-extended` | Detail Journey (OQ-09), Atmosphere Transition + `atmosphere` event, ambient audio, Static Mode | AC-05, AC-06, AC-08 | 017 | OQ-09 |
| 020 | `director-plus` | Undo/redo | — | 015 | — |
| 021 | `quality-gate` | Meet performance targets on the reference device, creator usability test + playtest (one 3-person session, 15 min), per-exhibition OG stub | AC-12, AC-16 | 018–020 | OQ-12, OQ-15 |

MVP-1 exit: every AC in vision §5 passes; the owner decides completion.
