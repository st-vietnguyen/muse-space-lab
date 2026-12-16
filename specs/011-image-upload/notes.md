# Notes 011 — `image-upload`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 9 / 1 / 0 / 10 | None rejected; 9 should-fix and 10 nits fixed in the drafts (quota counts a pending image until it is confirmed or found never uploaded; the confirm looks for the file before anything changes; one deadline per attempt that bounds storage calls and sharp; one clock, the API's; T004 lists the reviewed tests it changes and `--with-storage`; a pure `image-upload.ts`). Open: [needs-owner] the `media_assets` table and `not-found` for another creator's image; with it the original's overwrite through a second `PUT` (storage ignores `If-None-Match`, trial): handed over on #24 | reviewer 132 288 · 6.2 |
| spec | 2 | CHANGES | 0 / 2 / 0 / 1 / 2 | Round 1 all closed. New, from the fixes: T005 line on `usedBytes` still had the old rule; FR-007 named no answer for a confirm of a `not-uploaded` image; [question] confirmed: a slow `PUT` or a storage clock behind the API's could land a file after the image was settled, uncounted; 2 nits (old wording in plan.md, `finish` without `now`). All fixed in the drafts by the lead (a settle margin of 15 minutes after the expiry, `isUploadOver`); handed to the owner as round-2 findings | reviewer 172 681 (continued) · 1.7 |
| spec | 3 (the owner's "B") | CHANGES | 0 / 1 / 0 / 0 / 2 | Round-2 fixes all hold. New, wording only: FR-003 and the first edge case did not name the confirm with no file between the expiry and 15 minutes after it (the plan and T006 did); plan.md line on `settle` and the Assumptions line kept old wording. Fixed by the lead to match the reviewed plan and tasks; no rule changed; committed as the owner's answer says ("one more reviewer pass over these fixes only, then commit") | reviewer 183 932 (continued) · 0.5 |
| T001 tests | 1 | CHANGES | 0 / 1 / 0 / 1 / 1 | None rejected; all closed in round 2 (the question confirmed: a confirmed image with no stored size counted 0; answered first in plan.md and tasks.md T001/T005) | implementer 96 846 · 6.8; reviewer 75 598 · 2.1 |
| T001 tests | 2 | PASS | 0 / 0 / 0 / 0 / 1 | Nit kept here: no case pins `Unreadable` after the pixel and long-edge checks (`processImage` maps a sharp throw to it first). Staged blob: tests/domain/media.test `c6212ad` | implementer 110 571 (continued) · 1.5; reviewer (continued) |
| T001 code | 1 | CHANGES | 0 / 1 / 0 / 0 / 2 | None rejected; closed in round 2. Nits moved to later tasks: T002 (metadata without width or height → `Unreadable`), T005 (a check: `processing_started_at` set when processing). Lead's run: lint, typecheck, unit 3535 passed, coverage 100% on the changed domain and contracts files | implementer 139 938 (continued) · 4.1; reviewer 80 886 · 1.7 |
| T001 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Lead's run after the fix: lint, typecheck, unit 3535 passed | implementer 159 003 (continued) · 2.9; reviewer (continued) |
| T002 tests | 1 | CHANGES | 0 / 3 / 0 / 0 / 2 | None rejected; all closed in round 2. Plan and tasks.md changed by the lead: a copy's throw is thrown on below 1,000 ms left (sharp's timeout counts whole seconds); the timeout is set on the copies only (sharp ignores it on `metadata()`) | implementer 135 964 · 9.4, 150 928 (continued) · 2.2; reviewer 96 585 · 4.1 |
| T002 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blobs: tests/images.ts `483d8e7`, tests/api/process-image.test.ts `3641111`, tests/api/one-at-a-time.test.ts `f919ead` | implementer 167 024 (continued) · 1.8; reviewer 109 575 (continued) · 0.6 |
| T002 code | 1 | PASS | 0 / 0 / 0 / 0 / 2 | 1 nit fixed (the queue passed the previous result to a task and held the last result; checked by the lead: only `run`'s two lines in one-at-a-time.ts changed, tests unchanged). Kept: `.toColourspace("srgb")` has no visible effect (sharp writes sRGB anyway); plan.md names it. Lead's run after the fix: lint, typecheck, unit 3567 passed, coverage 100% on both new files | implementer 182 146 (continued) · 3.1, 183 457 (continued) · 0.4; reviewer 75 754 · 2.4 |
| T003 tests | 1 | PASS | 0 / 0 / 0 / 0 / 1 | Nit taken as a fix (peak > original's size could never fail; now peak > the RSS just before `processImage`); second round as the fix is under `tests/integration/` | implementer 71 681 · 2.7; reviewer 51 944 · 1.5 |
| T003 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Staged blob: tests/integration/image-memory.test.ts `11335bb` | implementer 75 017 (continued) · 0.5; reviewer 54 960 (continued) · 0.2 |
| T003 code | 1 | CHANGES | 0 / 1 / 0 / 0 / 2 | None rejected; all closed in round 2 (the reading after processing alone passed the peak check, so a dead sampler went unseen: removed, and the staged test then fails with the sampler off; types derived from `ProcessedImage`; notes order) | implementer 101 092 (continued) · 6.9; reviewer 49 929 · 2.1 |
| T003 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | None open. Lead's run after the fix: lint, typecheck, unit 3567 passed, image-memory 4 passed (peak 237.4 MB, 1648 ms) | implementer 108 238 (continued) · 1.4; reviewer (continued) |

## Decisions taken while drafting

- The images page is the creator's media library at `/studio/images`, linked from the dashboard (spec, Assumptions); placing images as artworks is 013.
- MB is MiB (20 MB = 20,971,520 bytes; 200 MB = 209,715,200 bytes).
- Every upload goes straight to storage, whatever its size; the size is part of the signed upload address, so storage refuses another length (trial below).
- Copies are WebP, quality 82, sRGB, upright, without the original's metadata; a new random folder per attempt.
- A rejected original keeps counting against the quota (no clean-up in this release, issue out of scope).
- `not-uploaded` on confirm while the address is valid refuses the request and leaves the image pending (the upload may still arrive); 15 minutes after the address expired the image is failed `not-uploaded`. A pending image counts its declared size until then, whatever its expiry (spec review round 1: counting it only for 15 minutes let a creator store files never confirmed beyond the quota). The upload request settles first the creator's pending images whose upload is over: 15 minutes after the address expired (spec review round 2: a slow upload, or a storage clock behind the API's, may still land a file until then).
- Retry is only for `processing-failed` (a storage error, a crash, the 10 minutes); a rejection for the file's content is final, the creator uploads again.
- The memory measurement runs in `pnpm test:integration` (about 10 s, 300 MB), not in the pre-push unit run.
- The wait in the one-at-a-time queue counts toward an image's 10 minutes (HLD §9.2: "left in `processing` for more than 10 minutes"); one deadline per attempt bounds its storage calls and sharp steps, so no attempt holds the queue past it.
- One clock, the API's: every time the store writes or compares is the `now` the routes pass.
- `with-local-supabase.ts --with-storage` gives the S3 settings to `api:dev` only; `web:dev` never gets them.
- `sharp` also goes into the root `devDependencies`, so the tests can generate their images (`tests/` resolves packages from the root).

## Trials while planning (2026-12-16)

In the scratchpad, with the repo's `pnpm-workspace.yaml` and `.npmrc` copied in:

- `sharp@0.35.5` installs with no build script; a 50,000,000-pixel JPEG (noise, 29 MB) processed into three WebP copies (4096, 2048, 400) with `concurrency(1)` and `cache(false)`: peak RSS 287 MB (125 MB before). An SVG is read as format `svg`, so the real type comes from the content without another package.
- `@aws-sdk/client-s3@3.1177.0` with `@aws-sdk/s3-request-presigner@3.1177.0` (31 packages with sharp's) against the S3 API of the running local Supabase, on two temporary buckets, deleted afterwards: the presigned `PUT` signs `content-length;host`; a preflight for `PUT` from `http://localhost:5173` answers 200 with `access-control-allow-origin: *`; the `PUT` stores the file; a body of another length is refused (403 `SignatureDoesNotMatch`); `HeadObject` gives the size; a copy written with `CacheControl` is served at `/storage/v1/object/public/…` with that `cache-control` and `access-control-allow-origin: *`; the private bucket is not readable there (400).
- The same, one bucket, after the spec review: a `PUT` presigned with `IfNoneMatch: "*"` signs `content-length;host;if-none-match` and the preflight allows the header, but a second `PUT` with it to the same address answers 200 and replaces the bytes: Supabase's S3 API does not refuse an overwrite. A `PUT` without the signed header is refused (403).
- The S3 access key's id (not the secret) is in every presigned address the website receives (`X-Amz-Credential`); the secret stays on the server, as the owner approved.



## New packages

- `sharp` 0.35.5, published 2026-09-27: decoding, checks and copies. Decided by the lead: HLD §11 lists sharp for image processing, and its own project (github.com/lovell/sharp, linked from sharp.pixelplumbing.com) holds a `package.json` named `sharp`.
- `@aws-sdk/client-s3` 3.1177.0 and `@aws-sdk/s3-request-presigner` 3.1177.0, published 2026-11-24 (both): the S3 API of Supabase Storage (presigned upload, `HeadObject`, `GetObject`, `PutObject`). Not the lead's to decide (another publisher than Supabase); the owner's choice (below). Their own repository, github.com/aws/aws-sdk-js-v3, holds `clients/client-s3/package.json` and `packages/s3-request-presigner/package.json` with exactly these names. `engines.node >= 20.0.0`; no peer dependencies.

## Hand-over

- 2026-12-16, on issue #24 (comment 7762028627): the S3 client (options: AWS SDK, `aws4fetch`, our own SigV4) and the storage's S3 keys as server settings. The owner's answer, in the lead's session, 2026-12-16: "1" (the AWS SDK, `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` 3.1177.0), and, asked again for the second point, "Đồng ý" (agreed): the API server holds `STORAGE_S3_ACCESS_KEY_ID` and `STORAGE_S3_SECRET_ACCESS_KEY`, with `STORAGE_S3_URL`, `STORAGE_S3_REGION` and `MEDIA_PUBLIC_URL`, on the backend only and never logged; local values from `supabase status`, the demo's created by the owner at 017.

- 2026-12-16, on issue #24 (comment 7762320127), after the spec review's [needs-owner]: (1) the `media_assets` table as planned, with the quota checked under a lock on the creator's `users` row; (2) another creator's image answered `not-found`; (3) a ready image's original stays replaceable through its upload address until it expires, since storage ignores `If-None-Match` (options: (a) accept and say so in the spec, (b) copy the original at confirm, (c) refuse the confirm until the address expires). The owner's answer, in the lead's session, word for word: "1. OK" / "2. OK" / "3. A". Spec FR-013, "Constraints and decisions" and "Clarifications" updated.
- 2026-12-16, on issue #24 (comment 7762532203), after round 2 of the spec review: the lead fixed its 2 should-fix, the confirmed question (a settle margin of 15 minutes after the expiry) and 2 nits in the drafts; options: (a) accept the fixes as checked by the lead, (b) one more reviewer pass over these fixes only. The owner's answer, in the lead's session, word for word: "B".

- 2026-12-16, in the lead's session for T002: the label `in-progress` on #24 was removed at 07:57:58 UTC by the owner's account, not by this session; asked whether to go on, the owner answered "Tiếp tục T002" (go on with T002). The label was added again.

## Deviations

- T001: the owner check is one helper, `packages/domain/src/ownership.ts`, used by `exhibitions.ts` and `media.ts` (code review of T001, `.claude/rules/code-conventions.md` "one helper per behaviour"); `exhibitions.ts` and the new file joined T001's file list.
- T002, decided by the lead while the tests were written: `processImage` takes one object `{ original, declaredType, usedBytesOthers, timeLeftMs }`. `checkOriginal` needs `usedBytesOthers` (FR-003 ends with the quota), and the deadline inside processing (sharp's timeout before each step, plan "Processing") can only be set inside `process-image.ts`, which no later task lists. So the deadline's tests moved into T002, and a timeout is thrown on (retryable, `processing-failed`) instead of read as `Unreadable`. plan.md and tasks.md T002 updated.
- T002: the copies' target size is the domain's `copySizeOf` (plan.md did not name where it comes from), so FR-004's size rule is written once; the result types are `ProcessedImage`, `ImageCopyFile`, and the queue's `OneAtATime`. `tests/images.ts` also takes `isTransparent` (the PNG with transparency of tasks.md).
- T003: the measured JPEG is gaussian noise of spread 28 (17.6 MiB), not the plan's smooth gradient, which compresses far below the 15 MiB tasks.md asks; plan.md updated. Measured in the dev container (four runs): RSS before 120 to 123 MB, peak 237 to 256 MB, 1.6 to 1.7 s, under the 350 MB of FR-015. Vitest's reporter for agent runs hides a passing test's `console.info`, so the peak line shows only with the default reporter (people, CI).

## Outside this feature

- `tests/domain/media.test.ts` copies `NOT_THE_OWNER` and the creator ids of `tests/domain/exhibitions.test.ts`; `tests/domain/` has no support file (moving them changes a reviewed test of 010).
