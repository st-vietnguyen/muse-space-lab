# Tasks 010 — `exhibitions-crud`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

The first commit on branch `010-exhibitions-crud` holds `spec.md`, `plan.md`, this file and `notes.md`.

AC: AC-01 (part), AC-13 (`domain` tests), AC-14 (HLD §13.3 workflow 1). Each task lists its FRs; the table at the end maps the issue's criteria.

Existing test helpers, looked for in `tests/` (`grep` of the support files and of the helpers inside test files):

- Unit, `apps/api`: `SIGNED_IN_USER_ID`, `acceptedClaims`, `verifierGiving` in `tests/api/support.ts`; `server.inject` as `tests/api/server.test.ts` uses it.
- Integration: `useLocalDatabase`, `usersWithId`, `removeUser`, `listApplicationTables` in `tests/integration/support.ts`; `uniqueEmail`, `trackedEmails`, `trackedUserIds`, `codeToken`, `passwordToken`, `claimsOf`, `OK_STATUS` in `tests/integration/auth-support.ts`; the server in-process with the real verifier and store as `tests/integration/me.test.ts` builds it; `inject("localSupabase")`.
- Website, unit: `jsonAnswer`, `stubFetch` in `tests/web/support.ts`; `deepFreeze` in `tests/deep-freeze.ts`.
- Browser: `fakeAuth`, `fakeApi`, `failMe`, `sessionOf`, `callsTo`, `signInThroughPage`, `API_ORIGIN`, `INVITED_EMAIL`, `NOT_INVITED_EMAIL`, `STUDIO_URL` in `tests/e2e/auth-support.ts`; `collectRequests`, `holdBack` (holds a request's answer back), `dialogOf`, `tabTo`, `expectFocusOutline`, `MARKUP`, `expectNoScriptRan` in `tests/e2e/support.ts`.

Nothing yet serves exhibitions. A helper this feature writes for more than one test file goes into `tests/api/support.ts` (a stub exhibition store), `tests/integration/exhibition-support.ts` (new: creators with exhibitions, a status set by SQL, removal after a test), `tests/e2e/exhibition-support.ts` (new: the exhibition stand-in, page helpers), or an existing support file above, never into a second file. `tests/integration/support.ts` is not changed: it differs from `.claude/rules/` (its private `Database` type, 009 "Outside this feature"). `tests/` may not import `postgres` or `drizzle-orm` (rule `db-only-api`): SQL goes through the server's database module.

## Older code brought in line

- [x] **T001** `logic` One formatter for the refused-setting line. No behaviour changes.
  `settingFaultLine({ setting, fault })` in `apps/api/src/settings.ts`, next to `faultOf`, gives `Setting <name>: <code>\n`; `main.ts` and `invitations-command.ts` write it instead of their own template literals (009 "Outside this feature"; `.claude/rules/code-conventions.md`, one helper per behaviour).
  Tests (`tests/api/settings.test.ts`, unit): `settingFaultLine` gives exactly `Setting DATABASE_URL: missing\n` for a missing and `Setting PORT: invalid\n` for an invalid setting (values from the enums); it fails now because the export does not exist. The line as the processes write it stays pinned by `tests/api/main.test.ts` (lines 37, 55, 73) and `tests/integration/invitations-command.test.ts` (line 157), which pass before and after (both run a child process, which the coverage report does not measure).
  Files: `apps/api/src/settings.ts`, `apps/api/src/main.ts`, `apps/api/src/invitations-command.ts`, `tests/api/settings.test.ts`
  FR: none (conformance)

## US3 — The rules and the server

- [x] **T002** `logic` The exhibition contracts and the domain rules. Security-sensitive (permissions).
  Tests (`tests/domain/exhibitions.test.ts`, unit, written first; `deepFreeze` on the inputs):
  - `decideRead`: allowed for the owner's row not deleted, in each status; `NotFound` for no row, another owner's row (also an id that differs only in letter case, and an empty creator id), and the owner's deleted row.
  - `decideChange`: allowed with the stored revision; `RevisionChanged` with a lower, a higher, 0 and a negative revision; `NotFound` (never `RevisionChanged`) for another owner's row with the right revision and for a deleted row; a published row with the right revision allowed.
  - `decideDeletion`: allowed for the owner's draft and unpublished rows; `Published` for the owner's published row; `NotFound` (never `Published`) for another owner's published row and for any deleted row.
  - Each result is exactly `{ isAllowed: true }` or `{ fault }`, nothing more.
  Files: `packages/domain/package.json`, `packages/domain/src/index.ts`, `packages/domain/src/exhibitions.ts`, `packages/contracts/src/exhibitions.ts`, `packages/contracts/src/index.ts`, `packages/contracts/src/enums/exhibition-status.ts`, `content-language.ts`, `room-template.ts`, `exhibition-fault.ts`, `packages/contracts/src/enums/index.ts`, `pnpm-lock.yaml`, `tests/domain/exhibitions.test.ts`
  FR-004 (the revision rule), FR-006, FR-007, FR-008, FR-010 · AC-13

- [x] **T003** `logic` The exhibitions table and the exhibition store. Security-sensitive (permissions, a migration).
  Tests (`tests/integration/exhibition-store.test.ts`, `useLocalDatabase`; helpers in `tests/integration/exhibition-support.ts`: a creator record for a new user id, exhibitions made through the store, a status or `deleted_at` set by SQL, the removal of a test's exhibitions and creator records after it):
  - `create` stores a draft of revision 1 owned by the creator, with the title, description, `lang` and template given, and answers every field.
  - `list` holds the creator's exhibitions only, not deleted, most recently changed first (a change moves one to the top), as `{ id, title, status, updatedAt }`.
  - `read` answers the owner's exhibition; `NotFound` for another creator's, a deleted one, an unknown id.
  - `change` with the stored revision stores the three fields, revision + 1, a later `updated_at`; with a stale revision changes nothing (row compared before and after) and answers `RevisionChanged`; for another creator's or a deleted row answers `NotFound` and changes nothing; two changes at once with the same revision (`Promise.all`): exactly one succeeds, the other is `RevisionChanged`, and the revision is + 1 once.
  - `remove` of a draft and of an unpublished row sets `deleted_at` and keeps the row (read by SQL); a second `remove` is `NotFound`; a published row is `Published` and unchanged; another creator's row is `NotFound` and unchanged.
  - The database refuses a row with `lang` `fr`, template `dark@1`, status `archived` or revision 0, written by SQL, and a row whose `owner_id` has no creator record.
  - The lockdown tests (`tests/integration/lockdown.test.ts`, unchanged) pass with `exhibitions` in their list; the migration test (`tests/integration/migrations.test.ts`, unchanged) passes with the new journal entry.
  Files: `apps/api/src/database/schema.ts`, `apps/api/drizzle/0002_<name>.sql`, `apps/api/drizzle/meta/`, `apps/api/src/exhibitions/exhibitions.ts`, `apps/api/package.json` (`@musespace/domain`), `pnpm-lock.yaml`, `tests/integration/exhibition-support.ts`, `tests/integration/exhibition-store.test.ts`, `tests/integration/creators.test.ts` (imports `CHECK_VIOLATION_CODE` from `exhibition-support.ts`; nothing else changes)
  `users_role_check` uses the new `sqlValuesOf` helper of `schema.ts` (plan, "The table"); the generated migration holds no change to `users`.
  FR-001 to FR-008 (the stored side), FR-012 · AC-01 (part)

- [x] **T004** `logic` The exhibition routes, their schemas, CORS, the error handler, `main.ts`. Security-sensitive.
  Tests (`tests/api/exhibition-schemas.test.ts`, unit): a new exhibition and a change are accepted at the limits (title of 1 and 120 characters, description of 0 and 2000) and refused one past them; a title of spaces refused, `"  A  "` stored as `"A"`; `lang` `en` and `vi` accepted, `fr`, `EN`, `""` refused; template `minimal@1` accepted, `minimal`, `dark@1` refused; a missing field, an unknown field, a revision of 0, 1.5, `"1"` refused; the fields a creator must not set refused, each alone: on creation `status: "published"`, `revision: 5`, `ownerId` (another creator's id), `id`; on a change `status: "draft"`, `template: "minimal@1"`, `ownerId`; `exhibitionIdSchema` accepts a UUID and refuses `"1"`, `""`, a UUID with a character more.
  Tests (`tests/api/exhibition-routes.test.ts`, unit, `buildServer` with a stub `authenticate` and a recording stub store from `tests/api/support.ts`): each route's status and body for the store's results (200, 201, 204; each fault with its status and `{ error }` only); the store is called with the signed-in creator's id; an `:id` that is not a UUID answers 404 `not-found` without calling the store; an invalid body answers 400 `invalid` without calling the store, also a body that is not JSON, an empty body with a JSON content type, a body over the size limit, and each of the fields a creator must not set (above); a refused sign-in (401, 403) never calls the store; a store that throws answers 500 with no body detail.
  Tests (`tests/api/server.test.ts`, existing file): the preflight for `PUT` and `DELETE` with `content-type` is allowed for the website's origin only; the existing tests get the stub store and nothing else changes.
  Tests (`tests/integration/exhibitions.test.ts`, the server in-process with the real token check and stores, two invited creators by `codeToken`): every route answers as above for the owner; for the second creator, `GET`, `PUT` (with the right revision) and `DELETE` on the first's exhibition answer exactly what an unknown id answers (status and body), and the row is unchanged (SC-003); the second's list holds none of the first's; no sign-in, a password sign-in and an uninvited email are refused (401, 401, 403) and read no exhibition. `tests/integration/me.test.ts` and `tests/integration/health.test.ts` get the stub store and nothing else changes.
  Files: `apps/api/src/exhibitions/exhibition-schemas.ts`, `apps/api/src/exhibitions/routes.ts`, `apps/api/src/refusal.ts`, `apps/api/src/server.ts`, `apps/api/src/main.ts`, `tests/api/support.ts`, `tests/api/exhibition-schemas.test.ts`, `tests/api/exhibition-routes.test.ts`, `tests/api/server.test.ts`, `tests/integration/exhibitions.test.ts`, `tests/integration/me.test.ts`, `tests/integration/health.test.ts`, `tests/integration/exhibition-support.ts`
  FR-001 to FR-009, FR-011 · US3 1–3 · AC-01 (part)

## US1 — Manage my exhibitions

- [x] **T005** `logic` The dashboard and the creation form.
  `exhibitions-api.ts` shares with `api.ts` the token lookup, `UNAVAILABLE`, `NOT_SIGNED_IN` and the reading of a refusal (plan, "The website"); `fetchMe`'s results and `tests/web/api.test.ts` do not change, and pass.
  Tests (`tests/web/page.test.ts`, `tests/web/studio-view.test.ts`, unit): `/studio`, `/studio/new`, `/studio/exhibitions/<uuid>` are the creator pages with their views and id; `/studio/exhibitions/1`, `/studio/other`, `/studio/exhibitions/<uuid>/x` stay visitor addresses; `exhibitionPathOf(id)` gives the editor's address.
  Tests (`tests/web/exhibitions-api.test.ts`, unit, `stubFetch`): `listExhibitions` and `createExhibition` send the token and the body, and give the data; a fault only with its own status; a refusal as `fetchMe` reads one; a wrong shape, another status, or no answer is unavailable. `readExhibition`, `saveExhibition`, `deleteExhibition` the same way (used by T006, T007).
  Tests (`tests/e2e/dashboard.spec.ts`; the stand-in `fakeExhibitions` in `tests/e2e/exhibition-support.ts`, with `fakeApi`'s token lookup moved into a helper of `tests/e2e/auth-support.ts` that both use):
  - A signed-in creator with two exhibitions (draft, published) and another creator's in the stand-in: the dashboard lists the two with their titles and the words "Draft", "Published", and not the other's (US1 1).
  - With none: the empty text and "New exhibition" (US1 2).
  - The browser test that creates an exhibition: "New exhibition", title, description, "Vietnamese", the room "Minimal" already chosen, "Create": the stand-in got one `POST` with exactly those fields and `minimal@1`; the editor's address opens; back on the dashboard the exhibition is listed as "Draft" (US1 3, US3 4, SC-001).
  - Create without a title, with a title of spaces, or without a language: the form names what is missing and the stand-in got no `POST`.
  - A title with `MARKUP` is shown as text and no script runs (FR-023).
  - The list unavailable: "cannot be loaded" and "Try again", which loads it; a list refused as not signed in leads to the renewal of 009 (the stand-in's `/me` is asked again); a list refused as not invited shows the refusal of 009 (FR-020).
  - A creation the stand-in answers unavailable, or `invalid`: a message, the form keeps what was typed, no editor opens (FR-020).
  - The title field takes at most 120 characters and the description 2000: typing more leaves the field at the limit (FR-005).
  - The dashboard's link of an exhibition opens its editor's address (FR-013).
  - The existing `studio.spec.ts` and `sign-in.spec.ts` pass with the dashboard in the creator area (they get the exhibition stand-in where they reach `/studio`).
  Files: `apps/web/src/page.ts`, `apps/web/src/enums/studio-view.ts`, `apps/web/src/enums/creation-failure.ts`, `apps/web/src/enums/index.ts`, `apps/web/src/creator-studio/studio-view.ts`, `exhibitions-api.ts`, `CreatorArea.tsx`, `Dashboard.tsx`, `NewExhibitionPage.tsx`, `new-exhibition.ts`, `useNewExhibition.ts`, `ExhibitionFields.tsx`, `apps/web/src/locales/en.json`, `tests/web/page.test.ts`, `tests/web/studio-view.test.ts`, `tests/web/exhibitions-api.test.ts`, `tests/web/new-exhibition.test.ts` (written after the code, T005 code review), `apps/web/src/creator-studio/api.ts`, `tests/web/api.test.ts` (unchanged; pins `fetchMe`), `tests/e2e/exhibition-support.ts`, `tests/e2e/auth-support.ts`, `tests/e2e/dashboard.spec.ts`, `tests/e2e/studio.spec.ts`, `tests/e2e/sign-in.spec.ts`
  FR-013, FR-014, FR-020, FR-023, FR-024 · US1 1–3, US3 4 · AC-01 (part), AC-14

- [x] **T006** `logic` The editor: autosave, save state, conflict.
  Tests (`tests/web/autosave.test.ts`, unit): `autosaveStepOf` for every state and event: a change starts `Waiting`; the timer's end starts `Saving` with the fields and revision; a change during `Saving` keeps the new fields and, after the answer, is `Waiting` with the answer's revision; an answer never replaces the fields; `RevisionChanged` gives `Conflict`, in which neither a change's timer nor "try again" starts a save; "load latest" gives the latest fields and revision, `Saved`; "overwrite" saves the page's fields with the latest revision; unavailable gives `Failed`, "try again" `Saving`; an empty or spaces-only title gives `Invalid` and no save; `NotFound` gives `Gone`, in which no event starts a save.
  Tests (`tests/e2e/exhibition-editor.spec.ts`, `page.clock`): the editor shows the fields, the room (not changeable) and the status; typing in the title, nothing is sent before 2 s after the last key, one `PUT` then with all fields and the revision, and the page says "Not saved yet", then "Saving…", then "All changes saved" (US1 4, SC-002); three changes 1 s apart give one `PUT`; a change typed while the stand-in holds the save back is kept and saved after it with the new revision; the stand-in's exhibition changed behind the page: the conflict notice with its two choices, the fields disabled, no second `PUT` until a choice; "Load the latest version" shows the stand-in's fields, saved; "Overwrite with my changes" sends one `PUT` with the latest revision and the page's fields; a second change behind the page during the overwrite shows the notice again (US1 5, SC-004); after Escape pressed three times the two choices are still on the page; a failed save says not saved, keeps the fields, and "Try again" saves; a title emptied says the title is required and sends nothing; a save answered `not-found` says the exhibition no longer exists with a link to the dashboard; an editor address of an unknown id says the same; the editor's load answered unavailable says it cannot be loaded, and "Try again" loads it; a save refused as not signed in or not invited says the changes are not saved and the creator area renews or shows the refusal as in 009 (FR-020); the editor's title and description fields take at most 120 and 2000 characters; leaving with changes not saved asks the browser's confirmation (`beforeunload`), and with all saved does not. Added after the code (T006 code review round 1): a choice whose read is answered not found says the exhibition no longer exists; one answered unavailable says the latest version cannot be loaded and keeps both choices, and choosing again loads it; a first `/me` refused at the editor's address sends no exhibition request with the first sign-in; a renewal whose `/me` is unavailable keeps the editor and the typed title, saved with the renewed sign-in after the creator area's "Try again"; a save refused as not signed in while the renewal's `/me` is on its way sends no second `/me`, ends no sign-in, and the change is saved with the renewed sign-in; after the code (the owner's answer to the hand-over on #23): a first `/me` answered unavailable at the editor's address shows no editor and sends no exhibition request until the creator area's "Try again", which loads the editor with one `GET`.
  Files: `apps/web/src/enums/save-state.ts`, `autosave-event-kind.ts` (the kinds of the autosave events, which the unit tests name), `apps/web/src/enums/index.ts`, `apps/web/src/creator-studio/autosave.ts`, `useAutosave.ts`, `ExhibitionEditor.tsx`, `SaveStatus.tsx`, `ConflictNotice.tsx`, `UnavailableNotice.tsx`, `ExhibitionFields.tsx`, `CreatorArea.tsx`, `useCreator.ts` (a renewal keeps the page shown once the creator has been, and asks again the queries the old sign-in was refused), `exhibitions-api.ts` (one exhibition's query, the save's mutation, `latestExhibitionOf`), `Dashboard.tsx` (exports its status words, `EXHIBITION_STATUS_KEYS`, which the editor shows too; its list unavailable is `UnavailableNotice`), `apps/web/src/locales/en.json`, `tests/web/autosave.test.ts`, `tests/e2e/exhibition-support.ts`, `tests/e2e/exhibition-editor.spec.ts`
  FR-015 to FR-021, FR-023 · US1 4–5 · AC-01 (part)

## US2 — Delete an exhibition

- [ ] **T007** `logic` Deleting from the editor.
  Tests (`tests/e2e/exhibition-delete.spec.ts`): a draft and an unpublished exhibition: "Delete exhibition", the dialog names its title; "Cancel" and Escape send nothing and keep it; "Delete" sends one `DELETE`, opens the dashboard, which no longer lists it (US2 1–2); a published exhibition: no delete control, the text "Unpublish this exhibition before deleting it." (US2 3); a delete answered `published` (published behind the page) shows that text and keeps the editor; a delete answered `not-found` says the exhibition no longer exists.
  Files: `apps/web/src/creator-studio/DeleteDialog.tsx`, `ExhibitionEditor.tsx`, `apps/web/src/locales/en.json`, `tests/e2e/exhibition-support.ts`, `tests/e2e/exhibition-delete.spec.ts`
  FR-019, FR-022 · US2 1–3 · no AC-xx (OQ-17)

## Docs

- [ ] **T008** `config/docs` README: the creator area is the dashboard of one's exhibitions; `pnpm db:migrate` before `pnpm api:dev` after pulling a new migration.
  Files: `README.md`

## Mapping

| Issue criterion | FR | Tasks |
|---|---|---|
| Dashboard lists my exhibitions only, with title and status | FR-001, FR-013 | T003, T004, T005 |
| Create with title, description, content language, "minimal" room | FR-002, FR-005, FR-014 | T002, T003, T004, T005 |
| Saves automatically 2 seconds after the last change; shows whether saved | FR-004, FR-016, FR-017 | T003, T004, T006 |
| Changed in another tab: nothing overwritten; load the latest or overwrite after confirming | FR-004, FR-018 | T002, T003, T004, T006 |
| Draft or unpublished deleted after confirming | FR-006, FR-022 | T002, T003, T004, T007 |
| Published must be unpublished before deleting | FR-007, FR-022 | T002, T003, T004, T007 |
| Another creator's exhibition refused, also by hand-made requests | FR-008, FR-009, FR-010 | T002, T003, T004 |
| An automated browser test creates an exhibition | SC-006 | T005 |
