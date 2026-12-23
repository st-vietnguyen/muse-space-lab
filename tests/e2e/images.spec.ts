import { expect, type Page, test } from "@playwright/test";

import { ImageType } from "../../packages/contracts/src/index.js";
import { imageOf, svgOf } from "../images.js";
import { API_ORIGIN, callsTo, failApi, RENEWAL_PATH, sessionOf } from "./auth-support.js";
import {
  expectThumbnailLoaded,
  IMAGE_MAX_BYTES,
  imageItemOf,
  IMAGES_PAGE,
  IMAGES_PATH,
  IMAGES_URL,
  type MediaStandIn,
  openImagesPage,
  type PickedFile,
  pickerOf,
  pickFile,
  signInWithImages,
  standInImage,
  thumbnailUrlOf,
} from "./media-support.js";
import { expectNoScriptRan, holdBack, MARKUP, switchOf } from "./support.js";

// Spec 011 T008: the images page at /studio/images (US1 scenarios 1, 3 to 5, US2 scenario 1, US3 scenario 4, FR-018 to
// FR-022, SC-005), with stand-ins for the sign-in service, the server and the storage (`auth-support.ts`,
// `exhibition-support.ts`, `media-support.ts`). How each answer of the media requests is read is tested in
// tests/web/media-api.test.ts, the steps of one upload in tests/web/image-upload.test.ts; here, what the person sees and
// which requests the page makes. FR-023 is held by tests/e2e/sign-in.spec.ts (spec 009 FR-009).
// Page shape decided by the tests: the dashboard has a link "Images" to /studio/images. The images page has a file
// picker labelled "Upload an image" that accepts JPEG, PNG and WebP, disabled while an upload runs; the storage used as "<n> MB of 200 MB used" (MiB,
// at most one decimal); the creator's images as list items, most recent first, each with its file name as text, its
// state word, its thumbnail when ready (decorative, `alt=""`), the warning of a soft image, the reason of a failure,
// and "Try again" for one failed in processing; with none, the text below. While an upload's image is processed, its
// list item says "Processing". A refused upload is an alert with the reason below; an upload that could not be made
// says so with the text below; the stored image then waits in the list. A list that cannot be loaded is an alert with
// the text below and a button "Try again".

const IMAGES_LINK = "Images";
const NO_IMAGES = "You have no images yet.";
const TRY_AGAIN = "Try again";
const WAITING = "Waiting for upload";
const PROCESSING = "Processing";
const READY = "Ready";
const FAILED = "Failed";
const SOFT_WARNING = "This image may look soft when zoomed.";
const TOO_SMALL = "The image is too small: its long edge must be at least 1200 px.";
const PROCESSING_FAILED = "Processing failed.";
const UNSUPPORTED_TYPE = "This file type is not supported. Choose a JPEG, PNG or WebP image.";
const TOO_LARGE = "This file is larger than 20 MB.";
const OVER_QUOTA = "Your storage quota is full.";
const NOT_UPLOADED = "The image could not be uploaded.";
const LIST_CANNOT_BE_LOADED = "Your images cannot be loaded.";
const ACCEPTED_TYPES = "image/jpeg,image/png,image/webp";

const MIB = 1024 * 1024;
/** 12.4 MiB, rounded down to a whole byte. */
const TWELVE_POINT_FOUR_MB = 13_002_342;

const JPEG: PickedFile = {
  name: "river at dawn.jpg",
  mimeType: ImageType.Jpeg,
  buffer: await imageOf({ type: ImageType.Jpeg, width: 3000, height: 2000 }),
};

/** The files refused before anything is uploaded, each with its reason (FR-001, US1 scenario 4). */
const REFUSED_FILES = [
  {
    situation: "an SVG",
    file: { name: "drawing.svg", mimeType: "image/svg+xml", buffer: svgOf({ width: 3000, height: 2000 }) },
    message: UNSUPPORTED_TYPE,
  },
  {
    situation: "a file one byte over 20 MB",
    file: { name: "huge.jpg", mimeType: ImageType.Jpeg, buffer: Buffer.alloc(IMAGE_MAX_BYTES + 1) },
    message: TOO_LARGE,
  },
];

/**
 * The ways an upload cannot be made that the page must survive (FR-021): the files the storage took before the failure,
 * and whether the image the request stored then waits in the list.
 */
const UPLOAD_FAILURES = [
  {
    situation: "the storage refuses the file",
    putsBeforeRestore: 0,
    isLeftWaiting: true,
    fail: (_page: Page, media: MediaStandIn) => {
      media.isStorageFailing = true;
      return Promise.resolve(() => {
        media.isStorageFailing = false;
        return Promise.resolve();
      });
    },
  },
  {
    situation: "the server cannot be reached",
    putsBeforeRestore: 0,
    isLeftWaiting: false,
    fail: (page: Page) => failApi(page, IMAGES_PATH, { isUnreachable: true }),
  },
  {
    situation: "the server does not answer the confirm",
    putsBeforeRestore: 1,
    isLeftWaiting: true,
    fail: (page: Page) => failApi(page, `${IMAGES_PATH}/*/confirm`, { isUnreachable: true }),
  },
];

const listItemsOf = (page: Page) => page.getByRole("listitem");
const quotaLineOf = (page: Page, used: string) => page.getByText(`${used} MB of 200 MB used`, { exact: true });

/** The upload requests the server stand-in got. */
const uploadRequestsOf = (media: MediaStandIn) => callsTo(media, IMAGES_PATH, "POST");

test.describe("the images page", () => {
  test("should open the images page from the dashboard's link, with the empty text and nothing used", async ({
    page,
  }) => {
    const { media } = await openImagesPage(page);
    await page.goto("/studio");

    await page.getByRole("link", { name: IMAGES_LINK, exact: true }).click();

    await expect(page).toHaveURL(IMAGES_URL);
    await expect(page.getByText(NO_IMAGES, { exact: true })).toBeVisible();
    await expect(quotaLineOf(page, "0")).toBeVisible();
    await expect(listItemsOf(page)).toHaveCount(0);
    await expect(pickerOf(page)).toHaveAttribute("accept", ACCEPTED_TYPES);
    expect(callsTo(media, IMAGES_PATH, "GET").length).toBeGreaterThan(0);
  });

  test("should say the images cannot be loaded when the server answers 500, and load them with Try again", async ({
    page,
  }) => {
    const { media } = await signInWithImages(page, { images: [standInImage({ fileName: "harbour.jpg" })] });
    const restore = await failApi(page, IMAGES_PATH);

    await page.goto(IMAGES_PAGE);

    await expect(page.getByRole("alert")).toHaveText(LIST_CANNOT_BE_LOADED);
    await expect(listItemsOf(page)).toHaveCount(0);
    const listCallsBefore = callsTo(media, IMAGES_PATH, "GET").length;
    await restore();
    await switchOf(page, TRY_AGAIN).click();
    await expect(imageItemOf(page, "harbour.jpg")).toContainText(READY);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(callsTo(media, IMAGES_PATH, "GET").length).toBeGreaterThan(listCallsBefore);
  });

  test("should show the storage used in MB, to one decimal, out of the quota", async ({ page }) => {
    await openImagesPage(page, { usedBytes: TWELVE_POINT_FOUR_MB });

    await expect(quotaLineOf(page, "12.4")).toBeVisible();
  });

  test("should list the creator's images most recent first, each with its file name and state word", async ({
    page,
  }) => {
    const listed = [
      { image: standInImage({ fileName: "a-ready.jpg", createdAt: "2026-12-18T12:00:00.000Z" }), word: READY },
      {
        image: standInImage({
          fileName: "d-processing.png",
          status: "processing",
          createdAt: "2026-12-18T11:00:00.000Z",
        }),
        word: PROCESSING,
      },
      {
        image: standInImage({ fileName: "b-waiting.webp", status: "pending", createdAt: "2026-12-18T10:00:00.000Z" }),
        word: WAITING,
      },
      {
        image: standInImage({
          fileName: "c-failed.jpg",
          status: "failed",
          failure: "too-small",
          createdAt: "2026-12-18T09:00:00.000Z",
        }),
        word: FAILED,
      },
    ];
    const words = listed.map(({ word }) => word);
    await openImagesPage(page, { images: listed.map(({ image }) => image).toReversed() });

    await expect(listItemsOf(page)).toHaveCount(listed.length);
    for (const [index, { image, word }] of listed.entries()) {
      const item = listItemsOf(page).nth(index);
      await expect(item).toContainText(image.fileName);
      await expect(item).toContainText(word);
      for (const otherWord of words.filter((other) => other !== word)) await expect(item).not.toContainText(otherWord);
    }
    await expect(listItemsOf(page).nth(1).locator("img")).toHaveCount(0);
  });

  test("should upload a picked JPEG straight to storage, show it processing, then ready with its thumbnail", async ({
    page,
  }) => {
    const { auth, media } = await openImagesPage(page);
    const releaseConfirm = await holdBack(page, `${API_ORIGIN}${IMAGES_PATH}/*/confirm`, (route) => route.fallback());

    await pickFile(page, JPEG);

    const item = imageItemOf(page, JPEG.name);
    await expect(item).toContainText(PROCESSING);
    await expect(pickerOf(page)).toBeDisabled();
    expect(uploadRequestsOf(media).map(({ body, authorization }) => ({ body, authorization }))).toEqual([
      {
        body: { fileName: JPEG.name, type: ImageType.Jpeg, size: JPEG.buffer.length },
        authorization: `Bearer ${sessionOf(auth).accessToken}`,
      },
    ]);
    const [image] = media.stored;
    expect(media.puts).toEqual([{ imageId: image?.id, body: JPEG.buffer }]);
    releaseConfirm();

    await expect(item).toContainText(READY);
    await expect(item).not.toContainText(PROCESSING);
    await expect(item).toHaveCount(1);
    await expectThumbnailLoaded(item, thumbnailUrlOf(image?.id ?? ""));
    await expect(pickerOf(page)).toBeEnabled();
    expect(callsTo(media, `${IMAGES_PATH}/${image?.id}/confirm`, "POST")).toHaveLength(1);
  });

  for (const { situation, file, message } of REFUSED_FILES) {
    test(`should refuse ${situation} with its reason and upload nothing`, async ({ page }) => {
      const { media } = await openImagesPage(page);

      await pickFile(page, file);

      await expect(page.getByRole("alert")).toHaveText(message);
      await expect(pickerOf(page)).toBeEnabled();
      expect(media.puts).toEqual([]);
      expect(media.stored).toEqual([]);
    });
  }

  test("should say the storage quota is full and upload nothing when the file would pass it", async ({ page }) => {
    const { media } = await openImagesPage(page, { usedBytes: 199 * MIB });

    await pickFile(page, { name: "two megabytes.jpg", mimeType: ImageType.Jpeg, buffer: Buffer.alloc(2 * MIB) });

    await expect(page.getByRole("alert")).toHaveText(OVER_QUOTA);
    expect(media.puts).toEqual([]);
    expect(media.stored).toEqual([]);
  });

  test("should warn that a soft ready image may look soft when zoomed, and not warn for a sharp one", async ({
    page,
  }) => {
    const soft = standInImage({ fileName: "soft.jpg", isSoft: true, width: 1800, height: 1200 });
    const sharp = standInImage({ fileName: "sharp.jpg" });
    await openImagesPage(page, { images: [soft, sharp] });

    await expect(imageItemOf(page, soft.fileName)).toContainText(SOFT_WARNING);
    await expect(imageItemOf(page, sharp.fileName)).not.toContainText(SOFT_WARNING);
  });

  test("should show a rejected image's reason and no Try again", async ({ page }) => {
    const rejected = standInImage({
      fileName: "small.jpg",
      status: "failed",
      failure: "too-small",
      width: null,
      height: null,
    });
    await openImagesPage(page, { images: [rejected] });

    const item = imageItemOf(page, rejected.fileName);
    await expect(item).toContainText(TOO_SMALL);
    await expect(item).toContainText(FAILED);
    await expect(item.getByRole("button", { name: TRY_AGAIN })).toHaveCount(0);
    await expect(item.locator("img")).toHaveCount(0);
  });

  test("should retry an image failed in processing with Try again and show it ready", async ({ page }) => {
    const failed = standInImage({
      fileName: "harbour.png",
      status: "failed",
      failure: "processing-failed",
      width: null,
      height: null,
    });
    const { media } = await openImagesPage(page, { images: [failed] });
    const item = imageItemOf(page, failed.fileName);
    await expect(item).toContainText(PROCESSING_FAILED);

    await item.getByRole("button", { name: TRY_AGAIN, exact: true }).click();

    await expect(item).toContainText(READY);
    await expect(item).not.toContainText(PROCESSING_FAILED);
    await expect(item.getByRole("button", { name: TRY_AGAIN })).toHaveCount(0);
    await expectThumbnailLoaded(item, thumbnailUrlOf(failed.id));
    expect(callsTo(media, `${IMAGES_PATH}/${failed.id}/retry`, "POST")).toHaveLength(1);
  });

  for (const { situation, putsBeforeRestore, isLeftWaiting, fail } of UPLOAD_FAILURES) {
    test(`should say the image could not be uploaded when ${situation}, and upload it when picked again`, async ({
      page,
    }) => {
      const { media } = await openImagesPage(page);
      const restore = await fail(page, media);

      await pickFile(page, JPEG);

      await expect(page.getByText(NOT_UPLOADED, { exact: true })).toBeVisible();
      await expect(pickerOf(page)).toBeEnabled();
      await expect(imageItemOf(page, JPEG.name)).toHaveCount(isLeftWaiting ? 1 : 0);
      if (isLeftWaiting) await expect(imageItemOf(page, JPEG.name)).toContainText(WAITING);
      expect(media.puts).toHaveLength(putsBeforeRestore);
      await restore();
      await pickFile(page, { ...JPEG, name: "river at dusk.jpg" });
      await expect(imageItemOf(page, "river at dusk.jpg")).toContainText(READY);
      await expect(page.getByText(NOT_UPLOADED, { exact: true })).toHaveCount(0);
      expect(media.puts).toHaveLength(putsBeforeRestore + 1);
      expect(media.puts.at(-1)?.body).toEqual(JPEG.buffer);
    });
  }

  test("should show a picked file's name holding markup as text and run no script", async ({ page }) => {
    await openImagesPage(page);

    await pickFile(page, { ...JPEG, name: MARKUP });

    await expect(imageItemOf(page, MARKUP)).toContainText(READY);
    await expectNoScriptRan(page);
  });

  test("should renew a sign-in the server refuses at an upload request, and upload with the renewed sign-in", async ({
    page,
  }) => {
    const { auth, api, media } = await openImagesPage(page);
    const first = sessionOf(auth);
    api.refusedTokens.push(first.accessToken);

    await pickFile(page, JPEG);

    await expect.poll(() => callsTo(auth, RENEWAL_PATH).length).toBe(1);
    expect(callsTo(auth, RENEWAL_PATH).map(({ body }) => body)).toEqual([
      expect.objectContaining({ refresh_token: first.refreshToken }),
    ]);
    const renewed = `Bearer ${sessionOf(auth, 2).accessToken}`;
    await expect.poll(() => callsTo(api, "/me").at(-1)?.authorization).toBe(renewed);
    await expect(page).toHaveURL(IMAGES_URL);
    await expect(pickerOf(page)).toBeEnabled();
    expect(media.puts).toEqual([]);
    // Uploaded with the renewed sign-in once the creator picks the file again.
    await pickFile(page, { ...JPEG, name: "river at dusk.jpg" });
    await expect(imageItemOf(page, "river at dusk.jpg")).toContainText(READY);
    expect(uploadRequestsOf(media).map(({ authorization }) => authorization)).toEqual([
      `Bearer ${first.accessToken}`,
      renewed,
    ]);
  });
});
