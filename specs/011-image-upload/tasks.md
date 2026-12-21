# Tasks 011 — `image-upload`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

The first commit on branch `011-image-upload` holds `spec.md`, `plan.md`, this file and `notes.md`.

AC: AC-01 (part), AC-13 (`domain` tests), AC-14 (HLD §13.3 workflow 2, the upload). Each task lists its FRs; the table at the end maps the issue's criteria.

Existing test helpers, looked for in `tests/` (`grep` of the support files' exports):

- Unit, `apps/api`: `SIGNED_IN_USER_ID`, `acceptedClaims`, `verifierGiving`, `authenticateGiving`, `exhibitionStoreWith` in `tests/api/support.ts`; `server.inject` as `tests/api/exhibition-routes.test.ts` uses it.
- Unit, pure: `deepFreeze` in `tests/deep-freeze.ts`.
- Child processes: `ROOT`, `environmentWith`, `runTsx`, `startTsx`, `startMainServer` in `tests/support/processes.ts`.
- Integration: `useLocalDatabase`, `usersWithId`, `removeUser`, `listApplicationTables` in `tests/integration/support.ts`; `uniqueEmail`, `trackedEmails`, `trackedUserIds`, `codeToken`, `claimsOf`, `OK_STATUS` in `tests/integration/auth-support.ts`; `useCreators`, `useSignedInCreators`, `CHECK_VIOLATION_CODE`, `FOREIGN_KEY_VIOLATION_CODE` in `tests/integration/exhibition-support.ts`; `inject("localSupabase")` from `tests/integration/global-setup.ts`.
- Website, unit: `jsonAnswer`, `stubFetch`, `sentRequestOf`, `sessionWith` in `tests/web/support.ts`.
- Browser: `fakeAuth`, `fakeApi`, `signInCheckOf`, `callOf`, `answer`, `answerNoContent`, `callsTo`, `signInThroughPage`, `API_ORIGIN`, `INVITED_EMAIL`, `STUDIO_URL` in `tests/e2e/auth-support.ts`; `OTHER_CREATOR_EMAIL`, `fakeExhibitions`, `signInWithExhibitions`, `requestsTo` in `tests/e2e/exhibition-support.ts`; `holdBack`, `collectRequests`, `MARKUP`, `expectImageLoaded`, `expectNoScriptRan` in `tests/e2e/support.ts`.

Nothing yet serves media, generates test images or talks to storage. A helper this feature writes for more than one test file goes into `tests/api/support.ts` (stub media store, storage and queue), `tests/integration/media-support.ts` (new), `tests/e2e/media-support.ts` (new), or an existing support file above, never into a second file. Test images are generated with `sharp` in the tests (one helper, `tests/images.ts`, new, used by unit and integration tests). `tests/integration/support.ts` is not changed (it differs from `.claude/rules/`, 009 "Outside this feature"). `tests/` may not import `postgres` or `drizzle-orm` (rule `db-only-api`).

No file this feature changes is on the list of older code that differs from `.claude/rules/` ("Process backlog"), so there is no conformance task.

## US1, US2 — The rules

- [x] **T001** `logic` The media contracts and the domain rules. Security-sensitive (permissions, quota).
  Tests (`tests/domain/media.test.ts`, unit, written first; `deepFreeze` on the inputs):
  - `decideUploadRequest`: allowed for each `ImageType` at 1 byte and at exactly `IMAGE_MAX_BYTES`; `TooLarge` one byte over; `UnsupportedType` for `image/svg+xml`, `image/gif`, `""`, `IMAGE/JPEG`; `Invalid` for 0, a negative and a fractional size; `OverQuota` when `usedBytes + size` is one byte over `STORAGE_QUOTA_BYTES`, allowed at exactly it.
  - `checkOriginal`: each failure in FR-003's order (a file that is both too large and SVG is `TooLarge`; SVG and too small is `UnsupportedType`), with the limits at and one past: pixels 50,000,000 / 50,000,001; long edge 1199 / 1200 in both orientations; `isSoft` at 2047 and not at 2048; `TypeMismatch` for a PNG declared JPEG; `Unreadable` for no format; `OverQuota` at one byte over with `usedBytesOthers`.
  - `copySizeOf`: landscape, portrait and square into 400, 2048 and 4096; never enlarged (a 1500 px image into 2048 and 4096 keeps its size); rounding, never 0.
  - `statusAt`: `processing` started 600,000 ms before `now` is still processing, 600,001 ms is `failed` with `ProcessingFailed`; other states unchanged.
  - `decideImageRead` and `decideProcessing`: `NotFound` for no row, another owner (also an id differing in case, an empty creator id), never another fault for another owner's image in any state; confirm and retry against every state from `statusAt` (pending, processing, processing past 10 minutes, ready, failed `processing-failed`, failed for each other reason, `not-uploaded` included), each answer exactly as FR-007 (a confirm of a `processing-failed` image is `AlreadyProcessed`; a retry of a pending one `NotUploaded`).
  - `usedBytesOf`: images with a `size` counted by it in every state; a processing, ready or failed image (but `not-uploaded`) whose `size` is null counts its `declaredSize`; ready images add `variantsSize`; pending images count `declaredSize`, before and after their expiry; a failed `not-uploaded` image counts 0; an empty list is 0.
  - `isUploadOver`: a pending image whose `uploadExpiresAt + UPLOAD_SETTLE_MARGIN_MS` is one millisecond before `now` or equal to it is over; one millisecond after `now` is not, nor is one just past `uploadExpiresAt` alone; an image in any other state is never over.
  - `decideUse`: allowed only for the owner's ready image; `NotFound` for another owner's ready image; `NotReady` for the owner's pending, processing and failed images, and for one processing past 10 minutes.
  - Each result is exactly `{ isAllowed: true }` (with `isSoft` for `checkOriginal`), `{ fault }` or `{ failure }`, nothing more.
  Files: `packages/domain/src/ownership.ts` (one owner check for exhibitions and images, code review of T001), `packages/domain/src/exhibitions.ts` (uses it; `tests/domain/exhibitions.test.ts` pins it unchanged), `packages/contracts/src/media.ts`, `packages/contracts/src/index.ts`, `packages/contracts/src/enums/media-status.ts`, `image-type.ts`, `image-variant.ts`, `image-fault.ts`, `image-failure.ts`, `packages/contracts/src/enums/index.ts`, `packages/domain/src/media.ts`, `packages/domain/src/index.ts`, `tests/domain/media.test.ts`
  FR-001, FR-003 (the checks), FR-005, FR-006 (the 10 minutes), FR-007, FR-008, FR-011, FR-012 · AC-13

## US1, US3 — Processing

- [x] **T002** `logic` Image processing and the one-at-a-time queue; the `sharp` package.
  Tests (unit; images from `tests/images.ts`, new: `imageOf({ type, width, height, orientation?, colourSpace?, isAnimated?, exif? })` and `svgOf(...)`, built with `sharp` in memory):
  - `tests/api/process-image.test.ts`: a JPEG, a PNG with transparency and a WebP of 3000 × 2000 each give three WebP copies of 400 × 267, 2048 × 1365 and 3000 × 2000 (never enlarged), `isSoft` false, the original's width and height; a 1500 px image is ready with `isSoft` and copies of 400 and 1500 px; 1199 px → `TooSmall`; an SVG, a GIF and a TIFF → `UnsupportedType`; a PNG declared JPEG → `TypeMismatch`; random bytes and a JPEG cut in half → `Unreadable`; a file whose header says 10,000 × 5,001 → `TooManyPixels` without decoding it (it returns within a short time and its memory stays low, or a spy shows no copy was made); a portrait JPEG with orientation 6 gives upright copies (width < height); a CMYK JPEG gives sRGB copies; an animated WebP gives one-frame copies; a 16-bit PNG gives 8-bit sRGB copies; a JPEG with GPS EXIF gives copies with no EXIF; metadata without a width or a height → `Unreadable`, never passed to `checkOriginal` (it would accept `NaN`; a spy shows no copy was started); the real size (`original.length`) and `usedBytesOthers` reach the quota check (at the limit, one byte over). The deadline (`timeLeftMs`, plan "Processing"): sharp's timeout is set before each copy, not before the metadata, from the time then left, in whole seconds rounded down, at least 1 (a spy); no time left before the metadata, or before a copy → the call throws and no further copy is decoded; a sharp throw while a copy is made after which 999 ms, and 0 ms, are left → thrown on, not `Unreadable`; the same throw with 1,000 ms left → `Unreadable`.
  - `tests/api/one-at-a-time.test.ts`: three tasks run in the order given; the second starts only after the first ended (a held promise); a task that throws passes its error to its caller and the next task still runs; the result of each task reaches its own caller.
  Files: `apps/api/package.json`, `package.json` (root `devDependencies`), `pnpm-lock.yaml`, `apps/api/src/media/process-image.ts`, `apps/api/src/media/one-at-a-time.ts`, `tests/images.ts`, `tests/api/process-image.test.ts`, `tests/api/one-at-a-time.test.ts`
  FR-003, FR-004, FR-005, FR-006 (the deadline inside processing), FR-014 · AC-01 (part)

- [x] **T003** `logic` The memory measurement of a 50-megapixel image.
  Tests (`tests/integration/image-memory.test.ts`; the child started with `runTsx` of `tests/support/processes.ts`): a child process builds a 50,000,000-pixel JPEG of 15 to 20 MB (checked by the test) and runs `processImage` on it; the test reads the peak RSS and the time it prints, writes both to the test's output, and fails over 350 MB (FR-015) or when the image is not ready within 10 minutes (SC-001). It fails now because the child's script does not exist. If the peak is over 350 MB: hand over (OQ-11 and HLD §9.2 change).
  Files: `tests/integration/image-memory.test.ts`, `tests/integration/measure-image-memory.ts` (the child's script)
  FR-015 · SC-001, SC-002

## US1, US2, US3 — Storage, the table, the routes

- [x] **T004** `logic` The S3 storage, its settings and the local buckets. Security-sensitive (secrets).
  Tests:
  - `tests/api/settings.test.ts`: each of the five storage settings missing → its name and `missing`; an invalid URL → `invalid`; no value ever in the fault.
  - `tests/integration/storage.test.ts` (local Supabase, the settings from `inject("localSupabase")`): an upload address `PUT` with `fetch` stores the file and `sizeOf` gives its size; a body of another length is refused by storage; a preflight for `PUT` from `http://localhost:5173` is allowed; an address made with an expiry of 1 second is refused 2 seconds later (`uploadAddressOf` takes the expiry as an optional parameter, `UPLOAD_EXPIRY_SECONDS` by default); a second `PUT` of the same length to one address: what storage does is pinned (it replaces the file: trial), as the owner accepted (spec FR-013, `notes.md` "Hand-over"); `sizeOf` of a missing key is `undefined`; `readOriginal` gives the bytes; `writeCopy` → the public address answers 200 with `content-type: image/webp`, `cache-control: public, max-age=31536000, immutable` and `access-control-allow-origin` for an `Origin` header; an original is not readable at the public address; `sizeOf`, `readOriginal` and `writeCopy` given an aborted `AbortSignal` (their optional `abortSignal`, passed to the SDK; plan "Processing": the attempt's deadline) reject and store nothing; the copy's public address answers a page of another origin than the website's (the visitor page, FR-016) with `*` or that origin.
  - `tests/api/storage.test.ts` (unit, no Supabase): a `sizeOf` against a storage address that accepts the connection and never answers (`holdPort` of `tests/support/processes.ts`) rejects once its `abortSignal` fires while the request is in flight (the signal reaches the SDK).
  - Reviewed tests that change (they go to the tests review with this task): `tests/api/settings.test.ts` (the expected `settings` objects gain the storage settings, `REQUIRED` gains their values, the list of names grows to ten); `tests/integration/health.test.ts` (line 205), `tests/integration/me.test.ts` (line 184) and `tests/integration/exhibitions.test.ts` (line 354): `main.ts` started with the storage values from `inject("localSupabase")` as well, through `storageEnvironmentOf(storage)` exported by `scripts/local-supabase.ts` (the five settings by name; also what `--with-storage` adds, so the mapping is written once); `tests/scripts/local-supabase.test.ts` (the `STATUS` stand-in gains `STORAGE_S3_URL`, `S3_PROTOCOL_REGION`, `S3_PROTOCOL_ACCESS_KEY_ID`, `S3_PROTOCOL_ACCESS_KEY_SECRET`; the test of lines 160–191 keeps its exact list for a command without the flag, and a new test pins that `--with-storage` adds exactly the five storage settings; a status without the S3 values fails only with the flag, also an empty S3 value; `--with-storage` with no command prints the usage and runs nothing).
  Files: `apps/api/package.json` (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, exactly 3.1177.0), `pnpm-lock.yaml`, `package.json` (`api:dev` with `--with-storage`), `apps/api/src/media/storage.ts`, `apps/api/src/media/buckets.ts` (the two bucket names, also read by `scripts/local-supabase.ts` without loading the S3 client; code review of T004), `apps/api/src/settings.ts`, `apps/api/src/enums/setting-name.ts`, `scripts/local-supabase.ts`, `scripts/with-local-supabase.ts`, `supabase/config.toml`, `tests/integration/global-setup.ts` (the storage values and the bucket check), `tests/api/settings.test.ts`, `tests/integration/health.test.ts`, `tests/integration/me.test.ts`, `tests/integration/exhibitions.test.ts`, `tests/scripts/local-supabase.test.ts`, `tests/integration/storage.test.ts`, `tests/api/storage.test.ts`
  FR-002, FR-016 · AC-01 (part)

- [x] **T005** `logic` The media table and the media store. Security-sensitive (permissions, quota, a migration).
  Tests (`tests/integration/media-store.test.ts`, `useLocalDatabase`; `tests/integration/media-support.ts`, new: images made through the store, a state, start time or expiry set by SQL, removal after a test):
  - `requestUpload` stores a pending image owned by the creator with the declared values and an expiry 15 minutes later; refused `OverQuota` with nothing stored when the count would pass 200 MB; two requests at once that each fit but not together: one stored, one `OverQuota`.
  - `list` gives the creator's images only, newest first, and `usedBytes` as FR-008 (a pending image counted before and after its expiry, until it is settled; a settled one, failed `not-uploaded`, counts 0).
  - `beginProcessing`: sets `processing`, a new attempt and its start, and on a confirm the real size it is given (a retry keeps the stored size); a second at once on one image: one succeeds, one `Processing`; each refusal of FR-007 changes nothing.
  - `finish` with the current attempt stores ready (copies, sizes, `is_soft`) or failed; with an older attempt, or after the start was set 10 minutes back by SQL, changes nothing and the image reads `failed`, `processing-failed`.
  - `pendingOver` lists only the creator's pending images whose upload is over (`isUploadOver`: expiry plus 15 minutes); `settle` marks one failed `not-uploaded`, and changes nothing for an image whose upload is not over (also one just past its expiry), already confirmed or of another owner.
  - Every time compared is the `now` given (a `now` 10 minutes and 1 ms after the start makes `finish` change nothing, whatever the database's clock).
  - Another owner's image: `read`, `beginProcessing`, `settle` answer `NotFound` or change nothing; the row unchanged.
  - The table's checks refuse a ready row without copies, a processing row without `processing_started_at` (it would never time out), an unknown status and a declared size over 20 MB (`CHECK_VIOLATION_CODE`); the lockdown tests cover the new table unchanged.
  Files: `apps/api/src/database/schema.ts`, `apps/api/drizzle/0003_<name>.sql`, `apps/api/drizzle/meta/*`, `apps/api/src/media/media.ts`, `tests/integration/media-support.ts`, `tests/integration/media-store.test.ts`; `tests/integration/exhibition-support.ts`, `exhibition-store.test.ts`, `exhibitions.test.ts` (the shared time and id helpers moved into `exhibition-support.ts`, test review of T005); `apps/api/src/enums/media-kind.ts`, `apps/api/src/enums/index.ts`; `apps/api/src/database/rows.ts`, `apps/api/src/time.ts`, `apps/api/src/exhibitions/exhibitions.ts`, `apps/api/src/media/process-image.ts` (`foundRow`, `Executor` and `MS_PER_SECOND` written once)
  FR-006 to FR-011, FR-013 · AC-01 (part)

- [x] **T006** `logic` The media routes, wired into the server. Security-sensitive (permissions).
  Tests:
  - `tests/api/media-schemas.test.ts`: the file name's limits (trimmed, 1 and 255, 256, U+0000, spaces only), an unknown and a missing field, a size that is not an integer.
  - `tests/api/media-routes.test.ts` (`server.inject`, stubs from `tests/api/support.ts`): each route's status and body; each fault's status from `IMAGE_FAULT_STATUS_CODES`; a malformed `:id` never reaches the store; a refused sign-in never reaches the store or the storage; a `sizeOf` that throws (a confirm, the upload request's settle loop) → 500, nothing settled, begun or queued; a confirm with no stored object before its upload is over (also just after the address expired) → `not-uploaded`, `beginProcessing` never called; once its upload is over → the image failed `not-uploaded`; an upload request settles the creator's pending images whose upload is over first (`sizeOf` each; settled only when there is no object); an attempt whose deadline has passed when its turn comes → `processing-failed` without reading the original; a storage call that never answers is aborted at the deadline and the queue runs the next task (a stub storage and a stub clock); the queue receives each confirm and retry; a processing throw ends `processing-failed`; a ready image's copies carry the storage's public addresses; no address for a non-ready image; an unreadable body → 400 `{ error: ImageFault.Invalid }`; the CORS preflight for `POST` on `/media/images/:id/confirm` for the website only. Existing callers of `buildServer` (`server.test.ts`, `exhibition-routes.test.ts`, `health.test.ts`, `me.test.ts`, `exhibitions.test.ts`) get the failing stubs; nothing else in them changes.
  - `tests/integration/media.test.ts` (in-process, real token check, storage and processing): request → `PUT` → confirm → ready, the three copies readable at their addresses with their sizes; an SVG renamed `.jpg` and a 1100 px image rejected with their reasons; confirm twice → `already-processed`; the second creator's every request on the first's image `not-found`, the row unchanged; five confirms at once processed one at a time (a queue that records overlaps).
  Files: `apps/api/src/media/media-schemas.ts`, `apps/api/src/media/routes.ts`, `apps/api/src/server.ts`, `apps/api/src/main.ts`, `README.md` (the API server's five storage settings, and `pnpm exec supabase seed buckets` for a local stack started before this feature), `tests/api/support.ts`, `tests/api/media-schemas.test.ts`, `tests/api/media-routes.test.ts`, `tests/api/server.test.ts`, `tests/integration/health.test.ts`, `tests/integration/me.test.ts`, `tests/integration/exhibitions.test.ts`, `tests/integration/media.test.ts`; `tests/api/exhibition-routes.test.ts` (it builds the server too, so it takes the `media` option), `tests/integration/media-support.ts` (`removeStoredFiles`, the clean-up of storage); `tests/integration/exhibition-support.ts` (`answerOf`, the integration `send`, moved there on the test review; the unit helpers of `exhibition-routes.test.ts` moved into `tests/api/support.ts`); `apps/api/src/media/media.ts`, `apps/api/src/media/storage.ts` (the declared type reaches them as the creator sent it); `apps/api/src/creators/signed-in.ts`, `apps/api/src/path-id.ts`, `apps/api/src/http-status.ts`, `apps/api/src/text.ts`, `apps/api/src/exhibitions/routes.ts`, `apps/api/src/exhibitions/exhibition-schemas.ts` (`creatorIdOf`, `hasNoNullCharacter`, the path-id check `pathIdOf` and the 201/204 statuses written once; `exhibitionIdSchema` stays as a name for spec 010's test)
  FR-001 to FR-014, FR-017 · SC-003, SC-004 · AC-01 (part)

## US1, US2 — The website

- [ ] **T007** `logic` The images page's requests and address.
  Tests (unit): `tests/web/studio-view.test.ts` and `tests/web/page.test.ts`: `/studio/images` is the images view, `/studio/images/` and `/studio/imagesx` are not; `tests/web/media-api.test.ts` (`stubFetch`): each request's method, address, token and body; each result kind (data, a fault with its own status, a fault with another status read as unavailable, a refusal, no answer); `uploadImageFile` sends the file with the address's headers and no token, and a storage refusal is a failure.
  Files: `apps/web/src/enums/studio-view.ts`, `apps/web/src/creator-studio/studio-view.ts`, `apps/web/src/creator-studio/media-api.ts`, `tests/web/studio-view.test.ts`, `tests/web/page.test.ts`, `tests/web/media-api.test.ts`
  FR-018 (the address), FR-019 to FR-021 (the requests)

- [ ] **T008** `logic` The images page.
  Tests (`tests/web/image-upload.test.ts`, unit: `uploadStepOf(state, event)` in `apps/web/src/creator-studio/image-upload.ts`, the upload's steps taken out of `useImageUpload` as `autosave.ts` is out of `useAutosave` (`.claude/rules/react.md`, "Tests"): from `Idle` a pick → `Requesting`; the request's image → `Uploading`, a fault → `Refused` with it, a refusal or unavailable → `Failed`; the storage's success → `Processing`, its failure → `Failed`; the confirm's answer → `Idle`; a pick while a step runs changes nothing.)
  Tests (`tests/e2e/images.spec.ts`; `tests/e2e/media-support.ts`, new: `fakeMedia(page, { auth, … })` with the sign-in check of `fakeApi` and a storage stand-in that records each `PUT`; test files written with `page.setInputFiles` from buffers):
  - The dashboard links to the images page; the page shows the empty text and "0 MB of 200 MB used".
  - A JPEG is picked: the request declares its name, type and size; the `PUT` carries the file's bytes; the image shows "Processing", then "Ready" with its thumbnail loaded (the browser test of the issue).
  - An SVG and a 21 MB file are refused with their reasons and no `PUT` is made; over quota → the quota message, no `PUT`.
  - A ready image with `isSoft` shows the warning; a rejected image shows its reason and no "Try again"; a `processing-failed` image shows "Try again", which sends the retry and shows the answer.
  - The storage `PUT` failing → "could not be uploaded", the picker usable again; the server unreachable → the same.
  - A file name with `MARKUP` is shown as text (`expectNoScriptRan`).
  - A refusal of the sign-in on a media request goes through the creator area's renewal (as in 010's tests).
  Files: `apps/web/src/enums/upload-step.ts`, `apps/web/src/enums/index.ts`, `apps/web/src/creator-studio/image-upload.ts`, `useImageUpload.ts`, `ImagesPage.tsx`, `ImageCard.tsx`, `CreatorPages.tsx`, `Dashboard.tsx`, `apps/web/src/locales/en.json`, `tests/e2e/media-support.ts`, `tests/e2e/images.spec.ts`, `tests/web/image-upload.test.ts`. FR-023 is held by the existing `tests/e2e/sign-in.spec.ts` (spec 009 FR-009: the visitor page loads no script of the creator pages, whose chunk the new components join).
  FR-018 to FR-023 · SC-005 · AC-14 (workflow 2, the upload)

## Mapping to the issue

| Issue criterion | Tasks |
|---|---|
| JPEG/PNG/WebP up to 20 MB and 50 MP; straight to storage | T001, T002, T004, T006, T008 |
| Real type, size, dimensions; three copies | T001, T002, T006 |
| < 1200 rejected; 1200–2047 warned | T001, T002, T008 |
| Other type, over limits, mismatch → rejected with a reason | T001, T002, T006, T008 |
| Fails or > 10 min → failed, partial copies never shown, retry | T001, T005, T006, T008 |
| Only processed images usable; never changes; new image on replace | T001, T005, T006 |
| 200 MB quota refused before it starts | T001, T005, T008 |
| Another creator's image refused | T001, T005, T006 |
| One image at a time | T002, T006 |
| Memory test, 50 MP, 350 MB | T003 |
| Visitor page reads copies, cached for ever | T004 |
| A browser test uploads an image | T008 |
