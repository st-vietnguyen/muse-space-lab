# Plan 011 — `image-upload`

Spec: [spec.md](./spec.md). Technologies from HLD §11 only: React, TypeScript, Vite, i18next, TanStack Query, Node.js, Fastify (ESM), Zod, PostgreSQL with Drizzle ORM and Drizzle Kit, Supabase Storage through its S3 API, sharp, Vitest, Playwright.

New external packages (details under "Dependencies"): `sharp` (decided by the lead: HLD §11 lists it); `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` for the S3 API of Supabase Storage (the owner's choice, 2026-12-16, `notes.md` "Hand-over": no package of Supabase's own speaks the S3 API).

## Approach

### Layout

```text
packages/contracts/src/
├── index.ts                        # + export * from media
├── media.ts                        # limits, the image types of the API, IMAGE_FAULT_STATUS_CODES
└── enums/                          # + MediaStatus, ImageType, ImageVariant, ImageFault, ImageFailure
packages/domain/src/
├── index.ts                        # + export * from media
└── media.ts                        # the pure rules: upload request, original's checks, copy sizes, states, quota, use
apps/api/
├── package.json                    # + sharp, @aws-sdk/client-s3, @aws-sdk/s3-request-presigner
├── drizzle/0003_<name>.sql         # the media_assets table, made by `pnpm db:generate`
└── src/
    ├── settings.ts                 # + the five storage settings
    ├── enums/setting-name.ts       # + their names
    ├── enums/media-kind.ts         # MediaKind (the `kind` column), exported through enums/index.ts
    ├── time.ts                     # MS_PER_SECOND, shared by media.ts and process-image.ts
    ├── main.ts                     # + storage, queue and media store wired into buildServer
    ├── server.ts                   # + media option, the media routes
    ├── database/schema.ts          # + mediaAssets
    ├── database/rows.ts            # Executor and foundRow, shared by the exhibitions and media stores (exhibitions/exhibitions.ts imports them)
    └── media/
        ├── storage.ts              # MediaStorage: upload address, size, read, write a copy, public address (S3 API)
        ├── process-image.ts        # processImage({ original, declaredType, usedBytesOthers, timeLeftMs }): the checks of the file and the three copies (sharp)
        ├── one-at-a-time.ts        # oneAtATime(): runs tasks in order, one at a time (FR-014)
        ├── media.ts                # mediaStore(database): list, read, pendingOver, settle, requestUpload, beginProcessing, finish (named as exhibitions/exhibitions.ts)
        ├── media-schemas.ts        # the body of an upload request, the image id
        └── routes.ts               # mediaRoutes({ store, storage, queue, now }): the five routes
scripts/
├── local-supabase.ts               # + the S3 address, region and keys of the local Supabase
└── with-local-supabase.ts          # + `--with-storage`: the storage settings, for `api:dev` only
package.json                        # api:dev passes --with-storage
supabase/config.toml                # + buckets media-original (private, 20 MiB, image types) and media-public (public)
apps/web/src/
├── enums/                          # + StudioView.Images; UploadStep, UploadEventKind
├── creator-studio/
│   ├── studio-view.ts              # + IMAGES_PATH → StudioView.Images
│   ├── media-api.ts                # the image requests with Zod checks, the library query, the mutations
│   ├── image-upload.ts             # uploadStepOf(state, event): the upload's steps, pure (unit-tested)
│   ├── useImageUpload.ts           # request → upload to storage → confirm; retry
│   ├── ImagesPage.tsx              # FR-018: picker, quota, list
│   ├── ImageCard.tsx               # one image: thumbnail, name, state, warning, reason, "Try again"
│   ├── api.ts                      # + handOverRefusal, shared by exhibitions-api.ts and media-api.ts
│   ├── CreatorArea.tsx             # + the images view
│   └── Dashboard.tsx               # + a link to the images page
└── locales/en.json                 # + studio.images.*, mediaStatus.*, imageFailure.*, imageFault.*
tests/
├── domain/media.test.ts            # unit, test-first
├── api/                            # unit: process-image, one-at-a-time, media-schemas, media routes (stub store and storage), settings
├── integration/
│   ├── media-support.ts            # images made through the store, a state or start time set by SQL, removal after a test
│   ├── storage.test.ts             # the S3 storage on the local Supabase
│   ├── media-store.test.ts         # the store on the local database
│   ├── media.test.ts               # the routes in-process with the real token check, storage and processing
│   └── image-memory.test.ts        # FR-015: the peak memory of a 50 MP image, in a child process
├── web/                            # unit: studio-view, page, media-api (stub fetch), image-upload
└── e2e/
    ├── media-support.ts            # fakeMedia(page, { auth, … }): the media routes and a storage stand-in
    └── images.spec.ts              # US1, US2 1, US3 4, FR-018 to FR-022
```

### Contracts

- Enums (one per file): `MediaStatus` (`pending`, `processing`, `ready`, `failed`); `ImageType` (`Jpeg = "image/jpeg"`, `Png = "image/png"`, `Webp = "image/webp"`); `ImageVariant` (`thumb`, `gallery`, `story`); `ImageFault`, the refusal of a request (`not-found`, `invalid`, `unsupported-type`, `too-large`, `over-quota`, `not-uploaded`, `already-processed`, `processing`, `not-retryable`, `not-ready`); `ImageFailure`, why a stored image failed (`not-uploaded`, `unsupported-type`, `type-mismatch`, `unreadable`, `too-large`, `too-many-pixels`, `too-small`, `over-quota`, `processing-failed`).
- `media.ts`: `IMAGE_MAX_BYTES = 20 * 1024 * 1024`, `IMAGE_MAX_PIXELS = 50_000_000`, `IMAGE_MIN_LONG_EDGE = 1200`, `IMAGE_SHARP_LONG_EDGE = 2048`, `VARIANT_LONG_EDGES` (`thumb` 400, `gallery` 2048, `story` 4096) `satisfies Record<ImageVariant, number>`, `STORAGE_QUOTA_BYTES = 200 * 1024 * 1024`, `FILE_NAME_MAX_LENGTH = 255`, `UPLOAD_EXPIRY_SECONDS = 900`, `UPLOAD_SETTLE_MARGIN_MS = 900_000`, `PROCESSING_TIMEOUT_MS = 600_000`. Types: `ImageUploadRequest = { fileName; type: ImageType; size }`; `ImageCopy = { url; width; height }`; `MediaImage = { id; fileName; status: MediaStatus; failure: ImageFailure | null; isSoft: boolean; width: number | null; height: number | null; variants: Record<ImageVariant, ImageCopy> | null; createdAt }` (variants only when ready, FR-012); `ImageUpload = { image: MediaImage; upload: { url; headers: Record<string, string> } }`; `ImageLibrary = { images: MediaImage[]; usedBytes; quotaBytes }`; `ImageRefused = { error: ImageFault }`; `IMAGE_FAULT_STATUS_CODES` (`not-found` 404, `invalid` 400, `unsupported-type` 415, `too-large` 413, `over-quota` 409, `not-uploaded` 409, `already-processed` 409, `processing` 409, `not-retryable` 409, `not-ready` 409) `satisfies Record<ImageFault, number>`.

### Domain (pure, test-first; security-sensitive)

`packages/domain/src/media.ts`, imports only `@musespace/contracts`:

- `StoredImage = { ownerId; status: MediaStatus; failure: ImageFailure | null; declaredSize; size: number | null; variantsSize; processingStartedAt: Date | null; uploadExpiresAt: Date; isDeleted?: never }` (no delete in 011).
- `statusAt(stored, now)`: `processing` started more than `PROCESSING_TIMEOUT_MS` ago → `{ status: failed, failure: processing-failed }`; else the stored status and failure (FR-006).
- `decideImageRead({ stored, creatorId })`: no row or another owner → `NotFound` (FR-011).
- `decideUploadRequest({ request, usedBytes })`: type not in `ImageType` → `UnsupportedType`; size not an integer ≥ 1 → `Invalid`; over `IMAGE_MAX_BYTES` → `TooLarge`; `usedBytes + size > STORAGE_QUOTA_BYTES` → `OverQuota` (FR-001, FR-008). The name's rules are the schema's.
- `decideProcessing({ stored, creatorId, now, isRetry })`: the read rule first; then by `statusAt`: ready → `AlreadyProcessed`; processing → `Processing`; pending: confirm allowed, retry `NotUploaded`; failed `processing-failed`: retry allowed, confirm `AlreadyProcessed`; failed for another reason → `NotRetryable` (FR-007).
- `checkOriginal({ declaredType, size, format, width, height, usedBytesOthers })`: in FR-003's order: `size > IMAGE_MAX_BYTES` → `TooLarge`; `format` undefined → `Unreadable`; not an `ImageType` → `UnsupportedType`; other than `declaredType` → `TypeMismatch`; `width * height > IMAGE_MAX_PIXELS` → `TooManyPixels`; long edge `< IMAGE_MIN_LONG_EDGE` → `TooSmall`; `usedBytesOthers + size > STORAGE_QUOTA_BYTES` → `OverQuota`; else `{ isAllowed: true, isSoft: longEdge < IMAGE_SHARP_LONG_EDGE }`. `format` is the type read from the content, as an `ImageType` or another string (`svg`, `gif`, …) mapped by the caller.
- `copySizeOf({ width, height, longEdge })`: the size of a copy fitted inside `longEdge`, never enlarged, rounded, at least 1 px (FR-004).
- `usedBytesOf(images)`: the quota count of FR-008: for every image but one failed `not-uploaded` (which counts 0), its `size`, or its `declaredSize` while `size` is null (pending whatever its expiry, and, as a net, a confirmed image whose size was not stored); plus `variantsSize` for ready ones.
- `isUploadOver(stored, now)`: pending and `uploadExpiresAt + UPLOAD_SETTLE_MARGIN_MS <= now`: the address no longer works, and an upload that started before its expiry, or one a storage clock behind the API's let in, has had 15 more minutes to land (spec review round 2). Before that, a missing file may still come.
- `decideUse({ stored, creatorId, now })`: the read rule first (`NotFound`); then `statusAt` ready → allowed, any other state → `NotReady` (FR-012; called by 013 to 016, not by a route of 011).

### Processing (FR-003 to FR-006, FR-014, FR-015)

- `processImage({ original: Buffer, declaredType, usedBytesOthers, timeLeftMs: () => number })` (one object: `checkOriginal` needs `usedBytesOthers`, and the size is `original.length`; `timeLeftMs` gives what is left of the attempt's deadline by the API's clock): `sharp(original, { limitInputPixels: false, failOn: "error", animated: false })`; `metadata()` gives the format, width, height, orientation (width and height swapped for orientations 5–8); a throw → `Unreadable`. Before the metadata and before each copy it reads `timeLeftMs()`: 0 or less → it throws, nothing more is read or decoded. Each copy sets `.timeout({ seconds: the time left in whole seconds, rounded down, at least 1 })` (sharp applies a timeout only to the copy pipeline, not to `metadata()`, and aborts once the whole seconds it has run reach it, so a timeout leaves up to 1 s of the deadline). A throw while a copy is made → `Unreadable` when `timeLeftMs()` then gives 1,000 ms or more; with less than 1,000 ms left it is thrown on, never `Unreadable` (a timeout is retryable, FR-006; a real decoding error this late is retried and rejected then). The checks are `checkOriginal` (the pixel check before any decode, so a 200-megapixel file is never decoded). Each copy: `.rotate()` (orientation), `.resize({ width, height, fit: "inside", withoutEnlargement: true })`, `.toColourspace("srgb")`, `.webp({ quality: 82 })` (metadata is dropped by default), one copy at a time, largest first, each `toBuffer()` released before the next. Returns `{ failure }` or `{ width, height, isSoft, copies: Record<ImageVariant, { body, width, height }> }`. `sharp.concurrency(1)` and `sharp.cache(false)` once at module load (memory).
- `oneAtATime()`: a promise chain; `run(task)` waits for the tasks before it, runs `task`, and passes on its result or error without breaking the chain (FR-014). One per server process, made in `main.ts`.
- One clock: the API's (`now()` given to `mediaRoutes`, passed into every store call and every domain rule). The database's `now()` is never compared with it; `processing_started_at` and `upload_expires_at` are written from the API's time.
- The confirm route, in this order: `read` (ownership, FR-011); a pending image: `sizeOf(originalKey)` before anything changes (a `sizeOf` that throws → 500 through the shared error handler, nothing changed: the image waits, FR-008; the same in the upload route's settle loop): no object and the image not among `pendingOver(creatorId, now)` (which filters with `isUploadOver`) → `not-uploaded`, nothing changed; no object and the image among them → `settle` marks it failed `not-uploaded` and the route answers it; then the store's `beginProcessing` (in a transaction: row `for update`, `decideProcessing`, then `status = processing`, `attempt = attempt + 1`, `processing_started_at = now`, and on a confirm `size` = the size `sizeOf` just measured, so a confirmed original counts its real size from the confirm on, FR-008), then `queue.run(...)`. The retry route: `beginProcessing` with `isRetry`, then `queue.run(...)`.
- The attempt has one deadline, `processing_started_at + PROCESSING_TIMEOUT_MS` (the wait in the queue counts, FR-014). Inside `queue.run`: no time left → `finish` with `processing-failed` at once; else an `AbortSignal.timeout(remaining)` given to every storage call (the SDK's `abortSignal`) and to `processImage` a `timeLeftMs` from the same deadline (it sets sharp's timeout before each step, above); the attempt reads the original, runs `processImage`, writes the three copies under `images/<random uuid>/<variant>.webp` in `media-public`, then the store's `finish({ id, attempt, result, now })`: one `update … where id and attempt and status = 'processing' and processing_started_at >= now - PROCESSING_TIMEOUT_MS` (a late or replaced attempt changes nothing, FR-006; at exactly 10 minutes the image is still answered processing by `statusAt`, so its result is stored). Any throw or abort inside → `finish` with `processing-failed`. So no attempt holds the queue past its own deadline. The route answers the image as the store then reads it (`statusAt`).
- Memory (FR-015): `tests/integration/image-memory.test.ts` starts a child Node process (`tsx`) that builds a 50,000,000-pixel JPEG of 15 to 20 MiB in memory (gaussian noise of spread 28 around grey, about 17.6 MiB: a smooth gradient compresses far below 15 MiB, full noise is 29 MB), then runs `processImage` on it as the server does, sampling `process.memoryUsage().rss` every 20 ms, and prints the peak; the test fails over 350 MB and writes the peak into its output. The trial while planning (sharp 0.35.5, Node 24.22.1, noise JPEG of 29 MB, 3 WebP copies): 287 MB peak. In `pnpm test:integration` (not the pre-push unit run: about 10 s and 300 MB).

### Storage (FR-002, FR-016)

- `MediaStorage` (interface) and `s3MediaStorage(settings)`, the only module that imports the S3 client:
  - `uploadAddressOf({ key, type, size, expirySeconds? })`: a presigned `PUT` into `media-original` for `expirySeconds` (`UPLOAD_EXPIRY_SECONDS` by default), with the content length signed (storage refuses another size: trial below), answered as `{ url, headers: { "content-type": type } }`.
  - `sizeOf(key, { abortSignal? })`: the stored size, or `undefined` when there is no object (`HeadObject`).
  - `readOriginal(key, { abortSignal? })`: the object's bytes.
  - `writeCopy({ key, body, abortSignal? })`: `PutObject` into `media-public`, `content-type: image/webp`, `cache-control: public, max-age=31536000, immutable`. The `abortSignal` of these three is passed to the SDK (`client.send(command, { abortSignal })`), so a call that never answers ends at the attempt's deadline.
  - `publicUrlOf(key)`: `MEDIA_PUBLIC_URL` + `/` + key.
- Keys: original `<creator id>/<image id>` in `media-original`; copies `images/<random uuid>/<variant>.webp` in `media-public` (a new uuid per attempt, so a failed attempt's files are never reused).
- Settings (`settings.ts`, required, read once; never logged, as `DATABASE_URL`): `STORAGE_S3_URL`, `STORAGE_S3_REGION`, `STORAGE_S3_ACCESS_KEY_ID`, `STORAGE_S3_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_URL`. The bucket names are constants (`media-original`, `media-public`, HLD §9.2). Local values: `scripts/local-supabase.ts` reads `STORAGE_S3_URL`, `S3_PROTOCOL_REGION`, `S3_PROTOCOL_ACCESS_KEY_ID`, `S3_PROTOCOL_ACCESS_KEY_SECRET` from `supabase status -o json`, and `with-local-supabase.ts --with-storage` passes them (only `api:dev` uses the flag: `web:dev` and the other commands never get the S3 keys, as 009's test of the script pins), with `MEDIA_PUBLIC_URL = <API_URL>/storage/v1/object/public/media-public`; the integration tests get them through `inject("localSupabase")`. The demo's values are the owner's (017).
- Buckets: `supabase/config.toml` declares `media-original` (`public = false`, `file_size_limit = "20MiB"`, `allowed_mime_types` the three types) and `media-public` (`public = true`); `supabase start` creates them (CI); a local Supabase already running gets them with `pnpm exec supabase seed buckets`, and the integration global setup stops with that message when either is missing.
- CORS and cache (trial, 2026-12-16, local Supabase of the pinned CLI): the S3 endpoint answers a preflight for `PUT` from `http://localhost:5173` with `access-control-allow-origin: *`, accepts the presigned `PUT` cross-origin, and refuses a body of another length (403 `SignatureDoesNotMatch`); a copy written with `CacheControl` is served from `/storage/v1/object/public/…` with that `cache-control` and `access-control-allow-origin: *`; the private bucket is not readable there (400). `storage.test.ts` pins all of this.
- The address is not one-use: a second `PUT` of the same length to it within its 15 minutes replaces the original, and storage ignores a signed `If-None-Match: *` (trial, 2026-12-16: the second `PUT` answered 200 and replaced the bytes). The owner accepted this (option (a), 2026-12-16, `notes.md` "Hand-over"; spec FR-013): nothing is built against it; the copies and the image's record never change. `storage.test.ts` pins what storage does with a second `PUT`.
- The S3 access key's id (never the secret) is part of every upload address the website receives (`X-Amz-Credential`), as with every presigned S3 address.

### The table (FR-008, FR-009, FR-013)

- `media_assets`: `id uuid pk default gen_random_uuid()`, `owner_id uuid not null references users(id)`, `kind text not null default 'image'` (check: `image` only until 012), `file_name text not null`, `declared_type text not null`, `declared_size integer not null`, `size integer` (real size, set on confirm), `status text not null default 'pending'`, `failure text`, `attempt integer not null default 0`, `processing_started_at timestamptz`, `upload_expires_at timestamptz not null`, `width integer`, `height integer`, `is_soft boolean not null default false`, `variants jsonb` (`Record<ImageVariant, { key, width, height }>`; addresses built from the key with `publicUrlOf`), `variants_size integer not null default 0`, `created_at timestamptz not null default now()`. Checks from the enums (`status`, `failure`, `declared_type`), `declared_size between 1 and IMAGE_MAX_BYTES`, `attempt >= 0`, `variants is not null` exactly when `status = 'ready'`, `processing_started_at is not null` when `status = 'processing'`; an index on `owner_id`. `.enableRLS()`, no policy (spec 008); the lockdown tests list every table already. Made by `pnpm db:generate`.

### The store (FR-006 to FR-011)

`mediaStore(database)`, every function given the creator's id first. It answers an image as `StoredMediaImage`: `MediaImage` with each copy's storage `key` in place of its `url` (the store stays free of storage); the routes (T006) map each key to its address with `publicUrlOf`.

- `list(creatorId, now)`: the creator's images, `created_at desc, id`, as `StoredMediaImage[]` through `statusAt`, and `usedBytes` (`usedBytesOf`).
- `read(creatorId, id, now)`: `decideImageRead`, then the image.
- `pendingOver(creatorId, now)`: the creator's pending images with `isUploadOver`; `settle(creatorId, id, now)`: marks the creator's pending image whose upload is over failed `not-uploaded` (conditional on owner, state and time). The upload route first settles: for each image of `pendingOver`, `sizeOf`; no object → `settle`; an object → left pending (FR-008).
- `requestUpload(creatorId, request, now)`: one transaction that locks the creator's `users` row `for update` (so two requests of one creator run one after the other, FR-009), counts `usedBytesOf`, asks `decideUploadRequest`, inserts the pending image with `upload_expires_at = now + 15 min`; answers the stored image or `{ fault }`.
- `beginProcessing(creatorId, id, { isRetry, now, size? })` (`size`: the original's real size, given on a confirm and stored; a retry keeps the stored size): the row `for update`, `decideProcessing`, then the update above; answers `{ attempt, declaredType, originalKey, usedBytesOthers }` or `{ fault }` (`usedBytesOthers` counted under the same lock on the user row).
- `finish({ id, attempt, result, now })` (one object, `.claude/rules/code-conventions.md`): the conditional update (compared with `now`, above); ready sets `size`, `width`, `height`, `is_soft`, `variants`, `variants_size`; failed sets `failure` (the size stays the one the confirm stored).
- Values reach it only through the route schemas; ids are checked as UUIDs first.

### The routes (FR-001 to FR-017)

`mediaRoutes({ store, storage, queue, now })`, a Fastify plugin behind the sign-in hook:

- `GET /media/images` → 200 `ImageLibrary`.
- `POST /media/images` → 201 `ImageUpload`; body through `imageUploadRequestSchema` (strict: `fileName` trimmed, 1 to `FILE_NAME_MAX_LENGTH`, no U+0000; `type` a string of at most 100 characters, judged by `decideUploadRequest`, so an unknown type is `unsupported-type`, not `invalid`; `size` `z.int().min(1)`). The upload address is made after the insert; a server error after the insert → 500 and the row stays pending, counted until it is settled (FR-008).
- `GET /media/images/:id` → 200 `MediaImage`.
- `POST /media/images/:id/confirm` → 200 `MediaImage` (ready or failed); no object: `not-uploaded` with the row pending until its upload is over, then the image failed `not-uploaded` (the confirm route above).
- `POST /media/images/:id/retry` → 200 `MediaImage`.
- A fault answers `IMAGE_FAULT_STATUS_CODES[fault]` with `{ error }` through `sendRefusal` (`refusal.ts`, 010); an `:id` that is not a UUID → `not-found` without the store. A body Fastify cannot read → 400 `{ error: "invalid" }` from the error handler of 010, unchanged: `ImageFault.Invalid` and `ExhibitionFault.Invalid` have the same value, and a unit test pins the media routes' answer against `ImageFault.Invalid`.
- `buildServer` gains the required `media` option (`{ store, storage, queue, now }`); `tests/api/support.ts` gets stubs that fail any call, for the existing callers.
- `main.ts`: `readSettings` gains the storage settings; builds `s3MediaStorage`, `oneAtATime()`, `mediaStore(connection.database)`.

### The website (FR-018 to FR-023)

- `studio-view.ts`: `IMAGES_PATH = /studio/images` → `StudioView.Images`; `pageOf` follows (it asks `studioViewOf`).
- `media-api.ts`: `listImages`, `requestImageUpload`, `uploadImageFile(upload, file)` (the `PUT` to the storage address with its headers; no token: it is not our server; it gives `UPLOADED`, `{ isUploaded: true }`, on a 2xx, and `{ isUnavailable: true }` for a refusal by the storage or no answer), `confirmImage`, `retryImage`; each checked with Zod schemas built from the contracts, results as in `exhibitions-api.ts` (data, `{ fault }`, `{ refusal }`, `{ isUnavailable }`) through `api.ts`'s shared `requestWithFaults` (given `IMAGE_FAULT_STATUS_CODES`; `exhibitions-api.ts` uses it with its own codes). With the page (T008): a refusal invalidates `["me"]` as 010 does, through `handOverRefusal`, moved from `exhibitions-api.ts` into `api.ts` so both use one; query `["images"]` (`imagesQueryOf`); the mutations (`imageUploadRequestOf`, `imageConfirmationOf`, `imageRetryOf`, one helper `imageMutationOf`) invalidate it when they end, so an image the request stored shows as waiting after a failed upload.
- `useImageUpload`: one upload at a time on the page: the step (`UploadStep`: `Idle`, `Requesting`, `Uploading`, `Processing`, `Refused`, `Failed`), the refusal's `ImageFault`; the file picker is disabled while a step runs; retry is a mutation per image. `uploadStepOf` takes events `{ kind: UploadEventKind, result }`; the state is `{ step }`, with `fault` when `Refused`; an answer that belongs to another step changes nothing; the confirm's image or fault → `Idle`, its refusal or no answer → `Failed`. A file whose type is not an `ImageType` (read with `z.enum(ImageType)`) is refused `unsupported-type` by the page without a request, since the request's `type` is an `ImageType`; the server's own check is unchanged. The images whose confirm or retry is on its way (the pending mutations' variables) are shown as processing until the answer.
- `ImagesPage`: heading, "Upload an image" (`<input type="file" accept="image/jpeg,image/png,image/webp">` with a visible label), the storage line ("12.4 MB of 200 MB used", numbers through i18next's formatting), the refusal or failure of the last upload in `role="alert"` (no status line while it runs: the picker is disabled and the image's list item shows its state), the list (`ImageCard` each), the empty text, "cannot be loaded" with "Try again" (`UnavailableNotice`).
- `ImageCard`: the thumbnail (`<img src={variants.thumb.url} alt="">`, the file name is the text beside it) when ready; the file name as text (FR-022); the state word through `Record<MediaStatus, key>`; the warning when `isSoft`; the failure's words through `Record<ImageFailure, key>`; "Try again" for `processing-failed`.
- `Dashboard`: a link "Images" to `/studio/images`.
- Every text a key of `en.json`; lookups typed `Record<Enum, …>` (`.claude/rules/`).

### Tests

- Unit: the domain rules (every limit at and one past it; each state and kind of request; another owner, an id differing in case; the 10 minutes at exactly 600,000 ms and one past; the quota count with expired and unexpired pending images); `processImage` on images generated in the test with sharp (each type, SVG, GIF, a PNG named JPEG, random bytes, 1199/1200/2047/2048 px long edges, a portrait with orientation 6, a CMYK JPEG, an animated WebP, a 50,000,001-pixel header without decoding it; copy sizes and format, no EXIF in the copies); `oneAtATime` (order, never two at once, an error does not stop the next); the schemas; the routes with `server.inject` and stubs (statuses and bodies; no store call for a malformed id or a refused sign-in; a confirm answered `not-uploaded` when the storage finds nothing); the settings; the website's `studioViewOf`, `pageOf`, and `media-api.ts` with a stub `fetch`.
- Integration (local Supabase): `storage.test.ts` (the trial's facts, a second `PUT` to one address); `media-store.test.ts` (list order and owner filter, the quota count with pending images counted after their expiry, `pendingOver` and `settle` (an image whose upload is not over, also one just past its expiry, or already confirmed, is not settled), two requests at once under the quota limit: one refused, `beginProcessing` and `finish` with a stale attempt, a start time set 10 minutes back by SQL answered failed and its late `finish` ignored, another owner's image `not-found` and unchanged); `media.test.ts` (in-process with the real token check: request, `PUT` with `fetch` to the address, confirm → ready, the three copies readable with their `cache-control` and CORS header and the right sizes; an SVG and a too-small image rejected; the second creator's every request answered `not-found`; five confirms at once processed one at a time, observed by a queue that records overlaps); `image-memory.test.ts`.
- Browser (Chromium): `fakeMedia` answers `/media/images*` from an in-memory list per creator with the sign-in check of `fakeApi`, and a storage stand-in (`page.route` on a fake storage origin) that records each `PUT`; thumbnails served from a small fixture made in the test. Covered: a JPEG uploaded and ready with its thumbnail (the browser test of the issue), the request's declared type and size, the `PUT` body's length; an SVG refused before upload; over quota refused before upload; a soft image's warning; a rejection's reason; `processing-failed` and "Try again"; the storage `PUT` failing; a file name with markup shown as text; the dashboard link.

## Dependencies

| Package | Version | Published | For | Why the lead may decide it |
|---|---|---|---|---|
| `sharp` (`apps/api` dependency; root `devDependencies` for the test images) | 0.35.5 | 2026-09-27 | decoding, checks and copies (FR-003, FR-004) | HLD §11 "Image Processing: sharp". Its own project, github.com/lovell/sharp (linked from sharp.pixelplumbing.com), holds a `package.json` named `sharp`; its prebuilt `@img/sharp-*` packages are published from the same repository (`npm/`). `engines.node >= 20.9.0` (`.nvmrc` 24.22.1); no peer dependencies; no install script in 0.35, so no build approval is needed. Trial: installed in the scratchpad with the repo's `pnpm-workspace.yaml` and `.npmrc`, a 50 MP image processed (above). |
| `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` (`apps/api` dependencies) | exactly 3.1177.0, as the owner approved (3.1178.0 becomes allowed later on 2026-12-16; a newer version is asked again) | 2026-11-24 | presigned upload, `HeadObject`, `GetObject`, `PutObject` with headers (FR-002, FR-016) | Not the lead's: HLD §11 lists "Supabase Storage (S3 API)", and no package of Supabase's own speaks the S3 API. The owner's choice (2026-12-16, `notes.md` "Hand-over"). Their repository, github.com/aws/aws-sdk-js-v3, holds both names. `engines.node >= 20.0.0`; no peer dependencies. Trial: against the local Supabase (`notes.md`, "Trials while planning"). Only `storage.ts` imports them. |

## Risks and known limits

- A request whose upload never comes is settled as failed `not-uploaded` at the creator's next upload request or confirm, 30 minutes after it was made at the earliest; until then it counts against the quota. Its row stays (no cleanup in this release).
- A rejected original keeps counting against the quota (spec, Assumptions).
- The memory measured is the child process's; the demo host's baseline (Fastify, the database pool) comes on top. The demo host is checked by the owner at 017.
- Processing holds the confirm request open (ADR-012); a 50 MP image took a few seconds in the trial. The page waits for the answer; if it gives up, processing goes on and the list shows the result.
- The browser test uses stand-ins for the server and the storage; the integration tests hold the real chain (as 009 and 010).

## AC and FR coverage

AC-01 (part: a creator's images, for the artworks of 013), AC-13 (`domain` tests), AC-14 (HLD §13.3 workflow 2, the upload part). Every FR has a task in `tasks.md`.
