# Notes 008 — `db-foundation`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 7 / 0 / 2 / 2 | None rejected. Round 2 closed 9; the failure proof (column path only) and `@types/node` (bare globals only) stay open as round 2 findings | reviewer 105 255 · 6 |
| spec | 2 | CHANGES | 0 / 6 / 1 / 0 / 3 | All held; handed over (issue #21), the owner's answer of 2026-12-10: all fixed, HLD §11 in this PR | reviewer 99 328 · 6 |
| spec | fix run (owner's answer) | CHANGES | 0 / 1 / 0 / 0 / 3 | 8 of 9 closed. Open: the new dependency-cruiser rule overlaps `pure-no-node-builtins` (one fixture reported twice); handed over, the owner's answer of 2026-12-10: `pathNot: PURE`. Nits taken with it: plan wording on FR-014 and the merge reasons, the answer in spec Clarifications, the probe role named | reviewer 129 925 (continued) · 1.5 |
| spec | fix run 2 (owner's answer) | PASS | 0 / 0 / 0 / 1 / 0 | The question held (the lead's trial in a scratch database: a function created in `public` by another role has an empty access list, and `anon` can call it); handed over, the owner's answer of 2026-12-10: proven in T006 | reviewer 139 693 (continued) · 0.7 |
| spec | fix run 3 (owner's answer) | CHANGES | 0 / 1 / 0 / 0 / 1 | Both held; handed over, the owner's answer of 2026-12-10: FR-014 narrowed, the probe in one transaction | reviewer 148 209 (continued) · 0.7 |
| spec | fix run 4 (owner's answer) | PASS | 0 / 0 / 0 / 0 / 1 | Nit kept (not changed after the last run): plan "SQL in the tests" names only `db.execute`; the probe needs `db.transaction` of the same module (T006 uses it) | reviewer 153 840 (continued) · 0.3 |

## State (2026-12-09)

Started from issue #21 (`ready`, opened by the owner) on `origin/main` at `99695bb`, after PR #69 (`process-docker-in-docker`) was merged: `docker` runs in the dev container (29.10.1) and `ci.yml` on `main` has the job `integration`, the two conditions of the owner's answer on issue #21. "Depends on" 001 is merged. Model trial (ROADMAP "Current status" on `main`): every `implementer` of this feature runs on `sonnet`.

## Owner's answers

- **2026-12-08, the split** (hand-over on issue #21): option A, the protected parts in one process PR first (PR #69), then this feature in the feature lane.
- **2026-12-09, the two packages of other publishers** (hand-over on issue #21 of 2026-12-09, answered in the lead's session). Asked: "Feature 008 (issue #21): API cần driver Postgres cho Drizzle ORM, và driver nào cũng là package của publisher khác (không thuộc công nghệ trong HLD §11). Chọn package nào?" **Answer: "postgres 4.1.1 (Recommended)".** Asked: "Feature 008: chạy server local (pnpm api:dev) và hai script đọc địa chỉ/key của Supabase local cần chạy TypeScript trực tiếp. Node 24 không chạy được vì code import file .ts bằng tên .js và dùng enum. Chọn cách nào?" **Answer: "tsx 4.23.15 (Recommended)".**
- **2026-12-10, the second spec review round** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008 (issue #21): HLD §11 ghi lại mọi package bạn đã duyệt ngoài danh sách, nhưng chưa có tsx và driver postgres (bạn duyệt ngày 2026-12-09). Sửa docs/HLD.md (path được bảo vệ) thế nào?" Answer: "Thêm vào PR 008 (Recommended)". Asked: "Feature 008: vòng review spec thứ 2 còn 6 lỗi should-fix, đều về test (chi tiết trong comment hand-over trên issue #21). Mình sửa thế nào?" Answer: "Sửa cả 6 như đề xuất (Recommended)" (for point 5: FR-014 promises the advance lockdown for `public` and for functions everywhere; other schemas rely on the catalogue test). So `docs/HLD.md` §11 changes in this branch (T008), and the reviewer checks the fixes once more, those alone.
- **2026-12-10, the fix run after the second round** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008: một trong các chỗ sửa tạo ra lỗi should-fix mới. Rule dependency-cruiser mới (cấm import module built-in của Node trong apps/web/src và packages/) trùng với rule cũ trên 3 package pure, nên một fixture bị báo hai lần. Test boundary đã review yêu cầu mỗi fixture chỉ vi phạm đúng một rule. Xử lý thế nào?" Answer: "Loại 3 package pure (Recommended)" (the new rule gets `pathNot: PURE`; the small corrections of that hand-over come with it; the reviewer checks this fix once more).
- **2026-12-10, a function with an empty access list** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008: notes.md ghi rằng không thể tạo function có access list rỗng nếu không có quyền superuser. Ghi chú này sai: mình đã thử, một role tạm tạo function trong public thì access list rỗng và anon gọi được nó. Đây cũng là một đường lọt thật. Xử lý thế nào?" Answer: "Thêm vào test T006 (Recommended)" (T006's failure proof adds such a function under a temporary role; the wrong note is removed; the reviewer checks this fix once more).
- **2026-12-10, FR-014 and functions of other roles** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008: câu mình thêm vào FR-014 hứa chặn trước mọi function tạo sau này do bất kỳ role nào tạo, nhưng lockdown chỉ chặn trước function do role postgres (role chạy migration) tạo. Function do role khác tạo thì để test lockdown phát hiện. Sửa thế nào?" Answer: "Thu hẹp câu chữ (Recommended)" (FR-014 narrowed to functions the applying role creates; the T006 probe in one transaction and its clean-up order come with it; the reviewer checks this fix once more).

## Packages

Decided by the lead (CLAUDE.md §2 Plan; proof: the project's own repository holds a `package.json` with exactly this name, looked up with `gh api repos/<repo>/contents/<path>` on 2026-12-09):

- `fastify` 5.12.8 (2026-11-02): the server. HLD §11 "Fastify (ESM)"; github.com/fastify/fastify, `package.json` `"name": "fastify"`.
- `drizzle-orm` 0.45.4 (2026-10-08): database access. HLD §11 "Drizzle ORM"; github.com/drizzle-team/drizzle-orm, `drizzle-orm/package.json`.
- `drizzle-kit` 0.31.11 (2026-09-21): change files. HLD §9.1, §11; the same repository, `drizzle-kit/package.json`.
- `@types/node` 24.19.2 (2026-10-09): the `@types/` package of Node.js (HLD §11).

Handed over (another publisher) and approved by the owner on 2026-12-09 ("Owner's answers"): `postgres` 4.1.1 (2026-11-11), `tsx` 4.23.15 (2026-09-20). See `plan.md`, "Dependencies".

## Decisions of the lead

Taken while drafting (2026-12-09). Each is also an "Assumption" or a part of `plan.md`, so the owner can overturn it.

- **The lockdown takes HLD §9.1's second form** (privileges of `anon` and `authenticated` revoked, row-level security on with no policy), not the first (the application's schemas taken out of the Data API): it lives in a change file, so it holds on every database the changes are applied to, the online project of 017 included, while the Data API's list of schemas is a setting of each project. `supabase/config.toml` is not changed.
- **The lockdown takes `EXECUTE` on functions from `PUBLIC` as well** (spec review round 1), and **turns row-level security on for the change record**, so the rule "every application table" has no exception.
- **Grants are read from the access lists** (`aclexplode`), not checked by privilege name, so a new privilege or a column grant cannot slip past.
- **Node's globals are kept out of the website and the packages by ESLint** (FR-022), by name and as a property of `globalThis`/`window`/`self`, and Node's built-in modules by a dependency-cruiser rule `browser-no-node-builtins` (spec review round 2), because `@types/node` at the root makes them type-check everywhere.
- **`authenticated` is locked out too,** not only the public key's role: a signed-in creator's token would otherwise reach the data past the server.
- **Application data is found in the catalog** (everything in `public`, and everything owned by the role that applies the changes), so the test covers 009's tables without an edit.
- **The first change file is the lockdown only;** 009 adds the first table.
- **Tests reach the database only through `apps/api`'s database module,** because `.dependency-cruiser.mjs` keeps drivers out of `tests/` (rule `db-only-api`).
- **The health body type stays in `apps/api`,** not `contracts`: no other app reads it yet.
- **Default port 3001, host 127.0.0.1.**
- **The integration tests' set-up is a Vitest project in the root `vitest.config.ts`** (ROADMAP "Next"), and `pnpm test` runs the project `unit` only.
- **`db:generate` does not format** the JSON Drizzle Kit writes; `pnpm format` or the pre-commit hook does (README).

## Deviations

## Known limits

- **GHSA-67mh-4wv8-2f99** (moderate): `drizzle-kit` 0.31.11 brings `esbuild` 0.18.20 through `@esbuild-kit/esm-loader`. Dev only, and the development server it concerns is never started; CI's audit fails only at high. Named in the PR description.
- **The GraphQL endpoint of the Data API** is not enabled locally, so no test covers it; it follows the same privileges (017 checks the online project).
- **Coverage:** the lines of `apps/api/src/database/database.ts` and the path of `main.ts` past the settings run only in integration tests and spawned processes, which `pnpm test:coverage` does not measure.

## Outside this feature

- A TypeScript program per package (or a `types` setting per folder), so `@types/node` reaches only `apps/api`, `scripts/` and `tests/`; 008 keeps the one root program and guards with ESLint instead (FR-022).
