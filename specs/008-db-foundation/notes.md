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
| T001 tests | 1 | CHANGES | 0 / 4 / 0 / 0 / 3 | None rejected; 2 nits taken; all closed in round 2. Not taken: the nit on the FR-007 test, which stays as documentation (the reviewer dropped it) | implementer (sonnet) 51 581 · 1.5; reviewer 65 281 · 2.5 |
| T001 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blobs: settings.test `85a44fc`, dependency-cruiser.test `d655174`, eslint.test `9d56e2e`; fixtures apps/api node-env `2d65026`, node-import `fb50b1f`; apps/web node-env-property `a7522f2`, node-env `3469ee1`, node-import `21e8761`; domain node-buffer-property `186bfea`; gallery-engine node-buffer-property `186bfea`, node-env `1fcfa63`, node-import `d415ad9`; story-runtime node-env-property `4d27e91`; story-schema node-buffer `cf03455` | implementer (sonnet) 60 135 (continued) · 0.7; reviewer 74 224 (continued) · 0.5 |
| T001 simplify | – | 3 applied | – | `settings.ts`: the mapping to camelCase moved into the schema (`Settings` is `z.output`), the port as `z.int()`; `enums/index.ts` uses `export *` like its neighbours. Not applied: the result shape `{ ok }` (pinned by the reviewed tests); the fault code by value (would change a result); the unreachable fallback of line 38 (its removal needs a cast; left to the code review) | 4 agents 113 003 · 1 |
| T001 code | 1 | CHANGES | 0 / 4 / 0 / 0 / 1 | None rejected; nit taken. Open until round 2: no test fails without the PORT regex (`"0x50"`, `"1e3"`, `" 80"`, `"+80"`); `module`, `exports` and `import.meta.dirname`/`filename` not reported (FR-022); the unreachable line in `settings.ts` without a reason in notes; plan's list of Node globals not what was built | reviewer 80 005 · 3.7 |
| T001 tests (added after the code) | 1 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Each fails on its wrong line (reviewer's trials). Staged blobs: settings.test `458fcba`, eslint.test `f758537`; fixtures apps/api node-meta `0075731`, apps/web node-meta `0a57dd9`, node-module `4168b46`, domain node-meta `072a827`, gallery-engine node-module-property `8e9ffa6` | implementer (sonnet) 79 385 (continued) · 1.3; reviewer 86 143 (continued) · 0.9 |
| T001 code | 2 | CHANGES | 0 / 1 / 0 / 0 / 0 | All 5 of round 1 closed. Open: `no-restricted-syntax` repeated in the pure block (no test needs it); handed over (issue #21), the owner's answer of 2026-12-10: remove it, checked by the lead | reviewer 97 724 (continued) · 1.7 |
| T001 code | removal (owner's answer) | checked by the lead | – | The diff removes only `no-restricted-syntax` from the pure block and rewords its comment; the plan says the rule is set once. The lead's run: lint, typecheck, 2271 tests, coverage | implementer (sonnet) 82 016 (continued) · 0.2 |
| T002 tests | 1 | CHANGES | 0 / 2 / 0 / 0 / 1 | None rejected; nit taken; all 3 closed by the lead's check | implementer (sonnet) 32 771 · 0.9; reviewer 41 709 · 1.2 |
| T002 tests | fixes | checked by the lead | – | The exception held: round 1 had no blocker or needs-owner, nothing rejected, not security-sensitive, only `server.test.ts` changed (new, never staged); `health.test.ts` and the copies kept their hashes. Literal bodies: a `HealthState.Ok = "OK"` fails. Default limit: no answer at 2999 ms, the 503 at 3000 ms; the first fix checked it with `vi.waitFor`, which moves fake timers 50 ms per check, so a default of 3500 ms passed: sent back once, now the answer is awaited without moving the clock, and 3500 ms times out. Content type of the never-settling ping: `text/plain` fails. Both files fail only on the missing modules; lint clean. Staged blobs: health.test `44278c9`, server.test `478db9b` | implementer (sonnet) 41 083 (continued) · 1.1, 43 732 (continued) · 1.9 |
| T002 simplify | – | nothing | – | Not applied: `checkHealth` returning a `HealthState` with a status-code lookup in the server, and `HEALTH_TIMEOUT_MS` unexported (the reviewed tests read the answer shape and import the constant); one rejecting deadline with try/catch instead of mapping the ping first (would change what a synchronous throw of the ping does); dropping the export of `HealthBody` (plan: the body type lives in `health.ts`); `function` declarations like `settings.ts` (the newer modules use arrow functions) | 4 agents 93 517 · 0.7 |
| T002 code | 1 | CHANGES | 0 / 2 / 0 / 0 / 0 | None rejected; both closed in round 2 (one with a test added after the code in each test file) | reviewer 66 306 · 4.3 |
| T002 code and tests (added after the code) | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. The added tests fail on round 1's code and on a half fix that leaves the timer (reviewer's trials). The lead's run: lint, typecheck, 2291 tests, coverage. Staged blobs: health.test `34db10e`, server.test `ae77104` | implementer (sonnet) 48 634 · 5.4 (code), 53 432 (continued) · 1.6; reviewer 76 456 (continued) · 1.2 |

## State (2026-12-09)

Started from issue #21 (`ready`, opened by the owner) on `origin/main` at `99695bb`, after PR #69 (`process-docker-in-docker`) was merged: `docker` runs in the dev container (29.10.1) and `ci.yml` on `main` has the job `integration`, the two conditions of the owner's answer on issue #21. "Depends on" 001 is merged. Model trial (ROADMAP "Current status" on `main`): every `implementer` of this feature runs on `sonnet`.

## Owner's answers

- **2026-12-08, the split** (hand-over on issue #21): option A, the protected parts in one process PR first (PR #69), then this feature in the feature lane.
- **2026-12-09, the two packages of other publishers** (hand-over on issue #21 of 2026-12-09, answered in the lead's session). Asked: "Feature 008 (issue #21): API cần driver Postgres cho Drizzle ORM, và driver nào cũng là package của publisher khác (không thuộc công nghệ trong HLD §11). Chọn package nào?" **Answer: "postgres 4.1.1 (Recommended)".** Asked: "Feature 008: chạy server local (pnpm api:dev) và hai script đọc địa chỉ/key của Supabase local cần chạy TypeScript trực tiếp. Node 24 không chạy được vì code import file .ts bằng tên .js và dùng enum. Chọn cách nào?" **Answer: "tsx 4.23.15 (Recommended)".**
- **2026-12-10, the second spec review round** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008 (issue #21): HLD §11 ghi lại mọi package bạn đã duyệt ngoài danh sách, nhưng chưa có tsx và driver postgres (bạn duyệt ngày 2026-12-09). Sửa docs/HLD.md (path được bảo vệ) thế nào?" Answer: "Thêm vào PR 008 (Recommended)". Asked: "Feature 008: vòng review spec thứ 2 còn 6 lỗi should-fix, đều về test (chi tiết trong comment hand-over trên issue #21). Mình sửa thế nào?" Answer: "Sửa cả 6 như đề xuất (Recommended)" (for point 5: FR-014 promises the advance lockdown for `public` and for functions everywhere; other schemas rely on the catalogue test). So `docs/HLD.md` §11 changes in this branch (T008), and the reviewer checks the fixes once more, those alone.
- **2026-12-10, the fix run after the second round** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008: một trong các chỗ sửa tạo ra lỗi should-fix mới. Rule dependency-cruiser mới (cấm import module built-in của Node trong apps/web/src và packages/) trùng với rule cũ trên 3 package pure, nên một fixture bị báo hai lần. Test boundary đã review yêu cầu mỗi fixture chỉ vi phạm đúng một rule. Xử lý thế nào?" Answer: "Loại 3 package pure (Recommended)" (the new rule gets `pathNot: PURE`; the small corrections of that hand-over come with it; the reviewer checks this fix once more).
- **2026-12-10, a function with an empty access list** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008: notes.md ghi rằng không thể tạo function có access list rỗng nếu không có quyền superuser. Ghi chú này sai: mình đã thử, một role tạm tạo function trong public thì access list rỗng và anon gọi được nó. Đây cũng là một đường lọt thật. Xử lý thế nào?" Answer: "Thêm vào test T006 (Recommended)" (T006's failure proof adds such a function under a temporary role; the wrong note is removed; the reviewer checks this fix once more).
- **2026-12-10, FR-014 and functions of other roles** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008: câu mình thêm vào FR-014 hứa chặn trước mọi function tạo sau này do bất kỳ role nào tạo, nhưng lockdown chỉ chặn trước function do role postgres (role chạy migration) tạo. Function do role khác tạo thì để test lockdown phát hiện. Sửa thế nào?" Answer: "Thu hẹp câu chữ (Recommended)" (FR-014 narrowed to functions the applying role creates; the T006 probe in one transaction and its clean-up order come with it; the reviewer checks this fix once more).
- **2026-12-10, T001 code review round 2** (hand-over on issue #21 of 2026-12-10, answered in the lead's session). Asked: "Feature 008, T001: review code vòng 2 xác nhận đã sửa đủ 5 lỗi, nhưng còn 1 lỗi should-fix mới. Trong eslint.config.js, rule báo import.meta.dirname/filename bị khai báo ở hai block, mà block đầu đã bao luôn các package pure, nên dòng thứ hai thừa (reviewer thử: lint ra kết quả giống hệt). Xử lý thế nào?" Answer: "Bỏ dòng thừa, lead tự kiểm tra (Recommended)".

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

- **T001 deviations** (implementer): `__filename` is restricted too, next to the plan's `process`, `Buffer`, `__dirname`, `require` and `global` (the same kind of Node global); installing `@types/node` adds `undici-types` to the lockfile and `@types/node` as a peer of `vite` and `vitest`.
- **T002 deviations** (code review): `buildServer`'s option is `shouldLog`, not the plan's `logger` (`code-conventions.md`, Names: booleans start with `is`, `has`, `should` or `can`); it is passed on as Fastify's `logger`, and `plan.md` is updated. The ping is started inside an `async` wrapper, so a synchronous throw also gives the 503 answer (FR-003). `fastify` 5.12.8 adds its tree (pino, avvio, find-my-way, ajv 8 and others) to the lockfile, with no changed or removed lines.

## Known limits

- **GHSA-67mh-4wv8-2f99** (moderate): `drizzle-kit` 0.31.11 brings `esbuild` 0.18.20 through `@esbuild-kit/esm-loader`. Dev only, and the development server it concerns is never started; CI's audit fails only at high. Named in the PR description.
- **The GraphQL endpoint of the Data API** is not enabled locally, so no test covers it; it follows the same privileges (017 checks the online project).
- **Coverage of `settings.ts`:** the fallback `?? SettingName.DatabaseUrl` and the `?.` on the first issue (the line after `const [issue]`) are never run: a failed `safeParse` of this `z.object` has at least one issue, the input is always an object and the object-level `.transform` cannot fail, so every issue's `path[0]` is one of the three `SettingName` keys. They stay to narrow the types without a cast (code review of T001).
- **A ping that outlives the time limit** keeps running after the 503 answer (T002, `/simplify`'s efficiency review): against a database that stalls rather than refuses, repeated health checks can each hold a pool connection until the driver gives up. T003's `ping` keeps this in mind (a query time limit no longer than `HEALTH_TIMEOUT_MS`, or one ping at a time); the plan's `connect_timeout: 2` covers only the connection.
- **Coverage:** the lines of `apps/api/src/database/database.ts` and the path of `main.ts` past the settings run only in integration tests and spawned processes, which `pnpm test:coverage` does not measure.

## Outside this feature

- A TypeScript program per package (or a `types` setting per folder), so `@types/node` reaches only `apps/api`, `scripts/` and `tests/`; 008 keeps the one root program and guards with ESLint instead (FR-022).
