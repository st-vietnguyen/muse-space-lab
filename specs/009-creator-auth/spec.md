# Spec 009 — `creator-auth`

**Issue:** #22 · **Phase:** D · **Status:** Reviewed (2026-12-14)

## Context

Creators need an account before any of their data is stored (010–016), but the free demo has very little storage, so open sign-up would let a stranger fill it (OQ-21). This feature adds sign-in to the website by a one-time code sent by email, a server that checks who is asking on every creator request, and an invitation list the owner keeps: an email not on it is refused, by the website with a clear message and by the server on every request. The first time an invited creator is recognised, the server records them as a creator in our own database, so other roles can come later. It builds on the website (004) and on the server and database foundation (008); 010 adds the first creator data behind this check.

**Sources:** ROADMAP row 009 (phase D: "Invite-only sign-in, `/me` with the email allowlist, `users` table"); OQ-21 (invite-only, an email allowlist checked by the backend); HLD §4 (the website signs in with Supabase Auth and calls the API with the token), §4.2 (token check and authorisation in the API), §8.1 (`USER`: id = the sign-in service's user id, role), §8.4 (no self-service account deletion), §9.1 (Data API lockdown), §9.3 (authentication), §9.5 (`/me`), §10 (sign-in code in `apps/web/src/auth/`), §11 (Supabase Auth), §12.3 (permission checks on every resource; service role key only on the backend); CLAUDE.md §3 rules 3, 4, 5, 10; vision §2.2 MVP-0 ("invite-only creator sign-in"). No `AC-xx` of the vision names this feature (ROADMAP row 009: "—"); it is the ground of AC-01. The issue's open question (how creators sign in) and three design questions were answered by the owner on 2026-12-14 (Clarifications).

## User scenarios

### US1 — Sign in and out (P1)

An invited creator signs in with a code sent to their email, reaches their creator area, and signs out again.

**Independent test:** with a stand-in for the sign-in service and the server, an invited email goes from the sign-in page to the creator area, which shows the email; sign-out brings the sign-in page back, also after a reload.

**Acceptance scenarios:**

1. **Given** my email is on the invitation list, **When** I enter it on the sign-in page, receive the code by email and enter the code, **Then** I reach my creator area, which shows the email I am signed in with. (Issue: "Given my email is on the invitation list, when I sign in, then I reach my creator area".)
2. **Given** I am signed in, **When** I reload the page or come back later in the same browser before the sign-in expires, **Then** I am still in my creator area without signing in again.
3. **Given** I am signed in, **When** I sign out, **Then** my session ends in this browser: the creator area sends me to the sign-in page, also after a reload. (Issue: "Given I sign out, then my session ends in this browser".)
4. **Given** I enter a wrong or expired code, **Then** I see a clear message and can enter the code again or ask for a new code.

### US2 — Refuse emails not on the list (P1)

Someone whose email is not on the invitation list cannot get into the creator area.

**Independent test:** with stand-ins, an email the server refuses as not invited ends on the sign-in page with the refusal message and no sign-in left in the browser.

**Acceptance scenarios:**

1. **Given** an email that is not on the list, **When** someone signs in with it, **Then** they see a clear message that this email has no invitation, the sign-in in this browser is ended, and no creator feature is reachable. (Issue: "Given an email that is not on the list, when someone signs in, then they are refused with a clear message and cannot use any creator feature".)
2. **Given** the sign-in page, **When** someone asks for a code for any email, **Then** the page answers the same way whether or not the email is invited, so it never tells who is on the list.

### US3 — The server checks every request (P1)

The owner can rely on the server checking who is asking on every creator request.

**Independent test:** on the local Supabase, requests to `/me` with no sign-in, a malformed, forged or expired one, one from another sign-in method, and one from an email not on the list are refused; an invited creator's request is answered and records them once as a creator.

**Acceptance scenarios:**

1. **Given** a request without a sign-in, or with an expired or forged one, **Then** the server refuses it. (Issue: "Given a request without a sign-in, or with an expired or forged one, then the server refuses it".)
2. **Given** a valid sign-in from someone not on the invitation list, **Then** the server refuses it. (Issue: "Given a valid sign-in from someone not on the invitation list, then the server refuses it".)
3. **Given** an invited creator signs in for the first time, **Then** the server records them as a creator in our own database; later requests do not record them again. (Issue: "Given an invited creator signs in for the first time, then the server records them as a creator; roles are kept in our own database, so other roles can be added later".)
4. **Given** a valid sign-in that was not made with an email one-time code (for example a password sign-up with an invited creator's address), **Then** the server refuses it, even though the email is on the list.
5. **Given** an invited creator's email is removed from the list, **When** they send their next request, **Then** the server refuses it; when the email is added again, their requests are answered again.

### US4 — The owner keeps the invitation list (P2)

The owner adds and removes invited emails without changing code.

**Independent test:** on the local Supabase, the owner's command adds an email, lists it, and removes it; the server's answer for that email follows each change.

**Acceptance scenarios:**

1. **Given** the owner runs the command to add an email, **Then** that email can sign in, with no change of code and no restart of the server. (Issue: "The owner can add or remove an invited email without changing code".)
2. **Given** the owner runs the command to remove an email, **Then** that email is refused from its next request on.
3. **Given** the owner runs the command to list the emails, **Then** it prints every invited email, one per line.

## Edge cases

- An email typed with capital letters or spaces around it: the same person as the lower-case address without spaces, for the list and for the check.
- An address that is not an email (no `@`, empty): the owner's command refuses it and changes nothing; the sign-in page asks for a valid email before it sends anything.
- Adding an email that is already on the list: no error, the list is unchanged. Removing one that is not on it: the command says so and changes nothing.
- A sign-in for an email that is not on the list still receives a code (US2 scenario 2); it is refused after the code, by the server.
- The sign-in has expired while the creator area is open: the next answer of the server refuses it, the website tries to renew it once, and if that fails it ends the sign-in and shows the sign-in page.
- The server cannot be reached, or answers with an error other than a refusal: the website says the creator area cannot be loaded and offers to try again; it does not end the sign-in.
- A token from the public (anon) key or the service role key, a token without an email, an anonymous sign-in: refused by the server like a forged one.
- A request with a header that is not of the form `Bearer <token>`: refused like a missing sign-in.
- The removed creator's record stays in our database; it is not deleted (HLD §8.4: deletion is manual, on request).
- The health check stays open without a sign-in (spec 008).
- The website was built without the sign-in service's address or public key, or without the server's address: the sign-in page and the creator area say that sign-in is not available; the visitor pages work as before.
- An invited creator removed from the list while the creator area is open: the next answer of the server refuses them; the creator area ends the sign-in and shows the refusal message.
- A browser page from another origin than the website calls the server: the browser is not allowed to read the answer.
- An answer to a code request or a code check that arrives after the person changed the email or the step changes nothing on the page; a refusal still ends the sign-in (FR-004), and a right code still opens the creator area (FR-005).

## Functional requirements

Website:

- **FR-001** The website MUST have a sign-in page that asks for an email and, on a valid email, asks the sign-in service to send a one-time 6-digit code to it, then asks for that code. It MUST give the same answer whether or not the email is invited.
- **FR-002** When the code is right, the website MUST ask the server who is signed in (`/me`); when the server answers with a creator, it MUST show the creator area with the signed-in email and a sign-out control.
- **FR-003** A wrong or expired code MUST show a clear message; the person MUST be able to enter the code again or ask for a new code.
- **FR-004** When the server refuses the email as not invited, the website MUST show a clear message that this email has no invitation, MUST end the sign-in in this browser, and MUST NOT show the creator area.
- **FR-005** The creator area MUST send a visitor without a sign-in to the sign-in page; the sign-in page MUST send a signed-in creator to the creator area.
- **FR-006** Sign-out MUST end the sign-in in this browser, so that the creator area sends to the sign-in page, also after a reload.
- **FR-007** The sign-in MUST last across reloads in the same browser until sign-out or until it can no longer be renewed. When the server refuses a sign-in as missing, expired or invalid, the website MUST try to renew it once; if that fails, it MUST end the sign-in and show the sign-in page.
- **FR-008** When the server cannot be reached or answers with an error other than a refusal, the website MUST say that the creator area cannot be loaded and offer to try again, and MUST keep the sign-in.
- **FR-009** The visitor pages (`/e/{slug}`) MUST NOT change: no sign-in code, no request to the sign-in service or the server (CLAUDE.md §3 rule 5).

Server:

- **FR-010** Every request to the server except the health check MUST carry a sign-in; the server MUST refuse, with the status for "not signed in" and a code, a request whose sign-in is missing, not of the form `Bearer <token>`, malformed, signed by anyone but our sign-in service, changed after signing, or expired.
- **FR-011** The server MUST also refuse, the same way, a sign-in that was not made with an email one-time code (a password, an anonymous sign-in, any other method), one without an email, and a token that is not a signed-in user's (the public key, the service role key).
- **FR-012** A valid sign-in whose email is not on the invitation list MUST be refused with the status for "not allowed" and the code for "not invited". The list MUST be compared without regard to letter case or surrounding spaces, and read on every request, so a change to it holds from the next request on.
- **FR-013** For a valid sign-in whose email is on the list, the server MUST make sure a record of that person exists in our database, keyed by the sign-in service's user id, with the role creator; it MUST create it on the first request and never a second one.
- **FR-014** `/me` MUST answer, for an invited creator, their user id, their email and their role.
- **FR-015** A refusal MUST hold only its code, never the token, its content or which check failed.
- **FR-016** The server MUST let the website's origin, and no other, read its answers from a browser, with the sign-in header allowed.

Invitation list:

- **FR-017** The owner MUST be able to add, remove and list invited emails with one command, against whichever database its connection setting names, without changing code or restarting the server. The command MUST refuse an address that is not an email, store emails in lower case without surrounding spaces, treat adding an existing email as done, and say so when removing an email that is not on the list.
- **FR-018** The invitation list and the creator records MUST follow the Data API lockdown (spec 008): the public key can neither read nor write them.

Sign-in service (local and CI configuration):

- **FR-019** The email the sign-in service sends MUST hold the 6-digit code and say that it is a sign-in code for MuseSpace, both for an address the service has not seen before and for one it has.
- **FR-020** A sign-up with an email and a password MUST NOT give a sign-in until the email is confirmed.

Website (built without the sign-in settings):

- **FR-021** When the website was built without the sign-in service's address or public key, or without the server's address, the sign-in page and the creator area MUST say that sign-in is not available, and the visitor pages MUST work as before.

## Key entities

- **Creator record (user):** a person the server has recognised; the sign-in service's user id, a role (only "creator" in the MVP), when it was created. One per sign-in service user. Kept when the email is removed from the list.
- **Invitation:** an email the owner has invited, in lower case, and when it was added. At most one per email.

## Success criteria

- **SC-001** An invited email goes from the sign-in page to the creator area with one email and one code; the creator area shows that email.
- **SC-002** Of the requests listed in FR-010 and FR-011, and one from an email not on the list, 0 are answered with creator data; each gets its refusal status and code.
- **SC-003** An invited creator's first request creates exactly 1 creator record; 5 more requests leave it at 1.
- **SC-004** After the owner removes an email, the next request with a sign-in that was valid a moment before is refused; after adding it again, it is answered.
- **SC-005** Automated tests cover sign-in, refused emails, and requests with a missing, expired or forged sign-in, and run in CI (the issue's last criterion).

## Constraints and decisions

- Invite-only sign-up, checked by the server (OQ-21, HLD §9.3). The list is a table in our database, changed by a command (owner, 2026-12-14).
- Sign-in by a one-time 6-digit code by email through Supabase Auth (owner, 2026-12-14; HLD §11 "Auth: Supabase Auth").
- The server accepts only a sign-in made with an email one-time code, and the local configuration asks for email confirmation of a password sign-up (owner, 2026-12-14).
- The server checks each token locally by its signature with the sign-in service's public keys (owner, 2026-12-14). A token stays valid until it expires (at most the sign-in service's token lifetime, 1 hour in `supabase/config.toml`), also after sign-out elsewhere.
- Roles are kept in our database, not in the sign-in service's metadata (HLD §9.3).
- Only `apps/api` and `apps/web/src/auth/` use the Supabase SDK; all creator data goes through the API; the visitor flow never calls the API (CLAUDE.md §3 rules 3–5).
- The service role key never reaches the website (CLAUDE.md §3 rule 10).
- No rate limits beyond the sign-in service's own (HLD §12.3).

## Assumptions

- The creator area in this feature shows the signed-in email and the sign-out control only; 010 adds the dashboard.
- The creator area lives at `/studio`, the sign-in page at `/sign-in`.
- The code is valid for the sign-in service's configured lifetime (`otp_expiry` in `supabase/config.toml`); this feature does not change it.
- An owner who removes an email accepts that a sign-in already in a browser stays there until the server's next refusal makes the website end it.

## Out of scope

- Open sign-up, and invitation emails sent by the system (issue).
- Deleting an account yourself: the owner does it on request (issue; HLD §8.4).
- Other roles (curator, admin) (issue).
- Sending the code from the demo project: a mail service for the cloud sign-in service and its email template there are set up with the public demo (017).
- A browser test against the real local Supabase: the CI job `e2e` would have to start it (control plane; proposed for the retro).

## Clarifications

- 2026-12-14, owner (lead session, answer to the hand-over on issue #22): sign-in by a one-time code or link sent by email; the invitation list is a table in our database, changed with a script.
- 2026-12-14, owner (lead session): a 6-digit code, not a link; the password sign-up hole is closed in the API (only email one-time sign-ins are accepted) and in the configuration (email confirmation on); the API checks tokens locally by signature.
