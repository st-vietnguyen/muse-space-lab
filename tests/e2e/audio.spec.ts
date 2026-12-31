import { expect, type Page, test } from "@playwright/test";

import { m4aOf, REFERENCE_NARRATION, wavOf } from "../audio.js";
import { API_ORIGIN, callsTo, failApi, NOT_INVITED_EMAIL, sessionOf } from "./auth-support.js";
import {
  AUDIO_MAX_BYTES,
  AUDIO_MEDIA_PAGE,
  AUDIO_PAGE,
  AUDIO_PATH,
  AUDIO_PICKER_LABEL,
  AUDIO_URL,
  audioItemOf,
  listItemsOf,
  openImagesPage,
  type PickedFile,
  pickerOf,
  pickFile,
  quotaLineOf,
  signInWithImages,
  standInAudio,
  standInImage,
  type StoredMedia,
  uploadRequestsOf,
} from "./media-support.js";
import { expectNoScriptRan, holdBack, MARKUP, switchOf } from "./support.js";

// Spec 012 T012: the narration page at /studio/audio (US1, US2 scenario 1, FR-018 to FR-022, SC-005), with stand-ins
// for the sign-in service, the server and the storage (`auth-support.ts`, `exhibition-support.ts`, `media-support.ts`).
// How each answer of the narration requests is read is tested in tests/web/media-api.test.ts, the file type a picked
// file is declared as in tests/web/audio-type.test.ts, the steps of one upload in tests/web/image-upload.test.ts; here,
// what the person sees and which requests the page makes. The real routes, measuring and storage are the integration
// tests'; the stand-in makes every processed file ready with a length of 2 min 5 s (`PROCESSED_AUDIO_MS`). FR-023 is
// held by tests/e2e/sign-in.spec.ts (spec 009 FR-009).
// Page shape decided by the tests and the plan ("The website"): the dashboard has a link "Narration" to /studio/audio.
// The narration page has the heading "Narration" and a file picker labelled "Upload narration" that accepts MP3 and
// M4A, disabled while an upload runs; the storage used as "<n> MB of 200 MB used" (as the images page); the creator's
// narration files as list items, most recent first, each with its file name as text, its state word, its length as
// m:ss when ready, the reason of a failure, and "Try again" for one failed in processing; with none, the text below. A
// refused upload is an alert with the reason below; an upload that could not be made says so with the text below. A
// list that cannot be loaded is an alert with the text below and a button "Try again". Lengths here are whole seconds:
// how a length between two seconds is rounded on the page is not decided by the spec.

const AUDIO_LINK = "Narration";
const HEADING = "Narration";
const NO_AUDIO = "You have no narration yet.";
const TRY_AGAIN = "Try again";
const WAITING = "Waiting for upload";
const PROCESSING = "Processing";
const READY = "Ready";
const FAILED = "Failed";
const TOO_LONG = "The narration is longer than 5 minutes.";
const PROCESSING_FAILED = "Processing failed.";
const UNSUPPORTED_TYPE = "This file type is not supported. Choose an MP3 or M4A file.";
const TOO_LARGE = "This file is larger than 20 MB.";
const OVER_QUOTA = "Your storage quota is full.";
const NOT_UPLOADED = "The narration could not be uploaded.";
const LIST_CANNOT_BE_LOADED = "Your narration cannot be loaded.";
const ACCEPTED_TYPES = "audio/mpeg,audio/mp4,.mp3,.m4a";
/** `PROCESSED_AUDIO_MS`, 125,000 ms, as the page shows it. */
const PROCESSED_LENGTH = "2:05";
/** Any length the page shows as m:ss. */
const ANY_LENGTH = /\d+:\d\d/;

const MIB = 1024 * 1024;

const MP3: PickedFile = { name: "the chair by the window.mp3", mimeType: "audio/mpeg", buffer: REFERENCE_NARRATION };

const openAudioPage = (page: Page, stored: StoredMedia = {}) => openImagesPage(page, stored, AUDIO_MEDIA_PAGE);
const pickAudio = (page: Page, file: PickedFile) => pickFile(page, file, AUDIO_PICKER_LABEL);
const audioPickerOf = (page: Page) => pickerOf(page, AUDIO_PICKER_LABEL);

test.describe("the narration page", () => {
  test("should open the narration page from the dashboard's link, with the empty text and nothing used", async ({
    page,
  }) => {
    const { media } = await openAudioPage(page);
    await page.goto("/studio");

    await page.getByRole("link", { name: AUDIO_LINK, exact: true }).click();

    await expect(page).toHaveURL(AUDIO_URL);
    await expect(page.getByRole("heading", { name: HEADING, exact: true })).toBeVisible();
    await expect(page.getByText(NO_AUDIO, { exact: true })).toBeVisible();
    await expect(quotaLineOf(page, "0")).toBeVisible();
    await expect(listItemsOf(page)).toHaveCount(0);
    await expect(audioPickerOf(page)).toHaveAttribute("accept", ACCEPTED_TYPES);
    expect(callsTo(media, AUDIO_PATH, "GET").length).toBeGreaterThan(0);
  });

  test("should say the narration cannot be loaded when the server answers 500, and load it with Try again", async ({
    page,
  }) => {
    const { media } = await signInWithImages(page, { audio: [standInAudio({ fileName: "harbour.mp3" })] });
    const restore = await failApi(page, AUDIO_PATH);

    await page.goto(AUDIO_PAGE);

    await expect(page.getByRole("alert")).toHaveText(LIST_CANNOT_BE_LOADED);
    await expect(listItemsOf(page)).toHaveCount(0);
    const listCallsBefore = callsTo(media, AUDIO_PATH, "GET").length;
    await restore();
    await switchOf(page, TRY_AGAIN).click();
    await expect(audioItemOf(page, "harbour.mp3")).toContainText(READY);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(callsTo(media, AUDIO_PATH, "GET").length).toBeGreaterThan(listCallsBefore);
  });

  test("should list only the creator's narration, most recent first, with its state word and its length when ready", async ({
    page,
  }) => {
    const listed = [
      {
        audio: standInAudio({ fileName: "a-ready.mp3", durationMs: 65_000, createdAt: "2026-12-18T12:00:00.000Z" }),
        word: READY,
        length: "1:05",
      },
      {
        audio: standInAudio({
          fileName: "b-processing.m4a",
          status: "processing",
          durationMs: null,
          createdAt: "2026-12-18T11:00:00.000Z",
        }),
        word: PROCESSING,
        length: undefined,
      },
      {
        audio: standInAudio({
          fileName: "c-waiting.mp3",
          status: "pending",
          durationMs: null,
          createdAt: "2026-12-18T10:00:00.000Z",
        }),
        word: WAITING,
        length: undefined,
      },
      {
        audio: standInAudio({
          fileName: "d-five-minutes.m4a",
          durationMs: 300_000,
          createdAt: "2026-12-18T09:30:00.000Z",
        }),
        word: READY,
        length: "5:00",
      },
      {
        audio: standInAudio({
          fileName: "e-failed.mp3",
          status: "failed",
          failure: "unreadable",
          durationMs: null,
          createdAt: "2026-12-18T09:00:00.000Z",
        }),
        word: FAILED,
        length: undefined,
      },
    ];
    const words = [READY, PROCESSING, WAITING, FAILED];
    await openAudioPage(page, {
      audio: [
        ...listed.map(({ audio }) => audio).toReversed(),
        standInAudio({
          fileName: "someone else.mp3",
          ownerEmail: NOT_INVITED_EMAIL,
          createdAt: "2026-12-18T13:00:00.000Z",
        }),
      ],
      images: [standInImage({ fileName: "harbour.jpg" })],
    });

    await expect(listItemsOf(page)).toHaveCount(listed.length);
    for (const [index, { audio, word, length }] of listed.entries()) {
      const item = listItemsOf(page).nth(index);
      await expect(item).toContainText(audio.fileName);
      await expect(item).toContainText(word);
      for (const otherWord of words.filter((other) => other !== word)) await expect(item).not.toContainText(otherWord);
      if (length === undefined) await expect(item).not.toContainText(ANY_LENGTH);
      else await expect(item).toContainText(length);
    }
    await expect(audioItemOf(page, "harbour.jpg")).toHaveCount(0);
    await expect(audioItemOf(page, "someone else.mp3")).toHaveCount(0);
  });

  test("should upload a picked MP3 straight to storage, show it processing, then ready with its length", async ({
    page,
  }) => {
    const { auth, media } = await openAudioPage(page);
    const releaseConfirm = await holdBack(page, `${API_ORIGIN}${AUDIO_PATH}/*/confirm`, (route) => route.fallback());

    await pickAudio(page, MP3);

    const item = audioItemOf(page, MP3.name);
    await expect(item).toContainText(PROCESSING);
    await expect(audioPickerOf(page)).toBeDisabled();
    expect(uploadRequestsOf(media, AUDIO_PATH).map(({ body, authorization }) => ({ body, authorization }))).toEqual([
      {
        body: { fileName: MP3.name, type: "audio/mpeg", size: MP3.buffer.length },
        authorization: `Bearer ${sessionOf(auth).accessToken}`,
      },
    ]);
    const [audio] = media.storedAudio;
    expect(media.audioPuts).toEqual([{ audioId: audio?.id, body: MP3.buffer }]);
    expect(media.puts).toEqual([]);
    releaseConfirm();

    await expect(item).toContainText(READY);
    await expect(item).toContainText(PROCESSED_LENGTH);
    await expect(item).not.toContainText(PROCESSING);
    await expect(item).toHaveCount(1);
    await expect(audioPickerOf(page)).toBeEnabled();
    expect(callsTo(media, `${AUDIO_PATH}/${audio?.id}/confirm`, "POST")).toHaveLength(1);
  });

  test("should declare a file the browser gives no type, named .m4a, as M4A and upload it", async ({ page }) => {
    const { media } = await openAudioPage(page);
    const m4a = { name: "voice.m4a", mimeType: "", buffer: m4aOf({ seconds: 3 }) };

    await pickAudio(page, m4a);

    await expect(audioItemOf(page, m4a.name)).toContainText(READY);
    expect(uploadRequestsOf(media, AUDIO_PATH).map(({ body }) => body)).toEqual([
      { fileName: m4a.name, type: "audio/mp4", size: m4a.buffer.length },
    ]);
    expect(media.audioPuts.map(({ body }) => body)).toEqual([m4a.buffer]);
  });

  test("should refuse a WAV as unsupported without a request or an upload", async ({ page }) => {
    const { media } = await openAudioPage(page);

    await pickAudio(page, { name: "voice.wav", mimeType: "audio/wav", buffer: wavOf({ seconds: 1 }) });

    await expect(page.getByRole("alert")).toHaveText(UNSUPPORTED_TYPE);
    await expect(audioPickerOf(page)).toBeEnabled();
    expect(uploadRequestsOf(media, AUDIO_PATH)).toEqual([]);
    expect(media.audioPuts).toEqual([]);
  });

  test("should refuse a file one byte over 20 MB with its reason and upload nothing", async ({ page }) => {
    const { media } = await openAudioPage(page);

    await pickAudio(page, { name: "huge.mp3", mimeType: "audio/mpeg", buffer: Buffer.alloc(AUDIO_MAX_BYTES + 1) });

    await expect(page.getByRole("alert")).toHaveText(TOO_LARGE);
    await expect(audioPickerOf(page)).toBeEnabled();
    expect(media.audioPuts).toEqual([]);
    expect(media.storedAudio).toEqual([]);
  });

  test("should say the storage quota is full and upload nothing when the file would pass it", async ({ page }) => {
    const { media } = await openAudioPage(page, { usedBytes: 199 * MIB });

    await pickAudio(page, { name: "two megabytes.mp3", mimeType: "audio/mpeg", buffer: Buffer.alloc(2 * MIB) });

    await expect(page.getByRole("alert")).toHaveText(OVER_QUOTA);
    expect(media.audioPuts).toEqual([]);
    expect(media.storedAudio).toEqual([]);
  });

  test("should show a file rejected as too long with its reason and no Try again", async ({ page }) => {
    const rejected = standInAudio({ fileName: "long.mp3", status: "failed", failure: "too-long", durationMs: null });
    await openAudioPage(page, { audio: [rejected] });

    const item = audioItemOf(page, rejected.fileName);
    await expect(item).toContainText(TOO_LONG);
    await expect(item).toContainText(FAILED);
    await expect(item.getByRole("button", { name: TRY_AGAIN })).toHaveCount(0);
  });

  test("should retry a file failed in processing with Try again and show it ready with its length", async ({
    page,
  }) => {
    const failed = standInAudio({
      fileName: "harbour.m4a",
      status: "failed",
      failure: "processing-failed",
      durationMs: null,
    });
    const { media } = await openAudioPage(page, { audio: [failed] });
    const item = audioItemOf(page, failed.fileName);
    await expect(item).toContainText(PROCESSING_FAILED);

    await item.getByRole("button", { name: TRY_AGAIN, exact: true }).click();

    await expect(item).toContainText(READY);
    await expect(item).toContainText(PROCESSED_LENGTH);
    await expect(item).not.toContainText(PROCESSING_FAILED);
    await expect(item.getByRole("button", { name: TRY_AGAIN })).toHaveCount(0);
    expect(callsTo(media, `${AUDIO_PATH}/${failed.id}/retry`, "POST")).toHaveLength(1);
  });

  test("should say the narration could not be uploaded when the storage refuses it, and upload it when picked again", async ({
    page,
  }) => {
    const { media } = await openAudioPage(page);
    media.isStorageFailing = true;

    await pickAudio(page, MP3);

    await expect(page.getByText(NOT_UPLOADED, { exact: true })).toBeVisible();
    await expect(audioPickerOf(page)).toBeEnabled();
    await expect(audioItemOf(page, MP3.name)).toContainText(WAITING);
    expect(media.audioPuts).toEqual([]);
    media.isStorageFailing = false;
    await pickAudio(page, { ...MP3, name: "the chair at dusk.mp3" });
    await expect(audioItemOf(page, "the chair at dusk.mp3")).toContainText(READY);
    await expect(page.getByText(NOT_UPLOADED, { exact: true })).toHaveCount(0);
    expect(media.audioPuts.map(({ body }) => body)).toEqual([MP3.buffer]);
  });

  test("should show a picked file's name holding markup as text and run no script", async ({ page }) => {
    await openAudioPage(page);

    await pickAudio(page, { ...MP3, name: MARKUP });

    await expect(audioItemOf(page, MARKUP)).toContainText(READY);
    await expectNoScriptRan(page);
  });
});
