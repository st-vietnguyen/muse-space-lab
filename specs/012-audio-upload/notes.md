# Notes 012 — `audio-upload`

## Review log

Tokens and minutes are per agent run, where the tool reports them.

| Breakpoint | Round | Result | Findings (blocker / should-fix / needs-owner / question / nit) | Still open or rejected | Agent runs (tokens · minutes) |
|---|---|---|---|---|---|
| spec | 1 | CHANGES | 0 / 4 / 1 / 0 / 4 | None rejected. The 4 should-fix and 4 nits fixed (checked in round 2); the M4A length and the needs-owner answered by the owner on #25 ("Hand-over") | reviewer 94 368 · 3.2 |
| spec | 2 | CHANGES | 0 / 1 / 2 / 1 / 2 | None rejected. Fixed by the lead after the last round: the M4A reader moved into the worker, as option (a) said (the drafts had moved it to the main thread on the lead's own decision); the question confirmed (`stts` deltas as untrusted as the header) and fixed: every delta one AAC frame of 1,024 or 2,048 samples; the should-fix and 2 nits (issue mapping row, AC-14 in plan, T004's version). [needs-owner] HLD §9.2 (music-metadata measures the length) answered by the owner in the session: changed in this PR, T004 ("Hand-over") | reviewer 67 661 · 1.8 |
| T001 tests | 1 | PASS | 0 / 0 / 0 / 0 / 0 | — Staged blobs: media-routes.test a630c9e379, process-image.test aa697fc3e0, domain/media.test 6241e49fab, media-store.test 710fefac9d, media-support d6e6c63a81, integration/media.test 54a7f12fc4, image-upload.test 5994f28aac, media-api.test bd50c57f66 | implementer 61 144 · 1.8; reviewer 60 869 · 1.1 |
| T001 code | 1 | PASS | 0 / 0 / 0 / 0 / 0 | — Lead run: lint, typecheck, unit 3893, coverage, integration (media) 91, e2e 383 pass | implementer 86 015 · 4.9 (both phases); reviewer 63 710 · 0.8 |
| T002 tests | 1 | PASS | 0 / 0 / 0 / 0 / 3 | Nit 3 (length on processing/failed audio rows) fixed: two refusal rows. Nit 1: three refusal rows (audio/wav, ready audio without a length, audio over 20 MB) pass before the migration because the kind check refuses every audio row; after T002 the accept tests pin their base rows. Nit 2: planned in T008 (`storedImageRowOf` reads `duration_ms`) | implementer 137 666 · 5.9; reviewer 78 974 · 1.6 |
| T002 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | — Staged blobs: domain/media.test a4b7dd7fcd, media-store.test bbb4143b36 | implementer (fix) 140 041 · 0.5; reviewer 82 744 · 0.2 |
| T002 tests (after code) | 1 | PASS | 0 / 0 / 0 / 0 / 0 | `tests/api/media-routes.test.ts`: a `StoredMedia` stub gains `kind: MediaKind.Image` (the code made `kind` required). Staged blob 52959e0b61 | implementer 175 519 · 5.9 (code and fix); reviewer 85 206 · 0.2 |
| T002 code | 1 | PASS | 0 / 0 / 0 / 0 / 2 | Lead run: lint, typecheck, unit 4355, coverage, integration 257, e2e 383 pass; migration matches the schema (reviewer: drizzle-kit, no changes). Nits left as they are (a fix would need a second round on security-sensitive code): `checkAudio` writes `2 * size` while `UPLOAD_LIMITS[Audio].copiesBytesOf` holds the same rule (packages/domain/src/media.ts:197, :85); `AUDIO_TYPES.includes` beside the guard `isImageType` (:193, :175) | reviewer 87 867 · 0.9 |
| T003 tests | 1 | CHANGES | 0 / 4 / 0 / 0 / 3 | None rejected; all 7 fixed (checked in round 2) | implementer 95 515 · 6.1; reviewer 60 551 · 2.4 |
| T003 tests | 2 | PASS | 0 / 0 / 0 / 0 / 0 | — Staged blobs: m4a-sample-length.test cec8743671, process-image.test df938df2a9, audio ba8b93bf15, noise 7eee4c2348 | implementer (fix) 119 462 · 2.4; reviewer 73 129 · 0.5 |
| T003 code | 1 | CHANGES | 0 / 6 / 0 / 0 / 2 | None rejected; 6 should-fix and 1 nit fixed (checked in round 2), including a fail-open: a malformed box in a trak skipped the trak; nit left: `media === undefined ||` redundant in `soundMediaOf` (reviewer: not a missing test) | implementer 150 151 · 5.9 (code), 176 647 · 5.8 (fix); reviewer 72 891 · 2.8 |
| T003 code | 2 | PASS | 0 / 0 / 0 / 0 / 0 | — Tests added after the code reviewed in this round (63 tests). Staged blobs (m4a-sample-length.test, audio): b1d406f1fe 25709e9dae. Lead run: lint, typecheck, unit 4418, coverage (new file 100 %) pass; e2e not applicable | reviewer 87 867 · 0.9 |

## Decisions taken while drafting

- The shared upload rules of 011 get kind-neutral names in a task of their own (T001: `MediaFault`, `MediaFailure`, `StoredMedia`, …), so audio uses the same rules, written once, instead of a second copy (`.claude/rules/code-conventions.md`, one helper per behaviour). No behaviour changes; the website's texts keep their keys.
- Audio lives in the same table, quota, queue, states and 10-minute rule as images; the public copy is the `audio` variant of HLD §9.2, "stored as uploaded": byte for byte the original, written to the public storage under a new random address.
- The quota counts an audio file's original and its public copy, as for images (011 FR-008): a ready narration file counts twice its size.
- MP3 is MPEG audio layer III; M4A is AAC audio in an MPEG-4 file with no video. Other audio (WAV, FLAC, Ogg, ALAC), video and images are `unsupported-type`; content no reader recognises is `unreadable`.
- The length is measured by scanning every MP3 frame, whatever length a header (Xing, Info, VBRI) claims; for M4A it is what its samples add up to in the file's sample table (our own reader; the owner's answer 1 below), never the header's length. It is stored in whole milliseconds, rounded to the nearest; at most 300,000 ms is accepted.
- The length is measured in a separate worker thread of the API process with a small memory limit and the attempt's deadline (Node.js built-in `worker_threads`, no new package): the trial below found a 20 MB file that makes the reader take a minute and 919 MB.
- The page reads a file's type from what the browser gives (`audio/mpeg`, `audio/mp3` → MP3; `audio/mp4`, `audio/x-m4a`, `audio/m4a` → M4A), or, when the browser gives none, from the extension `.mp3` or `.m4a`; anything else is refused on the page as unsupported, and the server still checks. The page does not check the length before the upload: only the server measures it exactly.
- The narration page is `/studio/audio`, linked from the dashboard; attaching narration to a story is 015.

## Trials while planning (2026-12-23)

In the scratchpad, with the repo's `pnpm-workspace.yaml` and `.npmrc` copied in, Node 24.22.1:

- `music-metadata@13.0.4` installs (11 packages, no build script). Parsed with no type hint and `duration: true`, it recognises the content itself: a declared type plays no part. Handmade MPEG-1 layer III frames: 1,000 frames of mixed bit rates and no header → 26.1224 s, exact (1,000 × 1,152 / 44,100); without `duration: true` → no length. A first frame carrying a Xing or Info header that claims 1,000 or 500 frames → 26.1486 s either way: the scan ignores the claim and counts the header frame as one more frame (26 ms). Handmade M4A (`ftyp`, `moov` with `mvhd`, `tkhd`, `mdhd`, `hdlr soun`, `stsd mp4a`) → codec `MPEG-4/AAC`, its stated length (42.5 s; 300.001 s for a 300.001 s file); with a video track `hasVideo` is true. WAV → codec `PCM`; a JPEG → `UnsupportedFileTypeError`; random bytes → `CouldNotDetermineFileTypeError`. The repo's reference narration (`apps/web/public/snapshots/media/the-chair-by-the-window-narration.mp3`, LAME, CBR, no Xing header) → 54.9878 s, as spec 005 notes give.
- Speed: a valid 20 MiB MP3 of 32 kbit/s frames (201,649 frames, 5,267 s) scans in 0.5 to 0.8 s. A file of two frames and then 20 MiB of `0xFF` bytes took 64 s and 919 MB: the reader keeps one warning per two bytes (1,048,495 warnings for 2 MiB). In a worker thread with `resourceLimits.maxOldGenerationSizeMb` 48 that file ends with `ERR_WORKER_OUT_OF_MEMORY` after 3 s (96 MB: 6.5 s), while the valid 20 MiB MP3 still measures; the worker file is TypeScript that Node 24 runs with its own type stripping (it imports only `music-metadata` and `node:worker_threads`).

## New packages

- `music-metadata` 13.0.4, published 2026-12-01 (the newest that `minimumReleaseAge` allows on 2026-12-23; 13.6.4 is newer): the real type and the exact length of an uploaded MP3 or M4A. Decided by the lead: HLD §11 lists music-metadata for audio metadata (approved by the owner 2026-11-18), and its own repository, github.com/Borewit/music-metadata (the project HLD §11 names), holds a `package.json` named `music-metadata`. `engines.node >= 22` (`.nvmrc` 24.22.1; HLD §11); ESM only; no peer dependencies; dependencies `debug`, `strtok3`, `token-types`, `content-type`, `@tokenizer/token`, `@borewit/text-codec`, `media-typer`, `win-guid` (spec review: the first record missed two and gave `>= 20`). 13.0.5 (2026-12-02T19:50Z) becomes allowed later on 2026-12-23; T004 installs the newest 13.0 patch allowed on its day.

## Hand-over

- 2026-12-23, on issue #25 (comment 7984435637), after round 1 of the spec review: (1) how an M4A's length is measured (music-metadata 13.0 gives the header's); (2) the `media_assets` migration; (3) `not-found` across kinds and owners; (4) a ready audio original replaceable through its upload address until it expires. Waiting for the owner's answer.
- The owner's answer, in the lead session on 2026-12-23, word for word: "1.A / 2. OK / 3. OK / 4. OK". So: (1) option (a), our own reader of the M4A sample table, the samples decide the length, a header more than one audio frame off them is unreadable (spec FR-005, plan "The M4A sample length", new task T003; T003–T010 became T004–T011); (2) the one-table migration of `media_assets` as proposed (T002); (3) `not-found` across owners and kinds (FR-012); (4) a ready audio original replaceable through its upload address until it expires, as for images (FR-014). Label `needs-owner` removed from #25.
- After spec review round 2, asked in the lead session on 2026-12-23: HLD §9.2 says the `audio` length is "measured on the server with music-metadata", while the M4A length is now our own reader's, and `docs/` is a protected path. The owner's answer, the option chosen word for word: "Sửa trong PR 012 (Recommended)" — the HLD §9.2 line is changed in this feature's PR (in T004), so the merge gate will refuse the PR (a protected path) and the owner merges it.

## Deviations

- T002, implementation details: the migration is `0004_audio_media`; its new checks are `media_assets_duration_ms_check` (a length exactly on a ready audio row) and `media_assets_audio_dimensions_check` (no width or height on audio). Two files beyond the task list, both needed to compile: `ImageCard.tsx` maps `MediaFailure.TooLong` to the unreadable text (as plan "The website" does for image-only failures on `AudioCard`), and a `StoredMedia` stub in `tests/api/media-routes.test.ts` gains its kind. The Drizzle `$type`s of `declared_type` and `variants` stay image-only until T008 (the store takes a kind); the SQL checks already take audio.
- T003, implementation details (tests review round 1): `m4aOf` takes more options than the plan named (`timescale`, `sampleRate`, `headerVersion`, `soundTracks`, `sttsEntryCount`, `stszSampleCount`, `omittedBoxes`, `stblBoxes`, `moovBoxes`, `hasLargeSizes`, `isMoovOpenEnded`), so every malformed file comes from the one builder; tests added beyond the first list (a view into a larger buffer, a 64-bit size below its header and past the file, an entry count of 0xFFFFFFFF, a last entry of several short samples, entries of 0 samples, a box past `stbl`, the frame tolerance at 2,048 and 1,920 ticks); the random bytes of `tests/api/process-image.test.ts` moved to `tests/noise.ts` (`NOISE`), shared with T003's tests, so that file changes only by the import.


## Outside this feature

## Rules missed

- Rule missed: `run-features` step 3, never `cd` into a worktree — while reading the documents the lead ran one read-only command that began with `cd` into the worktree (2026-12-23); every later command uses absolute paths.
