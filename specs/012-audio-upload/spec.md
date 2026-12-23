# Spec 012 — `audio-upload`

**Issue:** #25 · **Phase:** D · **Status:** Reviewed (2026-12-23)

## Context

Stories can be told in the creator's own voice: a story has at most one narration, and the story's timing depends on its exact length (HLD §6.5, §8.2: a narration must end within the story). This feature lets a signed-in creator upload narration audio, has the server check each file and measure its length by reading the whole file, and keeps the file as uploaded, since MP3 and M4A both play in every supported browser. It follows image upload (011) with the same limits, quota, states, retry and one-at-a-time processing; attaching narration to a story is 015.

**Sources:** ROADMAP row 012 (no AC of its own; its browser test follows ROADMAP "Feature shape"); HLD §6.5, §8.1 (MEDIA_ASSET), §8.2 (narration `durationMs`), §8.5 (`ready` media immutable), §9.2 (media storage, ADR-012, the `audio` variant, limits), §9.5 (`/media`), §11 (Audio Metadata), §13.3 workflow 2; OQ-10, OQ-11 (decided); spec 011 (the image upload this feature follows); the owner's answer on #25, 2026-12-23 (`notes.md` "Hand-over"); CLAUDE.md §3 rules 3, 4, 9, 10.

## User scenarios

### US1 — Upload narration (P1)

A signed-in creator picks an MP3 or M4A file on the narration page of the creator area; the file goes straight to storage, the server checks it and measures its length, and the page shows the file ready with its length, or rejected with the reason.

**Independent test:** sign in, open the narration page, pick a valid MP3; it appears as "Ready" with its length. Pick a WAV file; the page says the type is not supported and nothing is uploaded.

**Acceptance scenarios:**

1. **Given** an MP3 or M4A file of at most 20 MB and 5 minutes, **When** the creator picks it, **Then** the file is sent straight to storage (never through the server), the server processes it, and it is listed as ready with its length; the file that plays is byte for byte the one uploaded.
2. **Given** an uploaded file, **When** the server processes it, **Then** it reads the real type from the file's content and measures the exact length by reading the whole file, also for an MP3 that carries no length information, and saves the length with the file.
3. **Given** a WAV or another type, a file over 20 MB or over 5 minutes, or content that does not match its type (or no audio at all), **Then** it is rejected with a message naming the reason; a type or size the server can see before the upload is refused before anything is uploaded.
4. **Given** processing fails or does not finish within 10 minutes, **Then** the file is shown as failed, its public copy is never shown, and the creator can retry; a retry processes the stored file again.
5. **Given** a ready narration file, **Then** nothing changes it; uploading the same file again creates a new one.

### US2 — Same rules as images (P1)

The owner knows audio follows the safety rules of images, so it cannot fill the demo or crash the server.

**Independent test:** with 199 MB used by images, pick a 2 MB MP3; the page says the quota would be exceeded and nothing is uploaded. Confirm an image and a narration file at the same moment; the second is processed only after the first is done.

**Acceptance scenarios:**

1. **Given** a creator whose stored images and audio plus the new file would exceed 200 MB, **When** they pick a file, **Then** the server refuses before the upload starts and the page says the storage quota is full.
2. **Given** several confirmed uploads at once, images and audio together, **Then** the server processes one file at a time and the others wait their turn.
3. **Given** another creator's narration file, or an image's id asked for as narration, **When** a creator asks for it, confirms it, retries it, or lists their narration, **Then** the server answers as for a file that does not exist and changes nothing.
4. **Given** a file built to make measuring slow or to use much memory, **When** it is processed, **Then** it is rejected as unreadable without the server's memory passing 350 MB, within the 10 minutes.
5. Automated tests use sample files: MP3 with and without length information, M4A, a file that is too long, and a file of the wrong type; an automated browser test uploads a narration file through the narration page.

## Edge cases

- The upload never arrives, arrives late, or the storage cannot be reached: as for images (spec 011, first edge case and FR-021): the file waits for its upload, its declared size counts against the quota, and 15 minutes after its upload address expired with no file stored it is failed "not uploaded" and stops counting (FR-009).
- The uploaded file's size differs from the declared size: storage refuses the upload.
- A file renamed or declared as the other type (an M4A named `.mp3` and declared MP3): its content decides; M4A content declared MP3 is rejected as not matching its type; WAV content declared MP3 is rejected as an unsupported type; content no reader recognises (random bytes, a PDF) as unreadable.
- An MP4 video, or an M4A whose audio is not AAC (Apple Lossless): unsupported type.
- An MP3 whose header claims a length that differs from its frames: the frames decide (FR-005).
- An M4A whose header states a length that differs from what its audio samples add up to by more than one audio frame: unreadable (the owner, #25); within one frame, its samples decide the length.
- An M4A with more than one audio track, with its audio stored in fragments, or whose index of samples does not hold together (two counts of its samples that differ, a part that runs past the file): unreadable.
- An MP3 with a tag that holds a cover picture: accepted; the picture is not read.
- An MP3 with bytes before, between or after its frames that are neither a tag (ID3v2 before the frames; after them only an ID3v1 tag, directly after the last frame) nor zero padding (after the tags before the frames, or after the last frame when no ID3v1 tag follows); a frame cut short is allowed only at the very end of the file: anything else is unreadable (the owner, #25, 2026-12-23; an APEv2 tag or an ID3v2 tag after the frames is unreadable too), because frames hidden after such bytes could still play; a file whose reading passes the memory bound of FR-008, or in which no length can be measured, is unreadable.
- Exactly 5 minutes (300,000 ms after rounding): accepted; 300,001 ms: rejected as too long. Exactly 20 MB (20 × 1024 × 1024 bytes): accepted; one byte more: refused.
- A very short file (one frame): accepted with its length.
- A confirm or retry of a narration file that is ready, processing, rejected for its content, or failed `processing-failed`: answered as for images (spec 011 FR-007); nothing changes.
- The server restarts while processing: the file stays "processing" until 10 minutes have passed since processing started, then it is failed and can be retried.
- A file name with HTML or script in it: shown as text only.
- A browser that gives no type for the file: the page reads it from the extension `.mp3` or `.m4a`; any other file is refused on the page as unsupported.
- Not signed in, or signed in as a person who is not invited: refused before any file is read (009).

## Functional requirements

Upload (US1):

- **FR-001** A signed-in creator MUST be able to request an audio upload by giving the file's name (1 to 255 characters), its declared type and its size in bytes. The server MUST refuse, before anything is stored, a declared type other than MP3 or M4A (`unsupported-type`, WAV included), a size over 20 MB (`too-large`), and an upload that would exceed the quota with its public copy counted (`over-quota`, FR-009); a file name outside its limits, a size that is not a whole number of at least 1, or a body of another shape is `invalid`.
- **FR-002** An accepted request MUST create a narration file waiting for its upload, owned by the creator, and answer it with an upload address valid for 15 minutes that sends the file straight to private storage, bound to exactly the declared size. The file MUST NOT pass through the server.
- **FR-003** After the upload, the creator MUST confirm it. A confirm MUST first look for the stored file, exactly as for images (spec 011 FR-003: `not-uploaded` refused while the upload may still land, failed `not-uploaded` once it cannot). Then it MUST check, from the stored file and in this order: its real size (at most 20 MB, `too-large`); its content readable as audio by any reader (else `unreadable`); its real type read from its content, MP3 (MPEG audio layer III) or M4A (AAC audio in an MPEG-4 file with no video) (else `unsupported-type`); the declared type (`type-mismatch`); a length measured as FR-005 says (none measurable: `unreadable`; over 5 minutes: `too-long`); the quota, with the file and its public copy counted (`over-quota`, FR-009). A failed check MUST mark the file rejected with that reason, never retryable.
- **FR-004** A file that passes MUST get one public copy, byte for byte the stored original, served with its real type, written to public storage under a new random address per attempt. The file MUST then be ready, with its length and the copy's address.
- **FR-005** The length MUST be measured by reading the whole file: for MP3, the sum of every audio frame found in it, whatever length a header in the file claims or whether it has one; for M4A, the length its audio samples add up to, read from the file's own index of its samples; the length the file's header states is never taken as its length, and a header that differs from the samples by more than one audio frame makes the file unreadable (the owner, #25). It MUST be stored in whole milliseconds, rounded to the nearest; at most 300,000 ms is accepted.
- **FR-006** When processing fails for any reason other than FR-003's checks (storage error, crash), or does not end within 10 minutes of the confirm or retry that started it (the wait for its turn included, FR-015), the file MUST be failed with the reason `processing-failed`, retryable; a copy written by a failed or late attempt MUST NOT be shown. A file left processing for more than 10 minutes MUST be answered as failed. A result that arrives after the file was answered failed MUST be thrown away.
- **FR-007** The creator MUST be able to retry a file failed with `processing-failed`; a confirm or retry of a file in any other state MUST be refused and change nothing, with the answers of spec 011 FR-007.
- **FR-008** Measuring a file MUST use a bounded amount of memory and end by its deadline: a file that needs more memory than the bound MUST be rejected as `unreadable`, and a measurement MUST show that processing the worst such file of 20 MB keeps the server's memory under 350 MB.

Quota and ownership (US2):

- **FR-009** The quota of spec 011 FR-008 (200 MB per creator) MUST count images and audio together: each stored audio original (every file confirmed, in any state), the public copy of each ready audio file, and the declared size of each audio file waiting for its upload, with the settling of uploads that can no longer land of spec 011 FR-008 applied to both kinds. An upload request of either kind that would take the count over the quota MUST be refused before anything is stored (`over-quota`); for audio the request and the confirm MUST count the file twice (its original and the public copy it will get), so a ready narration file never takes the count over the quota. A pending audio file counts its declared size once: a second request may take the room of the first file's copy, which is then rejected `over-quota` at its confirm.
- **FR-010** Two upload requests of one creator at the same moment, of any kinds, MUST NOT together exceed the quota.
- **FR-011** A creator MUST be able to list their own narration files, most recent first, each with its file name, state, reason and, when ready, its length and its copy's address; and to read one. The list MUST come with the storage used (images and audio) and the quota.
- **FR-012** Every narration request on a file of another creator, on an image, or on an id that is no file, and every image request on an audio file, MUST be answered exactly as for a file that does not exist (`not-found`) and change nothing.
- **FR-013** Only a ready narration file MUST be usable: the server MUST give no copy's address for an audio file that is not ready, and the one rule for the features that use media (013 to 016) MUST allow an audio file only when it is ready, owned by the creator and audio (an image where audio is needed, or audio where an image is needed, is refused as not found).
- **FR-014** A ready narration file MUST never change: no request changes its copy, length, size or state, and a new upload always creates a new file. Its private original is never shown or published; as for images (spec 011 FR-013), its upload address can still replace the original, with a file of exactly the same size, until the address expires, which changes nothing that is shown.

The server (US2):

- **FR-015** The server MUST process at most one file at a time, images and audio together; other confirms and retries MUST wait their turn, in order, within each file's 10 minutes (spec 011 FR-014).
- **FR-016** A narration file's public copy MUST be readable by a page from the website's and the visitor page's web addresses (cross-origin `GET`), and served with a cache lifetime of one year marked as never changing.
- **FR-017** Not signed in, or signed in but not invited: every narration request MUST be refused as for every other creator request (spec 009), before any file is read.

The website (US1, US2):

- **FR-018** The creator area MUST have a narration page, linked from the dashboard, with a file picker for MP3 and M4A, the storage used out of the quota, and the creator's narration files: each with its file name, its state ("Waiting for upload", "Processing", "Ready", "Failed"), its length when ready (minutes and seconds), and the reason of a rejection or failure in words.
- **FR-019** Picking a file MUST request the upload, send the file to the upload address, then confirm it, showing the file as processing until the answer; a refusal (FR-001, FR-009) MUST be shown with its reason and nothing uploaded. The page MUST take the file's type from what the browser gives or, when it gives none, from the extension `.mp3` or `.m4a`, and refuse any other file as unsupported without a request.
- **FR-020** A file failed with `processing-failed` MUST offer "Try again", which retries it (FR-007).
- **FR-021** When the upload to storage fails or the server cannot be reached, the page MUST say the file could not be uploaded and let the creator pick it again; a refusal of the sign-in MUST go through the creator area's sign-in as spec 010 FR-020 does.
- **FR-022** File names MUST be shown as text only, never as markup.
- **FR-023** The visitor page MUST still load none of this code (spec 009 FR-009).

## Key entities

- **Narration file** (MediaAsset of kind audio, HLD §8.1): owner, file name, declared type and size, real size, state (`pending`, `processing`, `ready`, `failed`), reason when failed, when processing started, and when ready its length in milliseconds and its public copy (the `audio` variant, HLD §9.2). Immutable once ready. It shares the images' quota, states and rules.

## Success criteria

- **SC-001** An MP3 without length information whose frames vary in bit rate, and an MP3 whose header claims another length, are stored with the length of their frames, to the millisecond (unit tests on sample files).
- **SC-002** The measurement of FR-008: the worst file of 20 MB is rejected as unreadable, the peak memory stays at most 350 MB, and it ends well within the 10 minutes; a valid 20 MB MP3 is measured within the 10 minutes.
- **SC-003** Every narration request of one creator on another's file, and every request of one kind on a file of the other kind, is answered `not-found` and changes nothing (integration test).
- **SC-004** With an image and audio files confirmed at once, at no time are two files being processed (test).
- **SC-005** The browser test uploads an MP3 and sees it ready with its length.

## Constraints and decisions

- Media go through the Backend API; the website never touches the database (CLAUDE.md §3 rule 4); the storage key lives on the server only (rule 10).
- `ready` media are immutable (rule 9; HLD §8.5); no delete operation, no cleanup.
- Processing runs inline in the confirm request, one file at a time per server process, with the 10-minute rule (ADR-012); the state set `pending|processing|ready|failed` is kept (HLD §9.2).
- Limits: MP3/M4A, no WAV, ≤ 20 MB, ≤ 5 minutes; quota 200 MB per creator for all media (OQ-11).
- Audio is stored as uploaded and its length measured on the server by reading the whole file, so a VBR MP3 without a length header is still exact (HLD §9.2, §11); both formats play on the supported desktop browsers (OQ-10).
- The public copy is public under a random address before publishing (OQ-03).
- Decided by the owner on #25 (2026-12-23): an M4A's length is what its samples add up to, never its header's (FR-005); narration lives in the one media table of 011; `not-found` across owners and kinds (FR-012); the ready original replaceable through its upload address until it expires, as for images (FR-014).

## Assumptions

- MB means MiB: 20 MB = 20,971,520 bytes, 200 MB = 209,715,200 bytes.
- A ready narration file counts its original and its public copy against the quota, as an image counts its original and its copies (spec 011 FR-008): about twice its size.
- An MP3 encoder's information frame (silent, at the start) is counted as one frame, and a browser may also trim the encoder's delay and padding that the frame states: the stored length can be a few frames (under 100 ms) longer than what a browser plays, never shorter, so a narration that fits its story by the stored length also fits when it plays.
- The page does not check the length before the upload; only the server measures it.
- The narration page is `/studio/audio`; attaching narration to a story is 015.
- An original rejected for its content keeps counting against the quota (no clean-up in this release, as for images).

## Out of scope

- Ambient background sound (next milestone).
- Recording, trimming or converting audio in the browser.
- Attaching narration to a story (015); playing it in the story editor.
- Deleting files and cleaning up storage.
- Creating the demo project's buckets (017).

## Mapping to the issue

| Issue criterion | Requirements |
|---|---|
| Upload MP3 or M4A up to 20 MB and 5 minutes; kept as uploaded | FR-001, FR-002, FR-004, FR-018, FR-019 · US1 1 |
| The server measures the exact length by reading the whole file, also for MP3 without length information, and saves it | FR-003, FR-005 · US1 2 · SC-001 |
| WAV or another type, over 20 MB or 5 minutes, content not matching its type → rejected with a message why | FR-001, FR-003, FR-005, FR-018, FR-019 · US1 3 |
| Audio counts toward the 200 MB quota | FR-009, FR-010 · US2 1 |
| Processing fails or > 10 minutes → failed, retry; only fully processed audio usable | FR-006, FR-007, FR-013, FR-020 · US1 4 |
| One file at a time; a creator can only use their own audio | FR-012, FR-013, FR-015, FR-017 · US2 2, US2 3 · SC-003, SC-004 |
| (Cannot crash the server) | FR-008 · US2 4 · SC-002 |
| Automated tests with sample files: MP3 with and without length information, M4A, too long, wrong type | US2 5 · SC-001 (tasks.md T003, T004, T005, T010) |
