# Plan 010 — `exhibitions-crud`

Spec: [spec.md](./spec.md). Technologies from HLD §11 only: React, TypeScript, Vite, i18next, TanStack Query, Node.js, Fastify (ESM), Zod, PostgreSQL with Drizzle ORM and Drizzle Kit, Vitest, Playwright. No new external package; one new workspace package, `@musespace/domain` (HLD §10).

## Approach

### Layout

```text
packages/contracts/src/
├── index.ts                       # + export * from exhibitions
├── exhibitions.ts                 # the exhibition types of the API, the limits, EXHIBITION_FAULT_STATUS_CODES
└── enums/                         # + ExhibitionStatus, ContentLanguage, RoomTemplate, ExhibitionFault
packages/domain/                   # new: pure rules (CLAUDE.md §3 rule 6); boundary rules exist since 001
├── package.json                   # @musespace/domain; dependencies: @musespace/contracts (workspace)
└── src/
    ├── index.ts
    └── exhibitions.ts             # decideRead, decideChange, decideDeletion (FR-004, FR-006 to FR-008, FR-010)
apps/api/
├── package.json                   # + @musespace/domain (workspace)
├── drizzle/0002_<name>.sql        # the exhibitions table, made by `pnpm db:generate` (Drizzle Kit)
└── src/
    ├── settings.ts                # + settingFaultLine(fault) (T001)
    ├── main.ts                    # settingFaultLine (T001); + exhibitionStore wired into buildServer (T004)
    ├── invitations-command.ts     # settingFaultLine (T001)
    ├── server.ts                  # + exhibitions option, the exhibition routes, CORS methods and headers, error handler
    ├── refusal.ts                 # sendRefusal(reply, statusCodes, { error }): the one refusal reply, sign-in and exhibitions (T004)
    ├── database/schema.ts         # + exhibitions
    └── exhibitions/
        ├── exhibition-schemas.ts  # newExhibitionSchema, exhibitionChangeSchema, exhibitionIdSchema (FR-005, FR-008)
        ├── exhibitions.ts         # exhibitionStore(database): list, create, read, change, remove
        └── routes.ts              # exhibitionRoutes(store): the five routes as a Fastify plugin
apps/web/src/
├── page.ts                        # pageOf: /studio, /studio/new, /studio/exhibitions/<uuid> → AppPage.Studio
├── enums/                         # + StudioView, CreationFailure, SaveState, AutosaveEventKind
├── creator-studio/
│   ├── studio-view.ts             # STUDIO_PATH, NEW_EXHIBITION_PATH, studioViewOf(pathname), exhibitionPathOf(id)
│   ├── api.ts                     # + what /me and the exhibition requests share (askServer, codeOf, refusalOf, …)
│   ├── exhibitions-api.ts         # the five requests with Zod checks; the queries (list, one exhibition) and the mutations
│   ├── autosave.ts                # autosaveStepOf(state, event): the editor's save state, pure (FR-016 to FR-018)
│   ├── useAutosave.ts             # the 2-second timer, the save, the conflict, beforeunload (FR-016 to FR-021)
│   ├── CreatorArea.tsx            # the signed-in header, then the view; a renewal or an unreachable server keeps it
│   ├── Dashboard.tsx              # FR-013
│   ├── NewExhibitionPage.tsx      # FR-014
│   ├── new-exhibition.ts          # newExhibitionOf(fields), failureOf(result): the form's pure rules
│   ├── useNewExhibition.ts        # the form's fields, its submit and the creation
│   ├── ExhibitionFields.tsx       # the title, description, language and room fields, shared by both forms
│   ├── ExhibitionEditor.tsx       # FR-015, FR-019, FR-022
│   ├── SaveStatus.tsx             # FR-017
│   ├── ConflictNotice.tsx         # FR-018
│   ├── UnavailableNotice.tsx      # "cannot be loaded" with "Try again": the dashboard's and the editor's (FR-020)
│   ├── useDeletion.ts             # the delete from the editor: the dialog, the request on its way, its outcome (FR-019 to FR-022)
│   └── DeleteDialog.tsx           # FR-022
└── locales/en.json                # + studio.dashboard.*, studio.newExhibition.*, studio.editor.*, studio.save.*,
                                   #   studio.conflict.*, studio.delete.*, exhibitionStatus.*, contentLanguage.*
tests/
├── domain/exhibitions.test.ts     # unit: the three rules
├── api/                           # unit: exhibition-schemas, routes (server.inject with a stub store), server
├── integration/
│   ├── exhibition-support.ts      # creators with exhibitions, removal after a test, a status set by SQL
│   ├── exhibition-store.test.ts   # the store on the local database
│   └── exhibitions.test.ts        # the routes in-process with the real token check (US3)
├── web/                           # unit: studio-view, exhibitions-api (stub fetch), new-exhibition, autosave, page
└── e2e/
    ├── exhibition-support.ts      # fakeExhibitions(page, …): the exhibition routes of the server stand-in
    ├── dashboard.spec.ts          # US1 1–3, FR-013, FR-014, FR-023; the browser test that creates an exhibition
    ├── exhibition-editor.spec.ts  # US1 4–5, FR-015 to FR-021
    └── exhibition-delete.spec.ts  # US2
```

### Contracts

- Enums (one per file, `.claude/rules/code-conventions.md`): `ExhibitionStatus` (`draft`, `published`, `unpublished`), `ContentLanguage` (`English = "en"`, `Vietnamese = "vi"`), `RoomTemplate` (`Minimal = "minimal@1"`), `ExhibitionFault` (`not-found`, `revision-changed`, `published`, `invalid`).
- `exhibitions.ts`: `TITLE_MAX_LENGTH = 120`, `DESCRIPTION_MAX_LENGTH = 2000`; `ExhibitionFields = { title; description; lang: ContentLanguage }`; `NewExhibition = ExhibitionFields & { template: RoomTemplate }`; `ExhibitionChange = ExhibitionFields & { revision: number }`; `Exhibition = NewExhibition & { id; status: ExhibitionStatus; revision: number }`; `ExhibitionSummary = { id; title; status; updatedAt: string }` (ISO time); `ExhibitionRefused = { error: ExhibitionFault }`; `EXHIBITION_FAULT_STATUS_CODES` (`not-found` 404, `revision-changed` 409, `published` 409, `invalid` 400) `satisfies Record<ExhibitionFault, number>`. A separate enum from `ApiRefusal`, so the creator area's `Record<ApiRefusal, …>` lookups stay about the sign-in.

### Domain (FR-010)

- Input: `StoredExhibition = { ownerId: string; status: ExhibitionStatus; revision: number; isDeleted: boolean }`, or `undefined` for no row. Output: `{ isAllowed: true } | { fault: ExhibitionFault }`.
- `decideRead({ stored, creatorId })`: no row, another owner or deleted → `NotFound`; else allowed.
- `decideChange({ stored, creatorId, revision })`: the read rule first; then a revision other than the stored one → `RevisionChanged`; else allowed.
- `decideDeletion({ stored, creatorId })`: the read rule first; then `published` → `Published`; else allowed.
- Pure, no I/O, imports only `@musespace/contracts` (rule 6). Unit tests first (CLAUDE.md §4), covering every way around the rules: the owner's id differing by case or empty, a deleted row of the same owner, revision 0, a negative or a later revision, each status.

### The table (FR-002, FR-006, FR-012)

- `exhibitions`: `id uuid primary key default gen_random_uuid()`, `owner_id uuid not null references users(id)` (no cascade: users are never deleted by the app, HLD §8.4), `title text not null`, `description text not null`, `lang text not null`, `template text not null`, `status text not null default 'draft'`, `revision integer not null default 1`, `created_at`, `updated_at timestamptz not null default now()`, `deleted_at timestamptz` (null until deleted). Checks built from the enums' values (`lang`, `template`, `status`), and `revision >= 1`; the list of an enum's values in SQL is one helper in `schema.ts` (`sqlValuesOf(enum)`), used by `users_role_check` too in place of its inline `ROLE_VALUES` (the generated migration must hold no change to `users`); an index on `owner_id`. `.enableRLS()` with no policy (spec 008); text with checks, not Postgres enum types (plan 009: a new type carries PUBLIC's `USAGE`). The lockdown tests cover the table already: they list every application table.
- The slug and `current_version_id` are 016's (its own migration).
- The migration is made by `pnpm db:generate`; the local database gets it from `pnpm test:integration` (`db:migrate`).

### The store (FR-001 to FR-008)

- `exhibitionStore(database)`, every function given the creator's id first:
  - `list(creatorId)`: the rows of `owner_id = creatorId and deleted_at is null`, `order by updated_at desc, id`, as `ExhibitionSummary[]`.
  - `create(creatorId, newExhibition)`: one insert, `returning`; answers the `Exhibition`.
  - `read(creatorId, id)`: reads the row by id (no lock) and answers it only when `decideRead` allows.
  - `change(creatorId, id, change)`, `remove(creatorId, id)`: one transaction each that reads the row `for update` (by id only), asks the domain rule, and only when it allows, writes: `change` sets the three fields, `revision = revision + 1`, `updated_at = now()`; `remove` sets `deleted_at = now()`. The lock makes two saves with the same revision at once give one success and one `RevisionChanged`. Each returns the `Exhibition` (`remove`: nothing) or `{ fault }`.
- The store takes only values the route schemas have checked; the ids are checked as UUIDs before the store is called, so the database never sees a malformed one.

### The routes (FR-001 to FR-009, FR-011)

- `exhibitionRoutes(store)`, a Fastify plugin registered in `buildServer` behind the sign-in hook of 009 (every route but `/health` needs a creator, so `request.creator` is set):
  - `GET /exhibitions` → 200 `ExhibitionSummary[]`.
  - `POST /exhibitions` → 201 `Exhibition`; the body through `newExhibitionSchema`.
  - `GET /exhibitions/:id` → 200 `Exhibition`.
  - `PUT /exhibitions/:id` → 200 `Exhibition`; the body through `exhibitionChangeSchema`.
  - `DELETE /exhibitions/:id` → 204.
  - A fault answers `EXHIBITION_FAULT_STATUS_CODES[fault]` with `{ error: fault }` (`satisfies ExhibitionRefused`). An `:id` that is not a UUID → `NotFound` without asking the store (FR-008).
- `exhibition-schemas.ts`: strict Zod objects built from the contracts' enums and limits (`z.enum(ContentLanguage)`, `z.literal(RoomTemplate.Minimal)`); the title `z.string().trim().min(1).max(TITLE_MAX_LENGTH)`; the description `z.string().max(DESCRIPTION_MAX_LENGTH)`; both refuse U+0000, which Postgres `text` cannot store; the revision `z.int().min(1)`. Lengths are UTF-16 code units on both sides (Zod's `max`, the field's `maxLength`).
- `buildServer` gains a required `exhibitions` option (no server without it, as for `authenticate` in 009). The existing callers (`tests/api/server.test.ts`, `tests/integration/health.test.ts`, `tests/integration/me.test.ts`) get a stub store from `tests/api/support.ts` that fails any call; nothing else in them changes.
- An error handler: a body Fastify cannot read is answered 400 `{ error: "invalid" }`: Fastify's content-type parser errors, by their codes (`FST_ERR_CTP_*`: an empty JSON body, broken JSON, a body over the size limit, which Fastify gives 413, a content type it does not parse, 415), and its JSON parse errors (status 400); any other error is a 500 without detail, as the sign-in hook's.
- `frameworkErrors` (Fastify option): a path the router refuses before any route (not URL-decodable, `FST_ERR_BAD_URL`; a parameter over `maxParamLength`, `FST_ERR_MAX_PARAM_LENGTH`) gets the same sign-in check as the hook (one function), then `NotFound` (FR-008, FR-009); any other framework error is a 500 without detail.
- CORS (`@fastify/cors`, as in 009): methods `GET`, `POST`, `PUT`, `DELETE`; allowed headers `authorization`, `content-type`; the origin still compared exactly with `webOrigin`.
- `main.ts` builds `exhibitionStore(connection.database)` and passes it.

### The settings line (T001)

- `settingFaultLine({ setting, fault })` in `settings.ts`, next to `faultOf`, gives `Setting <name>: <code>\n`; `main.ts` and `invitations-command.ts` both write it (009 "Outside this feature"). No behaviour changes: `tests/api/main.test.ts` and `tests/integration/invitations-command.test.ts` pin the line (both run it in a child process, which the coverage report does not measure); a unit test in `tests/api/settings.test.ts` runs the new function in-process.

### The website (FR-013 to FR-024)

- `pageOf` maps `/studio`, `/studio/new` and `/studio/exhibitions/<uuid>` to `AppPage.Studio` (the lazy creator pages, spec 009 FR-009); any other `/studio/…` stays a visitor address, as today. `studioViewOf(pathname)` gives `{ view: StudioView.Dashboard }`, `{ view: StudioView.NewExhibition }` or `{ view: StudioView.Exhibition, exhibitionId }`. Moves are links and `location.assign` (no router library; HLD §11 has none), as in 009. The creator area's addresses live in `studio-view.ts` (`STUDIO_PATH` moved there from `page.ts`, which re-exports it): `pageOf` asks `studioViewOf`, so the two never disagree, and `studio-view.ts` imports nothing of `page.ts` (no import cycle).
- `CreatorArea`: the `Show` step renders a header with the signed-in email and the sign-out (009), then the view's component; the other steps are 009's, except that a renewal (`CreatorStep.Renew`) and a server that cannot be reached (`CreatorStep.Unavailable`, under its alert and "Try again") keep the view's component on the page, in the same place, once the creator has been shown (`useCreator`'s `hasShownCreator`): the editor stays with its unsaved changes and says they are not saved (FR-016, FR-020). The editor gets `isSignedIn` (the step is `Show`): it tries a refused save again once the sign-in is confirmed, and offers its own "Try again" only then, so the page has one. After a renewal `useCreator` asks again every query whose data is a refusal (`/me` among them, as before), so a page kept on gets the data it was refused. Before the creator has been shown, a renewal shows nothing, as in 009. "Renew once" is once per refusal (the owner's answer, notes.md, 2026-12-16): `useCreator`'s `hasRenewed` resets when `/me` answers the creator again (the step `Show`), so a later refusal as not signed in in the same page is renewed once more; a renewed sign-in that `/me` refuses again still ends on the sign-in page.
- `exhibitions-api.ts`: `listExhibitions`, `createExhibition`, `readExhibition`, `saveExhibition`, `deleteExhibition`, each `(session, …)`, checking the answer with Zod schemas built from the contracts (`satisfies z.ZodType<…>`). What `/me` and these requests share stays in `api.ts`, written once: the token lookup (`withAccessToken`; no token: not signed in), `UNAVAILABLE`, `NOT_SIGNED_IN`, the request with its status and JSON body (`askServer`; a JSON content type only with a body), and reading a code against a status table (`codeOf(answer, statusCodes)`, for `REFUSAL_STATUS_CODES` through `refusalOf` and for `EXHIBITION_FAULT_STATUS_CODES`). `fetchMe` calls them; its results do not change, except that a success is a 200 only (it took any 2xx), as the exhibition requests take only their own success status; the server answers `/me` with nothing else. Each gives the data, `{ fault: ExhibitionFault }` (only with its own status), `{ refusal: ApiRefusal }` (as `fetchMe` reads one), or `{ isUnavailable: true }` (anything else, no answer included). Query options for the list (`["exhibitions"]`) and one exhibition (`exhibitionQueryOf`, `["exhibitions", id]`), with the `/me` query's settings (no refetch on focus or reconnect); the create, save and delete calls are mutations (`mutationOptions`; the save is `exhibitionSavingOf`). `latestExhibitionOf(client, session, id)` reads one exhibition and hands a refusal over (below): the query's function, and the read of a conflict's choices, which must not replace the editor's query data.
- A refusal of any of these requests invalidates the `/me` query (`ME_QUERY_KEY`, `["me"]`), inside the query's or the mutation's function through the client TanStack Query passes it, so `useCreator` renews once or ends the sign-in, or shows the refusal, as spec 009 says (FR-020); the request itself shows its own failure. It invalidates with `cancelRefetch: false`: a `/me` already on its way (the renewal's) is joined, not sent again.
- `Dashboard`: the list query; each exhibition a link to its editor with its title and its status word (`exhibitionStatus.*`); the empty text and the "New exhibition" link; "cannot be loaded" with "Try again" when unavailable.
- `NewExhibitionPage`: `ExhibitionFields` in a form; the language `<select>` with a first, empty "Choose a language" option, the room `<select>` with "Minimal" alone and chosen; `required` and `maxLength` on the fields, and `noValidate` on the form, so the page names a missing title or language with its own text (`.claude/rules/i18n.md`) instead of the browser's bubble; on submit a title of spaces only, or no language, names what is missing and sends nothing; the failure's text from `CreationFailure` (`Unavailable`, `Invalid`) through a lookup of keys; on success `location.assign(exhibitionPathOf(id))`, and "Create" stays disabled until the editor has opened (`useNewExhibition`'s `isCreating`: the creation on its way, or done), so a second click sends no second `POST`, as `useDeletion` keeps its delete on its way; a fault `invalid` or unavailable shows a message and keeps the form.
- `ExhibitionEditor`: the exhibition query; `ExhibitionFields` with `isStored`: the language `<select>` offers English and Vietnamese only, with no empty "Choose a language" option (a stored exhibition always has a language, FR-015), and the room is shown but disabled; the status word (the dashboard's `EXHIBITION_STATUS_KEYS`), `SaveStatus`, the delete control, `ConflictNotice`, `DeleteDialog`. The fields are in a `<fieldset>` disabled during a conflict. Not found (on load, save or delete) → "This exhibition no longer exists" with a link to the dashboard; the load unavailable → `UnavailableNotice` ("This exhibition cannot be loaded." and "Try again").
- `autosave.ts` (pure, unit-tested): `autosaveStepOf(state, event)`. State: the fields on the page, the revision last received, and a `SaveState` (`Saved`, `Waiting` — a change not saved yet, `Saving`, `Failed`, `Conflict`, `Invalid` — the title is empty, `Gone` — the exhibition no longer exists, which ends the editing). Events: a change (fields), the timer's end, a save's answer (the new revision, or a fault or unavailable), "try again", "load latest" (the latest exhibition), "overwrite" (the latest revision). Rules: a change during `Saving` keeps the fields and is saved after the answer, with the answer's revision; an answer never replaces the fields; `Conflict` holds the save until a choice, and a choice ("load latest", "overwrite") counts only in `Conflict`: both buttons stay while a choice reads the latest version, so the other choice's read may come back after the first one was applied, and then changes nothing; an empty title is `Invalid` and no save starts, also when a save's answer comes meanwhile. Shape (the unit tests'): `autosaveStateOf(exhibition)` is the state of an exhibition just loaded; `autosaveStepOf` gives `{ state, save }`, `save` the `ExhibitionChange` to send now; an event is `{ kind: AutosaveEventKind.<Kind>, … }`; a refusal of the sign-in is `Failed`.
- `useAutosave`: the 2-second timer (one `setTimeout`, restarted by each change: a debounce, not a timeline, CLAUDE.md §3 rule 8 is about the story clock); the save mutation; on `RevisionChanged` the `Conflict` state; "load latest" reads the exhibition again and puts it in the form; "overwrite" reads it again and saves the page's fields with its revision (a read answered not found ends the editing; another failure keeps the choices); a choice whose read cannot be read keeps the conflict and its choices and says "The latest version cannot be loaded." (FR-020); a choice's read that answers once the conflict has ended (the other choice was applied while it was on its way) is ignored: it changes neither the stored title (`exhibitionName`) nor "The latest version cannot be loaded.", and only "not found" still ends the editing; a save refused as not signed in is tried again ("try again") when `isSignedIn` turns true; a `beforeunload` listener while there are unsaved changes (any state but `Saved` and `Gone`, FR-021), removed on unmount; with `hasEndedEditing` (a delete on its way or done, or answered not found: `useDeletion`) neither the timer nor the listener runs.
- `ConflictNotice`: not a dialog, an alert region in the editor (`role="alert"`) with the text and the two buttons, which gets the focus when it appears; the fields are disabled while it is shown, and nothing (Escape included) takes it away but one of the two choices. A `<dialog>` was dropped: Chromium closes a modal dialog on the third Escape even when its `cancel` is prevented (the reviewer's probe, 2026-12-15), which would leave the state `Conflict` with no choice on the page.
- `DeleteDialog`: a `<dialog>` opened with `useModalDialog` (`apps/web/src/ui/`), mounted while open; it names the exhibition by its title on the page, or by the title the server holds (the last loaded, saved or read) while the page's is missing (`useAutosave`'s `exhibitionName`), and has "Cancel", first so it gets the focus, and "Delete", disabled while the delete is on its way (Escape cancels). For a published exhibition the delete control is absent and the text "Unpublish this exhibition before deleting it." is shown; a delete answered `published` closes the dialog and shows the same, in place of the control.
- `useDeletion` (the editor's delete, notes.md "Decisions taken while drafting", T007): whether the dialog is open, whether a delete is on its way (set in the click's handler, so it belongs to the request, not to the dialog, which Escape may close meanwhile), and a `DeletionOutcome` of the last delete (`Failed`, `RefusedAsPublished`, `Gone`); the delete mutation is `exhibitionDeletionOf` in `exhibitions-api.ts`, which hands a refusal over like the other requests. Deleted: `location.assign` to the dashboard, the delete still on its way. A fault through a lookup `Record<ExhibitionFault, DeletionOutcome>`: `not-found` → `Gone` (the editor's "no longer exists"), `published` → `RefusedAsPublished`; unavailable or a refusal → `Failed`: the dialog stays open with "This exhibition cannot be deleted right now.", or opens again with it when Escape closed it while the delete was on its way (the owner's answer, notes.md, 2026-12-16), and its "Delete" tries again; nothing sends the delete again by itself. While a delete is on its way, "Delete exhibition" is disabled, and while it is on its way or done, or after `Gone`, `useAutosave` gets `hasEndedEditing`: no save timer runs and leaving does not ask (FR-021), whatever the dialog does, so a delete confirmed with changes not saved opens the dashboard without the browser's confirmation and sends no save after it.
- Titles and descriptions are rendered as React text only (FR-023).
- Every text is a key of `en.json` (`.claude/rules/i18n.md`); status and language names through lookups `Record<ExhibitionStatus, …>`, `Record<ContentLanguage, …>` of whole keys.

### Tests

- Unit (`pnpm test`): the domain rules (test-first); the route schemas (every field's limits, a missing and an unknown field, each enum's values, a title of spaces, trimming); the routes with `server.inject` and a stub store (each status and body; an `:id` that is not a UUID never reaches the store; a store fault mapped to its status; a body that is not JSON or is over the size limit; the fields a creator must not set (`status`, `revision`, `ownerId`, `id` on creation; `status`, `template`, `ownerId` on a change) refused before the store; the CORS preflight for `PUT` and `DELETE` with `content-type`, for the website's origin only; a refused sign-in never reaches the store); `settingFaultLine` for both fault kinds (and the existing tests of `main.ts` and the command, which pin the line); the website's `pageOf`, `studioViewOf`, the request functions with a stub `fetch` (each result kind, a fault with the wrong status read as unavailable), `autosaveStepOf` (every state and event).
- Integration (`pnpm test:integration`, local Supabase): the store on the database: the list's owner filter and order, create, a change with the right and a stale revision, two changes at once with one revision (one succeeds), the soft delete (row kept, `deleted_at` set, no longer listed or read or changed), a published row refused (status set by SQL in `exhibition-support.ts`), another owner's row answered `NotFound` and unchanged. The routes in-process (as `me.test.ts`) with the real token check: two invited creators by `codeToken`; every request of the second on the first's exhibition (`GET`, `PUT`, `DELETE`) answered like an unknown id, and the row unchanged (SC-003); no sign-in, a password sign-in and an uninvited email refused before any exhibition is read (FR-009). The lockdown tests run over the new table unchanged.
- Browser (`pnpm test:e2e`, Chromium): `fakeExhibitions(page, { auth, … })` answers the exhibition routes from an in-memory list per creator, with the token check of `fakeApi` (its lookup moved into a helper of `auth-support.ts` that both use), and records every call; a test can change a stored exhibition behind the page's back ("another tab") or set a status. The editor's 2 seconds run on Playwright's clock (`page.clock.install()`, `runFor`). Covered: US1 1–5, US2 1–3, US3 4, FR-013 to FR-023. FR-024: the visitor-page test of 009 (`sign-in.spec.ts`: no request to either stand-in, no script of the creator pages) covers the new components, which load only inside the creator pages' chunk.

## Dependencies

No new external package. `@musespace/domain` is a new workspace package (HLD §10); `apps/api` depends on it with `workspace:*`, as on `@musespace/contracts`.

## Risks and known limits

- The browser tests use a stand-in for the server; the integration tests hold the real chain (as in 009).
- The soft-deleted rows stay in the database for ever (owner's choice; HLD §8.4: no cleanup in the MVP).
- An overwrite reads the latest revision and then saves; a third tab saving between the two gives a new conflict, asked again (FR-018).
- The autosave timer runs in the page: changes typed less than 2 seconds before the tab is closed are lost if the creator ignores the browser's confirmation (FR-021).

## AC and FR coverage

AC-01 (part: create and edit an exhibition), AC-13 (`domain` tests), AC-14 (HLD §13.3 workflow 1). Every FR has a task in `tasks.md`; the table there maps each task to its FRs and the issue's criteria.
