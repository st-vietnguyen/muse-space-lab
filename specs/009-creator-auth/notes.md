# Notes 009 — `creator-auth`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 9 / 0 / 1 / 3 | None rejected; all 9 should-fix, the 3 nits and the question taken (the question in part: the lead's trial sent four code emails in a row, so `email_sent` does not apply without SMTP and stays; `sign_in_sign_ups` and `token_verifications` raised) | reviewer 111 402 · 6.3 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 2 | None open. Nit taken: plan "Tests" names the CORS checks on the `/me` answers and the three forgeries through Auth. Nit not taken: `@tanstack/react-query` stays 5.108.3, allowed today; a later version at install is the lead's decision, recorded then | reviewer 134 873 (continued) · 0.9 |
| T001 tests | 1 | CHANGES | 0 / 1 / 0 / 0 / 1 | None rejected; both closed in round 2 | implementer 84 255 · 5.2; reviewer 70 814 · 2.9 |
| T001 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open (integration tests, so the reviewer's round). Staged blobs: auth-config.test `ebf23ae`, auth-support `f76178d`, local-supabase.test `f33dffb` | implementer 93 022 (continued) · 1.4; reviewer 77 284 (continued) · 0.3 |
| T001 simplify | – | skipped | – | No source file in scope (`scripts/`, `supabase/` only) | – |
| T001 code | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None open. The lead's run: lint, typecheck, 2551 unit tests with coverage, 31 integration tests (local Supabase restarted on the worktree's config) | implementer 102 335 (continued) · 2.8; reviewer 53 213 · 1.5 |
| T002 tests | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blobs: email.test `392fe34`, creators.test `3926aa6` | implementer 82 077 · 3.6; reviewer 70 814 · 2.3 |
| T002 simplify | – | 1 applied | – | `creators.ts`: `recordCreator` reads first, inserts only when no row (one query per known creator; plan wording updated). Not applied: `count` of the driver instead of `returning` (driver-dependent); `$count` in `isInvited` (cosmetic); the email checked at the entry points with a branded type instead of in the store (the reviewed tests pass raw emails to the store) — but for T003: `authenticate` must refuse, not throw, on a token email that `emailSchema` rejects (`z.email()` refuses some addresses Auth accepts, e.g. a punycode TLD) | 4 agents 114 564 · 0.9 |
| T002 code | 1 | PASS | 0 / 0 / 0 / 0 / 1 | None open. Nit kept in "Outside this feature" (the `Database` type of `tests/integration/support.ts`). The lead's run: lint, typecheck, 2558 unit tests with coverage, 44 integration tests | implementer 100 883 (continued) · 8.5; reviewer 74 935 · 2.2 |
| T003 tests | 1 | CHANGES | 0 / 2 / 0 / 0 / 1 | None rejected; all 3 closed in round 2 | implementer 97 749 · 9.6; reviewer 86 441 · 3.1 |
| T003 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open (security-sensitive, so the reviewer's round). Staged blobs: authenticate.test.ts `bb00d24`, sign-in.test.ts `c421f2f`, support.ts `1701205`, auth-config.test.ts `64c72ec`, auth-support.ts `c0deb01`, token.test.ts `ed87bab` | implementer 111 640 (continued) · 2.7; reviewer 100 355 (continued) · 0.5 |
| T003 simplify | – | 2 applied | – | `sign-in.ts`, `token.ts`: arrow constants like the neighbouring files; `SignedIn = Omit<Me, "role">`. Not applied: `isInvited` doing the `safeParse` and `Promise.all` of the list and the role (both change `creators.ts`, a T002 file, and its interface); one refusal type for `{ refusal }` and `{ error }` (the plan and the reviewed tests); inline literals for the two codes; refusing non-ES256 headers before `getClaims` (a demo project still on an HS256 secret would refuse every token: a design choice, "Known limits") | 4 agents 131 116 · 1.4 |
| T003 code | 1 | CHANGES | 0 / 1 / 0 / 1 / 0 | None rejected. Should-fix: plan "The token check" did not match what was built (exceptions, `is_anonymous`, `amr`); question confirmed: no `apikey` header in the verifier's path through Auth (a check for 017, "Known limits"). Checked by the lead (wording only: plan bullets now say what `token.ts` and `sign-in.ts` do; notes line added); the lead's run as given to the reviewer | reviewer 88 815 · 3.1 |
| T003 tests (after the code) | 3 | PASS | 0 / 0 / 0 / 0 / 1 | The pre-commit gitleaks hook (rule `jwt`) refused two fake JWT literals in `sign-in.test.ts` and `authenticate.test.ts` (line 12). Hook not skipped and its config not touched: both constants became the plain string `a-token-from-the-sign-in-service`, and nothing else changed. Nit not taken: a token without dots no longer catches code that passes only a dotted segment to the verifier; code that refuses dots is caught by `token.test.ts` on a real token. Staged blobs: authenticate.test.ts `791c119`, sign-in.test.ts `5815400`. For T006: build the fake session token at run time, never as an `eyJ…` literal | implementer 132 070 (continued) · 0.6; reviewer 107 558 (continued) · 0.6 |

## Owner's answers

- 2026-12-14, in the lead session, to the hand-over on issue #22 (comment of the same day): (1) creators sign in with a one-time link or code sent by email; (2) the invitation list is a table in our database, changed with a script.
- 2026-12-14, in the lead session, to three questions the lead asked while drafting (sign-in design the HLD does not settle, CLAUDE.md §2.3): (1) the one-time code is a 6-digit code typed on the sign-in page, not a link; (2) the hole the lead found (anyone can sign up to Supabase Auth with an invited creator's email and a password, and gets a token at once, because the local Auth does not ask for email confirmation) is closed both in the API (only a sign-in by an email one-time code is accepted) and in `supabase/config.toml` (email confirmation on); (3) the API checks each token locally by its signature with Supabase Auth's public keys, not by asking Auth on every request.

## Decisions taken while drafting

- Lead's trial on 2026-12-14 against the local Supabase (Supabase CLI 3.2.0), with `@supabase/auth-js` 2.119.2 in the scratchpad: user tokens are signed with ES256 and the public keys are at `/auth/v1/.well-known/jwks.json` (no key needed to read them); `getClaims(token)` checks the signature and `exp` locally, refuses a changed payload (`AuthInvalidJwtError`), and for an `HS*` or missing `alg` asks Auth (`getUser`); a token from an email one-time sign-in has `amr: [{ method: "otp" }]`, kept after a refresh; a password sign-up of any address gets a session at once with `amr: [{ method: "password" }]`; the default sign-in email holds only a link, no code.
- Packages the lead decides alone (CLAUDE.md §2 Plan): `@supabase/auth-js` 2.119.2 (Supabase Auth, HLD §11; Supabase's repository `supabase/supabase-js` holds `packages/core/auth-js/package.json` named `@supabase/auth-js`) and `@fastify/cors` 11.4.3 (Fastify, HLD §11; the Fastify project's repository `fastify/fastify-cors` holds a `package.json` named `@fastify/cors`). `@tanstack/react-query` 5.108.3 (TanStack Query, HLD §11; the project's repository `TanStack/query` holds `packages/react-query/package.json` named `@tanstack/react-query`), added after the spec review: `.claude/rules/react.md` puts server data through TanStack Query. Details in `plan.md` "Dependencies".
- The browser tests stand in for Supabase Auth and the API with `page.route`: the CI job `e2e` starts no local Supabase, and `.github/` is control plane. The real chain (code by email, token, API, database) is covered by the integration tests, which CI runs on the local Supabase. A browser test against the real local Supabase needs the CI job to start it: a process change, proposed for the retro.

## Deviations

- T003: `createTokenVerifier` turns an `AuthError` result into `null` but has no catch of its own; an exception goes up to `checkSignIn`, which refuses on it (the plan put both in the verifier; the request gets the same refusal, and no untested catch is left). The claims schema is stricter than the plan in two places: `is_anonymous` must be `false` or missing (a non-boolean is refused), and an `amr` array holding an entry that is not an object is refused as a whole.

- T002: `apps/api/src/database/database.ts` joined the task's files, to export the `Database` type that `creators.ts` uses (an implementation detail).

## Known limits

- A token whose header says `HS*`, has no `alg`, or names a `kid` the cached key set lacks makes `getClaims` call the sign-in service (`getUser`, or a fetch of the key set) on that request, so anyone can make the server call Auth once per request (no rate limits in the MVP, HLD §12.3). Refusing every header but `ES256` with a known `kid` first would stop it, but a project still signing with an HS256 secret would then refuse every token; decided when the demo project is set up (017). In that path the client sends no `apikey` header: the local Auth answers `/auth/v1/user` without one (it refuses a bad token itself, 403 `bad_jwt`); at 017, call the demo project's `/auth/v1/user` without `apikey`, and if it is refused, pass the public key as `apikey` or refuse `HS*` headers on purpose.
- When the sign-in service cannot be reached and a token needs it, the server refuses the token as not signed in (401), not as unavailable; the website then tries to renew, which fails too, and signs the creator out (FR-007), where FR-008 would say "cannot be loaded". ES256 tokens are checked with the cached keys and are not affected while the cache holds.

- `apps/api/src/creators/creators.ts`: the throw when no `users` row is found right after `recordCreator`'s insert cannot be reached by a test (the row would have to vanish between the insert and the select). It stays so a lost row is an error, not a made-up role; `noUncheckedIndexedAccess` needs a branch there.

- FR-021: the "sign-in is not available" text is not checked in a browser. Every browser test run builds the website with the sign-in settings (`playwright.config.ts`), and a second build only for this would add a build to every run; `readAuthSettings`, which decides it, is unit-tested.

## Outside this feature

- `tests/integration/support.ts` declares its own private `type Database`; `apps/api/src/database/database.ts` exports one since T002, which the helper could import.
