# Tasks 009 — `creator-auth`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

The first commit on branch `009-creator-auth` holds `spec.md`, `plan.md`, this file and `notes.md`.

No `AC-xx` of the vision names this feature (spec, "Context"); each task lists its FRs, and the table at the end maps the issue's criteria.

Existing test helpers, looked for in `tests/` (`grep` of the support files and of the helpers inside test files): `runTsx`, `startTsx`, `MAIN_FILE`, `holdPort`, `portOf` in `tests/support/processes.ts` (spawning tsx with a time limit); `useLocalDatabase`, `listApplicationTables`, `findDataApiFailures` in `tests/integration/support.ts`; `inject("localSupabase")` from `tests/integration/global-setup.ts`; `deepFreeze` in `tests/deep-freeze.ts`; `environmentWith` and `startMain` inside `tests/api/main.test.ts`; `answer`, `statusWithout`, `localSupabaseEnvironment`, `workingStub`, `runScript` inside `tests/scripts/local-supabase.test.ts`; `collectRequests`, `originOf`, `expectOnlyOwnGets`, `openPage`, `goToPage`, `tabTo`, `expectFocusOutline` in `tests/e2e/support.ts`. Nothing yet serves the sign-in service, a token, an email in Mailpit, or a stand-in for Auth or the API in the browser. A helper this feature writes for more than one test file goes into `tests/integration/auth-support.ts` (tokens and mail by `fetch`, T001 and T003), `tests/e2e/auth-support.ts` (stand-ins in the browser, T006), `tests/api/support.ts` (unit tests of `apps/api`: a stub verifier and accepted claims, T003), or an existing support file above, never into a second file.

`tests/` may not import `@supabase/` (rule `supabase-only-api-and-sign-in`) or `postgres`/`drizzle-orm` (rule `db-only-api`): tokens and mail come by `fetch`, SQL through the server's database module.

## US3 and US4 — The server and the list

- [x] **T001** `logic` The sign-in service's code email and email confirmation; the local Supabase's new fields.
  Before the tests run, the lead restarts the local Supabase with the worktree's `supabase/config.toml` (plan, "Sign-in service configuration").
  Tests (`tests/integration/auth-config.test.ts`, helpers in `tests/integration/auth-support.ts`; every address unique per run, `@example.com`):
  - A code asked for an address the service has never seen (`POST /auth/v1/otp`, `create_user: true`): within 5 s Mailpit holds one message to it, subject `Your MuseSpace sign-in code`, a text with `MuseSpace` and exactly one 6-digit number; that number signs in (`POST /auth/v1/verify`, `type: "email"`), and the token's `amr` has `method: "otp"` (FR-019).
  - A second code for the same address, now known: a new message with a 6-digit code that signs in (FR-019).
  - A wrong code (the right one with its last digit changed) does not sign in.
  - A sign-up with a password and a fresh address, used by no other test (`POST /auth/v1/signup`): the answer holds no access token (FR-020). A known address would get no session even without the change, so it proves nothing.
  Tests (`tests/scripts/local-supabase.test.ts`): `readLocalSupabase` returns `apiUrl` from `API_URL`, `mailUrl` from `MAILPIT_URL` and `serviceRoleKey` from `SERVICE_ROLE_KEY`; a status without `API_URL` or without `MAILPIT_URL` is the not-running error, like the other fields; `secretValues` is unchanged (the service role key is in it already).
  Files: `supabase/config.toml`, `supabase/templates/sign-in-code.html`, `scripts/local-supabase.ts`, `tests/scripts/local-supabase.test.ts`, `tests/integration/auth-support.ts`, `tests/integration/auth-config.test.ts`
  FR-019, FR-020

- [x] **T002** `logic` The tables `users` and `invitations`, and the creator store.
  Tests (`tests/api/email.test.ts`, unit): `emailSchema` turns `" Ana@Example.COM "` into `"ana@example.com"`; refuses `""`, `"ana"`, `"ana@"`, `"@example.com"`, `"a b@example.com"`.
  Tests (`tests/integration/creators.test.ts`, `useLocalDatabase`; unique emails and ids per test, rows removed after):
  - `addInvitation` of a new email gives `Added`; of the same email in other case and with spaces, `AlreadyInvited`, and the table holds one row, in lower case.
  - `isInvited` is true for the email in any case and with spaces around it, false for another email, false after `removeInvitation`.
  - `removeInvitation` gives `Removed`, then `NotInvited`; `listInvitations` holds the added emails in order, without the removed one.
  - `recordCreator(id)` makes one row with that id and role `creator` and returns `Role.Creator`; a second call and five calls at once (`Promise.all`) leave one row and each return the stored role.
  - The database refuses a `users` row with role `admin` and an `invitations` row with an upper-case email, written directly with SQL.
  - The lockdown tests (`tests/integration/lockdown.test.ts`, unchanged) pass with both tables in their list.
  Files: `apps/api/src/database/schema.ts`, `apps/api/src/database/database.ts` (the `Database` type), `apps/api/drizzle/0001_users_and_invitations.sql`, `apps/api/drizzle/meta/`, `apps/api/src/creators/email.ts`, `apps/api/src/creators/creators.ts`, `apps/api/src/enums/invitation-outcome.ts`, `apps/api/src/enums/index.ts`, `packages/contracts/package.json`, `packages/contracts/src/index.ts`, `packages/contracts/src/enums/role.ts`, `packages/contracts/src/enums/index.ts`, `apps/api/package.json` (`@musespace/contracts`), `pnpm-lock.yaml`, `tests/api/email.test.ts`, `tests/integration/creators.test.ts`
  FR-012 (the comparison), FR-013, FR-017 (the store), FR-018

- [x] **T003** `logic` The token check: `createTokenVerifier`, `checkSignIn`, `authenticate`. Security-sensitive.
  Tests (`tests/api/sign-in.test.ts`, unit, a stub `verifyToken`): accepted claims (`role: "authenticated"`, a `sub`, an `email`, `is_anonymous: false`, `amr: [{ method: "otp" }]`) give `{ userId, email }`; each of these gives exactly `{ refusal: ApiRefusal.NotSignedIn }` and nothing more (FR-015): no header; `""`; `"bearer x"`; `"Bearer"`; `"Bearer "`; `"Bearer  x"`; `"Bearer x y"`; `"Basic x"`; a verifier that returns `null`; one that throws; `amr` missing, empty, `[{ method: "password" }]`, `[{ method: "oauth" }]`, or `"otp"` as a string instead of an entry; `is_anonymous: true`; `role` `"anon"` or `"service_role"`; `email` missing, `""` or not a string; `sub` missing or not a string. The verifier is given exactly the token after `Bearer `.
  Tests (`tests/api/authenticate.test.ts`, unit, stub verifier and store): not invited gives `NotInvited` and calls no `recordCreator`; invited calls `recordCreator(userId)` once and gives `{ userId, email, role }` with the role `recordCreator` returned; a refused token calls neither `isInvited` nor `recordCreator`. A token whose email `emailSchema` refuses (Auth accepts some addresses `z.email()` does not, such as a punycode top-level domain, `ana@example.xn--p1ai`) gives `NotInvited`, calls no `recordCreator`, and throws nothing (T002 simplify, `notes.md`). A `recordCreator` that rejects makes `authenticate` reject with that error and give no creator.
  Tests (`tests/integration/token.test.ts`, real verifier on the local Supabase; `codeToken(email)` and `passwordToken(email)` added to `tests/integration/auth-support.ts`, plan "Tests"): a code token gives claims that `checkSignIn` accepts, with `userId` equal to the user id Auth returned; refused (`null` or a refusal): the token with its payload's `email` changed, the token with another token's signature, the public key, the service role key, the code token once the clock is set past its `exp` (`vi.setSystemTime`), and a password token of a confirmed user (verified, but refused by `checkSignIn` for its `amr`). Forgeries that take `getClaims`' other path (it asks Auth, `getUser`, when `alg` is missing or `HS*`, or no key matches the `kid`), each a code token with its payload's `email` changed: header `alg: "none"` without `kid`; header `alg: "HS256"` without `kid`; header with an unknown `kid`. Each gives `null`.
  Files: `apps/api/src/auth/token.ts`, `apps/api/src/auth/sign-in.ts`, `apps/api/src/creators/authenticate.ts`, `packages/contracts/src/me.ts`, `packages/contracts/src/enums/api-refusal.ts`, `packages/contracts/src/enums/index.ts`, `packages/contracts/src/index.ts`, `apps/api/package.json` (`@supabase/auth-js`), `pnpm-lock.yaml`, `tests/api/sign-in.test.ts`, `tests/api/authenticate.test.ts`, `tests/api/support.ts`, `tests/integration/auth-support.ts`, `tests/integration/auth-config.test.ts` (its `OK_STATUS` from `auth-support.ts`), `tests/integration/token.test.ts`
  FR-010, FR-011, FR-012, FR-013, FR-015

- [x] **T004** `logic` The server: settings, CORS, the sign-in hook, `/me`, `main.ts`, and the local settings. Security-sensitive.
  Tests (`tests/api/settings.test.ts`): `SUPABASE_URL` missing or `""` is the fault for a missing setting naming it; not a URL (`"abc"`) is the fault for an invalid one; `WEB_ORIGIN` defaults to `http://localhost:5173`, is taken when set, and `""` or `"abc"` is an invalid setting; no value appears in a fault (the existing secret check extended to both).
  Tests (`tests/api/server.test.ts`, `inject`, a stub `authenticate`; the existing tests stay, their `buildServer` calls gaining only a stub `authenticate` that refuses and the website's origin, or one that accepts in the two that must reach the routing (`GET /unknown` gives 404; another method on `/health` is not 200), plan "The server"): `GET /health` without a header is answered and `authenticate` is not called; `POST`, `PUT` and `DELETE /health` without a header give 401 `{ error: "not-signed-in" }` and call `authenticate`; `GET /me` gives 401 `{ error: "not-signed-in" }`, 403 `{ error: "not-invited" }`, or 200 with exactly the `Me`; `authenticate` gets the header's value, or `undefined` without one; `GET /unknown` without a sign-in gives 401, not 404, and with one gives 404; `POST /me` is never 200; an `authenticate` that throws gives 500 with a body that holds none of the exception's text; a preflight (`OPTIONS /me`, `Origin` the website's, `Access-Control-Request-Headers: authorization`) is answered with `access-control-allow-origin` equal to the website's origin and `authorization` allowed, without calling `authenticate`; the same from another origin carries no `access-control-allow-origin`; `GET /me` with `Origin` the website's carries `access-control-allow-origin` equal to it on the 200, the 401 and the 403, and with another origin carries none.
  Tests (`tests/api/main.test.ts`): no `SUPABASE_URL` next to a valid `DATABASE_URL`: exit 1, stderr names `SUPABASE_URL` and holds no value.
  Tests (`tests/integration/me.test.ts`, the server in-process with the real verifier and store): no header 401; `Bearer garbage` 401; a forged token 401; an expired one 401 (`vi.setSystemTime`); a password token of an invited email 401; a code token of an email not invited 403 and no `users` row; invited: 200 `{ userId, email, role: "creator" }`, and one `users` row after 6 requests (SC-003); removed from the list: 403 on the next request; added again: 200 with the same `userId`, still one row (SC-004).
  Tests (`tests/integration/health.test.ts`, changed only where it spawns `main.ts`, whose environment gains `SUPABASE_URL`, and where it calls `buildServer`, which gains a stub `authenticate` that refuses and an origin).
  Tests (`tests/scripts/local-supabase.test.ts`): `with-local-supabase.ts` gives its command `SUPABASE_URL` and `VITE_SUPABASE_URL` equal to `API_URL` and `VITE_SUPABASE_ANON_KEY` equal to `ANON_KEY`, next to `DATABASE_URL`, and still no other value of the status.
  Files: `apps/api/src/settings.ts`, `apps/api/src/enums/setting-name.ts`, `apps/api/src/server.ts`, `apps/api/src/main.ts`, `apps/api/package.json` (`@fastify/cors`), `pnpm-lock.yaml`, `scripts/with-local-supabase.ts`, `package.json` (script `web:dev`, with `VITE_API_URL=http://127.0.0.1:3001`), `tests/api/settings.test.ts`, `tests/api/server.test.ts`, `tests/api/main.test.ts`, `tests/integration/me.test.ts`, `tests/integration/health.test.ts`, `tests/scripts/local-supabase.test.ts`; helpers moved for reuse: `tests/integration/support.ts` (the creator records of a user, from `tests/integration/creators.test.ts`), `tests/integration/auth-support.ts` (a token with another token's signature, from `tests/integration/token.test.ts`); added after the code: in `tests/integration/me.test.ts`, the real `main.ts` (no header 401, an invited code token 200, the website's origin allowed and another not), started by one helper in `tests/support/processes.ts` that `tests/integration/health.test.ts` uses too
  FR-010, FR-012, FR-014, FR-015, FR-016

- [x] **T005** `logic` The owner's command for the invitation list.
  Tests (`tests/api/invitations-command.test.ts`, unit, the argument handling): `["add", "x@example.com"]`, `["remove", "x@example.com"]`, `["list"]` give their action and email; `[]`, `["add"]`, `["list", "x@example.com"]`, `["delete", "x@example.com"]` give the usage fault; `["add", "not-an-email"]`, `["add", ""]` and `["add", "   "]` give the invalid-email fault; `["add", " X@Example.COM "]` gives add with `x@example.com` (the email as stored).
  Tests (`tests/integration/invitations-command.test.ts`, `runTsx` with the local `DATABASE_URL`; unique emails, removed after): `add` exits 0, says the email was added, and `list` prints it on a line of its own; `add` again in upper case exits 0 and says it was already invited; `remove` exits 0 and says it was removed, then `list` no longer prints it; `remove` again exits 0 and says it was not invited; `add not-an-email` exits 1, says the address is not an email, and the list is unchanged; no arguments exits 1 with the usage; no `DATABASE_URL` exits 1, stderr names it and holds no value; a `DATABASE_URL` with a password on a port nothing listens on exits 1 and stderr does not hold the password; a new address with capitals and spaces around it is listed in lower case without them.
  Files: `apps/api/src/invitations-command.ts`, `apps/api/src/settings.ts` (`readDatabaseUrl`, the same fault rule for `DATABASE_URL` alone), `apps/api/src/enums/invitation-action.ts`, `apps/api/src/enums/invitation-command-fault.ts`, `apps/api/src/enums/index.ts`, `package.json` (scripts `invitations`, `invitations:local`), `tests/api/invitations-command.test.ts`, `tests/integration/invitations-command.test.ts`; `environmentWith` moved from `tests/api/main.test.ts` into `tests/support/processes.ts`, and the tracked unique email of `tests/integration/creators.test.ts` into `tests/integration/auth-support.ts`, for reuse
  FR-017

## US1 and US2 — The website

- [x] **T006** `logic` The sign-in page: email, code, refusal; a creator area that shows the signed-in email; pages loaded only where they are used.
  Tests (`tests/web/page.test.ts`): `pageOf` gives `SignIn` for `/sign-in`, `Studio` for `/studio`, `TimingCheck` for the timing check's path, `Visitor` for `/e/sample-exhibition`, `/` and `/sign-in/x`.
  Tests (`tests/web/api.test.ts`, a stub `fetch`): `fetchMe(apiUrl, token)` sends one `GET` to `apiUrl` + `/me` with `Authorization: Bearer <token>`; 200 with a valid body gives the creator; 200 with a body of the wrong shape, 500, and a rejected `fetch` give unavailable; 401 `not-signed-in` and 403 `not-invited` give their refusal; 403 with another body gives unavailable.
  Tests (`tests/web/auth-settings.test.ts`): `readAuthSettings` gives the three settings when `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_API_URL` are all non-empty, and none when any one of them is missing or empty (FR-021).
  Tests (`tests/e2e/sign-in.spec.ts`, helpers in `tests/e2e/auth-support.ts`):
  - An invited email: the code request carries it, the code step appears, the right code is sent with it, `/me` is called with the token as `Bearer`, and the page lands on `/studio` showing the email (US1 1, FR-001, FR-002).
  - A wrong code: a clear message, the code field again; "Send a new code" makes a second code request; "Use another email" goes back to the email step (US1 4, FR-003).
  - `/me` answers `not-invited`: the refusal message, a sign-out request, no session left in `localStorage`, and no creator area shown (US2 1, FR-004; that `/studio` then goes to `/sign-in` is T007's guard).
  - The send step's answer is the same text whether `fakeApi` would accept the email or not, and an invalid email sends no request (US2 2, FR-001).
  - `/sign-in` while signed in goes to `/studio` (FR-005).
  - A visitor page (`/e/sample-exhibition`) makes no request to `AUTH_ORIGIN` or `API_ORIGIN` and loads no script of the creator pages (FR-009).
  - The email and code fields have labels, the messages are announced (`role="status"` or `role="alert"`), and the buttons can be reached with Tab and show the focus outline (`tabTo`, `expectFocusOutline`).
  Files: `apps/web/package.json` (`@supabase/auth-js`, `@tanstack/react-query`), `pnpm-lock.yaml`, `apps/web/src/main.tsx`, `apps/web/src/page.ts`, `apps/web/src/enums/app-page.ts`, `apps/web/src/enums/sign-in-step.ts`, `apps/web/src/enums/sign-in-message.ts`, `apps/web/src/enums/index.ts`, `apps/web/src/auth/auth-settings.ts`, `apps/web/src/auth/auth-client.ts`, `apps/web/src/auth/session.ts`, `apps/web/src/auth/SignInPage.tsx`, `apps/web/src/auth/useSignIn.ts` (the page's state, handlers and FR-005 redirect, `react.md`), `apps/web/src/creator-studio/api.ts`, `apps/web/src/creator-studio/CreatorPages.tsx`, `apps/web/src/creator-studio/CreatorArea.tsx` (the signed-in email only), `apps/web/src/vite-env.d.ts`, `apps/web/src/locales/en.json`, `playwright.config.ts`, `packages/contracts` (the refusal → status lookup, also used by `apps/api/src/server.ts`), `tests/web/page.test.ts`, `tests/web/api.test.ts`, `tests/web/auth-settings.test.ts`, `tests/e2e/auth-support.ts`, `tests/e2e/sign-in.spec.ts`
  FR-001, FR-002, FR-003, FR-004, FR-005, FR-009, FR-021

- [x] **T007** `logic` The creator area: guard, sign-out, renewal, refusal, server unavailable.
  Tests (`tests/web/creator-step.test.ts`): `creatorStepOf` gives `Show` for a creator, before or after a renewal; `Renew` for `not-signed-in` before a renewal; `SignInAgain` for `not-signed-in` after one and for a failed renewal; `Refused` for `not-invited`, before or after a renewal; `Unavailable` for unavailable, before or after a renewal.
  Tests (`tests/e2e/studio.spec.ts`, `tests/e2e/auth-support.ts`):
  - `/studio` without a sign-in goes to `/sign-in` (FR-005).
  - Signed in: the creator area shows the email; after a reload it still does, without a new code (US1 2, FR-007).
  - Sign-out: a sign-out request, the sign-in page; `/studio` after a reload goes to `/sign-in` (US1 3, FR-006).
  - `/me` answers `not-signed-in` once, the renewal succeeds, then `/me` answers the creator: one renewal request, the creator area shows the email (FR-007).
  - `/me` answers `not-signed-in` again after the renewal, or the renewal fails: no session left, the sign-in page (FR-007).
  - `/me` answers `not-invited` while the creator area is open: the refusal message, no session left (FR-004).
  - `/me` answers 500, or the request fails: "cannot be loaded", the session kept; "Try again" loads the creator once `/me` answers (FR-008).
  - Sign-out and "Try again" can be reached with Tab and show the focus outline.
  - Added after the code: the refusal stays, on `/studio`, with no renewal, after a focus refetch and a reconnect (FR-004).
  Files: `apps/web/src/creator-studio/creator-step.ts`, `apps/web/src/creator-studio/useCreator.ts`, `apps/web/src/creator-studio/CreatorArea.tsx`, `apps/web/src/enums/creator-step.ts`, `apps/web/src/enums/index.ts`, `apps/web/src/auth/session.ts`, `apps/web/src/creator-studio/api.ts` (no refetch on focus or reconnect), `apps/web/src/locales/en.json`, `tests/e2e/auth-support.ts`, `tests/e2e/studio.spec.ts`, `tests/web/creator-step.test.ts`, `tests/web/api.test.ts` (the stub `Session` gains `renew`), `tests/e2e/sign-in.spec.ts` (the page addresses from `auth-support.ts`)
  FR-004, FR-005, FR-006, FR-007, FR-008

## Docs

- [x] **T008** `config/docs` README: signing in locally (`pnpm web:dev`, `pnpm api:dev`, the code in Mailpit at the local mail address), the owner's command (`pnpm invitations:local`, and `pnpm invitations` with the demo's `DATABASE_URL`), the server's settings `SUPABASE_URL` and `WEB_ORIGIN`, and the restart of the local Supabase after a change of `supabase/config.toml`, and that `pnpm web:dev` expects the API at its default address.
  Files: `README.md`
  FR-017, FR-019

## Mapping

| Issue criterion | FR | Tasks |
|---|---|---|
| Invited email signs in and reaches the creator area | FR-001, FR-002, FR-005, FR-019 | T001, T006, T007 |
| Email not on the list is refused with a clear message, no creator feature | FR-004, FR-012 | T004, T006, T007 |
| Sign-out ends the session in this browser | FR-006 | T007 |
| Owner adds or removes an invited email without changing code | FR-017 | T002, T005, T008 |
| Request without a sign-in, or expired or forged, is refused | FR-010, FR-011, FR-015 | T003, T004 |
| Valid sign-in not on the list is refused | FR-012 | T003, T004 |
| First sign-in records the creator; roles in our database | FR-013, FR-014 | T002, T003, T004 |
| Automated tests cover sign-in, refused emails, missing, expired, forged | SC-005 | T001, T003, T004, T006 |
