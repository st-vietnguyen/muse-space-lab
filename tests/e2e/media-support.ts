import { expect, type Locator, type Page, type Route } from "@playwright/test";

import { ImageType } from "../../packages/contracts/src/index.js";
import { imageOf } from "../images.js";
import {
  answer,
  API_ORIGIN,
  type ApiStandIn,
  type AuthStandIn,
  callOf,
  INVITED_EMAIL,
  signInCheckOf,
  type StandInCall,
} from "./auth-support.js";
import { type ExhibitionStandIn, signInWithExhibitions } from "./exhibition-support.js";

// Spec 011: the stand-ins for the server's media routes and for the storage in the browser tests, next to the stand-ins
// of specs 009 and 010, with the same sign-in check as `/me`. The real routes, storage and processing are covered by
// the integration tests (plan, "Tests").

/** The storage's address in the browser tests; `.invalid` never resolves, so nothing leaves. */
export const STORAGE_ORIGIN = "http://storage.invalid";

/** The address of the images page (spec 011, "Assumptions"). */
export const IMAGES_URL = /\/studio\/images$/;
export const IMAGES_PAGE = "/studio/images";

/** The server's path of the list and of an upload request. */
export const IMAGES_PATH = "/media/images";
/** The largest file and the quota the server keeps, in bytes (FR-001, FR-008). */
export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const QUOTA_BYTES = 200 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const CREATED_STATUS = 201;
const NOT_FOUND = { error: "not-found" };

/** The label of the images page's file picker. */
const PICKER_LABEL = "Upload an image";

/** An image as the stand-in keeps it: the server's fields, its owner by email, its declared type and size. */
export type StandInImage = {
  id: string;
  ownerEmail: string;
  fileName: string;
  type: string;
  size: number;
  status: string;
  failure: string | null;
  isSoft: boolean;
  width: number | null;
  height: number | null;
  createdAt: string;
};

/** A file the storage stand-in was sent with `PUT`: the image it is the upload of, and its bytes. */
export type StoragePut = { imageId: string; body: Buffer };

/** The media routes' and the storage's stand-in; a test may change its fields while the page is open. */
export type MediaStandIn = {
  calls: StandInCall[];
  /** Every creator's images; each request sees only those of the signed-in email. */
  stored: StandInImage[];
  /** The bytes the signed-in creator uses besides the stored images' sizes. */
  usedBytes: number;
  /** Every file the storage took. */
  puts: StoragePut[];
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

/** The public address of the image `id`'s thumbnail, as the stand-in answers it. */
export function thumbnailUrlOf(id: string): string {
  return `${STORAGE_ORIGIN}/media-public/images/${id}/thumb.webp`;
}

const uploadPathOf = (id: string) => `/media-original/${id}`;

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

const imagesOf = (stored: readonly StandInImage[], email: string) =>
  stored.filter(({ ownerEmail }) => ownerEmail === email);

const usedBytesOf = (standIn: MediaStandIn, email: string) =>
  imagesOf(standIn.stored, email).reduce((used, { size }) => used + size, standIn.usedBytes);

/** Stores `change` to the image `id` as a new object, so the images a test passed in stay as they were. */
function storeChange(standIn: MediaStandIn, id: string, change: Partial<StandInImage>): StandInImage | undefined {
  standIn.stored = standIn.stored.map((image) => (image.id === id ? { ...image, ...change } : image));
  return standIn.stored.find((image) => image.id === id);
}

/** What processing makes of an uploaded image in the stand-in: ready, 3000 × 2000, not soft. */
const READY = { status: "ready", failure: null, isSoft: false, width: 3000, height: 2000 };

/**
 * An upload request (FR-001, FR-008): a type other than JPEG, PNG or WebP is 415 `unsupported-type`, over 20 MB 413
 * `too-large`, over the quota 409 `over-quota`; else a waiting image is stored and answered with its upload address.
 */
function answerUploadRequest({
  route,
  standIn,
  call,
  email,
}: {
  route: Route;
  standIn: MediaStandIn;
  call: StandInCall;
  email: string;
}) {
  const { fileName, type, size } = call.body;
  if (typeof type !== "string" || !ACCEPTED_TYPES.includes(type))
    return answer(route, 415, { error: "unsupported-type" });
  if (typeof size !== "number" || typeof fileName !== "string") return answer(route, 400, { error: "invalid" });
  if (size > IMAGE_MAX_BYTES) return answer(route, 413, { error: "too-large" });
  if (usedBytesOf(standIn, email) + size > QUOTA_BYTES) return answer(route, 409, { error: "over-quota" });
  const image = standInImage({
    ownerEmail: email,
    fileName,
    type,
    size,
    status: "pending",
    width: null,
    height: null,
    createdAt: new Date().toISOString(),
  });
  standIn.stored.push(image);
  return answer(route, CREATED_STATUS, {
    image: imageAnswerOf(image),
    upload: { url: `${STORAGE_ORIGIN}${uploadPathOf(image.id)}`, headers: { "content-type": type } },
  });
}

/**
 * A confirm (FR-003, FR-007): a waiting image whose file the storage took becomes ready; without a file it is 409
 * `not-uploaded`; any other state 409 `already-processed`. A retry (FR-007, FR-020): an image failed
 * `processing-failed` becomes ready; any other 409 `not-retryable`.
 */
function answerImageAction({
  route,
  standIn,
  call,
  image,
}: {
  route: Route;
  standIn: MediaStandIn;
  call: StandInCall;
  image: StandInImage;
}) {
  const path = `${IMAGES_PATH}/${image.id}`;
  if (call.path === `${path}/confirm`) {
    if (image.status !== "pending") return answer(route, 409, { error: "already-processed" });
    if (!standIn.puts.some(({ imageId }) => imageId === image.id)) return answer(route, 409, { error: "not-uploaded" });
    return answer(route, 200, imageAnswerOf(storeChange(standIn, image.id, READY) ?? image));
  }
  if (call.path === `${path}/retry`) {
    if (image.failure !== "processing-failed") return answer(route, 409, { error: "not-retryable" });
    return answer(route, 200, imageAnswerOf(storeChange(standIn, image.id, READY) ?? image));
  }
  return answer(route, 404, NOT_FOUND);
}

/**
 * The storage: a `PUT` to an upload address is recorded with its bytes and answered 200, or 403 while
 * `isStorageFailing`; a copy's public address answers a small WebP image.
 */
async function fakeStorage(page: Page, standIn: MediaStandIn): Promise<void> {
  const thumbnail = await imageOf({ type: ImageType.Webp, width: 40, height: 27 });
  await page.route(`${STORAGE_ORIGIN}/**`, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = { "access-control-allow-origin": "*" };
    if (request.method() === "PUT") {
      if (standIn.isStorageFailing) return route.fulfill({ status: 403, headers });
      const imageId = pathname.slice(uploadPathOf("").length);
      standIn.puts.push({ imageId, body: request.postDataBuffer() ?? Buffer.alloc(0) });
      return route.fulfill({ status: 200, headers });
    }
    return route.fulfill({ status: 200, headers, contentType: "image/webp", body: thumbnail });
  });
}

/**
 * The server's media routes, after the sign-in check of its `/me` (`signInCheckOf`): `GET /media/images` lists the
 * signed-in email's images, most recent first, with the bytes used and the quota; `POST /media/images` answers an upload
 * request (`answerUploadRequest`); `POST /media/images/<id>/confirm` and `/retry` answer as `answerImageAction` says;
 * another creator's image, or another path, is 404 `not-found`. And the storage (`fakeStorage`). Records every request
 * the server gets and every file the storage takes. Registered after `fakeApi`, so it answers the media paths before it.
 */
export async function fakeMedia(
  page: Page,
  {
    auth,
    api,
    images = [],
    usedBytes = 0,
  }: { auth: AuthStandIn; api: ApiStandIn; images?: readonly StandInImage[]; usedBytes?: number },
): Promise<MediaStandIn> {
  const standIn: MediaStandIn = { calls: [], stored: [...images], usedBytes, puts: [], isStorageFailing: false };
  await fakeStorage(page, standIn);
  await page.route(`${API_ORIGIN}${IMAGES_PATH}**`, async (route) => {
    const call = await callOf(route);
    standIn.calls.push(call);
    const check = signInCheckOf({ auth, api, authorization: call.authorization });
    if ("refused" in check) return answer(route, check.status, check.refused);
    const { email } = check.session;
    if (call.path === IMAGES_PATH && call.method === "GET") {
      const images = imagesOf(standIn.stored, email)
        .toSorted((first, second) => second.createdAt.localeCompare(first.createdAt))
        .map(imageAnswerOf);
      return answer(route, 200, { images, usedBytes: usedBytesOf(standIn, email), quotaBytes: QUOTA_BYTES });
    }
    if (call.path === IMAGES_PATH && call.method === "POST")
      return answerUploadRequest({ route, standIn, call, email });
    const image = imagesOf(standIn.stored, email).find(({ id }) => call.path.startsWith(`${IMAGES_PATH}/${id}/`));
    if (image === undefined || call.method !== "POST") return answer(route, 404, NOT_FOUND);
    return answerImageAction({ route, standIn, call, image });
  });
  return standIn;
}

/** The stand-ins of the images page, as `signInWithImages` gives them. */
export type ImagesStandIns = {
  auth: AuthStandIn;
  api: ApiStandIn;
  exhibitions: ExhibitionStandIn;
  media: MediaStandIn;
};

/**
 * Puts the stand-ins in place, with `images` stored and `usedBytes` used besides them, and signs the invited email in;
 * the dashboard is then at /studio.
 */
export async function signInWithImages(
  page: Page,
  { images = [], usedBytes = 0 }: { images?: readonly StandInImage[]; usedBytes?: number } = {},
): Promise<ImagesStandIns> {
  const standIns = await signInWithExhibitions(page);
  const media = await fakeMedia(page, { ...standIns, images, usedBytes });
  return { ...standIns, media };
}

/** As `signInWithImages`, then opens the images page and waits for its file picker. */
export async function openImagesPage(
  page: Page,
  stored: { images?: readonly StandInImage[]; usedBytes?: number } = {},
): Promise<ImagesStandIns> {
  const standIns = await signInWithImages(page, stored);
  await page.goto(IMAGES_PAGE);
  await expect(pickerOf(page)).toBeVisible();
  return standIns;
}

/** The images page's file picker. */
export function pickerOf(page: Page): Locator {
  return page.getByLabel(PICKER_LABEL, { exact: true });
}

/** A file to pick: its name, media type and bytes. */
export type PickedFile = { name: string; mimeType: string; buffer: Buffer };

/** Picks `file` with the images page's file picker. */
export async function pickFile(page: Page, file: PickedFile): Promise<void> {
  await pickerOf(page).setInputFiles(file);
}

/** The list item of the image named `fileName`. */
export function imageItemOf(page: Page, fileName: string): Locator {
  return page.getByRole("listitem").filter({ hasText: fileName });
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
