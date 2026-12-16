# Spec 010 — `exhibitions-crud`

**Issue:** #23 · **Phase:** D · **Status:** Reviewed (2026-12-15)

## Context

A signed-in creator (009) reaches a creator area that shows only their email. This feature turns it into a dashboard where the creator creates, edits and deletes their own exhibitions. Changes save on their own, and a change made in another browser tab is never silently overwritten. The server checks, on every request, that the exhibition belongs to the creator who asks. It is the first part of AC-01 ("a creator can create an exhibition and add at least five artworks"); images (011), artworks and their places in the room (013), stories (014, 015) and publishing (016) build on it.

**Sources:** ROADMAP row 010 (phase D: "Creator dashboard, exhibition CRUD with `revision` and `lang`, deletion rules"; AC-01 part; depends on 009; OQ-17); vision §3.1 step 1 (create exhibition: title, description, template `minimal@1`; the cover image is 011's); HLD §4.2 (CRUD in the API), §4.3 (`domain`: exhibitions, ownership), §5 (templates `minimal@1`, versioned), §7.5 (autosave 2 seconds after the last edit; `revision` with `409 Conflict`; reload the latest or overwrite after confirmation; the same for exhibitions), §8.1 (`EXHIBITION`: `lang` BCP 47, `status` draft|published|unpublished, `revision`), §8.4 (deletion only while draft or unpublished, OQ-17), §9.4 (slugs never reused), §9.5 (`/exhibitions`), §10, §12.3 (permission checks on every resource), §12.4 (autosave never overwrites newer data without confirmation), §13.1 (`domain`: unauthorized users cannot edit; stale revision rejected), §13.3 workflow 1 ("Creator creates an exhibition"); AC-01 (part), AC-13 (`domain` has automated tests), AC-14 (workflow 1 in Playwright); OQ-17 (decided); CLAUDE.md §3 rules 3, 4, 5, 6. Three design questions were answered by the owner on 2026-12-15 (Clarifications).

## User scenarios

### US1 — Manage my exhibitions (P1)

A creator sees their own exhibitions on the dashboard, creates one, and edits it; every change saves on its own, and a change from another tab is never lost without the creator choosing so.

**Independent test:** with stand-ins for the sign-in service and the server, a signed-in creator creates an exhibition through the dashboard, sees it listed as a draft, edits its title and sees the change saved 2 seconds after the last keystroke; a change saved meanwhile by "another tab" leads to the choice between loading the latest and overwriting.

**Acceptance scenarios:**

1. **Given** I am signed in, **When** I open the dashboard, **Then** it lists my exhibitions only, each with its title and its status (draft, published or unpublished). (Issue: "Given I am signed in, then the dashboard lists my exhibitions only, each with its title and status".)
2. **Given** I have no exhibition, **When** I open the dashboard, **Then** it says that I have none yet and offers to create one.
3. **Given** the dashboard, **When** I create an exhibition with a title, a description, its content language and the "minimal" room, **Then** it is stored as a draft that belongs to me, and its editor opens. (Issue: "I can create an exhibition with a title, a description, its content language … and the "minimal" room".)
4. **Given** I edit an exhibition, **When** 2 seconds pass after my last change, **Then** the change is saved, and the page shows whether my changes are saved, being saved or not saved. (Issue: "Given I edit an exhibition, then it saves automatically 2 seconds after my last change, and the page shows whether my changes are saved".)
5. **Given** the exhibition was changed in another tab since I opened it, **When** my change saves, **Then** nothing is overwritten, and I can load the latest version or, after confirming, overwrite it with my change. (Issue: "Given the exhibition was changed in another tab since I opened it, when my change saves, then nothing is overwritten, and I can load the latest version or overwrite it after confirming".)

### US2 — Delete an exhibition (P1)

A creator deletes an exhibition they no longer need, but never one people can still open by its link.

**Independent test:** with stand-ins, deleting a draft after confirming removes it from the dashboard; for a published exhibition the page offers no delete and says to unpublish first, and the server refuses a hand-made delete request.

**Acceptance scenarios:**

1. **Given** a draft or unpublished exhibition, **When** I ask to delete it and confirm, **Then** it is deleted: the dashboard no longer lists it and the server no longer returns it. (Issue: "Given a draft or unpublished exhibition, when I confirm, then it is deleted".)
2. **Given** a draft or unpublished exhibition, **When** I ask to delete it and do not confirm, **Then** nothing changes.
3. **Given** a published exhibition, **Then** I cannot delete it: the page says to unpublish it first, and the server refuses a delete request for it. (Issue: "Given a published exhibition, then I must unpublish it before I can delete it".)

### US3 — Keep my exhibitions mine (P1)

A creator can rely on the server keeping every other creator away from their exhibitions.

**Independent test:** on the local Supabase, with two invited creators, every request of the second for an exhibition of the first (read, change, delete) is refused exactly like a request for an exhibition that does not exist, and the first's exhibition is unchanged.

**Acceptance scenarios:**

1. **Given** another creator's exhibition, **When** I try to read, change or delete it, even with a hand-made request, **Then** the server refuses, and the answer does not tell whether that exhibition exists. (Issue: "Given another creator's exhibition, when I try to read, change or delete it, even with a hand-made request, then the server refuses".)
2. **Given** another creator's exhibitions, **When** I list mine, **Then** none of theirs is listed.
3. **Given** a request without a valid sign-in, or from an email not on the invitation list, **When** it asks for any exhibition, **Then** the server refuses it as in spec 009.
4. An automated browser test creates an exhibition. (Issue: "An automated browser test creates an exhibition".)

## Edge cases

- A title that is empty or only spaces: not stored, on creation or in a change; the page says the title is required and does not save until it has one. Spaces around a title are removed before it is stored.
- A title longer than 120 characters or a description longer than 2000: the page does not let the creator type more; the server refuses a longer one.
- A language that is not on the list (FR-005), a room other than "minimal", a field the server does not know, a missing field, or a body that is not JSON: the server refuses the request as invalid and stores nothing.
- An exhibition id that is not well formed, or that no exhibition has: the server answers "not found", like for another creator's exhibition.
- A deleted exhibition: not listed, and every request for it is answered "not found", for its owner too.
- The creator keeps typing while a save is on its way: those changes are kept on the page and saved 2 seconds after the last of them, against the revision the first save returned; the answer of the first save never undoes them.
- The creator types several changes within 2 seconds of each other: one save, 2 seconds after the last.
- A save fails because the server cannot be reached or answers an error: the page says the changes are not saved and offers to try again; the changes stay on the page.
- A save is refused because the sign-in is no longer valid or the email is no longer invited: the creator area handles it as for `/me` in spec 009 (renew once, then the sign-in page; or the refusal message); the page meanwhile says the changes are not saved.
- The exhibition was deleted in another tab while the editor is open: the next save is answered "not found"; the page says the exhibition no longer exists and links to the dashboard.
- The latest version, loaded after a conflict, is shown in the form and replaces the creator's unsaved changes; the page then shows them as saved.
- An overwrite after confirming that meets yet another change from another tab: the conflict is shown again; nothing is overwritten without a new confirmation.
- The creator leaves or reloads the editor while changes are not saved: the browser asks to confirm before the page is left.
- A title or description holding markup or script text: shown as plain text, never run (CLAUDE.md §3 rule 2).
- A published exhibition can still be edited; its status does not change (what visitors see changes only on republishing, AC-10, feature 016).
- An exhibition that becomes published after the delete control was shown (another tab, later 016): the server refuses the delete; the page says to unpublish it first.
- Two exhibitions with the same title: allowed; each has its own id.

## Functional requirements

Server:

- **FR-001** The server MUST list, for the signed-in creator, their exhibitions that are not deleted, each with its id, title, status and the time of its last change, the most recently changed first, and none of any other creator.
- **FR-002** The server MUST create an exhibition from a title, a description, a content language and a room; it MUST belong to the signed-in creator, have the status draft and revision 1, and MUST be answered with all its fields.
- **FR-003** The server MUST answer an exhibition of the signed-in creator with its id, title, description, content language, room, status and revision.
- **FR-004** The server MUST change an exhibition's title, description and content language only when the request carries the exhibition's current revision; it MUST then store the change, increase the revision by one, and answer the exhibition with its new revision. A request with another revision MUST change nothing and be refused as a conflict.
- **FR-005** The server MUST accept only: a title of 1 to 120 characters once the spaces around it are removed (stored without them); a description of 0 to 2000 characters; a content language from the list English (`en`) and Vietnamese (`vi`); the room "minimal" (the template `minimal@1`, the only one, which cannot be changed after creation). Any other value, a missing field, or a field it does not know MUST be refused as invalid, with nothing stored.
- **FR-006** The server MUST delete an exhibition of the signed-in creator that is draft or unpublished; a deleted exhibition MUST NOT be listed, read, changed or deleted again by anyone, and its stored data MUST be kept (soft delete).
- **FR-007** The server MUST refuse to delete a published exhibition, with a code saying it must be unpublished first, and change nothing.
- **FR-008** A request to read, change or delete an exhibition that belongs to another creator, is deleted, does not exist, or has an id that is not well formed MUST be refused with the same status and code ("not found"), and change nothing.
- **FR-009** Every exhibition request MUST first pass the sign-in and invitation checks of spec 009 (FR-010 to FR-012 there); a refusal there MUST be answered as in spec 009.
- **FR-010** The rules "an exhibition is the business of its owner only", "a change needs the current revision" and "only a draft or unpublished exhibition can be deleted" MUST be pure rules with tests of their own (HLD §13.1, AC-13).
- **FR-011** The server MUST let the website's origin, and no other, read its answers to the exhibition requests from a browser, with the methods and headers these requests need.
- **FR-012** The exhibitions MUST follow the Data API lockdown (spec 008): the public key can neither read nor write them.

Website:

- **FR-013** The creator area MUST be a dashboard that lists the creator's exhibitions from FR-001, each with its title, its status as a word (Draft, Published, Unpublished) and a way to open it; with none, it MUST say so and offer to create one. It keeps the signed-in email and the sign-out of spec 009.
- **FR-014** The dashboard MUST offer to create an exhibition with a form for the title, the description, the content language (English or Vietnamese, chosen by the creator; none chosen beforehand) and the room ("Minimal", the only choice, already chosen). On success it MUST open the new exhibition's editor; a title missing, or a language not chosen, MUST be named on the form and nothing sent.
- **FR-015** The editor MUST show the exhibition's title, description, content language, room and status, and let the creator change the title, the description and the language.
- **FR-016** The editor MUST save the exhibition 2 seconds after the last change, with all its editable fields and the revision it last received; changes made while a save is on its way MUST stay on the page and be saved 2 seconds after the last of them; the answer of a save MUST NOT replace what the creator typed since.
- **FR-017** The editor MUST show at all times whether the changes are saved, not saved yet, being saved, or not saved because of a failure; after a failure it MUST offer to try again. A title missing MUST be named and MUST stop the save until it is given.
- **FR-018** When a save is refused as a conflict, the editor MUST show that the exhibition was changed in another tab and offer two choices, which stay on the page until one is chosen: load the latest version (which replaces the unsaved changes on the page) or overwrite it with the changes on the page. Choosing to overwrite is the confirmation; nothing MUST be saved until the creator chooses, and an overwrite that meets a new conflict MUST ask again.
- **FR-019** When a save, the editor's load or a delete is refused as "not found", the editor MUST say that the exhibition no longer exists and link to the dashboard.
- **FR-020** When a request about exhibitions is refused as not signed in or not invited, the creator area MUST act as spec 009 FR-004 and FR-007 say for `/me`; when the server cannot be reached or answers another error, the page MUST say it cannot be loaded or saved and offer to try again (spec 009 FR-008).
- **FR-021** While changes are not saved, leaving or reloading the editor MUST ask the browser's confirmation.
- **FR-022** The editor MUST offer to delete a draft or unpublished exhibition, with a confirmation that names it; after the deletion the dashboard MUST open and no longer list it. For a published exhibition the editor MUST NOT offer it and MUST say that the exhibition must be unpublished first; a delete refused as published MUST say the same.
- **FR-023** Titles and descriptions MUST be shown as text, never as markup (CLAUDE.md §3 rule 2).
- **FR-024** The visitor pages (`/e/{slug}`) MUST NOT change: they load nothing of the creator pages and call neither the sign-in service nor the server (CLAUDE.md §3 rule 5).

## Key entities

- **Exhibition:** belongs to one creator (the creator record of 009); a title, a description, a content language (`en` or `vi`), a room template (`minimal@1`), a status (draft, published, unpublished; only draft in this feature, the others come with publishing in 016), a revision (from 1, one more per stored change), when it was created, last changed and deleted (none until deleted). The slug and the published version are added by 016.

## Success criteria

- **SC-001** A signed-in creator creates an exhibition and finds it on the dashboard as a draft, in one form and one submit.
- **SC-002** A change is saved once, 2 seconds after the last of a series of changes typed less than 2 seconds apart, and the page then says it is saved.
- **SC-003** Of the requests of one creator for another creator's exhibition (read, change, delete), 0 change anything or tell whether it exists; each gets the same answer as an id that does not exist.
- **SC-004** A save with an old revision changes nothing in 100% of the tests, and the editor overwrites only after the creator chose to.
- **SC-005** A published exhibition cannot be deleted through the page or by a hand-made request.
- **SC-006** Automated tests cover the pure rules (FR-010), the server's requests on the local Supabase, and a browser test that creates an exhibition, and run in CI (the issue's last criterion; AC-13, AC-14 workflow 1).

## Constraints and decisions

- All creator data goes through the server; the website never queries the database; the visitor flow never calls the server (CLAUDE.md §3 rules 4, 5).
- Optimistic concurrency by `revision`, `409 Conflict` on a mismatch, reload or overwrite after confirmation (HLD §7.5, §12.4).
- Deletion only while draft or unpublished; slugs are never reused (OQ-17, HLD §8.4, §9.4).
- Another creator's exhibition is answered as not found (owner, 2026-12-15).
- Deletion keeps the stored row, marked as deleted (owner, 2026-12-15).
- Content languages: English and Vietnamese only, from a fixed list (owner, 2026-12-15).
- The ownership, revision and deletion rules are pure code with tests (HLD §4.3, §13.1; CLAUDE.md §3 rule 6, §4).
- UI text in English through the translation file (OQ-22, `.claude/rules/i18n.md`).
- Desktop browsers only (vision §2.2).

## Assumptions

- The limits 120 characters for a title and 2000 for a description.
- The dashboard is at `/studio`, the creation form at `/studio/new`, an exhibition's editor at `/studio/exhibitions/{id}`.
- The room is chosen at creation and shown, not changed, in the editor: there is only one, and room customization is the next milestone.
- The dashboard lists the most recently changed exhibition first.
- Deleting is offered in the editor, not in the dashboard's list.
- The language names on the page are in the UI language (English): "English", "Vietnamese".

## Out of scope

- Cover image and artworks (011, 013) (issue).
- Publishing and unpublishing, slugs (016) (issue). The status published and unpublished is shown and respected, but nothing in this feature sets it.
- Room customization and undo/redo (next milestone) (issue).
- Two people editing the same exhibition (issue).
- The empty dashboard's link to the public demo exhibition (OQ-19): ROADMAP row 015 holds it.
- A browser test against the real local Supabase (as in 009: the CI job `e2e` would have to start it).

## Clarifications

- 2026-12-15, owner (lead session, three questions the lead asked while drafting): another creator's exhibition is answered as not found (`404`), like one that does not exist; deleting is a soft delete (the row stays, marked deleted; the server never returns or changes it again); the content language is chosen from a fixed list, English (`en`) and Vietnamese (`vi`), and the server accepts only those.
