import { expect, type Locator, type Page, type Route } from "@playwright/test";

import { ImageType } from "../../packages/contracts/src/index.js";
import { imageOf } from "../images.js";
import {
  answer,
  API_ORIGIN,
  type ApiStandIn,
  type AuthStandIn,
  callOf,
  callsTo,
  INVITED_EMAIL,
  signInCheckOf,
  type StandInCall,
} from "./auth-support.js";
import { type ExhibitionStandIn, signInWithExhibitions } from "./exhibition-support.js";

// Spec 011: the stand-ins for the server's media routes and for the storage in the browser tests, next to the stand-ins
// of specs 009 and 010, with the same sign-in check as `/me`. Spec 012 adds the narration routes beside the images'
// routes, answered by the same code from one description per kind. The real routes, storage and processing are covered
// by the integration tests (plan, "Tests").

/** The storage's address in the browser tests; `.invalid` never resolves, so nothing leaves. */
export const STORAGE_ORIGIN = "http://storage.invalid";

/** The address of the images page (spec 011, "Assumptions"). */
export const IMAGES_URL = /\/studio\/images$/;
export const IMAGES_PAGE = "/studio/images";
/** The address of the narration page (spec 012, "Assumptions"). */
export const AUDIO_URL = /\/studio\/audio$/;
export const AUDIO_PAGE = "/studio/audio";

/** The server's path of the list and of an upload request, for images and for narration. */
export const IMAGES_PATH = "/media/images";
export const AUDIO_PATH = "/media/audio";
/** The largest file and the quota the server keeps, in bytes (spec 011 FR-001, FR-008; spec 012 FR-001, FR-009). */
export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const AUDIO_MAX_BYTES = 20 * 1024 * 1024;
export const QUOTA_BYTES = 200 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ACCEPTED_AUDIO_TYPES = ["audio/mpeg", "audio/mp4"];
const CREATED_STATUS = 201;
const NOT_FOUND = { error: "not-found" };

/** The label of the images page's file picker. */
const PICKER_LABEL = "Upload an image";
/** The label of the narration page's file picker. */
export const AUDIO_PICKER_LABEL = "Upload narration";

/** What the stand-in keeps of a file of either kind: the server's fields, its owner by email, its declared type and size. */
type StandInFile = {
  id: string;
  ownerEmail: string;
  fileName: string;
  type: string;
  size: number;
  status: string;
  failure: string | null;
  createdAt: string;
};

/** An image as the stand-in keeps it. */
export type StandInImage = StandInFile & { isSoft: boolean; width: number | null; height: number | null };

/** A narration file as the stand-in keeps it: its length in milliseconds once ready. */
export type StandInAudio = StandInFile & { durationMs: number | null };

/** A file the storage stand-in was sent with `PUT`: the image it is the upload of, and its bytes. */
export type StoragePut = { imageId: string; body: Buffer };

/** A narration file the storage stand-in was sent with `PUT`: the narration file it is the upload of, and its bytes. */
export type AudioPut = { audioId: string; body: Buffer };

/** The media routes' and the storage's stand-in; a test may change its fields while the page is open. */
export type MediaStandIn = {
  calls: StandInCall[];
  /** Every creator's images; each request sees only those of the signed-in email. */
  stored: StandInImage[];
  /** Every creator's narration files; each request sees only those of the signed-in email. */
  storedAudio: StandInAudio[];
  /** The bytes the signed-in creator uses besides the stored images' and narration files' sizes. */
  usedBytes: number;
  /** Every image file the storage took. */
  puts: StoragePut[];
  /** Every narration file the storage took. */
  audioPuts: AudioPut[];
  /** Whether the storage refuses every upload (FR-021). */
  isStorageFailing: boolean;
};

/** An image of the signed-in creator by default: ready, 3000 × 2000, not soft, of 2,400,000 bytes. */
export function standInImage(fields: Partial<StandInImage> = {}): StandInImage {
  return {
    id: crypto.randomUUID(),
    ownerEmail: INVITED_EMAIL,
    fileName: "river at dawn.jpg",
    type: "image/jpeg",
    size: 2_400_000,
    status: "ready",
    failure: null,
    isSoft: false,
    width: 3000,
    height: 2000,
    createdAt: "2026-12-18T09:00:00.000Z",
    ...fields,
  };
}

/** A narration file of the signed-in creator by default: a ready MP3 of 440,000 bytes, 1 min 5 s long. */
export function standInAudio(fields: Partial<StandInAudio> = {}): StandInAudio {
  return {
    id: crypto.randomUUID(),
    ownerEmail: INVITED_EMAIL,
    fileName: "the chair by the window.mp3",
    type: "audio/mpeg",
    size: 440_000,
    status: "ready",
    failure: null,
    durationMs: 65_000,
    createdAt: "2026-12-18T09:00:00.000Z",
    ...fields,
  };
}

/** The public address of the image `id`'s thumbnail, as the stand-in answers it. */
export function thumbnailUrlOf(id: string): string {
  return `${STORAGE_ORIGIN}/media-public/images/${id}/thumb.webp`;
}

const IMAGE_UPLOAD_PREFIX = "/media-original/";
const AUDIO_UPLOAD_PREFIX = "/media-original/audio/";

/** The three copies of a ready image at the storage stand-in's public addresses. */
const variantsOf = ({ id, width, height }: StandInImage) => ({
  thumb: { url: thumbnailUrlOf(id), width: 400, height: 267 },
  gallery: { url: `${STORAGE_ORIGIN}/media-public/images/${id}/gallery.webp`, width: 2048, height: 1365 },
  story: { url: `${STORAGE_ORIGIN}/media-public/images/${id}/story.webp`, width, height },
});

/** An image as the server answers it (FR-010, FR-012): copies only when ready, without its owner, type and size. */
const imageAnswerOf = (image: StandInImage) => ({
  id: image.id,
  fileName: image.fileName,
  status: image.status,
  failure: image.failure,
  isSoft: image.isSoft,
  width: image.width,
  height: image.height,
  variants: image.status === "ready" ? variantsOf(image) : null,
  createdAt: image.createdAt,
});

/**
 * A narration file as the server answers it (spec 012 FR-011, FR-013): its length and its one copy only when ready,
 * without its owner, type and size.
 */
const audioAnswerOf = (audio: StandInAudio) => {
  const isReady = audio.status === "ready";
  return {
    id: audio.id,
    fileName: audio.fileName,
    status: audio.status,
    failure: audio.failure,
    durationMs: isReady ? audio.durationMs : null,
    variants: isReady ? { audio: { url: `${STORAGE_ORIGIN}/media-public/audio/${audio.id}/audio.mp3` } } : null,
    createdAt: audio.createdAt,
  };
};

const ownedBy = <File extends StandInFile>(files: readonly File[], email: string) =>
  files.filter(({ ownerEmail }) => ownerEmail === email);

const usedBytesOf = (standIn: MediaStandIn, email: string) =>
  [...ownedBy(standIn.stored, email), ...ownedBy(standIn.storedAudio, email)].reduce(
    (used, { size }) => used + size,
    standIn.usedBytes,
  );

/** What processing makes of an uploaded image in the stand-in: ready, 3000 × 2000, not soft. */
const READY_IMAGE = { status: "ready", failure: null, isSoft: false, width: 3000, height: 2000 };

/** The length the stand-in's processing gives every narration file it makes ready: 2 min 5 s. */
export const PROCESSED_AUDIO_MS = 125_000;
const READY_AUDIO = { status: "ready", failure: null, durationMs: PROCESSED_AUDIO_MS };

/** How the stand-in answers one kind of media: its path, its limits and fields, and where its files are kept. */
type KindStandIn<File extends StandInFile> = {
  path: string;
  acceptedTypes: readonly string[];
  maxBytes: number;
  /** How many times a requested file's size counts against the quota: audio counts its copy too (spec 012 FR-009). */
  quotaCopies: number;
  /** The fields of the list's answer and of an upload request's answer that hold the files. */
  listField: string;
  uploadField: string;
  uploadPrefix: string;
  filesOf: (standIn: MediaStandIn) => File[];
  keep: (standIn: MediaStandIn, files: File[]) => void;
  isUploaded: (standIn: MediaStandIn, id: string) => boolean;
  /** A waiting file of the kind, stored by an upload request. */
  pendingOf: (fields: Pick<StandInFile, "ownerEmail" | "fileName" | "type" | "size" | "createdAt">) => File;
  /** What processing makes of an uploaded file. */
  ready: Partial<File>;
  answerOf: (file: File) => unknown;
};

const IMAGE_KIND: KindStandIn<StandInImage> = {
  path: IMAGES_PATH,
  acceptedTypes: ACCEPTED_IMAGE_TYPES,
  maxBytes: IMAGE_MAX_BYTES,
  quotaCopies: 1,
  listField: "images",
  uploadField: "image",
  uploadPrefix: IMAGE_UPLOAD_PREFIX,
  filesOf: (standIn) => standIn.stored,
  keep: (standIn, files) => {
    standIn.stored = files;
  },
  isUploaded: (standIn, id) => standIn.puts.some(({ imageId }) => imageId === id),
  pendingOf: (fields) => standInImage({ ...fields, status: "pending", width: null, height: null }),
  ready: READY_IMAGE,
  answerOf: imageAnswerOf,
};

const AUDIO_KIND: KindStandIn<StandInAudio> = {
  path: AUDIO_PATH,
  acceptedTypes: ACCEPTED_AUDIO_TYPES,
  maxBytes: AUDIO_MAX_BYTES,
  quotaCopies: 2,
  listField: "audio",
  uploadField: "audio",
  uploadPrefix: AUDIO_UPLOAD_PREFIX,
  filesOf: (standIn) => standIn.storedAudio,
  keep: (standIn, files) => {
    standIn.storedAudio = files;
  },
  isUploaded: (standIn, id) => standIn.audioPuts.some(({ audioId }) => audioId === id),
  pendingOf: (fields) => standInAudio({ ...fields, status: "pending", durationMs: null }),
  ready: READY_AUDIO,
  answerOf: audioAnswerOf,
};

/** Stores `change` to the file `id` as a new object, so the files a test passed in stay as they were. */
function storeChange<File extends StandInFile>({
  standIn,
  kind,
  id,
  change,
}: {
  standIn: MediaStandIn;
  kind: KindStandIn<File>;
  id: string;
  change: Partial<File>;
}): File | undefined {
  kind.keep(
    standIn,
    kind.filesOf(standIn).map((file) => (file.id === id ? { ...file, ...change } : file)),
  );
  return kind.filesOf(standIn).find((file) => file.id === id);
}

/**
 * An upload request (spec 011 FR-001, FR-008; spec 012 FR-001, FR-009): a type the kind does not take is 415
 * `unsupported-type`, over 20 MB 413 `too-large`, over the quota 409 `over-quota`; else a waiting file is stored and
 * answered with its upload address.
 */
function answerUploadRequest<File extends StandInFile>({
  route,
  standIn,
  kind,
  call,
  email,
}: {
  route: Route;
  standIn: MediaStandIn;
  kind: KindStandIn<File>;
  call: StandInCall;
  email: string;
}) {
  const { fileName, type, size } = call.body;
  if (typeof type !== "string" || !kind.acceptedTypes.includes(type))
    return answer(route, 415, { error: "unsupported-type" });
  if (typeof size !== "number" || typeof fileName !== "string") return answer(route, 400, { error: "invalid" });
  if (size > kind.maxBytes) return answer(route, 413, { error: "too-large" });
  if (usedBytesOf(standIn, email) + kind.quotaCopies * size > QUOTA_BYTES)
    return answer(route, 409, { error: "over-quota" });
  const file = kind.pendingOf({ ownerEmail: email, fileName, type, size, createdAt: new Date().toISOString() });
  kind.keep(standIn, [...kind.filesOf(standIn), file]);
  return answer(route, CREATED_STATUS, {
    [kind.uploadField]: kind.answerOf(file),
    upload: { url: `${STORAGE_ORIGIN}${kind.uploadPrefix}${file.id}`, headers: { "content-type": type } },
  });
}

/**
 * A confirm (FR-003, FR-007): a waiting file whose upload the storage took becomes ready; without one it is 409
 * `not-uploaded`; any other state 409 `already-processed`. A retry (FR-007, FR-020): a file failed `processing-failed`
 * becomes ready; any other 409 `not-retryable`.
 */
function answerFileAction<File extends StandInFile>({
  route,
  standIn,
  kind,
  call,
  file,
}: {
  route: Route;
  standIn: MediaStandIn;
  kind: KindStandIn<File>;
  call: StandInCall;
  file: File;
}) {
  const path = `${kind.path}/${file.id}`;
  const answerReady = () =>
    answer(route, 200, kind.answerOf(storeChange({ standIn, kind, id: file.id, change: kind.ready }) ?? file));
  if (call.path === `${path}/confirm`) {
    if (file.status !== "pending") return answer(route, 409, { error: "already-processed" });
    if (!kind.isUploaded(standIn, file.id)) return answer(route, 409, { error: "not-uploaded" });
    return answerReady();
  }
  if (call.path === `${path}/retry`) {
    if (file.failure !== "processing-failed") return answer(route, 409, { error: "not-retryable" });
    return answerReady();
  }
  return answer(route, 404, NOT_FOUND);
}

/**
 * The storage: a `PUT` to an upload address is recorded with its bytes, as an image's or a narration file's by its
 * address, and answered 200, or 403 while `isStorageFailing`; a copy's public address answers a small WebP image.
 */
async function fakeStorage(page: Page, standIn: MediaStandIn): Promise<void> {
  const thumbnail = await imageOf({ type: ImageType.Webp, width: 40, height: 27 });
  await page.route(`${STORAGE_ORIGIN}/**`, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = { "access-control-allow-origin": "*" };
    if (request.method() === "PUT") {
      if (standIn.isStorageFailing) return route.fulfill({ status: 403, headers });
      const body = request.postDataBuffer() ?? Buffer.alloc(0);
      if (pathname.startsWith(AUDIO_UPLOAD_PREFIX))
        standIn.audioPuts.push({ audioId: pathname.slice(AUDIO_UPLOAD_PREFIX.length), body });
      else standIn.puts.push({ imageId: pathname.slice(IMAGE_UPLOAD_PREFIX.length), body });
      return route.fulfill({ status: 200, headers });
    }
    return route.fulfill({ status: 200, headers, contentType: "image/webp", body: thumbnail });
  });
}

/**
 * One kind's routes, after the sign-in check of the server's `/me` (`signInCheckOf`): `GET <path>` lists the signed-in
 * email's files of the kind, most recent first, with the bytes used (both kinds) and the quota; `POST <path>` answers an
 * upload request (`answerUploadRequest`); `POST <path>/<id>/confirm` and `/retry` answer as `answerFileAction` says;
 * another creator's file, a file of the other kind, or another path, is 404 `not-found`.
 */
async function fakeKindRoutes<File extends StandInFile>({
  page,
  auth,
  api,
  standIn,
  kind,
}: {
  page: Page;
  auth: AuthStandIn;
  api: ApiStandIn;
  standIn: MediaStandIn;
  kind: KindStandIn<File>;
}): Promise<void> {
  await page.route(`${API_ORIGIN}${kind.path}**`, async (route) => {
    const call = await callOf(route);
    standIn.calls.push(call);
    const check = signInCheckOf({ auth, api, authorization: call.authorization });
    if ("refused" in check) return answer(route, check.status, check.refused);
    const { email } = check.session;
    const files = ownedBy(kind.filesOf(standIn), email);
    if (call.path === kind.path && call.method === "GET") {
      const answers = files
        .toSorted((first, second) => second.createdAt.localeCompare(first.createdAt))
        .map(kind.answerOf);
      return answer(route, 200, {
        [kind.listField]: answers,
        usedBytes: usedBytesOf(standIn, email),
        quotaBytes: QUOTA_BYTES,
      });
    }
    if (call.path === kind.path && call.method === "POST")
      return answerUploadRequest({ route, standIn, kind, call, email });
    const file = files.find(({ id }) => call.path.startsWith(`${kind.path}/${id}/`));
    if (file === undefined || call.method !== "POST") return answer(route, 404, NOT_FOUND);
    return answerFileAction({ route, standIn, kind, call, file });
  });
}

/**
 * The server's media routes of both kinds (`fakeKindRoutes`), `/media/images` and `/media/audio`, and the storage
 * (`fakeStorage`). Records every request the server gets and every file the storage takes. Registered after `fakeApi`,
 * so it answers the media paths before it.
 */
export async function fakeMedia(
  page: Page,
  {
    auth,
    api,
    images = [],
    audio = [],
    usedBytes = 0,
  }: {
    auth: AuthStandIn;
    api: ApiStandIn;
    images?: readonly StandInImage[];
    audio?: readonly StandInAudio[];
    usedBytes?: number;
  },
): Promise<MediaStandIn> {
  const standIn: MediaStandIn = {
    calls: [],
    stored: [...images],
    storedAudio: [...audio],
    usedBytes,
    puts: [],
    audioPuts: [],
    isStorageFailing: false,
  };
  await fakeStorage(page, standIn);
  await fakeKindRoutes({ page, auth, api, standIn, kind: IMAGE_KIND });
  await fakeKindRoutes({ page, auth, api, standIn, kind: AUDIO_KIND });
  return standIn;
}

/** The stand-ins of the media pages, as `signInWithImages` gives them. */
export type MediaStandIns = {
  auth: AuthStandIn;
  api: ApiStandIn;
  exhibitions: ExhibitionStandIn;
  media: MediaStandIn;
};

/** The files a test stores before the page opens, and the bytes used besides them. */
export type StoredMedia = { images?: readonly StandInImage[]; audio?: readonly StandInAudio[]; usedBytes?: number };

/** A media page: its address and the label of its file picker. */
export type MediaPage = { address: string; pickerLabel: string };

/** The images page of spec 011. */
export const IMAGES_MEDIA_PAGE: MediaPage = { address: IMAGES_PAGE, pickerLabel: PICKER_LABEL };
/** The narration page of spec 012. */
export const AUDIO_MEDIA_PAGE: MediaPage = { address: AUDIO_PAGE, pickerLabel: AUDIO_PICKER_LABEL };

/**
 * Puts the stand-ins in place, with `images` and `audio` stored and `usedBytes` used besides them, and signs the invited
 * email in; the dashboard is then at /studio. Named for the images page of spec 011, its first use; it serves both
 * kinds.
 */
export async function signInWithImages(page: Page, stored: StoredMedia = {}): Promise<MediaStandIns> {
  const standIns = await signInWithExhibitions(page);
  const media = await fakeMedia(page, { ...standIns, ...stored });
  return { ...standIns, media };
}

/**
 * As `signInWithImages`, then opens `mediaPage`, the images page by default, and waits for its file picker. Named for
 * the images page of spec 011, its default; the narration page passes `AUDIO_MEDIA_PAGE`.
 */
export async function openImagesPage(
  page: Page,
  stored: StoredMedia = {},
  { address, pickerLabel }: MediaPage = IMAGES_MEDIA_PAGE,
): Promise<MediaStandIns> {
  const standIns = await signInWithImages(page, stored);
  await page.goto(address);
  await expect(pickerOf(page, pickerLabel)).toBeVisible();
  return standIns;
}

/** The file picker labelled `label`: the images page's by default. */
export function pickerOf(page: Page, label = PICKER_LABEL): Locator {
  return page.getByLabel(label, { exact: true });
}

/** A file to pick: its name, media type and bytes. */
export type PickedFile = { name: string; mimeType: string; buffer: Buffer };

/** Picks `file` with the file picker labelled `label`: the images page's by default. */
export async function pickFile(page: Page, file: PickedFile, label = PICKER_LABEL): Promise<void> {
  await pickerOf(page, label).setInputFiles(file);
}

/** The list item of the file named `fileName`. */
const fileItemOf = (page: Page, fileName: string): Locator => listItemsOf(page).filter({ hasText: fileName });

/** The list item of the image named `fileName`. */
export function imageItemOf(page: Page, fileName: string): Locator {
  return fileItemOf(page, fileName);
}

/** The list item of the narration file named `fileName`. */
export function audioItemOf(page: Page, fileName: string): Locator {
  return fileItemOf(page, fileName);
}

/**
 * Checks that `item` shows the thumbnail at `url`, loaded. The thumbnail is decorative (`alt=""`, the file name is the
 * text beside it), so it has no role to find it by.
 */
export async function expectThumbnailLoaded(item: Locator, url: string): Promise<void> {
  const thumbnail = item.locator("img");
  await expect(thumbnail).toHaveAttribute("src", url);
  await expect
    .poll(() => thumbnail.evaluate((element) => (element as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
}

/** Every list item on the page. */
export function listItemsOf(page: Page): Locator {
  return page.getByRole("listitem");
}

/** The storage line saying `used` MB of the 200 MB quota are used. */
export function quotaLineOf(page: Page, used: string): Locator {
  return page.getByText(`${used} MB of 200 MB used`, { exact: true });
}

/** The upload requests the server stand-in got on `path`, `/media/images` or `/media/audio`. */
export function uploadRequestsOf(media: MediaStandIn, path: string): StandInCall[] {
  return callsTo(media, path, "POST");
}
