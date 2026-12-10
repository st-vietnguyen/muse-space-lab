# Spec 008 — `db-foundation`

**Issue:** #21 · **Phase:** D · **Status:** Reviewed (2026-12-10)

## Context

Every creator feature of phase D (009–013) and publishing (016) reads and writes data through the Backend API, which keeps it in Postgres (HLD §4, §9.1). Nothing of that exists yet: there is no server, no database structure and no test against a database. This feature lays the ground: a server with a health check, the database with its first versioned change, integration tests on the local Supabase in development and in CI, and the closing of the Data API, which would otherwise let anyone with the public (anon) key read and change application data without the server. The dev container's own Docker, the Supabase CLI, `supabase/config.toml` and the CI job `integration` came first, in the process change `process-docker-in-docker` (PR #69, option A of the hand-over on issue #21). After this feature, 009 adds sign-in and the first table, `users`.

**Sources:** ROADMAP row 008 (phase D: "Local Supabase in CI, integration tests"); HLD §4.2, §9.1 (Data API lockdown), §9.6 (environments, `supabase/config.toml`), §10 (monorepo, dependency direction), §11 (Fastify, Drizzle ORM, Supabase CLI), §12.3 (service role key only on the backend; the Data API exposes no application table to the anon key), §13.2 (integration tests on local Supabase, the anon-key test); ADR-008; CLAUDE.md §3 rules 3, 4, 10, §4 (integration tests on local Supabase, migrations only with Drizzle Kit); README "Local Supabase". No `AC-xx` of the vision names this feature; it is the ground of AC-01, AC-03 and AC-10. No `OQ` is open for it.

## User scenarios

### US1 — Run the server locally (P1)

A developer starts the local services and the server with a few documented commands and asks the server whether it is up and reaches its database.

**Independent test:** with the local Supabase running and the database changes applied, the health check answers that the server is up and reaches the database; pointed at a database that does not answer, it reports the problem and the server keeps running.

**Acceptance scenarios:**

1. **Given** a fresh copy of the repo with its packages installed, **When** the developer runs the documented commands, **Then** the local database, sign-in service and file storage run, the database changes are applied, and the server answers on its local address. (Issue: "documented commands start a local database, sign-in service and file storage, and the server".)
2. **Given** everything is running, **When** anyone asks the health check, **Then** it answers that the server is up and the database is reachable. (Issue: "the health check answers that it is up and can reach the database".)
3. **Given** the database is down or does not answer, **When** anyone asks the health check, **Then** it answers within a bounded time that the database is unavailable, the server keeps running, and once the database is back the next health check that comes more than 0.1 s after the server's last failed attempt to connect answers that all is well (FR-005). (Issue: "the health check reports the problem instead of crashing".)
4. **Given** the server is started without the setting that names its database, **When** it starts, **Then** it stops at once with a message that names the missing setting, before it listens.

### US2 — Versioned database changes (P1)

A developer changes the database structure by adding a versioned file, and one command applies the files not yet applied, the same way on every machine and in CI.

**Independent test:** on a fresh local database the command applies every change file in order and records them; run again, it applies nothing and changes nothing.

**Acceptance scenarios:**

1. **Given** a local database without the project's changes, **When** the developer runs the one documented command, **Then** every change file is applied in order and recorded as applied. (Issue: "Changes to the database structure are versioned files applied by one command, the same way on every machine and in the automatic checks.")
2. **Given** a database with every change applied, **When** the command runs again, **Then** nothing is applied a second time.
3. **Given** a push, **When** CI runs the integration tests, **Then** it applies the change files with the same command before the tests.

### US3 — Test against a local copy (P1)

The owner sees the server's integration tests run on every push against local services that CI starts itself.

**Independent test:** the CI job `integration` of a push runs the integration tests of this feature and they pass; the job holds no password or key of an online project.

**Acceptance scenarios:**

1. **Given** a push, **When** CI runs, **Then** the job `integration` starts the local services, applies the database changes and runs the integration tests against them. (Issue: "the automatic checks on GitHub start the same local services and run the server's tests against them".)
2. **Given** the integration tests, **Then** every address and key they use comes from the local services at run time, and none points to an online project. (Issue: "The checks never connect to the online project and need no passwords or keys.")
3. **Given** a developer runs the unit tests, **Then** they need no local services: the integration tests run only by their own command.

### US4 — Close the public back door (P1)

The owner knows that nobody can read or change application data with the public key the website ships, nor with the token of a signed-in user, so every change goes through the server's checks.

**Independent test:** the lockdown tests try to read and write every application table through the Data API with the public key and are refused; a table added after the lockdown is refused in the same way without any further change.

**Acceptance scenarios:**

1. **Given** the database changes are applied, **When** anyone uses the public key to read or write any application table through the Data API, **Then** the request is refused. (Issue: "Given the public key, when anyone tries to read or write app data directly, then it is refused; an automated test proves it".)
2. **Given** a later feature adds a table the way every database change is made, **When** the lockdown tests run, **Then** they check that table too, and the public key is refused on it with no change to the tests. (Issue: "it also covers data added by later features".)
3. **Given** the website's built files, **Then** they hold none of the local services' secret values (the admin keys, the database password, the token signing secret). (Issue: "The secret admin key exists only on the server and in local settings, never in the website or in the repository.")

## Edge cases

- **The database refuses the connection** (stopped, wrong port): the health check answers "unavailable" within the time limit (FR-004); the server does not crash and answers later requests.
- **The database accepts the connection but never answers:** the health check still answers "unavailable" within the time limit; it does not wait for the database.
- **The database comes back after being down:** the next health check that comes more than 0.1 s after the server's last failed attempt to connect answers "ok", without a restart of the server (FR-005).
- **A setting is missing or empty** (the database address): the server does not start, and says which setting (FR-007). A port that is not a whole number from 1 to 65535: the same. An empty host is invalid too, not the default: an empty host would make the server listen on every network interface.
- **The local services are not running** when the integration tests or the change command start: they stop with a message that says to start them (`supabase start`), and test nothing against another database (FR-012).
- **A change file applied a second time:** never; the database records which files are applied (FR-009).
- **A later table forgets the lockdown's row rule** (FR-016): the lockdown tests fail and name the table.
- **A request with the public key to a schema the Data API does not serve** (the record of applied changes): refused as well; the tests cover every application table, wherever it lives (FR-015).
- **An unknown path on the server:** answered "not found", as the server framework does by default; nothing else is served in this feature.

## Functional requirements

### The server

- **FR-001** The server MUST answer a health check at `GET /health` with a JSON body naming the state of the server and the state of the database, each as a code: "ok" or "unavailable".
- **FR-002** When the database answers a trivial query, the health check MUST answer with status 200 and both states "ok".
- **FR-003** When the database does not answer the query (refused, failed or too slow), the health check MUST answer with status 503, the server's state "unavailable" and the database's state "unavailable"; it MUST NOT throw the error to the caller or end the server's process.
- **FR-004** The health check MUST answer within 3 seconds whatever the database does. A database that has not answered by then counts as unavailable.
- **FR-005** The server MUST recover by itself: after the database is reachable again, the next health check that comes more than 0.1 s after the server's last failed attempt to connect MUST answer "ok", with no restart. (A check within those 0.1 s may still answer "unavailable": retrying at once would let a database that keeps closing connections draw a tight loop of attempts. The owner's answer of 2026-12-10.)
- **FR-006** The server MUST take its settings from the process environment when it starts: the database's connection address (required), the port (optional, default 3001) and the host it listens on (optional, default 127.0.0.1, so a local server is not reachable from outside the machine).
- **FR-007** A missing or invalid setting (the database address missing or empty, the port not a whole number from 1 to 65535, the host present but empty) MUST stop the server before it listens, with an exit code other than 0 and a message naming the setting; it MUST NOT print the setting's value (a connection address holds a password).
- **FR-008** The server's settings MUST NOT be readable by the website's code: none of their names may carry the prefix the website's build exposes to the browser (`VITE_`).

### Database changes

- **FR-009** Every change to the database structure MUST be a versioned file, created with the project's migration tool ("Constraints and decisions") and kept in the repo; one command applies, in order, the files not yet applied to the database and records them, so a second run applies nothing.
- **FR-010** The same command MUST apply the changes in development and in CI; the integration tests run it before they start.
- **FR-011** For local use, the command, the integration tests and the local start of the server MUST take the database address and the keys from the running local Supabase at run time (README "Local Supabase"), never from a file in the repo or a `.env` file.
- **FR-012** When the local Supabase is not running, these commands MUST stop with a message that says to start it, and run nothing against another database.

### Tests against local services

- **FR-013** The integration tests MUST run against the local Supabase only (CLAUDE.md §4, HLD §13.2), by a command of their own that CI's job `integration` runs (`test:integration`, the name that job calls); the unit tests (`pnpm test`, `pnpm test:coverage`) MUST NOT run them and MUST pass without the local services.

### The Data API lockdown

- **FR-014** The first database change MUST take every privilege on application data from the two roles the Data API uses for callers without the server, the public key's role (`anon`) and a signed-in user's role (`authenticated`), and from every role at once (`PUBLIC`, which the database gives the right to call any new function); and it MUST do the same, in advance, for every table, view, sequence and function that later changes create in the application's schema (`public`), and for the right of every role to call any function that later changes create as the role that applies them, in any schema. An object created later in another schema, and a function created by another role, are not locked in advance: the lockdown tests find and report them when they are application data (FR-015, FR-017).
- **FR-015** "Application data" MUST mean every table, partitioned table, view, materialized view, foreign table, sequence and function in the application's schema (`public`), and every one owned by the role that applies the database changes in any other schema except the database system's own (so the record of applied changes is included). The lockdown tests MUST find them in the database when they run, not from a list written in the tests.
- **FR-016** Every application table MUST have row-level security turned on with no rule that lets a row through (HLD §9.1, second form), the record of applied changes included: a role that is given a privilege by mistake still reads and changes nothing. The lockdown tests MUST fail, naming the table, when one does not.
- **FR-017** An automated integration test MUST prove: (a) no grant on any application data, on the object or on any of its columns, goes to `anon`, `authenticated` or `PUBLIC`, whatever the privilege, read from the grants themselves rather than from a list of privilege names, and neither `anon` nor `authenticated` is a member of another role (a grant to that role would reach them); (b) every application table has row-level security on and no rule; (c) for every application table, a read and a write through the Data API with the public key are refused with "permission denied" (or, for a schema the Data API does not serve, "schema not exposed"), and change nothing; (d) the checks of (a) and (b) can fail: a table without row-level security; a privilege granted to `anon` on a table, the same on one of its columns, and the right to call a function granted to `PUBLIC`, either by a grant or because the function was created by another role and carries no access list of its own; and a role of which `anon` is made a member, are each reported by name.
- **FR-018** The lockdown test MUST also prove that a table and a function created after the lockdown, the way a later database change creates them, are refused to `anon` and `authenticated` with no further change (the table also through the Data API with the public key), and MUST remove them again, also when a check fails.
- **FR-019** The server MUST reach the database with its own connection address, never through the Data API, so the lockdown does not limit it.

### Secrets

- **FR-020** No secret of an online project MUST be in the repo; the local services' keys are public demo values and are read at run time (FR-011), not written into files.
- **FR-021** An automated test MUST prove that the website's built files hold none of the local services' secret values: the service role key, the secret key, the file storage's secret access key, the token signing secret and the database's connection address (which holds its password); also when the build runs with those values in its environment, under the names the server and the local tools use.
- **FR-022** The website's code and the shared packages MUST NOT use the server's run-time globals (the process, its environment, file paths, Node's own buffer), by name or as a property of the global object, nor import the server's built-in modules; the repo's checks MUST report each use.

## Key entities

- **Change record** (kept by the migration tool in a schema of its own): one row per applied change file. No application table exists after this feature; 009 adds the first one (`users`).

## Success criteria

- **SC-001** The health check answers within 3 seconds in each of three states: database up (200, ok), database refusing connections (503), database not answering (503).
- **SC-002** On a fresh local database, the change command applies every file; a second run applies none.
- **SC-003** The CI job `integration` of the feature's PR runs the integration tests of this feature and they pass, with no secret of GitHub in use.
- **SC-004** With the public key, 0 of the reads and 0 of the writes tried on application tables succeed, including on a table created during the test.
- **SC-005** `pnpm test` passes with the local Supabase stopped.

## Constraints and decisions

- Fastify (ESM) on Node.js, Drizzle ORM and Drizzle Kit, the Supabase CLI: HLD §11. Migrations only with Drizzle Kit, never the Supabase CLI's own (HLD §9.1, `supabase/config.toml` turns them off).
- Authorization lives in the server; row-level security is not the primary authorization layer (HLD §9.1): FR-016 is a second lock only.
- Only `apps/api` may use a database driver or the ORM (CLAUDE.md §3 rule 4, `.dependency-cruiser.mjs` rule `db-only-api`); tests reach the database only through the server's own database module.
- The service role key only on the backend (CLAUDE.md §3 rule 10, HLD §12.3). This feature's server does not use it: it reaches the database by its connection address (FR-019).
- Integration tests on the local Supabase, never the cloud (CLAUDE.md §4).
- The CI job `integration` and `supabase/config.toml` exist (PR #69) and are not changed here; the job runs the root's script `test:integration` (ROADMAP "Next").
- Settings come from the environment; agents never read or write `.env` files (CLAUDE.md §6).

## Assumptions

- **The first change file is the lockdown only.** No application table exists before 009 (`users`); the lockdown and its tests are written so later tables are covered without edits (FR-014, FR-015, FR-018).
- **The health check reports the server as "unavailable" when the database is.** The server cannot serve any creator request without its database, so a host's health probe should see it as not ready.
- **Health codes are "ok" and "unavailable",** and the body holds no error text or connection detail, so the check gives nothing away to whoever calls it.
- **Default port 3001 and host 127.0.0.1.** 3000 is the website's address in `supabase/config.toml`'s sign-in settings; the host keeps a local server off the network. Putting the server online (017) sets both.
- **The lockdown covers `authenticated` too,** not only the public key's role: a signed-in creator's token would otherwise read and write through the Data API, past the server's checks (issue: "every change goes through our server's checks").
- **The time limit of the health check is 3 seconds.**

## Out of scope

- Sign-in, users and any creator data (009 onward).
- Putting the server online and applying the changes to the online project (017); keeping the online project awake (HLD §9.6, 017).
- Backups and seeding (`pnpm seed`, 017).
- Any route but the health check; CORS (the website calls the server from 009).
- A change to CI, the dev container or `supabase/config.toml` (done in PR #69).

## Clarifications

- **2026-12-08, the split** (hand-over on issue #21, the owner's answer in the lead's session): option A, the protected parts first in one process PR (PR #69, merged 2026-12-09), then this feature in the feature lane.
- **2026-12-10, the second spec review** (hand-over on issue #21, the owner's answer in the lead's session): the advance lockdown (FR-014) covers `public` and functions everywhere that the role applying the changes creates, other schemas and other roles' functions rely on the lockdown tests; FR-017 adds role membership and a failure proof per access list; FR-021 builds with the secrets in the environment; FR-022 covers properties of the global object and built-in modules; HLD §11 names the two packages approved on 2026-12-09.
