# Spec 011 — `image-upload`

**Issue:** #24 · **Phase:** D · **Status:** Reviewed (2026-12-16)

## Context

Creators need their artwork images on the server before they can place artworks (013), tell their stories (014, 015) or publish (016). This feature lets a signed-in creator upload an image straight to storage, has the server check it and make three smaller copies, and keeps every creator within a storage quota. The free demo server has 512 MB of memory, so images are processed one at a time, inside the request that confirms the upload, with strict input limits. It builds on the creator sign-in (009) and the creator area (010); 012 (audio) and 013 (artworks) reuse what it builds.

**Sources:** ROADMAP row 011; vision AC-01 (part); HLD §8.1 (MEDIA_ASSET), §8.4, §8.5 (`ready` media immutable), §9.2 (media storage, ADR-012, variants, limits, bucket settings), §9.5 (`/media`), §12.3, §12.4, §13.2, §13.3 workflow 2, §16; OQ-02, OQ-03, OQ-11 (all decided); CLAUDE.md §3 rules 3, 4, 9, 10.

## User scenarios

### US1 — Upload an image (P1)

A signed-in creator picks an image file on the images page of the creator area; the file goes straight to storage, the server checks it and makes its copies, and the page shows the image ready, ready with a warning, or rejected with the reason.

**Independent test:** sign in, open the images page, pick a valid JPEG; the image appears with its thumbnail and the status "Ready". Pick an SVG; the page says the type is not supported and nothing is uploaded.

**Acceptance scenarios:**

1. **Given** a JPEG, PNG or WebP file of at most 20 MB, **When** the creator picks it, **Then** the file is sent straight to storage (never through the server), the server processes it, and the image is listed as ready with its thumbnail.
2. **Given** an uploaded file, **When** the server processes it, **Then** it reads the real type from the file's content, its size and its dimensions, and makes three copies whose long edge is at most 400 px (thumbnail), 2048 px (gallery) and 4096 px (story), never larger than the original.
3. **Given** an image whose long edge is under 1200 px, **Then** it is rejected as too small; **given** 1200 to 2047 px, **Then** it is ready and shows a warning that it may look soft when zoomed.
4. **Given** a file of another type (SVG, GIF, HEIC, PDF…), over 20 MB, over 50 megapixels, or whose content is not the type it claims (or no image at all), **Then** it is rejected with a message naming the reason; a type or size the server can see before the upload is refused before anything is uploaded.
5. **Given** processing fails or does not finish within 10 minutes, **Then** the image is shown as failed, none of its copies is ever shown, and the creator can retry; a retry processes the stored file again.
6. **Given** a ready image, **Then** nothing changes it; uploading the same file again creates a new image.

### US2 — Stay within my quota (P1)

Each creator can store at most 200 MB; the images page shows how much is used.

**Independent test:** with 199 MB used, pick a 2 MB file; the page says the quota would be exceeded and nothing is uploaded.

**Acceptance scenarios:**

1. **Given** a creator whose stored files plus the new file would exceed 200 MB, **When** they pick it, **Then** the server refuses before the upload starts and the page says the storage quota is full.
2. **Given** another creator's image, **When** a creator asks for it, confirms it, retries it, or lists images, **Then** the server answers as for an image that does not exist and changes nothing.

### US3 — Fit the free server (P1)

The owner knows uploads cannot crash the free server and the visitor page can show the copies.

**Independent test:** confirm two uploads at the same moment; the second is processed only after the first is done. Run the memory measurement; it reports the peak memory for a 50-megapixel image.

**Acceptance scenarios:**

1. **Given** several confirmed uploads at once, **Then** the server processes one image at a time and the others wait their turn.
2. **Given** a 50-megapixel image, **When** the memory measurement runs, **Then** it records the peak memory of processing it; over about 350 MB the pixel limit is lowered (a change of OQ-11, so a hand-over).
3. **Given** a ready image's copies, **When** a page from another web address (the visitor page) reads them, **Then** the storage allows it, and each copy is served as cacheable for ever (it never changes).
4. An automated browser test uploads an image through the images page.

## Edge cases

- The upload never arrives (the page is closed, the network fails, the storage cannot be reached): the image stays waiting for its upload and its declared size keeps counting against the quota. A confirm until 15 minutes after its upload address expired is refused as "not uploaded" and the image stays waiting; once 15 minutes have passed after the address expired, the server finds no file and marks the image failed, "not uploaded" (on a confirm, or when the creator next requests an upload), and it stops counting (FR-008).
- The uploaded file's size differs from the size the page declared: storage refuses the upload (the size is part of the signed upload address).
- The file is renamed (`photo.svg` named `photo.jpg`, a PDF named `.png`): its content decides (FR-003); an SVG named `.jpg` is rejected as an unsupported type, a file the server cannot read as an image (a PDF) as unreadable, and content of another of JPEG, PNG and WebP as not matching its type.
- The declared type is JPEG but the content is a valid PNG: rejected as not matching its type (the creator re-uploads it as what it is).
- An animated WebP or PNG: only its first frame is used.
- A photo with an orientation tag: the copies are turned upright; the long edge is the same either way.
- A CMYK or 16-bit image: the copies are 8-bit sRGB.
- Exactly 1200 px long edge: ready with the warning; exactly 2048 px: ready, no warning; exactly 50,000,000 pixels: accepted; one more: rejected.
- Exactly 20 MB (20 × 1024 × 1024 bytes): accepted; one byte more: refused.
- A confirm or retry of an image that is ready, processing, or rejected for its content, and a confirm of an image failed with `processing-failed`: refused with "already processed", "being processed", "cannot be retried" and "already processed"; nothing changes (FR-007).
- Two confirms of one image at once: one processes it, the other is refused as being processed.
- The server restarts while processing: the image stays "processing" until 10 minutes have passed since processing started, then it is failed and can be retried.
- Processing finishes after the 10 minutes: its result is thrown away; the image stays failed.
- The upload address is made by the server without asking the storage, so a storage that cannot be reached shows only when the page sends the file: FR-021, and the image waits as in the first case above. A server error while answering the request (after the image was stored) leaves it waiting in the same way.
- A file name with HTML or script in it: shown as text only.
- Not signed in, or signed in as a person who is not invited: refused before any image is read (009).

## Functional requirements

Upload (US1):

- **FR-001** A signed-in creator MUST be able to request an image upload by giving the file's name (1 to 255 characters), its declared type and its size in bytes. The server MUST refuse, before anything is stored, a declared type other than JPEG, PNG or WebP (`unsupported-type`), a size over 20 MB (`too-large`), and an upload that would exceed the quota (`over-quota`, FR-008); a file name outside its limits, a size that is not a whole number of at least 1, or a body of another shape is `invalid`.
- **FR-002** An accepted request MUST create an image waiting for its upload, owned by the creator, and answer it with an upload address valid for 15 minutes that sends the file straight to private storage, bound to exactly the declared size. The file MUST NOT pass through the server.
- **FR-003** After the upload, the creator MUST confirm it. A confirm MUST first look for the stored file: none until 15 minutes after its upload address expired → refused `not-uploaded`, the image unchanged; none 15 minutes after its upload address expired (a slow upload that started before the expiry, or a storage clock behind the server's, may still deliver a file until then) → the image failed with `not-uploaded`, never retryable. Then it MUST check, from the stored file: its real size (at most 20 MB, `too-large`), its real type read from its content (JPEG, PNG or WebP, else `unsupported-type`; not the declared type, `type-mismatch`; unreadable as an image, `unreadable`), its pixels (at most 50,000,000, `too-many-pixels`) and its long edge (at least 1200 px, `too-small`). A failed check MUST mark the image rejected with that reason, never retryable.
- **FR-004** A file that passes MUST get three copies, in WebP, whose long edge is at most 400 px (`thumb`), 2048 px (`gallery`) and 4096 px (`story`), never enlarged, turned upright by its orientation tag, in sRGB, without the original's metadata (location, camera), written to public storage under a new random address per attempt. The image MUST then be ready, with its width and height and each copy's address, width and height.
- **FR-005** A ready image whose long edge is under 2048 px MUST carry a warning that it may look soft when zoomed.
- **FR-006** When processing fails for any reason other than FR-003's checks (storage error, crash), or does not end within 10 minutes of the confirm or retry that started it (the wait for its turn included, FR-014), the image MUST be failed with the reason `processing-failed`, retryable; copies written by a failed or late attempt MUST NOT be shown. An image left processing for more than 10 minutes MUST be answered as failed, `processing-failed`. A result that arrives after the image was answered failed MUST be thrown away.
- **FR-007** The creator MUST be able to retry an image failed with `processing-failed`; the retry processes the stored file again as FR-003 to FR-006 say. A confirm or retry of an image in any other state MUST be refused and change nothing: `already-processed` for a ready image and for a confirm of an image failed with `processing-failed`; `processing` while processing for less than 10 minutes; `not-retryable` for a confirm or retry of an image failed for any other reason (`not-uploaded` included); `not-uploaded` for a retry of an image waiting for its upload.

Quota and ownership (US2):

- **FR-008** Each creator MUST be able to store at most 200 MB (200 × 1024 × 1024 bytes). The storage counted is: the size of each stored original (every image confirmed, in any state), the size of every copy of ready images, and the declared size of each image waiting for its upload. Before counting, an upload request MUST settle the creator's images whose upload address expired more than 15 minutes ago: one with no stored file is failed `not-uploaded` and no longer counted; one with a file stays waiting (it can still be confirmed). An upload request that would take the count over the quota MUST be refused before anything is stored (`over-quota`); a confirm whose real size takes it over MUST reject the image with `over-quota` (only possible if the declared size was wrong, which storage refuses, FR-002).
- **FR-009** Two upload requests of one creator at the same moment MUST NOT together exceed the quota.
- **FR-010** A creator MUST be able to list their own images, most recent first, each with its file name, state, reason, warning and, when ready, its copies; and to read one image. The list MUST come with the storage used and the quota.
- **FR-011** Every request on an image of another creator, or on an id that is not an image, MUST be answered exactly as for an image that does not exist (`not-found`) and change nothing.
- **FR-012** Only a ready image MUST be usable: the server MUST give no copy's address for an image that is not ready, and MUST offer one rule, for the features that use images (013 to 016), that allows an image only when it is ready and owned by the creator.
- **FR-013** A ready image MUST never change: no request changes its copies, size, dimensions or state, and a new upload always creates a new image. Its private original is never shown or published; its upload address can still replace it, with a file of exactly the same size, until the address expires (15 minutes after the request), which changes nothing that is shown (the owner's answer, 2026-12-16, `notes.md` "Hand-over").

The server (US3):

- **FR-014** The server MUST process at most one image at a time; other confirms and retries MUST wait their turn, in order. The wait counts toward the image's 10 minutes (FR-006): an image whose 10 minutes run out before or during its turn is failed `processing-failed` and can be retried; one image's attempt never holds the others past its own 10 minutes.
- **FR-015** A measurement MUST process a 50-megapixel image as the server does and record its peak memory; it MUST fail when the peak exceeds 350 MB.
- **FR-016** Copies MUST be readable by a page from the website's and the visitor page's web addresses (cross-origin `GET`; the storage allows any address, which is no wider than the public addresses already are, OQ-03), and served with a cache lifetime of one year marked as never changing.
- **FR-017** Not signed in, or signed in but not invited: every image request MUST be refused as for every other creator request (spec 009), before any image is read.

The website (US1, US2):

- **FR-018** The creator area MUST have an images page, linked from the dashboard, with a file picker for JPEG, PNG and WebP, the storage used out of the quota, and the creator's images: each with its thumbnail when ready, its file name, its state ("Waiting for upload", "Processing", "Ready", "Failed"), the warning of FR-005, and the reason of a rejection or failure in words.
- **FR-019** Picking a file MUST request the upload, send the file to the upload address, then confirm it, showing the image as processing until the answer; a refusal (FR-001, FR-008) MUST be shown with its reason and nothing uploaded.
- **FR-020** A failed image with `processing-failed` MUST offer "Try again", which retries it (FR-007).
- **FR-021** When the upload to storage fails or the server cannot be reached, the page MUST say the image could not be uploaded and let the creator pick the file again; a refusal of the sign-in MUST go through the creator area's sign-in as spec 010 FR-020 does.
- **FR-022** File names MUST be shown as text only, never as markup.
- **FR-023** The visitor page MUST still load none of this code (spec 009 FR-009).

## Key entities

- **Image** (MediaAsset of kind image, HLD §8.1): owner, file name, declared type and size, real size, state (`pending` = waiting for upload, `processing`, `ready`, `failed`), reason when failed, when processing started, width and height, and when ready its three copies (address, width, height). Immutable once ready.

## Success criteria

- **SC-001** A valid 20 MB, 50-megapixel JPEG is processed to ready on the reference container within the 10 minutes.
- **SC-002** The memory measurement's peak for a 50-megapixel image is at most 350 MB (the trial while planning: 287 MB, plan.md).
- **SC-003** Every request of one creator on another's image is answered `not-found` and changes nothing (integration test).
- **SC-004** With five confirms at once, at no time are two images being processed (test).
- **SC-005** The browser test uploads an image and sees it ready.

## Constraints and decisions

- Media go through the Backend API; the website never touches the database (CLAUDE.md §3 rule 4); the storage key lives on the server only (rule 10).
- `ready` media are immutable (rule 9; HLD §8.5); no delete operation, no cleanup (issue, out of scope).
- Processing runs inline in the confirm request, one at a time per server process, with the 10-minute rule (ADR-012); the state set `pending|processing|ready|failed` is kept (HLD §9.2).
- Limits: JPEG/PNG/WebP, ≤ 20 MB, ≤ 50 MP, quota 200 MB (OQ-11); < 1200 px rejected, < 2048 px warned (OQ-02).
- Copies are public under random addresses before publishing (OQ-03).
- The original stays replaceable through its upload address until the address expires; storage cannot refuse an overwrite (the owner's answer, 2026-12-16, option (a)).
- Storage is used through the S3 API so it can move to R2 by configuration (HLD §9.2, ADR-008).

## Assumptions

- MB means MiB: 20 MB = 20,971,520 bytes, 200 MB = 209,715,200 bytes.
- Every upload goes straight to storage, whatever its size ("large files go straight to storage": one path for all files).
- The copies are WebP (all supported desktop browsers show it; smaller than JPEG; keeps PNG transparency).
- An original that was rejected for its content keeps counting against the quota: the issue puts storage clean-up out of scope, so its file stays stored.
- The upload address is valid for 15 minutes; an image never uploaded counts its declared size until the server finds, 15 minutes after the address expired, that no file came (FR-008).
- The images page is the creator's media library at `/studio/images`; placing images as artworks is 013.
- A creator who reaches the quota cannot free space in this release (no delete, issue out of scope).

## Out of scope

- Narration audio (012); artwork details and places in the room (013).
- Deleting images and cleaning up storage.
- Private draft images (anyone with the exact random address can view a copy, OQ-03).
- Creating the demo project's buckets (017 and the seed set up the demo; this feature sets up the local and CI ones).

## Mapping to the issue

| Issue criterion | Requirements |
|---|---|
| Upload JPEG/PNG/WebP up to 20 MB and 50 MP; large files straight to storage | FR-001, FR-002, FR-003, FR-019 · US1 1 |
| Server checks real type, size, dimensions; three copies 400/2048/4096 px | FR-003, FR-004 · US1 2 |
| < 1200 px rejected; 1200–2047 px accepted with a warning | FR-003, FR-005, FR-018 · US1 3 |
| Other type (SVG), over limits, content not matching its type → rejected with a reason | FR-001, FR-003, FR-018, FR-019 · US1 4 |
| Processing fails or > 10 min → failed, partial copies never shown, retry | FR-006, FR-007, FR-020 · US1 5 |
| Only processed images usable; never changes; replacing creates a new image | FR-012, FR-013 · US1 6 |
| 200 MB per creator, refused before it starts | FR-008, FR-009, FR-018 · US2 1 |
| Another creator's image refused | FR-011, FR-012, FR-017 · US2 2 |
| One image at a time, others wait | FR-014 · US3 1 |
| Memory test with 50 MP, > 350 MB lowers the limit | FR-015 · US3 2 |
| Visitor page from another address reads copies; cached for ever | FR-016 · US3 3 |
| A browser test uploads an image | FR-018, FR-019 · US3 4 |

## Clarifications

- 2026-12-16 (hand-over on #24, the owner's answer in the lead's session): the S3 client is the AWS SDK and the API holds the S3 keys; the `media_assets` table as planned; another creator's image answered `not-found`; a ready image's original may be replaced through its upload address until it expires, and the spec says so (option (a)).
