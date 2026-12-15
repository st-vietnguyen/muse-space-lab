# Notes 010 — `exhibitions-crud`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 6 / 0 / 0 / 6 | None rejected; all 6 should-fix and 6 nits taken (the conflict is an alert region, not a `<dialog>`: Chromium closes a modal dialog on the third Escape even with `cancel` prevented, the reviewer's probe) | reviewer 153 417 · 5.9 |
| spec | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open | reviewer 176 967 (continued) · 0.6 |

## Owner's answers

- 2026-12-15, in the lead session, to three questions the lead asked while drafting (permissions and a database migration the HLD does not settle, and a behaviour the issue leaves open; CLAUDE.md §2.3): (1) a request for another creator's exhibition, to read, change or delete it, is answered exactly like one for an exhibition that does not exist: `404`; (2) deleting an exhibition is a soft delete: the row stays, marked with the time of deletion, and the server never returns or changes it again (slugs stay reserved, published versions keep their exhibition); (3) the content language is chosen from a short fixed list, English (`en`) and Vietnamese (`vi`), and the server accepts only those codes; a language is added to the list later.

## Decisions taken while drafting

- The browser tests stand in for Supabase Auth and the API with `page.route`, as in 009: the CI job `e2e` starts no local Supabase, and `.github/` is control plane. The real chain (token, API, database) is covered by the integration tests, which CI runs on the local Supabase.
- `packages/domain` starts with this feature: the ownership, revision and deletion rules of HLD §13.1 are pure functions there, test-first (CLAUDE.md §4). The boundary rules for `domain` exist since 001 (`.dependency-cruiser.mjs`, `eslint.config.js`), so the package needs no change to the check configuration.
- New integration and browser helpers go into new files (`tests/integration/exhibition-support.ts`, `tests/e2e/exhibition-support.ts`): `tests/integration/support.ts` differs from `.claude/rules/` (its private `Database` type, 009 "Outside this feature") and `tests/e2e/support.ts` serves the visitor pages.
- `apps/api/src/main.ts` changes (the exhibition store is wired in), and it writes the line `Setting <name>: <code>` that `invitations-command.ts` writes too (009 "Outside this feature"): T001 brings it in line first.
- No new external package.

## Deviations

## Known limits

## Outside this feature
