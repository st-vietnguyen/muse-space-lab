# Roadmap — MuseSpace

**Version:** 1.1 · **Status:** Draft

> Feature order for the MVP. Scope per milestone: [`00-vision.md`](./00-vision.md) §4 (OQ-01). Architecture: [`HLD.md`](./HLD.md). Each feature becomes `specs/00X-<name>/` and one pull request.
>
> OQ-01 to OQ-23 are decided; "Related OQs" lists the decisions each feature must follow (see [`OPEN-QUESTIONS.md`](./OPEN-QUESTIONS.md)).

## Current status

Holds only what GitHub labels cannot show (CLAUDE.md §2.1): the state of each feature is on its issue and PR (`in-progress`, `needs-owner`). Rewritten in the process lane; history is in git and the PRs.

- **Now (2026-12-07):** process change `process-usage`, asked for by the owner after `/usage`: the lens subagents of the skill `self-review` start on the model the agent `reviewer` runs on instead of the lead session's, and `CLAUDE.md` keeps the rules every task needs while the rest of §2–§2.3 moves, unchanged, to `.claude/process/` under the same section numbers. Its two tasks are committed, and its PR is the owner's to merge; 005 is in progress, so the owner chooses when (CLAUDE.md §2.1). Known limit: the Claude review on CI reads §2.1 and §2.3 through the pointers until `claude-review.yml` names `.claude/process/` (Process backlog). `process-audit-cross-spawn` (PR #61) and bug #59 (PR #60) are merged, and CI on `main` is green. The process change `process-auto-merge` is merged (PR #58): the lead of the feature lane merges a clean PR labelled `feature` or `bug` through the merge gate. The first PR the gate decides on is still to come; the owner looks at that merge commit and at CI on `main` after it.
- **Next:** from 2026-12-20, a PR that removes the audit's three exceptions (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) from `pnpm-workspace.yaml` and updates `cross-spawn` in the lockfile to 7.1.1 or later. 005 `player-audio` (issue #18) is the first feature on the rules of the retro after 004 (PR #49). Measured in 005 against 004: tasks whose tests come back at round 1 (004: 6 of 6) and blocker or should-fix findings at the tests breakpoint (004: 22). Phase B retro after 005; it also reads how the gate did on its first PRs (what it refused, and what the owner still found in a PR it merged).
- **Waiting on owner:** Feature 005 `player-audio` (issue #18): one run of `/timing-check` in Safari with the record of T010, asked in the lead's sessions of 2026-12-04 and 2026-12-06; the fix for Safari's three failing rows and the pull request wait for it (its `notes.md` on the branch, "State (2026-12-04, after T010)"). The Claude review workflow: on PR #47 two runs of round 2 ended with success without a summary or a comment, and a third label started no run; look at `claude-review.yml` (owner only) and decide whether CI keeps 2 rounds, 1 round or security only (round 1 found nothing on #47). The dev container setup (owner only): Corepack's fallback pnpm (`lastKnownGood`) is 12.23.0 since 2026-11-30, so a shell whose directory is outside the repo gets the wrong pnpm and `-C` does not help; pin it to the version in `package.json`. The dev container was rebuilt for PR #43 and checked again against README "Sandbox" step 3 on 2026-11-30: the git credential helper is the container's own `gh` (no host path, no VS Code helper, unlike on 2026-11-29), no askpass variable, no Docker credential file, `ssh-add -l` lists no key, and both git hooks are installed. `gh auth status` shows no token scopes, as a fine-grained token does; still to confirm by the owner: that this token is the repo-scoped one of step 4 (this repository only, no Workflows permission) and that the forwarding settings of step 1 are off on the host. Workflow changes stay pushed by the owner, as step 4 says. Before a run without supervision: a permission allow-list in `.claude/settings.json` (proposed in the PR) or a session in auto mode. Recommended: a ruleset on `main` (pull request and the CI checks required, no force push); the repo is public, so GitHub should offer it on this plan, and then the sentence in CLAUDE.md §2.1 step 6 that says it does not is corrected with it. Decide whether a Dependabot PR with green CI also gets the label `needs-owner`: today it waits under `chore`, outside the one search for what waits on the owner. Decision on the boundary finding in `specs/002-story-schema/notes.md` (imports of installed libraries are not checked; a separate `bug` PR is proposed). `minimatch` Dependabot alerts (two advisories, both moderate, dev only): fixed by ESLint ≥ 10.15 and typescript-eslint ≥ 8.73 once Dependabot proposes them (about 2026-12-07).
- **Process backlog:** a bot account or GitHub App for the agent (before real projects); a scheduled, headless lead session, as a process PR of its own once the gate has merged a few features (needs the `claude` CLI and cron in the dev container, and a claim per feature so two sessions never take the same one); for the merge gate: `claude-review.yml` gives a verdict a script can read (the gate reads the review's free text today: the severity tags, the counts and "No blockers" in the summary), and a look at why review runs end after 37 to 90 seconds (PR #52: 50 seconds for more than 5,000 lines), both in the owner's own PR for that file; a mark the gate can read on a PR that was handed over (today only the rule in CLAUDE.md §2.1 step 5 keeps the lead from merging it after `needs-owner` is removed); the other known limits of the gate (the PR of the process change lists them): patch or accept; the guard's older gaps for a merge command (quoted or escaped command words, a command run through `bash -c` or `eval`, GraphQL, a program that starts `gh` itself): patch or accept; `.dependency-cruiser.mjs` gets a rule on imports it cannot resolve and anchored excludes; `tests/hooks/hook-scripts.test.mjs` uses the shared `tempDir` of `tests/hooks/git-repos.mjs`; the coverage report in CI; the guard gap for `-C` into owner-only folders (PR #39, Known limits): patch or accept; count the real findings the Claude review on CI still finds after `self-review` (the review summaries on the PRs) and decide at the phase B retro whether CI keeps 2 rounds, 1 round or security only; `claude-review.yml` takes its criteria from the `self-review` skill so both check the same things (read from `main`, never the PR's copy, so a PR cannot weaken its own review); Dependabot for the `.devcontainer/` base image, features and gitleaks image; a network firewall in the dev container if agents later run with fewer permission prompts; for the CI job `e2e`, a browser cache and the Playwright report as an artifact when a test fails (each needs a new action); a boundary rule, with its fixture, that keeps GSAP inside `story-runtime` (HLD §11 says so; nothing checks it); older code that differs from `.claude/rules/`, each brought in line by a task of its own in the feature that next changes the file (`.claude/rules/code-conventions.md`): three components written as function declarations and `ExhibitionView` without a props type, `export default` in `apps/web/src/i18n.ts`, handler names without `handle` and boolean names without `is`/`has` (`StoryPlayer.tsx`, `clock.ts`), `assetIds`/`archivalIds` written twice and three inline clamps next to `clamp` in `fit.ts`, the narration report types of 003b compared as strings (`clock.ts`), the run of `if`s in `ruleOf` (`story.ts`) and the chained condition in `canvas.ts`; the model of the agent `implementer` (set in `.claude/agents/implementer.md`; raised at the retro after 004, PR #49): on 2026-12-07 its runs were 14% of the owner's usage (`/usage`); decide at the phase B retro whether one feature is run on a cheaper model as a trial, measured by the two numbers 005 is measured by (tasks whose tests come back at round 1, blocker or should-fix findings at the tests breakpoint) and by that share; for the Claude review on CI, in the owner's own PR for `claude-review.yml`: its prompt names `.claude/process/` next to `CLAUDE.md` in what the review reads first (today it reaches §2.1 and §2.3 only through the pointers in `CLAUDE.md`).

## Sequencing principle

The biggest risks are the cinematic experience itself: the 3D↔2D handoff (HLD §6.4) and the audio clock across desktop browsers (HLD §6.5). They are proven first, with a vertical slice that plays a hand-written snapshot, before auth, uploads or publishing are built. Everything after that replaces hand-written data with data created by the product.

## Feature shape

Each feature is one GitHub issue and one pull request.

- A package or app is created by the first feature that needs it; no empty scaffolding "for later".
- Each feature that adds a user-visible flow adds its Playwright scenario (HLD §13.3), so AC-14 grows with the product instead of arriving at the end.

## Phases and process

Features are grouped into phases. After each phase there is a short retro; lessons go into `CLAUDE.md`, skills or CI before the next phase starts. Early phases are deliberately small so the workflow is tested on low-risk work first.

| Phase | Features | Process focus |
|---|---|---|
| A — Tooling | 000–001 | Run the manual workflow end to end (000: per-task approval; from 001: owner approves the plan and reviews the PR) |
| B — Living Canvas | 002–005 | Test-first on pure packages. 002: owner reviews each task's tests, then its code. From 003: the feature lane (agent reviews of spec, tests and code; the owner reads and merges the PR; from the process change of 2026-12-04 the lead merges a clean PR through the merge gate and the owner reads what is labelled `needs-owner`), 003b and 004 both follow 003 and can run in parallel; 005 needs both |
| C — Visitor gallery | 006–007 | First 3D work; Playwright scenarios in CI |
| D — Creator backend | 008–013 | Local Supabase in CI, integration tests |
| E — Director and launch | 014–017 | Public demo |
| MVP-1 | 018–021 | Features planned in detail when the phase starts |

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
