# Plan 012 — `audio-upload`

Spec: [spec.md](./spec.md). Technologies from HLD §11 only: React, TypeScript, Vite, i18next, TanStack Query, Node.js (its built-in `worker_threads`), Fastify (ESM), Zod, PostgreSQL with Drizzle ORM and Drizzle Kit, Supabase Storage through its S3 API (the AWS SDK of 011), music-metadata, Vitest, Playwright.

New external package (details under "Dependencies"): `music-metadata` (decided by the lead: HLD §11 lists it).

## Approach

012 builds on 011's media code instead of copying it: the rules every media file shares (states, the 10 minutes, retry, ownership, the quota, settling uploads that never came) get kind-neutral names first (T001), then take a kind. What differs per kind is the upload limits, the checks of the stored file, what processing writes, and the answer's shape.

### Layout

```text
packages/contracts/src/
├── media.ts                        # + AUDIO_MAX_BYTES, AUDIO_MAX_DURATION_MS, the audio types of the API; renamed fault codes
└── enums/                          # ImageFault → MediaFault, ImageFailure → MediaFailure (+ TooLong); + AudioType,
                                    #   AudioVariant; MediaKind moved here from apps/api/src/enums
packages/domain/src/media.ts        # kind-neutral names; decideUploadRequest by kind; checkAudio; the kind in read/use rules
apps/api/
├── package.json                    # + music-metadata
├── drizzle/0004_<name>.sql         # media_assets takes audio, made by `pnpm db:generate`
└── src/
    ├── database/schema.ts          # media_assets: + duration_ms; checks from the widened enums
    └── media/
        ├── measure-audio-worker.ts # runs in a worker thread: music-metadata over the bytes and, for M4A, our sample-table reader; posts plain facts back
        ├── measure-audio.ts        # measureAudio({ original, timeLeftMs }): the worker, its memory limit and deadline
        ├── process-audio.ts        # processAudio({ original, declaredType, usedBytesOthers, timeLeftMs }): checkAudio
        ├── storage.ts              # writeCopy takes the copy's content type
        ├── media.ts                # the store takes a kind; finish stores an audio result
        ├── media-schemas.ts        # one upload request schema for both kinds
        └── routes.ts               # one set of routes per kind, sharing the confirm/retry flow
supabase/config.toml                # media-original also allows audio/mpeg and audio/mp4
apps/web/src/
├── enums/studio-view.ts            # + StudioView.Audio
├── creator-studio/
│   ├── studio-view.ts              # + AUDIO_PATH → StudioView.Audio
│   ├── media-api.ts                # the audio requests, query and mutations beside the images'
│   ├── audio-type.ts               # audioTypeOf(file): the AudioType from the browser's type or the extension
│   ├── useMediaUpload.ts           # useImageUpload made kind-neutral (the upload steps of image-upload.ts are already)
│   ├── AudioPage.tsx, AudioCard.tsx
│   ├── CreatorArea.tsx, Dashboard.tsx
└── locales/en.json                 # + studio.audio.*, audioFailure.*, audioFault.*
tests/
├── audio.ts                        # sample files: mp3Of, m4aOf, wavOf, and the repo's reference narration
├── domain/media.test.ts            # + the audio rules
├── api/                            # measure-audio, process-audio, media-routes (audio), media-schemas
├── integration/                    # audio-memory (FR-008), storage, media-store, media (audio)
├── web/                            # studio-view, page, media-api, audio-type
└── e2e/audio.spec.ts               # + media-support.ts serving the audio routes
```

### T001 — kind-neutral names (no behaviour change)

Renamed, each in place with its users; no value, rule or text changes: `ImageFault` → `MediaFault` (file `media-fault.ts`), `ImageFailure` → `MediaFailure` (`media-failure.ts`), `IMAGE_FAULT_STATUS_CODES` → `MEDIA_FAULT_STATUS_CODES`, `ImageRefused` → `MediaRefused`; in `domain`: `StoredImage` → `StoredMedia`, `ImageRequest` → `MediaRequest`, `ImageDecision` → `MediaDecision`, `ImageState` → `MediaState`, `decideImageRead` → `decideMediaRead`. `MediaKind` moves from `apps/api/src/enums/media-kind.ts` to `packages/contracts/src/enums/media-kind.ts` (the domain needs it in T002). The website's texts keep their keys (`imageFault.*`, `imageFailure.*`). The existing tests pin the behaviour; they change only in the names they import.

### Contracts (T002)

- Enums: `AudioType` (`Mpeg = "audio/mpeg"`, `Mp4 = "audio/mp4"`); `AudioVariant` (`Audio = "audio"`, HLD §9.2); `MediaKind` (`packages/contracts/src/enums/media-kind.ts` since T001) gains `Audio = "audio"`; `MediaFailure` gains `TooLong = "too-long"`. `MediaKind` and `MediaFailure` feed the table's checks (`sqlValuesOf`), so the table changes and its migration come in the same task (below), and no commit holds a schema that differs from `apps/api/drizzle/`.
- `media.ts`: `AUDIO_MAX_BYTES = 20 * 1024 * 1024`, `AUDIO_MAX_DURATION_MS = 300_000`. Types: `AudioUploadRequest = { fileName; type: AudioType; size }`; `AudioCopy = { url }`; `MediaAudio = { id; fileName; status: MediaStatus; failure: MediaFailure | null; durationMs: number | null; variants: Record<AudioVariant, AudioCopy> | null; createdAt }` (`durationMs` and `variants` only when ready, FR-011, FR-013); `AudioUpload = { audio: MediaAudio; upload: { url; headers } }`; `AudioLibrary = { audio: MediaAudio[]; usedBytes; quotaBytes }`. The fault codes and statuses are the media ones of T001.

### Domain (T002; pure, test-first; security-sensitive)

- `StoredMedia` gains `kind: MediaKind`.
- `decideMediaRead({ stored, creatorId, kind })`, `decideProcessing({ …, kind })`, `decideUse({ …, kind })`: no row, another owner, **or another kind** → `NotFound` (FR-012, FR-013); the rest unchanged.
- `decideUploadRequest({ kind, request, usedBytes })`: the type and size limit from `UPLOAD_LIMITS` (`satisfies Record<MediaKind, { types: readonly string[]; maxBytes: number; copiesBytesOf: (size: number) => number }>`); the order and faults of 011 (type, whole size, size limit, quota). The quota check is `usedBytes + size + copiesBytesOf(size) > STORAGE_QUOTA_BYTES`: an audio file needs room for its original and its public copy of the same size (`copiesBytesOf` gives `size`); an image's copies are not known before processing (`0`, unchanged from 011, whose known limit it stays) (FR-001, FR-009).
- `checkAudio({ declaredType, size, format, durationMs, usedBytesOthers })`, FR-003's order: `size > AUDIO_MAX_BYTES` → `TooLarge`; `format` undefined → `Unreadable`; not an `AudioType` → `UnsupportedType`; other than `declaredType` → `TypeMismatch`; `durationMs` undefined, not an integer, or below 1 → `Unreadable`; above `AUDIO_MAX_DURATION_MS` → `TooLong`; `usedBytesOthers + 2 × size > STORAGE_QUOTA_BYTES` (the original and its copy) → `OverQuota`; else `{ isAllowed: true }`.
- `durationMsOf(seconds)`: whole milliseconds, rounded to the nearest; `undefined` for a length that is not a finite number above 0 (FR-005).
- `usedBytesOf`, `statusAt`, `isUploadOver`: unchanged, over every kind (FR-009). A pending audio file counts its declared size once, as an image; room for its copy is asked at the request and checked again at the confirm, so a second request between them can take that room and the confirm then rejects the file `over-quota` (spec, FR-009).

### The M4A sample length (T003; FR-003, FR-005, FR-008)

The owner chose, on #25 (2026-12-23), that an M4A's length is what its samples add up to, never the number its header states (music-metadata 13.0 gives the header's `mdhd` length and reads the sample table only without one: `MP4Parser.calculateTrackTiming`). The reader is our own code, with no package and no I/O, exported from `measure-audio-worker.ts`, so it runs inside the worker with its memory limit and the attempt's deadline (as the owner's option (a) says). The file's thread entry runs only when it is loaded as a worker (`isMainThread` false), so the unit tests import `m4aSampleSecondsOf` from it in the main thread, where it counts for coverage; like the rest of the file it is TypeScript that Node erases (no enum: the box names are the format's own codes, plain strings):

- `m4aSampleSecondsOf(bytes: Uint8Array)` → seconds, or `undefined` when the file is not one it can read. It walks the MPEG-4 boxes with a `DataView` over the given bytes: a 32-bit size, a 64-bit size (`size` 1), or 0 (to the end of its parent); a box shorter than its header, or running past its parent or the file, → `undefined`. It goes down only into the boxes on the way (`moov` → `trak` → `mdia` → `minf` → `stbl`), so its depth is fixed, and every other box is stepped over by its size, so the walk is linear in the file's size.
- Exactly one `moov` and no `mvex` in it (a fragmented file keeps its samples outside the sample table) and exactly one track whose `hdlr` names `soun`; otherwise `undefined` (FR-003, unreadable; a video track is already `unsupported-type` by the reader in the worker).
- From that track: `mdhd` (version 0, a 32-bit duration, or 1, a 64-bit one; another version → `undefined`) gives the timescale (above 0) and the header's duration; `stsd` gives the sample rate of its one `mp4a` entry (above 0; no `mp4a` entry → `undefined`); `stts` gives the samples: the sum of `sample_count × sample_delta` over its entries (as `BigInt`, so no sum overflows) and the number of samples; `stsz` gives its own sample count. No samples, an entry count that runs past its box, or two sample counts that differ → `undefined`.
- Each sample is one AAC frame, which decodes to 1,024 audio samples (2,048 for HE-AAC): so every delta but the last sample's MUST be one frame, the same for the whole track, `delta × sample rate = frame × timescale` with `frame` 1,024 or 2,048, and the last sample's delta at most that frame (an encoder may end on a shorter one). Another delta → `undefined`: the deltas are as untrusted as the header, and a table that gives each frame 1 tick would otherwise state a length a thousand times shorter than the audio (spec review round 2). So the samples' sum is the frames' length.
- A header duration that differs from the samples' sum by more than one frame's delta → `undefined` (FR-005: "more than one audio frame"); otherwise the samples' sum divided by the timescale. An edit list (`elst`), and the lengths in `mvhd` and `tkhd`, are not read: the samples are what the file holds.
- Memory and time (FR-008): it reads in place and keeps a few numbers per track, never a value per entry, so the worst file is the largest sample table that fits in 20 MB (about 2.6 million `stts` entries), read in well under a second; the worker's memory limit and deadline bound it as well.

### Measuring (T004, T005; FR-003, FR-005, FR-006, FR-008)

- `measure-audio-worker.ts` runs in a `Worker` (`node:worker_threads`): it receives a copy of the file's bytes (posted as `workerData`, a structured clone: the caller's buffer stays whole, because the public copy is written from it, and a `Buffer` may be a slice of a larger pooled `ArrayBuffer` that could not be transferred safely; the copy, up to 20 MiB, is inside the 350 MB of FR-008), calls music-metadata's `parseBuffer(bytes, undefined, { duration: true, skipCovers: true })` with no type hint (the content decides), and posts back plain facts: `{ codec, container, duration, hasVideo, sampleSeconds }` (`sampleSeconds`: `m4aSampleSecondsOf(bytes)` when the codec begins `MPEG-4/AAC` and there is no video, else absent), or `{ errorName }` when the reader throws. It imports only `music-metadata` and `node:worker_threads`, and uses only TypeScript that Node erases (no enum, no parameter property), because Node 24 runs it as TypeScript itself: no build step, under `tsx`, Vitest and the server alike (trial, `notes.md`).
- `measureAudio({ original, timeLeftMs })` starts one worker per file with `resourceLimits: { maxOldGenerationSizeMb: 48 }` (`AUDIO_READER_HEAP_MB`), and gives `{ format, durationMs }`:
  - `format`: `AudioType.Mpeg` when the codec is MPEG layer III (`MPEG 1 Layer 3`, `MPEG 2 Layer 3`, `MPEG 2.5 Layer 3`) in the MPEG container; `AudioType.Mp4` when the codec begins `MPEG-4/AAC` and there is no video; another recognised content (WAV, FLAC, Ogg, ALAC, video, an image: `UnsupportedFileTypeError`) → its name as a plain string (so `checkAudio` answers `UnsupportedType`); content no reader recognises (`CouldNotDetermineFileTypeError`, a reader's content error), and a worker that runs out of its memory (`ERR_WORKER_OUT_OF_MEMORY`) → `undefined` (`Unreadable`).
  - `durationMs`: for MP3, `durationMsOf(duration)`, the worker's scan of every frame; for M4A, `durationMsOf(sampleSeconds)`, the samples' length (above), never the worker's `duration` (music-metadata's header length). An M4A the sample reader cannot read has no length, so `checkAudio` answers `Unreadable`.
  - No time left before it starts → it throws; when the deadline passes, the worker is terminated and it throws (FR-006, `processing-failed`); any other worker error (the reader cannot load) throws.
- `processAudio({ original, declaredType, usedBytesOthers, timeLeftMs })`: the size check comes first, then `measureAudio`, then `checkAudio`; returns `{ failure }` or `{ durationMs }`. A file over 20 MB is never handed to the reader.
- Memory (FR-008, T005): `tests/integration/audio-memory.test.ts` starts a child Node process (`runTsx`) that builds the worst file found while planning (two MPEG frames, then 20 MiB of `0xFF` bytes) and a valid 20 MiB MP3, runs `processAudio` on each as the server does, sampling `process.memoryUsage().rss` every 20 ms, and prints the peak and the time; the test fails when the worst file is not `unreadable`, when the peak exceeds 350 MB, or when either takes longer than 60 seconds (well within the 10 minutes; the trial: 3 s and 0.7 s). In `pnpm test:integration`, as 011's image measurement.
- HLD §9.2, the `audio` row, says the length is measured with music-metadata; T004 changes it to say MP3 is measured by music-metadata scanning every frame and M4A from its sample table by our own reader (CLAUDE.md §1; the owner allowed the change in this PR, `notes.md` "Hand-over"). The merge gate refuses a PR that changes `docs/`, so the owner merges 012.
- Coverage: the worker's thread entry runs in a thread that `@vitest/coverage-v8` does not follow; `measure-audio.ts`'s tests run it (every answer above has a test), and `notes.md` records those lines as run only in the worker. `m4aSampleSecondsOf` is covered by its own tests in the main thread.

### Storage (T007; FR-002, FR-016)

- `supabase/config.toml`: `media-original` also allows `audio/mpeg` and `audio/mp4` (still 20 MiB); a local Supabase already running takes it with `pnpm exec supabase seed buckets` (README, as in 011); the integration global setup's bucket check also checks that an audio type is allowed and stops with that message.
- `writeCopy({ key, body, type, abortSignal })`: the copy's content type is given (`image/webp` for an image copy, the real `AudioType` for audio); cache control unchanged.
- Keys: original `<creator id>/<file id>` in `media-original`, as images; the public copy `audio/<random uuid>/audio.<mp3|m4a>` in `media-public` (a new uuid per attempt).

### The table (T002; FR-009, FR-014)

Migration made by `pnpm db:generate` from the schema: `media_assets` gains `duration_ms integer`; the checks built from the enums widen (`kind`, `declared_type` with `AudioType`, `failure` with `TooLong`); `declared_size between 1 and` the larger of the two limits (both 20 MiB); a new check: `duration_ms is not null` exactly when `kind = 'audio' and status = 'ready'`; another: `width`, `height` stay null for audio. `variants` of a ready audio file holds `{ "audio": { "key": … } }` (HLD §8.1 `variants`, §9.2 the `audio` variant) and `variants_size` its size. Existing rows are images and keep every value. The table's checks are tested in T002 (`tests/integration/media-store.test.ts`, its check section).

### The store (T008; FR-006 to FR-014)

`mediaStore(database)`, every function given the creator's id and now the kind:

- `list(creatorId, kind, now)`: the creator's files of that kind, newest first; `usedBytes` over every kind (FR-009, FR-011).
- `read(creatorId, kind, id, now)`, `beginProcessing(creatorId, kind, id, …)`: `decideMediaRead` / `decideProcessing` with the kind, so a file of the other kind is `NotFound` (FR-012).
- `requestUpload(creatorId, { kind, fileName, type, size }, now)`: as 011, under the lock on the creator's `users` row, with `decideUploadRequest({ kind, … })`; the quota counts every kind (FR-010).
- `pendingOver(creatorId, now)` and `settle(creatorId, id, now)`: every kind (an upload request of either kind settles both).
- `finish({ id, attempt, result, now })`: an audio result `{ size, durationMs, variants: { audio: { key } }, variantsSize }` sets `duration_ms`; images unchanged.
- It answers an audio file as `StoredMediaAudio` (`MediaAudio` with the copy's `key` in place of its `url`), an image as before.

### The routes (T009; FR-001 to FR-017)

`routes.ts` registers one set of routes per kind from one description per kind (`KIND_ROUTES`, `satisfies Record<MediaKind, …>`): its path (`/media/images`, `/media/audio`), its request schema (one schema, its `type` judged by the domain as now), how an attempt processes the original (`processImage` and its copies; `processAudio` and one `writeCopy` of the original's bytes with its real type), and how a stored file is answered (copies' keys to addresses with `publicUrlOf`). The confirm, retry, settle loop, deadline and queue are the 011 code, written once:

- `GET /media/audio` → 200 `AudioLibrary`; `POST /media/audio` → 201 `AudioUpload`; `GET /media/audio/:id` → 200 `MediaAudio`; `POST /media/audio/:id/confirm` and `/retry` → 200 `MediaAudio`. Faults as 011 (`MEDIA_FAULT_STATUS_CODES`, `sendRefusal`).
- `main.ts`: one `oneAtATime()` for both kinds (FR-015); nothing else changes.
- Every answer, image routes included, is unchanged for images.

### The website (T010, T011; FR-018 to FR-023)

- `studio-view.ts`: `AUDIO_PATH = /studio/audio` → `StudioView.Audio`.
- `media-api.ts`: `listAudio`, `requestAudioUpload`, `confirmAudio`, `retryAudio` with Zod schemas built from the contracts, through `requestWithFaults` with `MEDIA_FAULT_STATUS_CODES`; `uploadImageFile` becomes `uploadMediaFile` (it sends any file); with the page (T011) the `["audio"]` query and its mutations, through the same helpers as the images' (one `mediaMutationOf`, given the query key).
- `audio-type.ts`: `audioTypeOf({ type, name })` → `AudioType | undefined` from `BROWSER_AUDIO_TYPES` (`audio/mpeg`, `audio/mp3` → `Mpeg`; `audio/mp4`, `audio/x-m4a`, `audio/m4a` → `Mp4`), or, when `type` is empty, from the extension (`.mp3`, `.m4a`, any case).
- `useMediaUpload`: `useImageUpload` given the kind's requests, query key and type reader; the steps (`uploadStepOf`) are unchanged. `ImagesPage` uses it with the images' and keeps its behaviour.
- `AudioPage`: heading "Narration", "Upload narration" (`<input type="file" accept="audio/mpeg,audio/mp4,.mp3,.m4a">` with a visible label), the storage line, the refusal or failure of the last upload in `role="alert"`, the list (`AudioCard` each), the empty text, "cannot be loaded" with "Try again".
- `AudioCard`: the file name as text; the state word; the length as `m:ss` when ready (through i18next's formatting); the failure's words through `Record<MediaFailure, key>` (`audioFailure.*`; for the failures an audio file never gets, `too-many-pixels` and `too-small`, the `unreadable` text); "Try again" for `processing-failed`.
- `Dashboard`: a link "Narration" to `/studio/audio`.

### Tests

- Sample files (`tests/audio.ts`, new; the issue's "sample files"): `mp3Of({ bitRates, header? })` builds MPEG-1 layer III frames, one per bit rate given, with an optional first frame carrying a Xing or Info header and the frame count it claims; `m4aOf({ seconds, headerSeconds?, sampleDeltas?, hasVideo?, codec? })` builds an MPEG-4 file whose samples add up to that length, with a header that states `headerSeconds` (by default the same) (AAC, or Apple Lossless), and `boxOf(type, ...bodies)` builds one box, for the files the sample reader must refuse; `wavOf({ seconds })`; `REFERENCE_NARRATION` reads the repo's encoded MP3 (`apps/web/public/snapshots/media/the-chair-by-the-window-narration.mp3`, LAME, no length header, 54,988 ms). Built in memory; nothing new is committed but the helper.
- Unit: the domain rules (every limit at and one past; each kind against each rule; another kind `NotFound`); `m4aSampleSecondsOf` (a header that agrees, one frame off, more than one frame off in each direction; deltas that are not one frame; each `undefined` case above; the largest sample table within a second); `measureAudio` and `processAudio` on the samples (an MP3 of mixed bit rates without a header, exact; one whose header claims another length; the reference narration; an M4A; an M4A whose header states 60 s and whose samples run 1,800 s → `Unreadable`; 300,000 and 300,001 ms; WAV, an MP4 with video, an Apple Lossless M4A, a JPEG → `UnsupportedType`; random bytes → `Unreadable`; M4A declared MP3 → `TypeMismatch`; the worst file → `Unreadable`; no time left, and a deadline that passes while the worker runs → a throw); the schemas; the routes with `server.inject` and stubs (each audio route, each fault, kind isolation, the shared queue); the website's `studioViewOf`, `audioTypeOf`, `media-api.ts` with a stub `fetch`.
- Integration (local Supabase): storage (an audio `PUT` with `audio/mpeg` stored; a copy written with `audio/mpeg` served with that type, its cache control and CORS); the store (audio and images in one quota; kind isolation; `finish` with an audio result; the table's new checks); the routes in-process (request → `PUT` → confirm → ready for an MP3 and an M4A, the copy byte for byte the original; WAV and a too-long MP3 rejected; an image's id through the audio routes and back `not-found`; an image and audio confirmed at once processed one at a time); `audio-memory.test.ts`.
- Browser (Chromium): `fakeMedia` serves `/media/audio*` beside `/media/images*`. An MP3 uploaded and ready with its length (the issue's browser test); the request's declared type and size, the `PUT` body; a WAV refused before upload; a file the browser gives no type, named `.m4a`, declared M4A; over quota; a rejection's reason (too long); `processing-failed` and "Try again"; the storage `PUT` failing; a file name with markup shown as text; the dashboard link.

## Dependencies

| Package | Version | Published | For | Why the lead may decide it |
|---|---|---|---|---|
| `music-metadata` (`apps/api` dependency) | 13.0.4, the newest `minimumReleaseAge` allowed when this plan was written (2026-12-23 morning); 13.0.5 (2026-12-02T19:50Z) is allowed from about 19:50Z that day, and T004 installs the newest patch of 13.0 allowed on its day, recorded in `notes.md` | 2026-12-01 | the real type and exact length of an uploaded MP3 or M4A (FR-003, FR-005) | HLD §11 "Audio Metadata: music-metadata" (approved by the owner 2026-11-18). Its own project, github.com/Borewit/music-metadata, holds a `package.json` named `music-metadata`. `engines.node >= 22` (`.nvmrc` 24.22.1; HLD §11); ESM only; no peer dependencies; no install script. Trial: `notes.md`, "Trials while planning". Only `measure-audio-worker.ts` imports it. |

## Risks and known limits

- The worker's memory limit is a bound on the reader's heap, not on the whole process; the measurement of FR-008 checks the process's peak. A file stopped by the limit is rejected `unreadable`; a valid MP3 of 20 MiB measured within it in the trial.
- A worker starts per file (tens of milliseconds); files are processed one at a time, so at most one worker runs.
- The M4A sample reader parses untrusted files (inside the worker): every size it reads is checked against its parent and the file before use, its depth is fixed and it allocates nothing per entry; its tests include each malformed case of "The M4A sample length".
- An M4A whose frames are not 1,024 or 2,048 samples each, or whose last delta is longer than a frame, is refused `unreadable` even if it would play; the encoders of the supported browsers and of common recording apps write AAC frames of 1,024 samples.
- The stored length of an MP3 with an encoder's information frame is up to one frame longer than what plays (spec, Assumptions).
- Everything 011 lists under its known limits holds for audio too: a file whose upload never comes counts until it is settled; a rejected original keeps counting; the upload address works until it expires.
- The browser test uses stand-ins for the server and the storage; the integration tests hold the real chain (as 011).

## AC and FR coverage

AC-13 (`domain` tests). Every FR has a task in `tasks.md`.
