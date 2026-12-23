# Tasks 012 — `audio-upload`

Plan: [plan.md](./plan.md). One commit per task (`T00X: ...`). Each task follows CLAUDE.md §2 Implement in the feature lane: tests first (reviewed), then code (reviewed), then commit. Tasks run in order.

The first commit on branch `012-audio-upload` holds `spec.md`, `plan.md`, this file and `notes.md`.

AC: AC-13 (`domain` tests). ROADMAP row 012 names no AC of its own; the browser test of T011 follows ROADMAP "Feature shape" (each user-visible flow adds its Playwright scenario). Each task lists its FRs; the table at the end maps the issue's criteria.

Existing test helpers, looked for in `tests/` (`grep` of the support files' exports):

- Unit, `apps/api`: `SIGNED_IN_USER_ID`, `authenticateGiving`, `mediaStoreWith`, `mediaStorageWith`, `mediaWith`, `AUTHORIZATION`, `JSON_TYPE`, `send`, `sendRaw`, `callCountOf`, `resolvingFault`, `unreadableBodiesOf` in `tests/api/support.ts`.
- Unit, pure: `deepFreeze` in `tests/deep-freeze.ts`.
- Test files: `imageOf`, `svgOf`, `jpegClaiming` in `tests/images.ts` (images only; nothing builds audio yet).
- Child processes: `ROOT`, `environmentWith`, `runTsx`, `startTsx`, `holdPort` in `tests/support/processes.ts`; the image measurement `tests/integration/image-memory.test.ts` with its child `measure-image-memory.ts` (the model for T005).
- Integration: `useLocalDatabase` in `tests/integration/support.ts`; `NEW_IMAGE`, `READY_VARIANTS`, `storedTimeOf`, `useMediaCreators`, `requestImage`, `markProcessing`, `markReady`, `markFailed`, `setUploadExpiry`, `storedImageRowOf`, `removeStoredFiles` in `tests/integration/media-support.ts`; `CHECK_VIOLATION_CODE`, `useSignedInCreators`, `answerOf`, `utcTime`, `isoTimeOf` in `tests/integration/exhibition-support.ts`; `inject("localSupabase")` from `tests/integration/global-setup.ts`.
- Website, unit: `jsonAnswer`, `stubFetch`, `sentRequestOf`, `sessionWith` in `tests/web/support.ts`.
- Browser: `fakeMedia`, `standInImage`, `signInWithImages`, `openImagesPage`, `pickerOf`, `pickFile`, `imageItemOf`, `STORAGE_ORIGIN`, `QUOTA_BYTES` in `tests/e2e/media-support.ts`; `fakeAuth`, `fakeApi`, `callsTo`, `STUDIO_URL` in `tests/e2e/auth-support.ts`; `requestsTo` in `tests/e2e/exhibition-support.ts`; `MARKUP`, `expectNoScriptRan` in `tests/e2e/support.ts`.

A helper this feature writes for more than one test file goes into the support file of its folder above, or into `tests/audio.ts` (new: the audio sample files, used by unit and integration tests), never into a second file. `tests/integration/support.ts` is not changed (it differs from `.claude/rules/`, 009 "Outside this feature"). `tests/` may not import `postgres` or `drizzle-orm` (rule `db-only-api`).

Older code that differs from `.claude/rules/` in a file this feature changes: `tests/integration/storage.test.ts` writes out the storage clean-up that `removeStoredFiles` now holds (011 "Outside this feature"): T006. No other file this feature changes is on the "Process backlog" list.

## US1, US2 — The rules

- [x] **T001** `logic` Kind-neutral names for the media rules 011 built. No behaviour changes. Security-sensitive (permissions, quota): the rules are renamed, not changed.
  Tests: none new. The existing tests pin the behaviour and change only in the names they import (`tests/domain/media.test.ts`, `tests/api/process-image.test.ts`, `tests/api/media-routes.test.ts`, `tests/integration/media-support.ts`, `media-store.test.ts`, `media.test.ts`, `tests/web/media-api.test.ts`, `tests/web/image-upload.test.ts`); they pass before and after, which is the reason given (CLAUDE.md §2 Implement step 1). The tests review checks that each change in them is a name.
  Files: `packages/contracts/src/enums/image-fault.ts` → `media-fault.ts`, `image-failure.ts` → `media-failure.ts`, `packages/contracts/src/enums/media-kind.ts` (moved from `apps/api/src/enums/media-kind.ts`), `packages/contracts/src/enums/index.ts`, `packages/contracts/src/media.ts`, `packages/domain/src/media.ts`, `apps/api/src/enums/index.ts`, `apps/api/src/database/schema.ts`, `apps/api/src/media/media.ts`, `routes.ts`, `process-image.ts`, `apps/web/src/creator-studio/media-api.ts`, `image-upload.ts`, `useImageUpload.ts`, `ImagesPage.tsx`, `ImageCard.tsx`, and the tests above
  FR-012 (the names the audio rules share) · AC-13

- [x] **T002** `logic` The audio contracts, the domain rules by kind, and the table that takes audio. Security-sensitive (permissions, quota, a migration). The table comes here because `MediaKind` and `MediaFailure` feed its checks: no commit holds a schema that differs from its migrations.
  Tests (`tests/domain/media.test.ts`, unit, written first; `deepFreeze` on the inputs):
  - `decideUploadRequest` with `kind`: audio allowed for each `AudioType` at 1 byte and at exactly `AUDIO_MAX_BYTES` (with room for twice its size), `TooLarge` one byte over; `UnsupportedType` for `audio/wav`, `audio/x-wav`, `audio/x-m4a` (the page maps it, the server does not), `image/jpeg` as audio, `audio/mpeg` as an image, `""`; `Invalid` for 0, a negative and a fractional size; audio `OverQuota` when `usedBytes + 2 × size` is one byte over the quota, allowed at exactly it (so a file that fits once but not twice is refused); an image still counts its size once. The image cases of 011 still pass with `kind: Image`.
  - `checkAudio`: each failure in FR-003's order (too large and WAV is `TooLarge`; WAV and too long is `UnsupportedType`; M4A declared MP3 and too long is `TypeMismatch`), `Unreadable` for no format and for a length that is missing, 0 or not an integer; `TooLong` at 300,001 ms, allowed at 300,000 and at 1; `OverQuota` when `usedBytesOthers + 2 × size` is one byte over the quota, allowed at exactly it.
  - `durationMsOf`: 26.1224489… s → 26,122; 0.001 s → 1; 0.0004 s (rounds to 0) → `undefined`; 300.0004 s → 300,000; 300.0006 s → 300,001; `NaN`, `Infinity`, 0, a negative and `undefined` → `undefined`.
  - `decideMediaRead`, `decideProcessing`, `decideUse` with `kind`: a file of the other kind is `NotFound` in every state, for its owner too, never another fault; the owner's file of the right kind answers as in 011 (each state, confirm and retry); `decideUse` allows only the owner's ready file of the asked kind.
  - `usedBytesOf` over images and audio together: a ready audio file counts its size and its copy; a pending one its declared size.
  - Each result is exactly `{ isAllowed: true }`, `{ fault }` or `{ failure }`, nothing more.
  Tests (`tests/integration/media-store.test.ts`, its section on the table's checks; `useLocalDatabase`, `CHECK_VIOLATION_CODE`): the checks refuse a ready audio row without `duration_ms`, an image row with one, an audio row with a width or height, an unknown kind, an unknown declared type and an unknown failure; they accept an audio row in each state and a ready one with `duration_ms` and the `audio` variant; the image rows of 011's tests are unchanged; the lockdown and migration tests pass with the new migration.
  Files: `packages/contracts/src/enums/audio-type.ts`, `audio-variant.ts`, `media-kind.ts` (`Audio`), `media-failure.ts` (`TooLong`), `packages/contracts/src/enums/index.ts`, `packages/contracts/src/media.ts`, `packages/domain/src/media.ts`, `packages/domain/src/index.ts`, `apps/api/src/database/schema.ts`, `apps/api/drizzle/0004_audio_media.sql`, `apps/api/drizzle/meta/*`, `tests/domain/media.test.ts`, `tests/integration/media-store.test.ts`; the callers of the read rules that now take a kind: `apps/api/src/media/media.ts` (images pass `MediaKind.Image`; nothing else changes); `apps/web/src/creator-studio/ImageCard.tsx` (`IMAGE_FAILURE_KEYS` covers `MediaFailure.TooLong` with the unreadable text); `tests/api/media-routes.test.ts` (a `StoredMedia` stub gains `kind: MediaKind.Image`, reviewed after the code)
  FR-001, FR-003, FR-005 (rounding), FR-009, FR-012, FR-013, FR-014 · AC-13

## US1, US2 — Measuring

- [x] **T003** `logic` The M4A sample length: our own reader of an M4A's sample table (plan "The M4A sample length"; the owner's answer 1 on #25). Security-sensitive (it parses untrusted files).
  Tests (`tests/api/m4a-sample-length.test.ts`, unit; `tests/audio.ts`, new: `m4aOf({ seconds, headerSeconds?, sampleDeltas?, hasVideo?, codec?, timescale?, sampleRate?, headerVersion?, headerBodyBytes?, soundTracks?, sttsEntryCount?, stszSampleCount?, omittedBoxes?, stblBoxes?, moovBoxes?, hasLargeSizes?, isMoovOpenEnded? })` and `boxOf(type, ...bodies)`; `tests/noise.ts`, new: `NOISE`, the random bytes `tests/api/process-image.test.ts` held, which now imports it, its checks unchanged):
  - Lengths: an M4A of 42.5 s whose header agrees → 42.5; frames of 1,024 with a shorter last frame (two `stts` entries) → their sum; frames of 2,048 at a timescale equal to the sample rate → their sum; a timescale other than the sample rate (frames of 1,024 periods of the sample rate) → their length; a header 1,024 ticks (one AAC frame) above and below its samples → the samples' length; 1,025 ticks above, and 1,025 below → `undefined`; the tolerance is the track's frame: a track of 2,048-tick frames with a last delta of 1,500 and a header 2,048 ticks above → the samples' length, 2,049 above → `undefined`; at a timescale of 90,000 and 48 kHz (frames of 1,920 ticks) a header 1,920 ticks above → the samples' length, 1,921 above → `undefined`; a header of 60 s over samples of 1,800 s, and of 1,800 s over samples of 60 s → `undefined`; an `mdhd` of version 1 → its length; a box with a 64-bit size, and a last box of size 0, read.
  - `undefined` for: empty bytes, random bytes, an MP3; no `moov`, two `moov`; an `mvex` box; no sound track, two sound tracks; an `mdhd` of version 2, a timescale of 0; no `mp4a` entry in `stsd`, a sample rate of 0; a delta of 1 tick per frame (the header agreeing), a delta of 1,023 or 1,025, frames of 1,024 mixed with 2,048, a last delta longer than a frame, a last entry of 50 samples of 1 tick (only the very last sample may be shorter); no `stts`, an `stts` with no entries, one whose entries all count 0 samples, an entry count that runs past its box (by one entry, and 0xFFFFFFFF); no `stsz`, or a sample count in `stsz` other than `stts`'s; a box whose size is below its header, a 64-bit size below its header, a box that runs past its parent (in `moov`, and in `stbl`), one that runs past the file, a 64-bit size that runs past the file.
  - Bounds: a sound track whose `stts` holds 2,000,000 entries (16 MB) → its length, within 1 s; the bytes given are unchanged after the call; a file given as a view into a larger buffer → its length.
  - Added after the code (code review round 1): a short sample between frames; an `stts` of one sample; a file that ends in fewer bytes than a box header; a 64-bit size mark with fewer than 16 bytes left in the file; an `stts` and an `stsz` of 8 bytes (shorter than their fields) at the end of the file; an `mdhd` of version 1 cut to 24 bytes; a track that cannot be walked ends the walk: a second sound track with a box past its `mdia`, a track whose child runs past it, a track with two `mdia`, a track whose `hdlr` is shorter than its fields → `undefined`.
  Files: `apps/api/src/media/measure-audio-worker.ts` (new, holding only `m4aSampleSecondsOf` in this task; T004 adds the thread entry), `tests/audio.ts`, `tests/noise.ts`, `tests/api/m4a-sample-length.test.ts`, `tests/api/process-image.test.ts` (imports `NOISE`)
  FR-003 (unreadable), FR-005, FR-008 · SC-001

- [ ] **T004** `logic` Measuring audio in a worker thread, and processing an audio original; the `music-metadata` package.
  Tests (unit; sample files from `tests/audio.ts`: T003's `m4aOf`, and new here `mp3Of({ bitRates, header? })`, `wavOf({ seconds })`, `REFERENCE_NARRATION`, plan "Tests"):
  - `tests/api/measure-audio.test.ts`: an MP3 of mixed bit rates without a header → `AudioType.Mpeg` and the exact length of its frames (1,000 frames at 44.1 kHz → 26,122 ms); the same with a first frame whose Xing header claims 500 frames → the frames' length; the reference narration → 54,988 ms; an M4A of 42.5 s → `AudioType.Mp4`, 42,500 ms; an M4A whose header states 60 s and whose samples run 1,800 s → `AudioType.Mp4` and no length (the samples decide, never music-metadata's length); a WAV, an MP4 with a video track, an Apple Lossless M4A and a JPEG → a format that is not an `AudioType`; random bytes → no format; the worst file of plan "Measuring" (two frames, then 2 MiB of `0xFF`, enough to pass the memory limit) → no format, within 30 s; no time left → it throws without starting a worker; a deadline that passes while the worker runs (a time left of 1 ms on the worst file) → it throws; the bytes given are not changed and stay usable after the call.
  - `tests/api/process-audio.test.ts`: a file one byte over `AUDIO_MAX_BYTES` → `TooLarge` without measuring (a spy, or a time far below a measure); an M4A declared MP3 → `TypeMismatch`; an M4A whose header differs from its samples by more than one frame → `Unreadable`; an MP3 of 300,000 ms → `{ durationMs: 300000 }` and one of 300,001 ms → `TooLong` (built from frames whose count gives these lengths after rounding, or with `m4aOf` where frames cannot); the real size and `usedBytesOthers` reach the quota check (at the limit, one byte over); a measure that throws is thrown on (not a failure: `processing-failed`, FR-006).
  Files: `apps/api/package.json` (`music-metadata`, the newest 13.0 patch `minimumReleaseAge` allows on the task's day: 13.0.5 from 2026-12-23 19:50Z, plan "Dependencies"), `pnpm-lock.yaml`, `apps/api/src/media/measure-audio-worker.ts`, `apps/api/src/media/measure-audio.ts`, `apps/api/src/media/process-audio.ts`, `docs/HLD.md` (§9.2, the `audio` row: MP3 measured by music-metadata scanning every frame, M4A from its sample table by our own reader; allowed by the owner's answer, `notes.md` "Hand-over"), `tests/audio.ts`, `tests/api/measure-audio.test.ts`, `tests/api/process-audio.test.ts`
  FR-003, FR-005, FR-006 (the deadline inside measuring), FR-008 · SC-001 · AC-13

- [ ] **T005** `logic` The memory and time measurement of the worst audio file.
  Tests (`tests/integration/audio-memory.test.ts`; the child `tests/integration/measure-audio-memory.ts`, started with `runTsx`; the model is `image-memory.test.ts`): the child builds the worst file (two MPEG frames, then 20 MiB of `0xFF`) and a valid MP3 of 20 MiB (`mp3Of`), runs `processAudio` on each, and prints each result, its peak RSS and its time; the test fails when the worst file is not `Unreadable`, the valid one not ready with its length, the peak over 350 MB, or either over 60 s. It fails now because the child's script does not exist. If the peak is over 350 MB: hand over (FR-008, HLD §9.2).
  Files: `tests/integration/audio-memory.test.ts`, `tests/integration/measure-audio-memory.ts`
  FR-008 · SC-002

## US1, US2 — Storage, the table, the routes

- [ ] **T006** `logic` (it changes a reviewed test file, so the tests review checks that no check is lost) `tests/integration/storage.test.ts` uses `removeStoredFiles` of `tests/integration/media-support.ts` for its clean-up instead of its own copy (011 "Outside this feature"). No behaviour changes.
  Tests: the file's existing tests pin it; they pass before and after (the reason given, CLAUDE.md §2 Implement step 1); `removeStoredFiles` is unchanged.
  Files: `tests/integration/storage.test.ts`

- [ ] **T007** `logic` Storage for audio: the private bucket takes audio, a copy takes its content type.
  Tests:
  - `tests/integration/storage.test.ts`: an upload address made for `audio/mpeg` and one for `audio/mp4` store the file `PUT` with that type; one for `audio/wav` is refused by the bucket (`allowed_mime_types`); `writeCopy` with `audio/mpeg` → the public address answers 200 with `content-type: audio/mpeg`, the cache control of 011 and `access-control-allow-origin` for another origin; `writeCopy` of an image copy still gives `image/webp` (its existing test, now passing the type).
  - `tests/integration/global-setup.ts`: the bucket check also asks that `media-original` allows an audio type (not tested, as 011's check: test set-up).
  Files: `supabase/config.toml`, `apps/api/src/media/storage.ts`, `apps/api/src/media/routes.ts` (the image copies pass `image/webp`), `tests/integration/global-setup.ts`, `tests/integration/storage.test.ts`, `README.md` (`supabase seed buckets` also after this feature)
  FR-002, FR-004, FR-016

- [ ] **T008** `logic` The store takes a kind (the table is T002's). Security-sensitive (permissions, quota).
  Tests (`tests/integration/media-store.test.ts`, `useLocalDatabase`; `tests/integration/media-support.ts` gains `NEW_AUDIO`, `requestAudio`, `markAudioReady`, and `storedImageRowOf` reads `duration_ms` too, replacing the local `storedDurationOf` of `media-store.test.ts` (T002 tests review, nit), so the row is read one way only):
  - `requestUpload` with `kind: Audio` stores a pending audio file; `OverQuota` when images and audio together would pass 200 MB (each kind both ways); two requests at once, one image and one audio, that each fit but not together: one stored, one `OverQuota`.
  - `list(creatorId, kind, now)` gives only that kind, newest first, with `usedBytes` over both kinds (a ready audio file counts its size and its copy).
  - `read`, `beginProcessing` with the other kind → `NotFound`, the row unchanged; with the right kind as in 011.
  - `finish` with an audio result stores `duration_ms`, the `audio` variant and its size; `pendingOver` and `settle` cover both kinds.
  - Reviewed tests that change (they go to the tests review with this task): `tests/integration/media-store.test.ts` and `media-support.ts` (each store call given `MediaKind.Image`).
  Files: `apps/api/src/media/media.ts`, `apps/api/src/media/media-schemas.ts` (the store's request type), `apps/api/src/media/routes.ts` (images pass their kind), `tests/integration/media-support.ts`, `tests/integration/media-store.test.ts`, `tests/integration/media.test.ts` and `tests/api/media-routes.test.ts` (the store calls they check, given the image kind)
  FR-009 to FR-014 · AC-13

- [ ] **T009** `logic` The audio routes, sharing the image routes' flow. Security-sensitive (permissions).
  Tests:
  - `tests/api/media-routes.test.ts` (`server.inject`, stubs from `tests/api/support.ts`): each audio route's status and body; each fault's status; a malformed `:id` never reaches the store; a refused sign-in never reaches the store or the storage; a confirm processes with `processAudio` and writes one copy whose bytes are the original's, with its real type, under `audio/<uuid>/audio.mp3` (`.m4a` for M4A); a rejected file writes nothing; a ready file's copy carries the storage's public address and its `durationMs`; no address for a file that is not ready; the confirm and retry of audio go through the one queue with images (a held image confirm delays an audio confirm); the deadline and the `processing-failed` paths of 011 hold for audio; the image routes' answers are unchanged (011's tests pass).
  - `tests/api/media-schemas.test.ts`: the upload request schema takes an audio type as text, judged by the domain (the 011 cases unchanged).
  - `tests/integration/media.test.ts` (in-process, real token check, storage and processing): request → `PUT` → confirm → ready for an MP3 and an M4A, with their lengths, the copy readable at its address byte for byte the original, with its type; a WAV declared MP3 rejected `unsupported-type`; an M4A whose header states 60 s over samples of 1,800 s rejected `unreadable`; a 300,001 ms MP3 rejected `too-long`; an image's id through `/media/audio/:id`, `/confirm`, `/retry` and an audio id through `/media/images/:id` → `not-found`, the rows unchanged; the second creator's every request on the first's audio `not-found`; an image and two audio files confirmed at once processed one at a time (a queue that records overlaps).
  Files: `apps/api/src/media/routes.ts`, `apps/api/src/media/media-schemas.ts`, `apps/api/src/server.ts` (if the media option changes), `apps/api/src/main.ts` (the one queue's comment), `tests/api/support.ts`, `tests/api/media-routes.test.ts`, `tests/api/media-schemas.test.ts`, `tests/integration/media.test.ts`, `tests/integration/media-support.ts`
  FR-001 to FR-007, FR-011 to FR-017 · SC-003, SC-004

## US1 — The website

- [ ] **T010** `logic` The narration page's requests, address and file type.
  Tests (unit): `tests/web/studio-view.test.ts` and `tests/web/page.test.ts`: `/studio/audio` is the narration view, `/studio/audio/` and `/studio/audiox` are not; `tests/web/audio-type.test.ts`: `audioTypeOf` for each browser type of plan "The website", `audio/wav` and `video/mp4` → `undefined`, an empty type with `.mp3`, `.M4A` → their types, an empty type with `.wav` or no extension → `undefined`, a browser type wins over the extension; `tests/web/media-api.test.ts` (`stubFetch`): each audio request's method, address, token and body; each result kind (data, a fault with its own status, a fault with another status read as unavailable, a refusal, no answer); `uploadMediaFile` sends an audio file with the address's headers and no token (the image cases of 011 unchanged but the name).
  Files: `apps/web/src/enums/studio-view.ts`, `apps/web/src/creator-studio/studio-view.ts`, `apps/web/src/creator-studio/audio-type.ts`, `apps/web/src/creator-studio/media-api.ts`, `apps/web/src/creator-studio/useImageUpload.ts` (the renamed `uploadMediaFile`), `tests/web/studio-view.test.ts`, `tests/web/page.test.ts`, `tests/web/audio-type.test.ts`, `tests/web/media-api.test.ts`
  FR-018 (the address), FR-019 (the type, the requests), FR-021 (the requests)

- [ ] **T011** `logic` The narration page.
  Tests (`tests/e2e/audio.spec.ts`; `tests/e2e/media-support.ts` serves `/media/audio*` beside `/media/images*` with the same sign-in check and storage stand-in; test files written with `page.setInputFiles` from buffers):
  - The dashboard links to the narration page; the page shows the empty text and "0 MB of 200 MB used".
  - An MP3 is picked: the request declares its name, `audio/mpeg` and its size; the `PUT` carries the file's bytes; the file shows "Processing", then "Ready" with its length as `m:ss` (the browser test of the issue).
  - A file the browser gives no type, named `.m4a`, is declared `audio/mp4`; a WAV is refused with its reason and no request or `PUT` is made; over quota → the quota message, no `PUT`; a file over 20 MB → its reason, no `PUT`.
  - A file rejected `too-long` shows its reason and no "Try again"; a `processing-failed` one shows "Try again", which sends the retry and shows the answer.
  - The storage `PUT` failing → "could not be uploaded", the picker usable again.
  - The list that cannot be loaded → "cannot be loaded" with "Try again"; the picker offers MP3 and M4A (`accept`).
  - A file name with `MARKUP` is shown as text (`expectNoScriptRan`).
  - The images page's browser tests (`tests/e2e/images.spec.ts`) pass unchanged with the kind-neutral upload hook.
  Files: `apps/web/src/creator-studio/useMediaUpload.ts` (from `useImageUpload.ts`), `ImagesPage.tsx`, `AudioPage.tsx`, `AudioCard.tsx`, `CreatorArea.tsx` (the audio case), `Dashboard.tsx`, `media-api.ts` (the `["audio"]` query and mutations, one `mediaMutationOf`), `apps/web/src/locales/en.json`, `tests/e2e/media-support.ts`, `tests/e2e/audio.spec.ts`. FR-023 is held by the existing `tests/e2e/sign-in.spec.ts` (spec 009 FR-009).
  FR-018 to FR-023 · SC-005

## Mapping to the issue

| Issue criterion | Tasks |
|---|---|
| MP3 or M4A up to 20 MB and 5 minutes, kept as uploaded | T002, T004, T007, T009, T011 |
| Exact length by reading the whole file, also MP3 without length information; saved | T002, T003, T004, T008, T009 |
| WAV or another type, over the limits, content not matching its type → rejected with a reason | T002, T004, T009, T011 |
| Audio counts toward the 200 MB quota | T002, T008, T011 |
| Fails or > 10 minutes → failed, retry; only processed audio usable | T002, T008, T009, T011 |
| One file at a time; only their own audio | T002, T008, T009 |
| Sample files: MP3 with and without length information, M4A, too long, wrong type | T003, T004, T009 |
| (Cannot crash the server) | T003, T004, T005 |
