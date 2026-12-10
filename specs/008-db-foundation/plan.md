# Plan 008 — `db-foundation`

Spec: [spec.md](./spec.md). Technologies from HLD §11 only: Node.js, Fastify (ESM), Zod, PostgreSQL (Supabase) with Drizzle ORM and Drizzle Kit, the Supabase CLI, Vitest. Two packages from other publishers were approved by the owner on 2026-12-09 (see "Dependencies", `notes.md`).

## Approach

### Layout

```text
apps/api/
├── package.json              # @musespace/api: fastify, drizzle-orm, postgres, zod; dev: drizzle-kit
├── drizzle.config.ts         # Drizzle Kit: dialect postgresql, schema, out ./drizzle, url from DATABASE_URL
├── drizzle/                  # change files made by Drizzle Kit, with meta/ (journal and snapshots)
│   └── 0000_<name>.sql       # the lockdown (FR-014), a custom migration (drizzle-kit generate --custom)
└── src/
    ├── main.ts               # reads the settings, connects, builds the server, listens (FR-006, FR-007)
    ├── settings.ts           # readSettings(environment): the settings or a fault naming the setting
    ├── server.ts             # buildServer({ pingDatabase, healthTimeoutMs, shouldLog }): the Fastify app
    ├── health.ts             # checkHealth(pingDatabase, timeoutMs): status code and body (FR-001 to FR-004)
    ├── database/
    │   ├── database.ts       # connectDatabase(url): { database, ping, close } over postgres.js + Drizzle
    │   └── schema.ts         # the Drizzle schema; no table in 008 (009 adds users)
    └── enums/                # HealthState, SettingName, SettingFault (+ index.ts)
scripts/
├── local-supabase.ts         # readLocalSupabase(runStatus): the local URLs and keys from `supabase status -o json`
└── with-local-supabase.ts    # runs a command with DATABASE_URL of the local Supabase (FR-011, FR-012)
tests/
├── api/                      # unit: settings, health, server, main
├── scripts/                  # unit: local-supabase
└── integration/              # needs the local Supabase: global-setup, health, migrations, lockdown, secrets
```

Root `package.json` scripts:

| Script | Command | For |
|---|---|---|
| `test` | `vitest run --project unit --passWithNoTests` | unit tests only (FR-013) |
| `test:coverage` | `vitest run --project unit --passWithNoTests --coverage` | as today, unit tests only |
| `test:integration` | `pnpm db:migrate && vitest run --project integration` (T005 adds `vitest run --project integration`, T006 puts `pnpm db:migrate &&` in front of it) | the CI job `integration` calls it (FR-010, FR-013) |
| `db:migrate` | `tsx scripts/with-local-supabase.ts pnpm --dir apps/api exec drizzle-kit migrate` | the one command that applies the change files (FR-009) |
| `db:generate` | `pnpm --dir apps/api exec drizzle-kit generate` | makes a change file from the schema (extra arguments pass through: `--custom --name <name>`) |
| `api:dev` | `tsx scripts/with-local-supabase.ts tsx watch apps/api/src/main.ts` | the local server (US1) |

`vitest.config.ts` gets two projects, both `extends: true` so they keep today's excludes: `unit` (today's tests, excluding `tests/integration/**`) and `integration` (`include: ["tests/integration/**/*.test.ts"]`, `globalSetup: "tests/integration/global-setup.ts"`, files run one after another because they share one database). The integration setup stays in the root `vitest.config.ts` (ROADMAP "Next": the merge gate judges a Vitest config only by that name). Coverage stays on the unit project; the lines of `database.ts` that only integration tests run are named in `notes.md`.

The root script calls binaries of `apps/api` with `pnpm --dir apps/api exec`, never a script of `apps/api/package.json` (README "Local Supabase": the merge gate does not judge a nested package's scripts, so the root does not hand off to them).

### The server

- `readSettings(environment)` checks `process.env` with a Zod schema: `DATABASE_URL` required and non-empty; `PORT` optional, a whole number 1 to 65535, default 3001; `HOST` optional, default `127.0.0.1`, and when present it must not be empty (Zod's `.default()` applies only to `undefined`, and `listen({ host: "" })` binds every interface: the reviewer's check of 2026-12-09). The result is `{ settings }` or `{ fault: SettingFault, setting: SettingName }` (codes, not text). `SettingName` holds the three names; none starts with `VITE_` (FR-008, a unit test reads the enum).
- `main.ts`: on a fault it writes one line to stderr, `Setting <NAME>: <fault>`, never the value, and exits with code 1 before it connects or listens (FR-007). Otherwise `connectDatabase(settings.databaseUrl)`, `buildServer({ pingDatabase: connection.ping, shouldLog: true })` (`connection` is the object `connectDatabase` returns), `listen({ port, host })`.
- `checkHealth(pingDatabase, timeoutMs)` races the ping against a timer of `timeoutMs` (`HEALTH_TIMEOUT_MS = 3000`, FR-004) and clears the timer when the ping settles. Ping resolves: `{ statusCode: 200, body: { status: HealthState.Ok, database: HealthState.Ok } }`. Ping rejects or the timer fires first: `{ statusCode: 503, body: { status: HealthState.Unavailable, database: HealthState.Unavailable } }`; the error is not passed on and its text is not in the body (FR-003). A late rejection after the timer is caught, so it never becomes an unhandled rejection that ends the process.
- `buildServer` registers `GET /health` only. Its `shouldLog` is off by default (tests) and on in `main.ts`.
- `connectDatabase(url)`: `postgres(url, { backoff: 0.1, connect_timeout: 2, max: 10 })` and `drizzle(client, { schema })`; `ping()` runs `select 1` through Drizzle; `close()` ends the pool. postgres.js 4.1.1 fails fast after more than one failed connection attempt until its backoff (up to 20 s by default) has passed, so a database that came back would still get 503s for seconds; `backoff: 0.1` (seconds) keeps that short: a check more than 0.1 s after the last failed attempt tries a real connection, one within 0.1 s still answers 503 without trying (pool.js `failingFast`), and a check makes at most about `connect_timeout` / 0.1 attempts, bounded by `connect_timeout` and the 3 s health limit. `backoff: 0` is not used: a database that closes every connection (a transient error) would be retried in a tight loop (a trial: 42 933 connections in 2 s for one check; 21 with 0.1) (FR-005; integration tests prove it, see "Tests").
- The health body type lives with the server (`apps/api/src/health.ts`): no other app reads it, so it does not go into `contracts` until one does.

### Local Supabase at run time

- `readLocalSupabase(runStatus)` calls `runStatus()`, which is synchronous and returns `{ exitCode, stdout }` (a `null` exit code, the CLI not found or killed, counts as a failure) (by default: spawn `supabase status -o json` by name from `PATH`, where pnpm puts `node_modules/.bin` for every script, with `DO_NOT_TRACK=1` and `SUPABASE_NO_UPDATE_NOTIFIER=1`; the tests put a stub first on `PATH`), parses the JSON and returns `{ databaseUrl, restUrl, anonKey, secretValues }`, where `secretValues` are `SERVICE_ROLE_KEY`, `SECRET_KEY`, `S3_PROTOCOL_ACCESS_KEY_SECRET`, `JWT_SECRET` and the whole `DB_URL` (the local password is the word `postgres`, which the website's build may hold for other reasons, so the password alone would fail for no secret). A non-zero exit, output that is not JSON, or a missing field throws an error whose message says the local Supabase is not running and to run `pnpm exec supabase start` (FR-012); it never prints the output (it holds keys).
- `with-local-supabase.ts <command…>` sets `DATABASE_URL` to the local one and runs the command with inherited stdio, exiting with its exit code. With no command it writes the usage line to stderr and exits 1, before it reads the status. A command that cannot be started (not found) gives `<command> did not run: <the error's message>` on stderr and exit 1. A command ended by a signal (no exit code) gives exit 1, so a killed `db:migrate` never passes as a success. It never reads or writes a file.
- `tests/integration/global-setup.ts` calls `readLocalSupabase()` and hands the values to the tests with Vitest's `provide`/`inject` (typed through `ProvidedContext`). It does not apply migrations: `test:integration` runs `db:migrate` first, the same command a developer runs (FR-010).

### The lockdown (FR-014 to FR-018)

`apps/api/drizzle/0000_lockdown.sql`, created with `pnpm db:generate --custom --name lockdown`, then written by hand (statements separated by `--> statement-breakpoint`):

```sql
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER TABLE drizzle.__drizzle_migrations ENABLE ROW LEVEL SECURITY;
```

- Functions: Postgres gives `EXECUTE` on every new function to `PUBLIC`, which a revoke from `anon` and `authenticated` alone does not touch (the reviewer's check of 2026-12-09: `has_function_privilege('anon', 'public.probe_fn()', 'EXECUTE')` was true after the first draft). A callable function in `public` is reachable through the Data API's `/rpc`, and one marked `SECURITY DEFINER` would run with its owner's rights; so `EXECUTE` is taken from `PUBLIC` too, now and in advance.
- Other schemas (FR-014, the owner's answer of 2026-12-10): Supabase's own defaults give `anon` and `authenticated` every privilege on what `postgres` creates later in `storage` (`pg_default_acl`, read on the local database on 2026-12-10). The lockdown leaves Supabase's own schemas as they are: the application creates nothing outside `public`, and the catalog checks below report any application object that appears elsewhere.
- The change record: Drizzle Kit creates `drizzle.__drizzle_migrations` before it applies the first file, without row-level security; the lockdown turns it on, so FR-016 holds for every application table. The record's owner `postgres` bypasses row-level security, so Drizzle Kit keeps reading and writing it (trial).

- The schema `public` keeps its `USAGE` for every role (Postgres grants it to `PUBLIC`; Supabase's own services use it). The lock is on the objects, which is what the Data API checks.
- `postgres` is the role that applies the changes (the local `DB_URL`, and the connection string of the online project in 017), so the default privileges cover every table later changes create in `public`. Tables of Supabase's own services are owned by their own roles and stay as Supabase sets them.
- Row-level security (FR-016): each table of `schema.ts` is declared with Drizzle's `.enableRLS()` and has no policy, so Drizzle Kit writes `ENABLE ROW LEVEL SECURITY` into the change file. No table exists in 008; the test makes the rule hold for 009 onward. The server connects as `postgres`, the tables' owner, which row-level security does not limit (FR-019).
- The Data API's GraphQL endpoint follows the same privileges; it is not enabled locally (`pg_graphql extension is not enabled`, trial), so no test covers it here.

### The lockdown tests

Application data (FR-015), found in the catalog when the test runs: every relation of kind table, partitioned table, view, materialized view, foreign table or sequence (`relkind` in `r`, `p`, `v`, `m`, `f`, `S`), and every function (`pg_proc`), that is in schema `public`, or is owned by `postgres` in any schema but `pg_catalog`, `information_schema` and `pg_toast`. Today: the change record `drizzle.__drizzle_migrations` and its sequence. The test asserts the list is not empty, so a catalog query that finds nothing cannot pass by finding nothing.

Grants (FR-017 a), read from the access lists themselves, so no privilege name can be missed (Postgres 17 has `MAINTAIN`, and the next version may add another) and a grant on one column counts: no entry of `aclexplode(coalesce(relacl, acldefault(<letter>, relowner)))` for a relation (the letter is `'s'` for a sequence and `'r'` for every other kind: the letters of `acldefault` are not those of `relkind`, and `'f'` would give a function's defaults), of `aclexplode(attacl)` for any of its columns (`pg_attribute`), or of `aclexplode(coalesce(proacl, acldefault('f', proowner)))` for a function, has as grantee `anon`, `authenticated` or `PUBLIC` (grantee 0); and `pg_auth_members` has no row with `anon` or `authenticated` as `member`, because a grant to a role they belong to reaches them and the grantee names alone would not show it (today they belong to none, read on 2026-12-10). `acldefault` matters because an empty access list means the defaults, and for a function the default gives `EXECUTE` to `PUBLIC`. For each table in addition: `relrowsecurity` is true and `pg_policies` has no row for it (FR-016); then a read (`GET <restUrl>/<table>`) and a write (`POST <restUrl>/<table>` with `{}`) with the public key as `apikey` and `Authorization: Bearer`, sent with `Accept-Profile`/`Content-Profile` set to the table's schema: the answer is refused with Postgres code `42501` (permission denied) for `public`, `PGRST106` (schema not exposed) for another schema; and the row count read through the server's database module is the same before and after the write.

Created later (FR-018): the test creates `public.lockdown_probe_<random>` (one `id integer` column) and `public.lockdown_probe_<random>_fn()` (`language sql`, `select 1`) as `postgres`, as a change file would, waits until the Data API has loaded the table (Supabase reloads its schema cache on every DDL; the test polls up to 5 seconds until the answer is no longer "table not found"), checks both as above except row-level security (that rule belongs to change files, FR-016), and drops them in `finally`/`afterAll`.

The checks can fail (FR-017 d): the grant check, the membership check and the row-level-security check are functions in `tests/integration/support.ts` that return the names they find at fault, and the tests assert on those lists. With the probe table and function: the row-level-security check returns the table's name (it has none); the grant check returns the object's name after each of `GRANT SELECT ON <probe> TO anon`, `GRANT SELECT (id) ON <probe> TO anon` and `GRANT EXECUTE ON FUNCTION <probe_fn>() TO PUBLIC`, one at a time, and no longer after each revoke, so each of its three access-list parts is shown to fail; the membership check returns the names of the roles `anon` or `authenticated` belong to, so it returns `lockdown_probe_role_<random>` after `CREATE ROLE lockdown_probe_role_<random>` and `GRANT lockdown_probe_role_<random> TO anon`, and nothing after the role is dropped (in `finally`). The fallback for an empty access list (`acldefault('f', proowner)`): `postgres` creates `lockdown_probe_owner_<random>`, grants it `CREATE` on `public` and itself membership `WITH SET TRUE`, and creates `public.lockdown_probe_<random>_owned_fn()` as that role, inside one transaction with `SET LOCAL ROLE` (the database module is a pool, so a `SET ROLE` in one statement and the `CREATE` in the next could run on different connections, and a connection left at the role would run later queries as it). The global default privilege of the lockdown applies to `postgres` alone, so that function has an empty access list and `PUBLIC` may call it (the lead's trial of 2026-12-10 in a scratch database). The grant check returns its name; in `finally` the function is dropped, `CREATE` on `public` is revoked from the role, then the role is dropped (a role that still holds a privilege cannot be dropped). That is also a real way in (a later change creating a function under another role), which only this fallback catches. Every grant is revoked before the Data API checks.

Order: the checks of the whole catalog (FR-017 a to c) run first in `lockdown.test.ts`, and the probe objects are created and dropped inside the tests after them (Vitest runs the tests of a file in order), so a catalog check never meets a probe of its own run. A probe (table, function or role) left behind by a run that was killed fails the next run, naming it; the README says how to remove it (T008).

SQL in the tests goes through `connectDatabase(url).database.execute(<string>)` of the server's database module: `tests/` may not import `postgres` or `drizzle-orm` (`.dependency-cruiser.mjs`, rule `db-only-api`).

### Secrets in the website (FR-021)

The integration test builds `apps/web` with Vite into a temporary folder (`vite build --outDir <tmp>`, the binary from `apps/web`) and reads every file of the output: none contains any of `secretValues`. The build runs with the five values in its environment, under the names the server and the Supabase tools use (`DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `S3_PROTOCOL_ACCESS_KEY_SECRET`, `SUPABASE_JWT_SECRET`), so a build setting that put server variables into the bundle (a wider `envPrefix`, a `define` that reads `process.env`) fails the test. The build is spawned with the test's environment object, which holds the five values next to the parent's (no allow-list in between). The values are never printed: a failure names the file and which kind of value (service role key, secret key, storage secret key, signing secret, database address).

### Node.js types and the website (FR-022)

`@types/node` at the root adds Node's globals (`process`, `Buffer`, `__dirname`, `__filename`, `require`, `module`, `exports`, `global`, and the file paths `import.meta.dirname` and `import.meta.filename`) to the one TypeScript program of the repo (`tsconfig.json`), so they would type-check in the website and the packages too, where today they are errors. `eslint.config.js` keeps them out with `no-restricted-globals`: Node's globals for `packages/**` and `apps/web/src/**`, and for the pure packages and `story-runtime`, which already restrict the network globals, one rule with both lists (flat config takes the last rule that matches a file, so a second block would drop the network list). `import.meta.dirname` and `import.meta.filename` are not globals, so `no-restricted-syntax` reports them; it is set once, in the block for `packages/**` and `apps/web/src/**`, and holds for the pure packages too, because flat config merges rules by key and the pure block sets no `no-restricted-syntax` of its own (code review of T001). The same globals read as a property (`globalThis.process`, `window.Buffer`, `self.process`) are kept out with `no-restricted-properties` on `globalThis`, `window` and `self`, merged with the network list in the pure-packages block the same way. Imports of Node's built-in modules (`node:fs`, `fs`) are dependency-cruiser's job, as in the rest of the repo: a new rule `browser-no-node-builtins` forbids dependencies of type `core` from `packages/` and `apps/web/src/`, with `pathNot: PURE` (the constant `.dependency-cruiser.mjs` already has), so it does not overlap the existing `pure-no-node-builtins`, which stays as it is, and each fixture still breaks exactly one rule (the owner's answer of 2026-12-10). `tests/boundaries/eslint.test.ts` proves it with a fixture using `process` in `packages/gallery-engine/` and in `apps/web/src/`, one using `globalThis.process` in `apps/web/src/`, and the network fixtures still reported; `tests/boundaries/dependency-cruiser.test.ts` with a fixture importing `node:fs` in `packages/gallery-engine/` and one importing `fs` in `apps/web/src/`. A TypeScript program per package, which would scope the types instead, is a larger change outside this feature ("Outside this feature" in `notes.md`).

## Dependencies

`minimumReleaseAge` (21 days) on 2026-12-09 allows versions published on or before 2026-11-18. Each version below is the newest it allows. Node.js from `.nvmrc`: 24.22.1.

| Package | Version | Published | Where | For | Decided by |
|---|---|---|---|---|---|
| `fastify` | 5.12.8 | 2026-11-02 | `apps/api` dependencies | the server (HLD §11 "Fastify (ESM)") | lead: `package.json` named `fastify` in github.com/fastify/fastify, the project's own repository; no `engines`, no peers |
| `drizzle-orm` | 0.45.4 | 2026-10-08 | `apps/api` dependencies | the database access (HLD §11 "Drizzle ORM") | lead: `drizzle-orm/package.json` in github.com/drizzle-team/drizzle-orm; peers are optional per driver (`postgres >=3`, met) |
| `drizzle-kit` | 0.31.11 | 2026-09-21 | `apps/api` devDependencies | change files and applying them (HLD §9.1, CLAUDE.md §4) | lead: `drizzle-kit/package.json` in the same repository |
| `zod` | ^4.6.7 (in the lockfile) | — | `apps/api` dependencies | settings check | already in the repo (`apps/web`, `story-schema`) |
| `@types/node` | 24.19.2 | 2026-10-09 | root devDependencies | Node.js types for `apps/api` and `scripts/` | lead: the `@types/` package of Node.js (HLD §11 "Node.js") |
| `postgres` (postgres.js) | 4.1.1 | 2026-11-11 | `apps/api` dependencies | the Postgres driver Drizzle runs on; `engines.node >=18`; no dependencies | owner, 2026-12-09 (another publisher, porsager/postgres) |
| `tsx` | 4.23.15 | 2026-09-20 | root devDependencies | runs the TypeScript of `scripts/` and the local server (`api:dev`, `tsx watch`) | owner, 2026-12-09 (another publisher, privatenumber/tsx); `drizzle-kit` 0.31.11 already installs the same version as its own dependency |

Why `tsx`: the code uses `.js` specifiers for `.ts` files (NodeNext) and string enums (`.claude/rules/code-conventions.md`); Node.js 24 runs neither from TypeScript source (trial: `node --experimental-transform-types src/main.ts` fails with `ERR_MODULE_NOT_FOUND` on `./health-status.js`). The other way, building `apps/api` with `tsc` into `dist/` and running `node`, needs a build config of its own and a build before each start, and would still fail on the workspace packages, which export their `.ts` source; the build for going online is 017's.

Why `postgres` and not `pg`: no dependencies of its own (pg has six and needs `@types/pg`), its own types, and the trial ran with it; Drizzle Kit picks it by itself ("Using 'postgres' driver").

`pnpm audit` after the trial install: one moderate advisory, GHSA-67mh-4wv8-2f99 (esbuild ≤ 0.24.2, its development server answers any website), on `drizzle-kit > @esbuild-kit/esm-loader > @esbuild-kit/core-utils > esbuild 0.18.20`. Dev only: Drizzle Kit uses esbuild to load its config, never its development server. CI's audit fails only at high and above (`--audit-level=high`), so it passes; the advisory goes into the PR description for the owner. `esbuild`'s install script is not run (pnpm 10 runs none unless allowed); Drizzle Kit works without it (trial), so `pnpm-workspace.yaml` stays as it is.

## Checked against reality (trial of 2026-12-09, scratchpad with the repo's `pnpm-workspace.yaml` and `.npmrc`; the local Supabase started from this worktree)

- `pnpm add` of the packages above under `minimumReleaseAge`: installs; only `esbuild`'s build script is ignored.
- `drizzle-kit generate` from a schema with one table, and `generate --custom --name lockdown` (an empty file to write by hand): both work; the journal and snapshots are JSON that Prettier formats differently, so a generated change is formatted (`pnpm format`, or the pre-commit hook's format job on staged JSON) before `pnpm lint`.
- `drizzle-kit migrate` against the local `DB_URL`: applies the files and records them in `drizzle.__drizzle_migrations`.
- Before the lockdown, a table made by a change file in `public` was readable (`[]`, 200) and writable (201) with the public key: the back door is real locally. After the lockdown SQL above: read and write answered 401 with code `42501`, for that table and for a table created after the lockdown. `drizzle.__drizzle_migrations` answered 406 `PGRST106`; `anon` has no privilege on it and no `USAGE` on schema `drizzle`.
- Relations owned by `postgres` outside the system schemas, on a fresh local database: none; after the trial only the change record, its sequence and the trial tables.
- A Fastify server with `GET /health` on postgres.js, run with `tsx`: 200 `ok`; `docker stop supabase_db_musespace` → 503 in 17 ms; `docker start` → 200 again without a restart.
- `supabase db reset --local` afterwards returned the local database to its fresh state.
- After the spec review (2026-12-09, in a database of its own on the local server, dropped afterwards): Drizzle ORM 0.45.4 on postgres 4.1.1 inserts, selects and updates a table with `uuid`, `text`, `integer`, `boolean`, `jsonb` and `timestamptz` columns; each value comes back with its type (a `Date` with the same time to the millisecond, numbers, booleans, the JSON object). The lockdown above, with a second change file after it: both applied once, a second `migrate` applies nothing, row-level security is on for the change record and Drizzle Kit still records; a function created afterwards gives `EXECUTE` to neither `anon` nor `authenticated`; `aclexplode` with `acldefault` lists a new table's grants (only its owner's).
- `tsc` on the whole repo with `@types/node` 24.19.2 of the trial install as its type root (`--typeRoots`, 66 files of `@types/node` in the program): passes, with no error in the website or the packages.

## Tests

- Unit (`pnpm test`): `tests/api/settings.test.ts`, `tests/api/health.test.ts` (a fake ping: resolves, rejects, never settles; fake timers for the 3 s), `tests/api/server.test.ts` (`inject` on `GET /health`, an unknown path), `tests/api/main.test.ts` (spawns `tsx apps/api/src/main.ts` without `DATABASE_URL`, with a bad `PORT`: exit code 1, the message names the setting, never the value), `tests/scripts/local-supabase.test.ts` (a fake `runStatus`).
- Integration (`pnpm test:integration`, local Supabase): `tests/integration/health.test.ts` (the real database: 200; an address where nothing listens: 503 within 3 s, then the server still answers; one that accepts the connection and never answers: 503 within 3 s; one that closes every connection at once: 503 and fewer than 50 connections for one check; `main.ts` spawned with the local settings answers `GET /health` on its port), `tests/integration/migrations.test.ts` (the change record lists each journal entry once, in order), `tests/integration/lockdown.test.ts`, `tests/integration/secrets.test.ts`.
- FR-005 (recover without a restart) is proven by the integration test of health on a database that comes back: the test points `connectDatabase` at a TCP proxy of its own (Node's `net`, in the test file) in front of the local database, closes the proxy and checks repeatedly for about 5 s (503 each), opens it again (200 on the very next check). Stopping the shared Docker container from a test is not done: it would break other tests and the developer's own services.

## CLAUDE.md §3

Rule 3: no Supabase SDK anywhere (the server uses the connection string; the tests use `fetch` for the Data API). Rule 4: the website does not query the database; only `apps/api` imports `postgres` and `drizzle-orm` (`db-only-api`). Rule 10: the server uses no service role key in 008; FR-021 tests that no local secret reaches the website's build.

## Docs touched

README: a section "API and database" next to "Local Supabase": the commands of US1 in order (`pnpm exec supabase start`, `pnpm db:migrate`, `pnpm api:dev`, `curl http://127.0.0.1:3001/health`), how a change file is made (`pnpm db:generate`, `--custom` for SQL Drizzle cannot express, then `pnpm format`), the integration tests (`pnpm test:integration`) and that every table is declared with `.enableRLS()` and no policy. The README also says how to remove a lockdown probe left behind by a killed test run. HLD §11 (the owner's answer of 2026-12-10; `docs/HLD.md` is a protected path, changed with that answer): the Database row adds "postgres.js driver (`postgres`, approved by the owner 2026-12-09)", and a new row "Run TypeScript (dev)" names `tsx` (approved by the owner 2026-12-09). ROADMAP does not change.

## Merge

The root `package.json` scripts, `vitest.config.ts`, `eslint.config.js`, `.dependency-cruiser.mjs` and `tests/boundaries` are check configuration, and `docs/HLD.md` is a protected path: the merge gate refuses the PR and the owner merges it (hand-over on issue #21: "Known beforehand"; HLD §11: the owner's answer of 2026-12-10).

## Expected size

8 tasks, about 30 files (with the change file's meta and the lockfile).
