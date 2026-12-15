# Plan 009 — `creator-auth`

Spec: [spec.md](./spec.md). Technologies from HLD §11 only: React, TypeScript, Vite, i18next, TanStack Query, Node.js, Fastify (ESM), Zod, PostgreSQL with Drizzle ORM and Drizzle Kit, Supabase Auth, the Supabase CLI, tsx, Vitest, Playwright. Three new packages, all the lead's to decide (CLAUDE.md §2 Plan; "Dependencies").

## Approach

### Layout

```text
supabase/
├── config.toml                    # [auth.email] enable_confirmations = true (FR-020); the two email templates (FR-019);
│                                  # [auth.rate_limit] sign_in_sign_ups, token_verifications raised for the tests (below)
└── templates/
    └── sign-in-code.html          # the code email: "{{ .Token }}", says it is a MuseSpace sign-in code
packages/contracts/
├── package.json                   # exports "." -> ./src/index.ts
└── src/
    ├── index.ts                   # export * from snapshot, me, enums
    ├── me.ts                      # type Me = { userId: string; email: string; role: Role }; type Refused = { error: ApiRefusal }
    └── enums/                     # ApiRefusal (not-signed-in, not-invited), Role (creator) + index.ts
apps/api/
├── package.json                   # + @supabase/auth-js, @fastify/cors, @musespace/contracts (workspace)
├── drizzle/0001_<name>.sql        # users and invitations, made by `pnpm db:generate` (Drizzle Kit)
└── src/
    ├── main.ts                    # + the token check and the creator store wired into buildServer
    ├── settings.ts                # + SUPABASE_URL (required), WEB_ORIGIN (default http://localhost:5173)
    ├── server.ts                  # + CORS, the sign-in hook on every route not marked open, /me
    ├── database/schema.ts         # users, invitations
    ├── auth/
    │   ├── token.ts               # createTokenVerifier(supabaseUrl): (token) => claims | null, over AuthClient.getClaims
    │   └── sign-in.ts             # checkSignIn({ authorization, verifyToken }): { userId, email } | { refusal }
    ├── creators/
    │   ├── email.ts               # emailSchema: trimmed, lower case, z.email()
    │   ├── creators.ts            # creatorStore(database): isInvited, recordCreator (returns the stored role),
    │   │                          # addInvitation, removeInvitation,
    │   │                          # listInvitations
    │   └── authenticate.ts        # authenticate({ verifyToken, store }): (authorization) => Me | { refusal }
    ├── invitations-command.ts     # the owner's command: add | remove | list (FR-017)
    └── enums/                     # + SettingName.SupabaseUrl, SettingName.WebOrigin; InvitationOutcome
apps/web/
├── package.json                   # + @supabase/auth-js, @tanstack/react-query
└── src/
    ├── main.tsx                   # + /sign-in and /studio, each loaded with React.lazy (FR-009)
    ├── page.ts                    # pageOf(pathname): AppPage, a lookup for main.tsx
    ├── enums/                     # + AppPage, SignInStep, SignInMessage, CreatorStep
    ├── auth/                      # the only web folder that imports @supabase (CLAUDE.md §3 rule 3)
    │   ├── auth-settings.ts       # readAuthSettings(environment): the three VITE_ settings, or none when one is unset (FR-021)
    │   ├── auth-client.ts         # one AuthClient from readAuthSettings(import.meta.env), or none
    │   ├── session.ts             # sendCode, verifyCode, accessToken, renew, signOut: results as codes, no SDK types out
    │   └── SignInPage.tsx         # email step, code step, messages (FR-001, FR-003, FR-004, FR-005)
    ├── creator-studio/
    │   ├── api.ts                 # fetchMe(apiUrl, token): Me | refused code | unavailable
    │   ├── creator-step.ts        # creatorStepOf({ result, hasRenewed }): CreatorStep, the creator area's decision (T007)
    │   ├── CreatorPages.tsx       # the QueryClientProvider around the sign-in page and the creator area (lazy)
    │   ├── useCreator.ts          # /me through TanStack Query; acts on creatorStepOf (T007)
    │   └── CreatorArea.tsx        # the signed-in email (T006); sign-out, refusal, "cannot be loaded" (T007)
    └── locales/en.json            # + signIn.*, studio.*
scripts/
├── local-supabase.ts              # + apiUrl, mailUrl, serviceRoleKey (secret; in secretValues already)
└── with-local-supabase.ts         # + SUPABASE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
tests/
├── api/                           # unit: sign-in, authenticate, server, settings, invitations-command, email
├── scripts/                       # unit: local-supabase
├── web/                           # unit: page, api (fetchMe with a stub fetch), auth-settings, creator-step
├── integration/                   # auth-support.ts (tokens and mail by fetch), auth-config, creators, token, me,
│                                  # invitations-command
└── e2e/
    ├── auth-support.ts            # AUTH_ORIGIN, API_ORIGIN, fakeAuth(page, …), fakeApi(page, …), a fake session
    ├── sign-in.spec.ts            # US1, US2 through the pages
    └── studio.spec.ts             # the creator area: guard, sign-out, reload, renewal, server unavailable
playwright.config.ts               # webServer env: VITE_SUPABASE_URL = AUTH_ORIGIN, VITE_API_URL = API_ORIGIN, a public key
package.json                       # + scripts invitations, invitations:local, web:dev (VITE_API_URL = http://127.0.0.1:3001,
                                   # the API's default address, then with-local-supabase.ts for the rest)
README.md                          # sign-in locally, the codes in Mailpit, the invitation command
```

### Sign-in service configuration (FR-019, FR-020)

- `supabase/config.toml`: `[auth.email] enable_confirmations = true`; `[auth.email.template.magic_link]` and `[auth.email.template.confirmation]` both with `subject = "Your MuseSpace sign-in code"` and `content_path = "./supabase/templates/sign-in-code.html"`. With confirmations on, the sign-in service sends the confirmation template to an address it has not seen and the magic-link template to one it has; both hold the code, so the website has one flow. `verifyOtp({ email, token, type: "email" })` takes either code.
- `[auth.rate_limit]`: `email_sent` (2 per hour) applies only with a custom SMTP server, so it stays (the lead's trial: four code emails in a row were all sent to Mailpit). `sign_in_sign_ups` and `token_verifications` (30 per 5 minutes per IP) would refuse a second or third integration run in a row (each run verifies about a dozen codes), so both are raised to 300. Local and CI only; the demo project's limits are set in its dashboard (017).
- The local Supabase reads `config.toml` at start: after the change, `supabase stop` and `supabase start` from the worktree (`pnpm -C <worktree> exec supabase …`). The lead does it before T001's tests run; the containers are shared by every checkout (one `project_id`), so the change is visible to all of them until `main` has it.
- `enable_signup` stays true: the website creates the sign-in service's user on the first code; the server decides who gets in (OQ-21).

### The token check (FR-010, FR-011, FR-015)

- `createTokenVerifier(supabaseUrl)` makes one `AuthClient` (`url: <SUPABASE_URL>/auth/v1`, `persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false`) and returns `(token) => claims | null`: `getClaims(token)` checks `exp` and, for ES256, the signature locally with the keys of `/auth/v1/.well-known/jwks.json` (cached by the client); for an `HS*` or missing `alg` it asks Auth (`getUser`), which refuses the public and the service role keys (no user). An error result is `null`; an exception is left to `checkSignIn`, which refuses on it. `allowExpired` is never passed.
- `checkSignIn({ authorization, verifyToken })` is pure apart from `verifyToken`: the header must be exactly `Bearer <token>` (one space, a non-empty token without spaces); the claims must have `role === "authenticated"`, a string `sub`, a non-empty string `email`, `is_anonymous` `false` or missing, and an `amr` array of `{ method }` entries, one of them `"otp"` (an entry that is not an object refuses the whole array) (the lead's trial: an email code sign-in gives `otp`, kept after a refresh; a password gives `password`). Anything else, a verifier that throws or rejects included, is `{ refusal: ApiRefusal.NotSignedIn }`. The claims are read with a Zod schema, never trusted by shape.
- `authenticate({ verifyToken, store })` = `checkSignIn`, then `store.isInvited(email)` (else `ApiRefusal.NotInvited`), then `store.recordCreator(userId)`, which returns the role stored in `users`; returns `Me` with that role (HLD §9.3: the token is mapped to the `users` table).

### The creator store (FR-012, FR-013, FR-017, FR-018)

- `users`: `id uuid primary key` (the sign-in service's user id; no foreign key into the `auth` schema, which Supabase owns, ADR-008), `role text not null` with a check constraint built from `Role`'s values, `created_at timestamptz not null default now()`. `invitations`: `email text primary key` with a check `email = lower(btrim(email))`, `created_at timestamptz not null default now()`. Both `.enableRLS()` with no policy (spec 008); the migration is made by `pnpm db:generate`. A text column with a check, not a Postgres enum type: a new type would carry PUBLIC's default `USAGE` grant, which the lockdown test refuses.
- `creatorStore(database)`: `isInvited(email)` (one `select` on the normalised email), `recordCreator(userId)` (reads the row's `role`; only when there is none, `insert … on conflict (id) do nothing`, so two first requests at once still make one row, and reads it again), `addInvitation(email)` (`on conflict do nothing`; returns `InvitationOutcome.Added` or `AlreadyInvited`), `removeInvitation(email)` (`Removed` or `NotInvited`), `listInvitations()` (ordered by email). Emails go through `emailSchema` first.
- The list is read on every request (FR-012); no cache.

### The server (FR-014, FR-016)

- `buildServer({ pingDatabase, authenticate, webOrigin, healthTimeoutMs, shouldLog })`: `authenticate` and `webOrigin` are required, with no default, so no server is ever built without the check. The existing callers (`tests/api/server.test.ts`, `tests/integration/health.test.ts`) gain a stub `authenticate` that refuses and an origin, except the two tests that must reach the routing (a 404 for a path with no route, another method on `/health`), which get a stub that accepts; nothing else in them changes (T004). `@fastify/cors` with the request's `Origin` compared exactly with `webOrigin` (a list `[webOrigin]` or a function: a bare string is sent back whatever the request's origin), `allowedHeaders: ["authorization"]`, methods GET only for now; registered first, so a preflight is answered before the sign-in hook, and every answer to the website's origin, a refusal included, carries `access-control-allow-origin` (without it the browser could not read a 401, and FR-007's renewal would never start).
- One `onRequest` hook for the whole server: a route whose `config` has `isOpen: true` (only `/health`) passes; every other request, a path with no route included, goes through `authenticate(request.headers.authorization)`. A refusal answers `401` for `not-signed-in` and `403` for `not-invited`, body `{ error: <ApiRefusal> }` (a lookup `Record<ApiRefusal, number>`); a creator is put on the request (`decorateRequest`). An exception in `authenticate` (database down) is a 500 without detail, never a pass.
- `GET /me` answers the request's `Me`.
- `main.ts` builds `authenticate` from `createTokenVerifier(settings.supabaseUrl)` and `creatorStore(connection.database)`.

### The owner's command (FR-017)

- `apps/api/src/invitations-command.ts`, run with tsx: `add <email>`, `remove <email>`, `list`. It reads `DATABASE_URL` through `readSettings`' rule for that one setting (missing: the setting's name and a code, never a value, spec 008 FR-007), connects, does one thing, closes, and exits 0; usage errors and an invalid email exit 1 with a message on stderr. Messages are English text written by the command (it is part of the API app, not a package). The argument handling is the exported `parseInvitationCommand(args)` (an action and an email, or a fault code from an enum); the command runs only when the file is the entry point (`import.meta.main`, Node.js 24), so the unit test imports it without running it. A database it cannot reach exits 1, and stderr never holds the setting's value.
- Root scripts: `pnpm invitations <…>` (uses the `DATABASE_URL` the owner sets, for example the demo's) and `pnpm invitations:local <…>` (through `with-local-supabase.ts`).

### The website (FR-001 to FR-009)

- `pageOf(pathname)` returns `AppPage.SignIn` for `/sign-in`, `AppPage.Studio` for `/studio`, `AppPage.TimingCheck` for the timing check's path, else `AppPage.Visitor`; `main.tsx` renders from a lookup `Record<AppPage, …>`. The sign-in page and the creator area are `React.lazy` imports, so a visitor page never loads the Supabase SDK and never starts its renewal timer (FR-009). Moves between the two pages are `location.replace` (no router library; HLD §11 has none for this).
- `readAuthSettings(environment)` returns `{ supabaseUrl, anonKey, apiUrl }` only when `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_API_URL` are all non-empty; otherwise none, and both pages say that sign-in is not available (FR-021). `auth-client.ts` creates the client from it (`persistSession: true` in `localStorage`, `autoRefreshToken: true`). `pnpm web:dev` sets `VITE_API_URL` to the API's default address (`http://127.0.0.1:3001`, `apps/api/src/settings.ts`); `with-local-supabase.ts` adds the other two. `session.ts` wraps it: `sendCode(email)` (`signInWithOtp`, `shouldCreateUser: true`), `verifyCode(email, code)` (`verifyOtp` type `email`), `accessToken()`, `renew()` (`refreshSession`), `signOut()` (`scope: "local"`, FR-006). Each returns a code, not an SDK error, so `creator-studio/` never sees an SDK type.
- `SignInPage`: an email field (`type="email"`, `autocomplete="email"`), then a code field (`inputmode="numeric"`, `autocomplete="one-time-code"`, 6 digits), "Send a new code" and "Use another email". After a right code it loads `/me`: a creator goes to `/studio`; `not-invited` signs out and shows the refusal (FR-004). The send step answers "If this email can sign in, a code is on its way" for any email the service accepted (FR-001); a service error says the code could not be sent. Messages are announced (`role="status"`, `role="alert"` for errors).
- Server data goes through TanStack Query (`.claude/rules/react.md`): `CreatorPages` holds one `QueryClient` (`retry: false`: the renewal below is the only retry) and is loaded only with the creator pages, so a visitor page never loads it. The sign-in page reads `/me` after a right code through the same query. The `/me` query does not refetch on window focus or reconnect (`refetchOnWindowFocus`, `refetchOnReconnect` off): "Try again" and the renewal are its only refetches, so a refusal stays on screen after its sign-in has ended (FR-004).
- In T006 the creator area only shows the signed-in email from `/me`. In T007, `useCreator` runs the `/me` query with the access token and acts on `creatorStepOf({ result, hasRenewed })`, a pure function: a creator → `Show`; `not-signed-in` before a renewal → `Renew` (`renew()`, then the query again); `not-signed-in` after one, or a failed renewal → `SignInAgain` (`signOut()`, `location.replace("/sign-in")`); `not-invited` (the list changed after sign-in) → `Refused` (`signOut()`, the refusal with a link to the sign-in page); unavailable → `Unavailable` ("cannot be loaded" with "Try again", FR-008). A lookup `Record<CreatorStep, …>` in `useCreator` does the action.
- `fetchMe(apiUrl, token)` checks the `/me` answer with a Zod schema built from the contracts' enums.

### Tests

- Unit (`pnpm test`): the claims and header rules with a stub `verifyToken` (every way around FR-010/FR-011: no header, `bearer`, `Bearer  x`, two tokens, no `amr`, `amr` of `password`, `otp` in another field, `is_anonymous: true`, `role: "anon"`, `service_role`, no or empty `email`, a non-string `sub`, a verifier that throws); `authenticate` with a stub store (not invited → no record; invited → record, then `Me`); the server with `server.inject` (open `/health`, `/me` refusals with status and body, a path with no route refused, the preflight and the `/me` answers (200, 401, 403) carrying the CORS header for the website's origin and none for another, a 500 when `authenticate` throws); settings; the command's argument handling; `pageOf`; `fetchMe` with a stub `fetch`; `readLocalSupabase`' new fields.
- Integration (`pnpm test:integration`, local Supabase): `auth-support.ts` gets tokens by `fetch` (`tests/` may not import `@supabase/`, rule `supabase-only-api-and-sign-in`): a code sign-in by `POST /auth/v1/admin/generate_link` (service role key) and `POST /auth/v1/verify` (`type: "email"`), no email sent; a password token by creating a confirmed user with the admin API and `POST /auth/v1/token?grant_type=password`; and the newest Mailpit message for an address. `auth-config.test.ts`: a code email for a new and for a known address holds a 6-digit code that signs in (FR-019); a password sign-up returns no session (FR-020). `token.test.ts`: the real verifier accepts a code token, refuses one with a changed payload, the public key, the service role key, a code token once the clock is past its `exp` (`vi.setSystemTime`), and three changed tokens that take `getClaims`' path through Auth (`alg: "none"`, `alg: "HS256"`, an unknown `kid`). `me.test.ts`: the server in-process with the real verifier and store: every refusal of SC-002, the record made once over 6 requests (SC-003), removal and re-adding (SC-004). `creators.test.ts`: the store's outcomes and the normalising. `invitations-command.test.ts`: the command through `runTsx` against the local database. The lockdown tests cover the new tables already (they list every application table).
- Browser (`pnpm test:e2e`): `fakeAuth` answers the SDK's calls (`/auth/v1/otp`, `/verify`, `/token`, `/logout`) and `fakeApi` answers `/me` and the preflight, each recording what it was sent; the fake session has an unsigned token with a future `exp` (the website never checks a signature). Covered: US1 1–4, US2 1–2, FR-005, FR-007 (renewal and failure), FR-008, and FR-009 by a test of its own (a visitor page requests nothing from either stand-in and loads no script of the creator pages). FR-021: `readAuthSettings` is unit-tested; the "not available" text on the page is not checked in a browser, because every browser test run builds the website with the settings (`notes.md`, "Known limits").
- Unit, website: `readAuthSettings` (each of the three settings missing or empty gives none); `creatorStepOf` (every result before and after a renewal, and a failed renewal).

## Dependencies

| Package | Where | Version | Published | For | Why it is the lead's to decide |
|---|---|---|---|---|---|
| `@supabase/auth-js` | `apps/api`, `apps/web` | 2.119.2 | 2026-11-19 | the website's code sign-in; the server's token check (`getClaims`) | HLD §11 "Auth: Supabase Auth". Supabase's own repository `supabase/supabase-js` holds `packages/core/auth-js/package.json` named `@supabase/auth-js` (checked 2026-12-14). Newest version older than `minimumReleaseAge` (21 days; 2.120.0 is from 2026-11-30). Dependencies: `tslib` 2.8.1 only; no peers; `engines.node` ≥ 22, `.nvmrc` 24.22.1 |
| `@tanstack/react-query` | `apps/web` | 5.108.3 | 2026-11-22 | `/me` as server data (`.claude/rules/react.md`: server data through TanStack Query) | HLD §11 "State / Server state: Zustand / TanStack Query". The project's repository `TanStack/query` holds `packages/react-query/package.json` named `@tanstack/react-query` (checked 2026-12-14). Newest version older than `minimumReleaseAge` (5.108.3 of 2026-11-22T20:09Z; the cutoff is 2026-11-23T02:50Z). Dependencies: `@tanstack/query-core` 5.108.3, which has none; peers `react` and `@types/react` ^18 \|\| ^19 (the website has 19.3); no `engines` |
| `@fastify/cors` | `apps/api` | 11.4.3 | 2026-11-13 | the browser may read the server's answers from the website's origin only (FR-016) | HLD §11 "Fastify". The Fastify project's repository `fastify/fastify-cors` holds a `package.json` named `@fastify/cors` (checked 2026-12-14). Newest allowed version. Dependencies: `fastify-plugin` ^6, `toad-cache` ^3.7; no peers, no `engines` |

`@supabase/auth-js` alone, not `@supabase/supabase-js`: the client brings Realtime, Storage, Functions and PostgREST, none of which this feature or the website uses (all creator data goes through the API, CLAUDE.md §3 rule 4). `@musespace/contracts` is a workspace package, added to `apps/api`.

## Risks and known limits

- A token stays valid until it expires, also after sign-out or removal from Supabase Auth (owner's choice of a local check); removal from the invitation list holds from the next request, because the list is read every time.
- Anyone can ask for a code for any address, so the sign-in service sends email to addresses that are not invited; its email rate limit is the only brake (HLD §12.3: no rate limits in the MVP). The demo project's limit and mail service are 017's.
- The browser tests use stand-ins for Auth and the API (`notes.md`, "Decisions taken while drafting"); the integration tests hold the real chain.
- The demo project must keep the settings of `config.toml` (confirmations on, no other provider); the server's `amr` check refuses other methods regardless.

## AC and FR coverage

No `AC-xx` names this feature. Every FR has a task in `tasks.md`; the table there maps each task to its FRs and the issue's criteria.
