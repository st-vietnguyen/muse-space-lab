# Tasks 008 — `db-foundation`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

The first commit on branch `008-db-foundation` holds `spec.md`, `plan.md`, this file and `notes.md`.

No `AC-xx` of the vision names this feature (spec, "Context"); each task lists its FRs.

Existing test helpers, looked for in `tests/` (outside `e2e/` and `fixtures/`): in `tests/hooks/git-repos.mjs`, `tempDir` and `removeTempDirs` (a temporary folder that the test removes), `writeTool(bin, name, lines)` (an executable stub script) and `envWithToolsFirst(bin)` (an environment whose `PATH` finds the stubs first); `deepFreeze` in `tests/deep-freeze.ts`; the ESLint run of `tests/boundaries/eslint.test.ts` over `tests/fixtures/boundaries/`. Nothing else serves the server, the database or a spawned process. A helper this feature writes for more than one test file goes into `tests/integration/support.ts` (integration), `tests/api/support.ts` (unit tests of `apps/api`) or `tests/support/processes.ts` (spawning a process, shared by `tests/api/` and `tests/scripts/`, T004), never into a second file.

## US1 — Run the server locally: the server

- [x] **T001** `logic` The server's settings (`readSettings`), Node.js types, and Node's globals kept out of the website and the packages.
  Tests (`tests/api/settings.test.ts`):
  - `{ DATABASE_URL: "postgresql://u:p@h:5432/d" }` gives the settings with that address, port 3001 and host `127.0.0.1`.
  - `PORT: "8080"` and `HOST: "0.0.0.0"` are taken as 8080 and `0.0.0.0`.
  - Missing `DATABASE_URL`, and `DATABASE_URL: ""`: a fault with `SettingName.DatabaseUrl` and the fault code for a missing setting.
  - `PORT` of `"0"`, `"65536"`, `"80.5"`, `"abc"`, `""`, `"-1"`: a fault with `SettingName.Port` and the fault code for an invalid setting; `"1"` and `"65535"` are accepted.
  - `HOST: ""`: a fault with `SettingName.Host` and the fault code for an invalid setting, not the default (an empty host listens on every interface).
  - The fault holds no value of the environment: for a bad `PORT` next to `DATABASE_URL: "postgresql://user:secret-password@h/d"`, the serialized fault does not contain `secret-password` (FR-007).
  - No member of `SettingName` starts with `VITE_` (FR-008).
  - The environment object passed in is not changed (deep-frozen with `tests/deep-freeze.ts`).
  Tests (`tests/boundaries/eslint.test.ts`, with new fixtures under `tests/fixtures/boundaries/`): `process.env` used in a file of `packages/gallery-engine/src/` and of `apps/web/src/`, and `Buffer` in one of `packages/story-schema/src/`, are each reported by `no-restricted-globals`; `globalThis.process.env` in a file of `apps/web/src/` is reported by `no-restricted-properties`; the network fixtures of the pure packages and `story-runtime` are still reported (the existing expectations stay as they are); a file of `apps/api/src/` using `process.env` is not reported. In `tests/boundaries/dependency-cruiser.test.ts`: an import of `node:fs` in `packages/gallery-engine/src/` and of `fs` in `apps/web/src/` are each reported by `browser-no-node-builtins`; one in `apps/api/src/` is not; the existing expected list only gains these lines (the pure packages' fixture stays reported by `pure-no-node-builtins` alone).
  Files: `apps/api/package.json`, `apps/api/src/settings.ts`, `apps/api/src/enums/setting-name.ts`, `apps/api/src/enums/setting-fault.ts`, `apps/api/src/enums/index.ts`, `package.json` (`@types/node`), `pnpm-lock.yaml`, `eslint.config.js`, `.dependency-cruiser.mjs`, `tests/api/settings.test.ts`, `tests/boundaries/eslint.test.ts`, `tests/boundaries/dependency-cruiser.test.ts`, `tests/fixtures/boundaries/` (the new fixtures)
  FR-006, FR-007, FR-008, FR-022

- [x] **T002** `logic` The health check: `checkHealth` and `buildServer` with `GET /health`.
  Tests (`tests/api/health.test.ts`, a fake ping; `tests/api/server.test.ts`, Fastify's `inject`):
  - A ping that resolves: status 200, body exactly `{ status: "ok", database: "ok" }` (FR-001, FR-002).
  - A ping that rejects with an error whose message is `connection refused secret-host`: status 503, body exactly `{ status: "unavailable", database: "unavailable" }`; the body does not contain the error's text (FR-003).
  - A ping that never settles: with fake timers, no answer at 2999 ms, the 503 answer at 3000 ms (FR-004, `HEALTH_TIMEOUT_MS`); the timer is cleared when the ping settles first (no timer left after a 200).
  - A ping that rejects after the time limit has answered: no unhandled rejection (the test listens for one), and the answer stays the 503.
  - The ping is called once per health check; two checks in a row each call it.
  - Through `inject`: `GET /health` gives the same status and body for each of the three pings; the content type is JSON; `GET /unknown` gives 404; `POST /health` gives 404 or 405, not 200.
  Files: `apps/api/package.json` (`fastify`), `apps/api/src/health.ts`, `apps/api/src/server.ts`, `apps/api/src/enums/health-state.ts`, `apps/api/src/enums/index.ts`, `pnpm-lock.yaml`, `tests/api/health.test.ts`, `tests/api/server.test.ts`
  FR-001, FR-002, FR-003, FR-004

- [x] **T003** `logic` The server's start: `main.ts` stops on a bad setting.
  Tests (`tests/api/main.test.ts`, spawn `tsx apps/api/src/main.ts` with a chosen environment and a time limit; no database is needed, because a bad setting stops the start before it connects):
  - No `DATABASE_URL`: exit code 1 within 10 s, stderr names `DATABASE_URL`, nothing listens.
  - `PORT=abc` next to `DATABASE_URL=postgresql://user:secret-password@127.0.0.1:1/d`: exit code 1, stderr names `PORT` and contains neither `abc`, nor `secret-password`, nor the address (FR-007: no value of a setting is printed).
  The path past the settings (connect, listen) is proven by T005's integration tests, which spawn `main.ts` against the local database.
  Files: `apps/api/src/main.ts`, `apps/api/src/database/database.ts`, `apps/api/src/database/schema.ts`, `apps/api/package.json` (`drizzle-orm`, `postgres`), `package.json` (`tsx`), `pnpm-lock.yaml`, `tests/api/main.test.ts`
  FR-006, FR-007

## US3 — Test against a local copy

- [x] **T004** `logic` The local Supabase at run time: `readLocalSupabase` and `with-local-supabase`.
  Tests (`tests/scripts/local-supabase.test.ts`, a fake `runStatus`):
  - Status JSON with every field (written in the test, with made-up values): `databaseUrl`, `restUrl` and `anonKey` are the fields `DB_URL`, `REST_URL` and `ANON_KEY`; `secretValues` holds exactly `SERVICE_ROLE_KEY`, `SECRET_KEY`, `S3_PROTOCOL_ACCESS_KEY_SECRET`, `JWT_SECRET` and the whole `DB_URL`.
  - Exit code 1 (the CLI's answer when the services are stopped), output that is not JSON, and JSON without `DB_URL` (one case per missing field): an error whose message says to run `pnpm exec supabase start`; the message does not contain the output's values.
  - The default `runStatus` sets `DO_NOT_TRACK=1` and `SUPABASE_NO_UPDATE_NOTIFIER=1` for the CLI: the stub `supabase` below answers its JSON only when both are set and exits 1 otherwise, so the run through `with-local-supabase.ts` proves it. The test deletes both variables from the environment `envWithToolsFirst` returns before it spawns (the dev container sets both for every process), so only `runStatus` can set them.
  - `with-local-supabase.ts`, spawned with a fake status (a stub `supabase` first on `PATH`, made with `writeTool` in a `tempDir` and `envWithToolsFirst`, `tests/hooks/git-repos.mjs`) and the command `node -e "console.log(process.env.DATABASE_URL)"`: prints the stub's `DB_URL` and exits 0; with a command that exits 3, exits 3; with a stub that fails, exits non-zero with the message of FR-012 and never runs the command.
  Files: `scripts/local-supabase.ts`, `scripts/with-local-supabase.ts`, `tests/scripts/local-supabase.test.ts`, `tests/hooks/git-repos.d.mts` (new: the types of the helpers of `git-repos.mjs` that a TypeScript test imports; `checkJs` reports the untyped helpers otherwise), `tests/support/processes.ts` (new: spawning a process in a group of its own and killing the group at a time limit and on close, taken out of `tests/api/main.test.ts` so both spawning tests share it; T004 tests review), `tests/api/main.test.ts` (uses it; its checks unchanged)
  FR-011, FR-012

- [x] **T005** `logic` Integration tests on the local Supabase: the projects `unit` and `integration`, the database module and the health check against the real database.
  Tests (`tests/integration/health.test.ts`; `tests/integration/global-setup.ts` is its set-up):
  - `connectDatabase(local databaseUrl)`: `buildServer` with its ping answers `GET /health` with 200 and both states `ok` (FR-002 on a real database).
  - `connectDatabase("postgresql://postgres:postgres@127.0.0.1:1/postgres")` (nothing listens): 503 `unavailable` within 3 s, and a second `GET /health` on the same server answers again (FR-003, FR-004).
  - Recovery: `connectDatabase` through a TCP proxy written in the test file (Node's `net`) in front of the local database: 200; proxy closed: health checks repeated through a long outage (about 5 s), each 503; proxy opened again on the same port: 200 on the very next check, same server, same connection pool (FR-005).
  - A listener that accepts every connection and closes it at once, with the real `connectDatabase` and `buildServer`: one `GET /health` answers 503 and the listener counted fewer than 50 connections (no tight reconnect loop; FR-005).
  - A listener that accepts the TCP connection and never answers, with the real `connectDatabase` and `buildServer`: 503 within `HEALTH_TIMEOUT_MS` (SC-001).
  - `main.ts` spawned (`tsx`) with the local `DATABASE_URL` and a free port (spawned with `startTsx` of `tests/support/processes.ts`, which `runTsx` of T004 now uses, on a port from `holdPort`, moved there from `tests/api/main.test.ts`): `GET http://127.0.0.1:<port>/health` answers 200 within 10 s; the process is ended in `afterAll` (US1 scenario 1).
  - Running `pnpm test` with the local Supabase stopped is not automated (it would stop the shared services); the code review checks that `vitest run --project unit` collects no file of `tests/integration/` (`vitest list --project unit`), and the lead runs `pnpm test` once with the services stopped (SC-005).
  - Added after the code (T005 code review), in `tests/scripts/local-supabase.test.ts`: `vitest run --project integration` with a failing `supabase` first on `PATH` exits non-zero with the start hint, no status value and no "charCodeAt" (FR-012 on the integration path; Vitest's bug, `notes.md`).
  Files: `vitest.config.ts`, `package.json` (scripts `test`, `test:coverage`, `api:dev`, and `test:integration` as `vitest run --project integration`), `apps/api/src/database/database.ts`, `scripts/local-supabase.ts` (the error's stack is its message alone, so Vitest prints the hint from the global set-up; T005 code), `tests/scripts/local-supabase.test.ts` (one test, T005 code review), `tests/integration/global-setup.ts`, `tests/integration/health.test.ts`, `tests/support/processes.ts` (`startTsx`, a process that runs until stopped; `holdPort`; T005 tests), `tests/api/main.test.ts` (imports `holdPort` instead of its own copy; its checks unchanged)
  FR-002 to FR-005, FR-010, FR-011, FR-013, FR-019 · SC-001, SC-005

## US2 and US4 — Versioned changes and the lockdown

- [x] **T006** `logic` Drizzle Kit, the first change file (the lockdown) and its tests.
  Tests (`tests/integration/migrations.test.ts`, `tests/integration/lockdown.test.ts`; `test:integration` runs `db:migrate` first):
  - The change record (`drizzle.__drizzle_migrations`) has one row per entry of `apps/api/drizzle/meta/_journal.json`, in the journal's order, none twice; the command of `db:migrate`, run a second time (the test runs it directly), exits 0 and leaves the record as it was (FR-009, SC-002).
  - Application data as the plan defines it (relations of the plan's kinds and functions), found in the catalog: the list is not empty; no access-list entry of an object, of a column or of a function grants anything to `anon`, `authenticated` or `PUBLIC` (`aclexplode` with `acldefault`, as the plan says); neither `anon` nor `authenticated` is a member of any role; every table, the change record included, has row-level security on and no policy (FR-014 to FR-017 a, b). A failure names the object.
  - For each application table, a read and a write through the Data API with the public key: refused with `42501` (`public`) or `PGRST106` (another schema), and the table's row count is unchanged after the write (FR-017 c, SC-004).
  - A table and a function created during the test as `postgres` in `public`: the grant check finds nothing for either; read and write of the table with the public key refused with `42501`; both are dropped afterwards, also when an assertion fails (FR-018).
  - The checks can fail (FR-017 d), automated: the row-level-security check returns the probe table's name (it has none); the grant check returns the probe's name after each of `GRANT SELECT` on the table to `anon`, `GRANT SELECT (id)` to `anon` and `GRANT EXECUTE` on the probe function to `PUBLIC`, one at a time, and no longer after each revoke; it also returns the name of a function that a temporary role creates in `public` (an empty access list; created in one transaction with `SET LOCAL ROLE`, plan "The checks can fail"), and the function, the role's `CREATE` on `public` and the role are removed afterwards in that order, also when an assertion fails; the membership check returns the probe role's name after it is granted to `anon`, and nothing after the role is dropped.
  - Order: the checks of the whole catalog run first; the probe objects exist only inside the tests after them (plan, "Order").
  Files: `apps/api/drizzle.config.ts`, `apps/api/drizzle/0000_lockdown.sql`, `apps/api/drizzle/meta/_journal.json`, `apps/api/drizzle/meta/0000_snapshot.json`, `apps/api/src/database/schema.ts`, `apps/api/package.json` (`drizzle-kit`), `package.json` (scripts `db:migrate`, `db:generate`, and `pnpm db:migrate &&` put in front of `test:integration`), `pnpm-lock.yaml`, `tests/integration/support.ts`, `tests/integration/migrations.test.ts`, `tests/integration/lockdown.test.ts`
  FR-009, FR-010, FR-014 to FR-018 · SC-002, SC-004

- [x] **T007** `logic` No local secret in the website's build.
  Tests (`tests/integration/secrets.test.ts`): `apps/web` built with Vite into a `tempDir` as `pnpm build` builds it (no `NODE_ENV` of the test run), with the five `secretValues` in the build's environment under the names the plan lists, and a `VITE_`-prefixed copy of each; no file of the output contains any of them; a failure names the file and the kind of value, never the value. The test passes when written, because the website reads no secret today; the tests step says so, and shows that it would fail by checking a value that is in the output (for example the page's title) through the same function once, in the top file and in a file under `assets/`. FR-020: no file of the repo (`git ls-files -co --exclude-standard`) holds any of the five values, by the same search (T007 tests review).
  Files: `tests/integration/secrets.test.ts`, `tests/integration/support.ts` (if the build helper is shared)
  FR-020, FR-021

## Docs

- [x] **T008** `config/docs` README: a section "API and database" after "Local Supabase", with the commands of US1 in order, how a change file is made and formatted, `pnpm test:integration`, the row-level-security rule for every new table, the health check's address, and how to remove a lockdown probe (table, function or role) left behind by a killed test run, and how to stop a `main.ts` an interrupted `pnpm test:integration` left running (T005). HLD §11: the driver `postgres` and `tsx`, each "approved by the owner 2026-12-09" (plan, "Docs touched"; owner's answer of 2026-12-10).
  Files: `README.md`, `docs/HLD.md`
  US1 scenario 1, FR-009, FR-016
