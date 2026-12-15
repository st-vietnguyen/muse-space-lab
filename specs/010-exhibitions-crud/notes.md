# Notes 010 — `exhibitions-crud`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 6 / 0 / 0 / 6 | None rejected; all 6 should-fix and 6 nits taken (the conflict is an alert region, not a `<dialog>`: Chromium closes a modal dialog on the third Escape even with `cancel` prevented, the reviewer's probe) | reviewer 153 417 · 5.9 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open | reviewer 176 967 (continued) · 0.6 |
| T001 tests | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blob: settings.test `ea5b0ed` | implementer 55 589 · 1.2; reviewer 34 557 · 0.5 |
| T001 simplify | – | 1 applied | – | `settings.ts`: the helper's doc comment no longer repeats FR-007's sentence (twice in the file already). Not applied: the `\n` at the call sites (the reviewed test pins it in the line); a `function` declaration like the older ones (`.claude/rules/`: implicit return) | 4 Explore agents 76 567 · 0.3 |
| T001 code | 1 | PASS | 0 / 0 / 0 / 0 / 1 | Nit taken here: `settings.ts` lines 37, 67–68 (`readDatabaseUrl`) are not run by the unit tests; the command's integration tests run them in a child process (009 notes, "Deviations", T005) | implementer 65 967 (continued) · 3.1; reviewer 40 695 · 0.8 |
| T002 tests | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blob: tests/domain/exhibitions.test `36bfe5a` | implementer 66 882 · 1.9; reviewer 47 805 · 0.9 |
| T002 simplify | – | 2 applied | – | `domain/exhibitions.ts`: one ownership gate (`decideForOwner`) that the three rules call, all three arrow constants; `contracts/exhibitions.ts`: `ExhibitionSummary` from `Pick<Exhibition, …>`. Not applied: the result as `ExhibitionFault \| undefined`, and `isDeleted` dropped from `StoredExhibition` (the reviewed test fixes both shapes); one generic `Refused<Code>` (changes `me.ts`, outside the task: for T004/T005, "Decisions taken while drafting"); the template as `{ id, version }` (plan; for 016, same section) | 4 Explore agents 116 108 · 0.8 |
| T002 code | 1 | PASS | 0 / 0 / 0 / 0 / 1 | Nit kept here: `ExhibitionRefused` repeats `Refused` with another enum (for T004/T005, "Decisions taken while drafting") | implementer 80 752 (continued) · 1.9; reviewer 49 876 · 1.0 |
| T003 tests | 1 | CHANGES | 0 / 2 / 0 / 0 / 4 | None rejected; all 6 closed in round 2 | implementer 110 260 · 5.3; reviewer 92 881 · 2.6 |
| T003 tests | 2 | PASS | 0 / 0 / 0 / 0 / 1 | Nit kept here (round 2): `creators.test.ts` imports the Postgres codes from `exhibition-support.ts`, which imports the exhibition store, so it loads only with the store. Staged blobs: exhibition-store.test `c6d90d3`, exhibition-support `b8774fe`, creators.test `05413da` | implementer 122 667 (continued) · 1.1; reviewer 106 233 (continued) · 0.6 |
| T003 simplify | – | 2 applied | – | `exhibitions.ts`: `readStored` at module level and `StoredRow` derived from it; one `withLockedRow` for the locked read, the rule and the write of `change` and `remove`. Not applied: one conditional `UPDATE` with the read only on a refusal (the plan reads, asks the rule, then writes); narrower columns for the locked read; a partial index `(owner_id, updated_at, id)` (migration, out of scope); `$onUpdate` for `updated_at` (would move it on removal too, which a reviewed test forbids); the domain decision giving the row back, `foundRow` shared with `creators.ts`, the list columns from `EXHIBITION_COLUMNS` (reviewed test shape, file outside the task, cosmetic) | 4 Explore agents 105 931 · 0.7 |
| T003 code | 1 | CHANGES | 0 / 1 / 0 / 0 / 2 | None rejected; all 3 closed in round 2 | reviewer 87 228 · 2.2 |
| T003 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open | implementer 156 745 (continued) · 1.3; reviewer 92 681 (continued) · 0.3 |

## Owner's answers

- 2026-12-15, in the lead session, to three questions the lead asked while drafting (permissions and a database migration the HLD does not settle, and a behaviour the issue leaves open; CLAUDE.md §2.3): (1) a request for another creator's exhibition, to read, change or delete it, is answered exactly like one for an exhibition that does not exist: `404`; (2) deleting an exhibition is a soft delete: the row stays, marked with the time of deletion, and the server never returns or changes it again (slugs stay reserved, published versions keep their exhibition); (3) the content language is chosen from a short fixed list, English (`en`) and Vietnamese (`vi`), and the server accepts only those codes; a language is added to the list later.

## Decisions taken while drafting

- The browser tests stand in for Supabase Auth and the API with `page.route`, as in 009: the CI job `e2e` starts no local Supabase, and `.github/` is control plane. The real chain (token, API, database) is covered by the integration tests, which CI runs on the local Supabase.
- `packages/domain` starts with this feature: the ownership, revision and deletion rules of HLD §13.1 are pure functions there, test-first (CLAUDE.md §4). The boundary rules for `domain` exist since 001 (`.dependency-cruiser.mjs`, `eslint.config.js`), so the package needs no change to the check configuration.
- New integration and browser helpers go into new files (`tests/integration/exhibition-support.ts`, `tests/e2e/exhibition-support.ts`): `tests/integration/support.ts` differs from `.claude/rules/` (its private `Database` type, 009 "Outside this feature") and `tests/e2e/support.ts` serves the visitor pages.
- `apps/api/src/main.ts` changes (the exhibition store is wired in), and it writes the line `Setting <name>: <code>` that `invitations-command.ts` writes too (009 "Outside this feature"): T001 brings it in line first.
- No new external package.
- For T004 and T005 (T002 `/simplify`): `ExhibitionRefused` has the shape of `Refused` (`packages/contracts/src/me.ts`) with another enum; the server's refusal reply and the website's refusal reading should each be written once for both code sets (a generic `Refused<Code>` and one status check that takes the code table), not copied per set.
- For 016 (T002 `/simplify`): `RoomTemplate.Minimal` is `"minimal@1"`, while `gallery-layout` and the snapshot name a template `{ id, version }`; publishing maps one to the other, with a lookup `Record<RoomTemplate, …>` so a missing template fails the typecheck.

## Deviations

- T003: `main.ts` gets the exhibition store in T004, with `buildServer`'s `exhibitions` option (plan layout said T003; T004's file list names `main.ts`). `exhibitions.ts` also exports the type `ExhibitionStore`, as `creators.ts` does `CreatorStore`. Drizzle Kit's JSON files in `apps/api/drizzle/meta/` were formatted with Prettier after `pnpm db:generate` (whitespace only; the migration test hashes the `.sql` file). The store is measured by the integration project (`pnpm test:integration`, e.g. `vitest run --project integration --coverage tests/integration/exhibition-store.test.ts`), not by `pnpm test:coverage`, which runs the unit project only. Two lines no test runs, because they cannot be reached: `exhibitions.ts:49`, the throw in `foundRow`, since `insert … returning` always gives a row, `read` reaches it only after `decideRead` allowed a found row, and `change` updates a row it holds locked `for update`; `schema.ts:48`, the `.references(() => users.id)` callback, which only Drizzle Kit calls (the foreign key itself is tested: a row whose owner has no creator record is refused).

## Known limits

- The local database is shared by every checkout: once this branch's `pnpm test:integration` has applied `0002_exhibitions`, a checkout without it (`main` until the merge) fails `tests/integration/migrations.test.ts` (a change-record row its journal lacks).
- `now()` in a transaction is the time the transaction began: a change that waited on the row lock would store an `updated_at` a moment earlier than the change it waited for; today that change is always refused (`RevisionChanged`), so no `updated_at` goes back. One case does store an earlier time: a `remove` whose transaction began before a change's, and that waited on that change's row lock, stores a `deleted_at` earlier than that change's `updated_at`. Harmless: a deleted row is never returned.

## Outside this feature
