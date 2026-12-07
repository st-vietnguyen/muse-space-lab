import { expect, type Locator, type Page, type Route, test } from "@playwright/test";

import narratedSample from "../../apps/web/public/snapshots/exhibitions/sample-narrated.json" with { type: "json" };
import {
  artworkOf,
  type Box,
  CAPTION_1,
  collectRequests,
  countFrames,
  dialogOf,
  expectFocusOutline,
  expectNoScriptRan,
  expectOnlyOwnGets,
  FIRST_PHOTO,
  firstReadingWhere,
  frameCalls,
  GAP_LIMIT_MS,
  gapOf,
  holdBack,
  holdPlayerStatus,
  isNarrationRequest,
  MARKUP,
  NARRATED_PAGE,
  NARRATION_PATH,
  NARRATION_START_MS,
  NARRATION_URL,
  openPage,
  originOf,
  playerStatusOf,
  playFrom,
  playIntoTheStall,
  playOnIntoTheStall,
  readSound,
  sample,
  serveNarrationInParts,
  serveSnapshot,
  sliderOf,
  type SoundReading,
  START,
  startStory,
  tabTo,
  TITLE,
  toolOf,
  transformOf,
} from "./support.js";

// Spec 005 FR-001–FR-009, FR-028 (the narrated sample), AC-06, AC-07 (wider limits than the unit tests, HLD §13.1),
// AC-11. "The element" is the dialog's <audio>; "the gap" is |progress − (S + its position)|.

/** How far the progress may move across a pause (spec 005 FR-004, AC-07). */
const PAUSE_DRIFT_LIMIT_MS = 50;
/** How far the progress may move once the narration waits for data (spec 005 FR-025, AC-07). */
const STALL_DRIFT_LIMIT_MS = 100;

test.use({ viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
  await countFrames(page);
});

/**
 * The gap left once the clock has taken the element's report: rounding only (about 2e-12 ms). It is far below the
 * element's own step of 1 µs, so a clock that holds its own time (some µs off, sometimes only 3) is not taken for it.
 */
const ROUNDING_GAP_MS = 1e-6;

/**
 * Whether the clock has taken the element's last report. After a pause and after `waiting` the clock first holds its
 * own time; the `timeupdate` that follows (at once, or the periodic one up to about 250 ms later) sets it to
 * S + the element's position.
 */
const hasClockTheReport = (reading: SoundReading): boolean => gapOf(reading) <= ROUNDING_GAP_MS;

/** The transcript's button and its region (spec 005 FR-015–FR-017). */
const transcriptButtonOf = (page: Page): Locator => toolOf(page, "Transcript");
const transcriptOf = (page: Page): Locator => dialogOf(page).getByRole("region", { name: "Transcript", exact: true });

/** Shows the transcript with a click on its button, once the button is there. */
async function showTranscript(page: Page): Promise<void> {
  await expect(transcriptButtonOf(page)).toBeVisible();
  await transcriptButtonOf(page).click();
  await expect(transcriptOf(page)).toBeVisible();
}

test.describe("story player with narration", () => {
  test("should show the artwork and Start Story, and request the sound file only after Start Story", async ({
    page,
  }) => {
    const requests = collectRequests(page);
    await openPage(page, NARRATED_PAGE);
    await expect(page.getByRole("img", { name: TITLE })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(requests.filter((request) => isNarrationRequest(request.url()))).toEqual([]);

    await page.getByRole("button", START).click();

    await expect.poll(() => requests.filter((request) => isNarrationRequest(request.url())).length).toBeGreaterThan(0);
  });

  test("should give the dialog one sound element, playing the narration's file of at most 55 s and at least 54.9 s", async ({
    page,
    baseURL,
  }) => {
    await startStory(page, NARRATED_PAGE);

    await expect(dialogOf(page).locator("audio, video")).toHaveCount(1);
    const element = await dialogOf(page)
      .locator("audio")
      .evaluate((audio) => ({
        source: (audio as HTMLMediaElement).currentSrc,
        durationMs: (audio as HTMLMediaElement).duration * 1000,
      }));
    expect(element.source).toBe(`${originOf(baseURL)}${NARRATION_PATH}`);
    expect(element.durationMs).toBeGreaterThanOrEqual(54900);
    expect(element.durationMs).toBeLessThanOrEqual(55000);
  });

  test("should keep the element paused at position 0 while the progress is in the lead-in", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);

    const readings: SoundReading[] = [];
    for (let reading = await readSound(page); reading.progressMs < 3500; reading = await readSound(page)) {
      readings.push(reading);
      await page.waitForTimeout(250);
    }

    expect(readings.length).toBeGreaterThan(5);
    for (const reading of readings) {
      expect(reading.progressMs).toBeLessThan(4000);
      expect({ isPaused: reading.isPaused, positionMs: reading.positionMs }).toEqual({ isPaused: true, positionMs: 0 });
    }
  });

  test("should start the narration at S and keep it in step for 2 s", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await sliderOf(page).fill("4500");

    const started = await firstReadingWhere(page, (reading) => !reading.isPaused && reading.positionMs > 0);
    expect(started.progressMs).toBeGreaterThanOrEqual(NARRATION_START_MS);

    const samples: SoundReading[] = [];
    for (let index = 0; index < 20; index += 1) {
      samples.push(await readSound(page));
      await page.waitForTimeout(100);
    }
    for (const sample of samples) expect(gapOf(sample)).toBeLessThan(GAP_LIMIT_MS);
    const [first, last] = [samples[0], samples.at(-1)];
    if (!first || !last) throw new Error("no samples");
    expect(last.progressMs).toBeGreaterThan(first.progressMs + 1000);
    expect(last.positionMs).toBeGreaterThan(first.positionMs + 1000);
  });

  test("should stop the narration with the picture on pause and resume it from where it stopped", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 6000);
    await firstReadingWhere(page, (reading) => reading.positionMs > 1500, 3000);

    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    const justPaused = await readSound(page);
    // Once the clock has the position the element reports after its pause.
    const paused = await firstReadingWhere(page, (reading) => reading.isPaused && hasClockTheReport(reading));
    await page.waitForTimeout(1500);
    const later = await readSound(page);

    expect(paused.isPaused).toBe(true);
    expect(justPaused.positionMs).toBe(paused.positionMs);
    expect(Math.abs(justPaused.progressMs - paused.progressMs)).toBeLessThanOrEqual(PAUSE_DRIFT_LIMIT_MS);
    expect(later).toEqual(paused);

    await toolOf(page, "Play").click();
    const resumed = await firstReadingWhere(page, (reading) => !reading.isPaused);
    expect(Math.abs(resumed.positionMs - paused.positionMs)).toBeLessThanOrEqual(150);
    await page.waitForTimeout(1000);
    const running = await readSound(page);
    expect(gapOf(running)).toBeLessThan(GAP_LIMIT_MS);
    expect(running.positionMs).toBeGreaterThan(paused.positionMs + 500);
  });

  test("should move the playing narration to the matching position on a seek to 30 000 ms", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 10000);

    await sliderOf(page).fill("30000");

    await expect
      .poll(
        async () => {
          const reading = await readSound(page);
          return {
            isAtTarget: reading.positionMs >= 25000 && reading.positionMs <= 25600,
            isPlaying: !reading.isPaused,
            isInStep: gapOf(reading) < GAP_LIMIT_MS,
          };
        },
        { timeout: 1000 },
      )
      .toEqual({ isAtTarget: true, isPlaying: true, isInStep: true });
  });

  test("should move the paused narration to 15.02 s on a seek to 20 020 ms and keep it paused", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 10000);
    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();

    await sliderOf(page).fill("20020");

    await expect.poll(async () => Math.abs((await readSound(page)).positionMs - 15020)).toBeLessThanOrEqual(50);
    await page.waitForTimeout(500);
    const reading = await readSound(page);
    expect(reading.isPaused).toBe(true);
    expect(Math.abs(reading.positionMs - 15020)).toBeLessThanOrEqual(50);
  });

  test("should silence the narration on a seek out of the span and play it again on a seek back", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 10000);

    await sliderOf(page).fill("2000");
    await expect.poll(async () => (await readSound(page)).isPaused).toBe(true);

    await playFrom(page, 10000);

    await sliderOf(page).fill("62000");
    await expect.poll(async () => (await readSound(page)).isPaused).toBe(true);
    await page.waitForTimeout(500);
    expect((await readSound(page)).isPaused).toBe(true);
  });

  test("should move the narration to 10 s when Skip leaves the first scene", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 7000);

    await toolOf(page, "Skip").click();
    const reading = await readSound(page);

    expect(reading.progressMs).toBeGreaterThanOrEqual(15000);
    expect(reading.progressMs).toBeLessThanOrEqual(15300);
    expect(reading.positionMs).toBeGreaterThanOrEqual(10000);
    expect(reading.positionMs).toBeLessThanOrEqual(10300);
  });

  test("should have the narration paused at the end, and play it from the start of its file after Replay", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    // The file (54.988 s) plays out at about 59 988 ms; the story ends at 65 000 ms.
    await playFrom(page, 59000);

    await expect(toolOf(page, "Replay")).toBeVisible({ timeout: 8000 });
    expect((await readSound(page)).isPaused).toBe(true);

    await toolOf(page, "Replay").click();
    await expect(toolOf(page, "Pause")).toBeVisible();
    await sliderOf(page).fill("4800");
    await page.waitForTimeout(1000);

    const reading = await readSound(page);
    expect(reading.isPaused).toBe(false);
    expect(reading.positionMs).toBeGreaterThan(0);
    expect(reading.positionMs).toBeLessThan(1500);
  });

  test("should hold picture, progress and narration with Loading… while the narration waits for data, then go on together", async ({
    page,
    request,
  }) => {
    const parts = await serveNarrationInParts(page, request);
    await playIntoTheStall(page);
    const justStalled = await readSound(page);

    // Once the clock has the position the element reports after it starts waiting.
    const waiting = await firstReadingWhere(page, hasClockTheReport);
    await expect(dialogOf(page).getByRole("status")).toHaveText("Loading…");
    expect(Math.abs(justStalled.progressMs - waiting.progressMs)).toBeLessThanOrEqual(STALL_DRIFT_LIMIT_MS);
    expect(waiting.progressMs).toBeGreaterThan(12600);
    expect(waiting.progressMs).toBeLessThan(13600);
    await expect(toolOf(page, "Pause")).toBeVisible();
    const transform = await transformOf(artworkOf(page));
    await page.waitForTimeout(1000);
    expect(await readSound(page)).toEqual(waiting);
    expect(await transformOf(artworkOf(page))).toBe(transform);

    parts.release();

    await expect(dialogOf(page).getByText("Loading…", { exact: true })).toHaveCount(0);
    await page.waitForTimeout(1000);
    const going = await readSound(page);
    expect(going.progressMs).toBeGreaterThan(waiting.progressMs + 500);
    expect(going.positionMs).toBeGreaterThan(waiting.positionMs + 500);
    expect(gapOf(going)).toBeLessThan(GAP_LIMIT_MS);
  });

  test("should silence the narration, remove the element and request no frame after close while playing", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 8000);
    const element = await dialogOf(page).locator("audio").elementHandle();

    await toolOf(page, "Close").click();

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.locator("audio")).toHaveCount(0);
    const calls = await frameCalls(page);
    const closed = await element.evaluate((audio) => ({
      isPaused: (audio as HTMLMediaElement).paused,
      positionMs: (audio as HTMLMediaElement).currentTime * 1000,
    }));
    await page.waitForTimeout(500);
    expect(await frameCalls(page)).toBe(calls);
    expect(closed.isPaused).toBe(true);
    expect(await element.evaluate((audio) => (audio as HTMLMediaElement).currentTime * 1000)).toBe(closed.positionMs);
  });

  test("should give up the held sound file on close while Loading story… is shown, and not request it again", async ({
    page,
  }) => {
    const failures: string[] = [];
    page.on("requestfailed", (failed) => {
      if (isNarrationRequest(failed.url())) failures.push(failed.failure()?.errorText ?? "");
    });
    const requests = collectRequests(page);
    await openPage(page, NARRATED_PAGE);
    await holdBack(page, NARRATION_URL);
    await page.getByRole("button", START).click();
    await expect(page.getByText("Loading story…")).toBeVisible();
    await expect.poll(() => requests.filter((request) => isNarrationRequest(request.url())).length).toBe(1);
    await expect(sliderOf(page)).toHaveValue("0");

    await toolOf(page, "Close").click();

    await expect(dialogOf(page)).toHaveCount(0);
    await expect.poll(() => failures).toEqual(["net::ERR_ABORTED"]);
    await page.waitForTimeout(500);
    expect(requests.filter((request) => isNarrationRequest(request.url()))).toHaveLength(1);
  });

  test("should not start while the sound file is held back, and start near 0 when it is let through", async ({
    page,
  }) => {
    await openPage(page, NARRATED_PAGE);
    const release = await holdBack(page, NARRATION_URL);
    await page.getByRole("button", START).click();
    await expect(page.getByText("Loading story…")).toBeVisible();
    await page.waitForTimeout(2000);
    await expect(sliderOf(page)).toHaveValue("0");
    await expect(toolOf(page, "Pause")).toHaveCount(0);
    await expect(transcriptButtonOf(page)).toHaveCount(0);
    await expect(muteOf(page)).toHaveCount(0);
    await expect(volumeOf(page)).toHaveCount(0);

    release();

    await expect(toolOf(page, "Pause")).toBeVisible();
    await expect(muteOf(page)).toBeVisible();
    await expect(volumeOf(page)).toBeVisible();
    await expect(page.getByText("Loading story…")).toHaveCount(0);
    expect((await readSound(page)).progressMs).toBeLessThan(1000);
    await expect.poll(async () => (await readSound(page)).progressMs).toBeGreaterThan(0);
  });

  const FAILED_ANSWERS: [string, (route: Route) => Promise<void>][] = [
    ["aborted", (route) => route.abort("failed")],
    ["answered with status 404", (route) => route.fulfill({ status: 404 })],
  ];
  for (const [how, answer] of FAILED_ANSWERS) {
    test(`should show This story cannot be played when the sound file request is ${how}, and still close`, async ({
      page,
    }) => {
      await page.route(NARRATION_URL, (route) => answer(route));
      await openPage(page, NARRATED_PAGE);
      await page.getByRole("button", START).click();

      await expect(dialogOf(page).getByText("This story cannot be played")).toBeVisible();
      await page.waitForTimeout(500);
      await expect(sliderOf(page)).toHaveValue("0");
      await expect(transcriptButtonOf(page)).toHaveCount(0);
      await expect(muteOf(page)).toHaveCount(0);
      await expect(volumeOf(page)).toHaveCount(0);
      await toolOf(page, "Close").click();
      await expect(dialogOf(page)).toHaveCount(0);
    });
  }

  test("should fail the story and silence it when the sound file fails while the narration waits", async ({
    page,
    request,
  }) => {
    const parts = await serveNarrationInParts(page, request);
    await playIntoTheStall(page);
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await showTranscript(page);
    await expect(muteOf(page)).toBeVisible();
    await expect(volumeOf(page)).toBeVisible();

    parts.failRest();

    await expect(dialogOf(page).getByText("This story cannot be played")).toBeVisible();
    await expect(dialogOf(page).getByText(CAPTION_1)).toHaveCount(0);
    await expect(sliderOf(page)).toHaveValue("0");
    await expect(artworkOf(page)).toHaveCount(0);
    await expect(toolOf(page, "Pause")).toHaveCount(0);
    await expect(toolOf(page, "Play")).toHaveCount(0);
    await expect(transcriptButtonOf(page)).toHaveCount(0);
    await expect(transcriptOf(page)).toHaveCount(0);
    await expect(muteOf(page)).toHaveCount(0);
    await expect(volumeOf(page)).toHaveCount(0);
    await expect
      .poll(() =>
        page
          .locator("audio")
          .evaluateAll((elements) => elements.filter((audio) => !(audio as HTMLMediaElement).paused).length),
      )
      .toBe(0);
    await toolOf(page, "Close").click();
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test("should give the story of 004 no sound element and request no sound file", async ({ page }) => {
    const requests = collectRequests(page);
    await startStory(page);
    await page.waitForTimeout(1000);

    await expect(dialogOf(page).locator("audio")).toHaveCount(0);
    expect(requests.filter((request) => request.resourceType() === "media").map((request) => request.url())).toEqual(
      [],
    );
  });

  test("should make only GET requests to the page's own site through start, pause, seek and close", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 6000);
    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    await sliderOf(page).fill("20000");
    await toolOf(page, "Close").click();
    await expect(dialogOf(page)).toHaveCount(0);

    const origin = originOf(baseURL);
    expect(requests.some((request) => isNarrationRequest(request.url()))).toBe(true);
    expect(
      requests.filter((request) => request.method() !== "GET" || new URL(request.url()).origin !== origin),
    ).toEqual([]);
  });
});

// Review of the whole branch, RF3 (spec 005 FR-007, FR-009, 004 FR-024): the player has one status from the moment it
// opens and only its text changes, so a screen reader announces each text; the focus on a control that goes away with
// a failure moves to Close.
test.describe("story player status and focus", () => {
  test("should keep one status from the opening, the same element, through Loading story…, empty, Loading… and empty", async ({
    page,
    request,
  }) => {
    const parts = await serveNarrationInParts(page, request);
    await openPage(page, NARRATED_PAGE);
    const release = await holdBack(page, `**${FIRST_PHOTO}`);
    await page.getByRole("button", START).click();
    await expect(playerStatusOf(page)).toHaveCount(1);
    await expect(playerStatusOf(page)).toHaveText("Loading story…");
    const status = await holdPlayerStatus(page);

    release();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect(playerStatusOf(page)).toHaveCount(1);
    await expect(playerStatusOf(page)).toHaveText("");
    expect(await status.isStill()).toBe(true);

    await playOnIntoTheStall(page);
    await expect(playerStatusOf(page)).toHaveCount(1);
    expect(await status.isStill()).toBe(true);

    parts.release();
    await expect(playerStatusOf(page)).toHaveText("");
    await expect(playerStatusOf(page)).toHaveCount(1);
    expect(await status.isStill()).toBe(true);
  });

  test("should move the focus from Pause to Close and empty the same status when the sound file fails during the story", async ({
    page,
    request,
  }) => {
    const parts = await serveNarrationInParts(page, request);
    await playIntoTheStall(page);
    await tabTo(page, toolOf(page, "Pause"));
    const status = await holdPlayerStatus(page);

    parts.failRest();

    await expect(dialogOf(page).getByRole("alert")).toHaveText("This story cannot be played");
    await expect(toolOf(page, "Pause")).toHaveCount(0);
    await expect(toolOf(page, "Close")).toBeFocused();
    await expect(playerStatusOf(page)).toHaveText("");
    expect(await status.isStill()).toBe(true);
  });

  test("should move the focus from the progress bar to Close when the sound file fails during the story", async ({
    page,
    request,
  }) => {
    const parts = await serveNarrationInParts(page, request);
    await playIntoTheStall(page);
    await tabTo(page, sliderOf(page));

    parts.failRest();

    await expect(dialogOf(page).getByRole("alert")).toHaveText("This story cannot be played");
    await expect(sliderOf(page)).toBeDisabled();
    await expect(toolOf(page, "Close")).toBeFocused();
  });

  test("should leave the focus on Close when the sound file fails during the story", async ({ page, request }) => {
    const parts = await serveNarrationInParts(page, request);
    await playIntoTheStall(page);
    await tabTo(page, toolOf(page, "Close"));

    parts.failRest();

    await expect(dialogOf(page).getByRole("alert")).toHaveText("This story cannot be played");
    await page.waitForTimeout(300);
    await expect(toolOf(page, "Close")).toBeFocused();
  });
});

// Spec 005 FR-015–FR-017, AC-08 (transcript). Shape decided by the tests: a button "Transcript" in the controls with
// `aria-expanded` and `aria-controls`; a region named "Transcript" whose whole text is the transcript, next after the
// button in the Tab order; hidden means the region is gone or hidden.

const [narratedArtwork] = narratedSample.artworks;
if (!narratedArtwork) throw new Error("the narrated sample has no artwork");
const NARRATED_TRANSCRIPT = narratedArtwork.story.transcript;
/** The captions of the reference story at 2 000, 20 000 and 50 000 ms. */
const CAPTIONS_AT = [
  { timeMs: 2000, caption: CAPTION_1 },
  { timeMs: 20000, caption: "She read her letters here every morning." },
  { timeMs: 50000, caption: "The whole room, and the empty chair." },
];
const SHORT_TRANSCRIPT = "A transcript without narration.";
const TRANSCRIPT_PARAGRAPHS = ["The first paragraph, about the chair.", `The second paragraph, with ${MARKUP} in it.`];
const LONG_TRANSCRIPT = Array.from({ length: 200 }, (_, index) => `Line ${index + 1} of a long transcript.`).join("\n");

/** The controls that the shown transcript must leave usable. */
const controlsOf = (page: Page): Locator[] => [
  toolOf(page, "Pause"),
  toolOf(page, "Skip"),
  toolOf(page, "Close"),
  transcriptButtonOf(page),
  sliderOf(page),
];

/** The progress once it stands still: two readings in a row agree (the clock may still take the element's report). */
async function settledProgressOf(page: Page): Promise<number> {
  let previous = Number.NaN;
  await expect
    .poll(async () => {
      const current = (await readSound(page)).progressMs;
      const isSettled = current === previous;
      previous = current;
      return isSettled;
    })
    .toBe(true);
  return previous;
}

/** Whether the element at the centre of `locator`'s box is that element or inside it, so nothing covers it there. */
async function isOnTopAtCentre(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return hit !== null && element.contains(hit);
  });
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("the element has no box");
  return box;
}

const isOverlapping = (one: Box, other: Box): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height;

/** Serves the sample of 004 (no narration) with `transcript` added to its story. */
async function serveSampleWithTranscript(page: Page, transcript: string): Promise<void> {
  const [artwork] = sample.artworks;
  if (!artwork) throw new Error("the sample has no artwork");
  await serveSnapshot(page, { ...sample, artworks: [{ ...artwork, story: { ...artwork.story, transcript } }] });
}

test.describe("story player transcript", () => {
  test("should show the story's transcript in a region named Transcript on a click, and hide it on a second click", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    const button = transcriptButtonOf(page);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(transcriptOf(page)).toBeHidden();

    await button.click();

    await expect(transcriptOf(page)).toBeVisible();
    await expect(transcriptOf(page)).toHaveText(NARRATED_TRANSCRIPT);
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const regionId = await transcriptOf(page).getAttribute("id");
    expect(regionId).toBeTruthy();
    await expect(button).toHaveAttribute("aria-controls", regionId ?? "");

    await button.click();

    await expect(transcriptOf(page)).toBeHidden();
    await expect(button).toHaveAttribute("aria-expanded", "false");
  });

  test("should show the transcript with Enter, reach it with Tab and hide it with Space, with the keyboard alone", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    const button = transcriptButtonOf(page);
    await tabTo(page, button);
    await expectFocusOutline(button);

    await page.keyboard.press("Enter");
    await expect(transcriptOf(page)).toHaveText(NARRATED_TRANSCRIPT);
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(button).toBeFocused();

    await page.keyboard.press("Tab");
    await expect(transcriptOf(page)).toBeFocused();

    await page.keyboard.press("Shift+Tab");
    await expect(button).toBeFocused();
    await page.keyboard.press("Space");
    await expect(transcriptOf(page)).toBeHidden();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toBeFocused();
  });

  test("should keep the story playing with the transcript shown, and cover neither the caption nor the controls", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    await showTranscript(page);

    const before = (await readSound(page)).progressMs;
    await page.waitForTimeout(1000);
    expect((await readSound(page)).progressMs).toBeGreaterThan(before + 500);
    await expect(toolOf(page, "Pause")).toBeVisible();

    const caption = dialogOf(page).getByText(CAPTION_1, { exact: true });
    await expect(caption).toBeVisible();
    expect(await isOnTopAtCentre(caption)).toBe(true);
    for (const control of controlsOf(page)) expect(await isOnTopAtCentre(control)).toBe(true);
  });

  test("should leave the playing narration playing, in step and on the same sound element while the transcript is shown and hidden", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 11000);
    const element = await dialogOf(page).locator("audio").elementHandle();
    const isSameElement = () =>
      dialogOf(page)
        .locator("audio")
        .evaluate((audio, original) => audio === original, element);
    /** Reads after `change`, waits 500 ms and reads again: the narration plays on, in step, from the same element. */
    const expectNarrationGoesOnAfter = async (change: () => Promise<void>) => {
      const before = await readSound(page);
      await change();
      await page.waitForTimeout(500);
      const after = await readSound(page);
      expect(after.isPaused).toBe(false);
      expect(after.positionMs).toBeGreaterThan(before.positionMs + 300);
      expect(gapOf(after)).toBeLessThan(GAP_LIMIT_MS);
      await expect(dialogOf(page).locator("audio")).toHaveCount(1);
      expect(await isSameElement()).toBe(true);
    };

    await expectNarrationGoesOnAfter(() => showTranscript(page));
    await expectNarrationGoesOnAfter(async () => {
      await transcriptButtonOf(page).click();
      await expect(transcriptOf(page)).toBeHidden();
    });
  });

  test("should show the same caption at 2 000, 20 000 and 50 000 ms with the transcript shown as hidden, and not move or start the paused story", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    const captionsOf = () => dialogOf(page).locator(".story-caption").allInnerTexts();

    for (const { timeMs, caption } of CAPTIONS_AT) {
      await sliderOf(page).fill(String(timeMs));
      const progress = await settledProgressOf(page);
      expect(await captionsOf()).toEqual([caption]);

      await showTranscript(page);
      expect(await captionsOf()).toEqual([caption]);
      expect((await readSound(page)).progressMs).toBe(progress);
      await expect(toolOf(page, "Play")).toBeVisible();

      await transcriptButtonOf(page).click();
      await expect(transcriptOf(page)).toBeHidden();
      expect(await captionsOf()).toEqual([caption]);
      expect((await readSound(page)).progressMs).toBe(progress);
    }
  });

  test("should show a transcript with two paragraphs on separate lines and its markup as literal text, running nothing", async ({
    page,
  }) => {
    await serveSampleWithTranscript(page, TRANSCRIPT_PARAGRAPHS.join("\n"));
    await startStory(page);

    await showTranscript(page);

    const lines = await transcriptOf(page).evaluate((region) => (region as HTMLElement).innerText.split(/\n+/));
    expect(lines).toEqual(TRANSCRIPT_PARAGRAPHS);
    await expect(transcriptOf(page).getByText(MARKUP)).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await expectNoScriptRan(page);
  });

  test("should scroll a long transcript inside its own area with the keyboard and the mouse, clear of the caption and the controls", async ({
    page,
  }) => {
    await serveSampleWithTranscript(page, LONG_TRANSCRIPT);
    await startStory(page);
    await showTranscript(page);
    const region = transcriptOf(page);
    const scrollOf = () =>
      region.evaluate((element) => ({
        top: element.scrollTop,
        height: element.clientHeight,
        scrollHeight: element.scrollHeight,
      }));

    const start = await scrollOf();
    expect(start.scrollHeight).toBeGreaterThan(start.height);
    const regionBox = await boxOf(region);
    const viewport = page.viewportSize();
    expect(regionBox.x).toBeGreaterThanOrEqual(0);
    expect(regionBox.y).toBeGreaterThanOrEqual(0);
    expect(regionBox.x + regionBox.width).toBeLessThanOrEqual(viewport?.width ?? 0);
    expect(regionBox.y + regionBox.height).toBeLessThanOrEqual(viewport?.height ?? 0);
    expect(isOverlapping(regionBox, await boxOf(dialogOf(page).getByText(CAPTION_1, { exact: true })))).toBe(false);
    for (const control of controlsOf(page)) expect(isOverlapping(regionBox, await boxOf(control))).toBe(false);

    await region.focus();
    await page.keyboard.press("End");
    // The browser may scroll smoothly: poll until the region stands at its end.
    await expect
      .poll(async () => {
        const end = await scrollOf();
        return end.top + end.height >= end.scrollHeight - 1;
      })
      .toBe(true);

    await page.keyboard.press("Home");
    await expect.poll(async () => (await scrollOf()).top).toBe(0);
    await region.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(async () => (await scrollOf()).top).toBeGreaterThan(0);
  });

  test("should close the story with Escape while the focus is in the shown transcript", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await showTranscript(page);
    await transcriptOf(page).focus();
    await expect(transcriptOf(page)).toBeFocused();

    await page.keyboard.press("Escape");

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByRole("button", START)).toBeFocused();
  });

  test("should offer no Transcript button for the story of 004 and offer it for a story with a transcript and no narration", async ({
    page,
  }) => {
    await startStory(page);
    await expect(toolOf(page, "Pause")).toBeVisible();
    await expect(transcriptButtonOf(page)).toHaveCount(0);

    await serveSampleWithTranscript(page, SHORT_TRANSCRIPT);
    await startStory(page);

    await expect(transcriptButtonOf(page)).toHaveAttribute("aria-expanded", "false");
  });
});

// Spec 005 FR-012–FR-014, AC-06 (volume and mute). Shape decided by the tests: a button "Mute" whose `aria-pressed`
// says whether the narration is muted and which is named "Unmute" while it is; a slider "Volume" from 0 to 1 in steps
// of 0.05 whose `aria-valuetext` gives the level in percent; "Volume" is the next Tab stop after the mute button.

type SoundLevel = { volume: number; isMuted: boolean };

const muteOf = (page: Page): Locator => toolOf(page, "Mute");
const unmuteOf = (page: Page): Locator => toolOf(page, "Unmute");
const volumeOf = (page: Page): Locator => dialogOf(page).getByRole("slider", { name: "Volume", exact: true });

/** The dialog's sound element's level and whether it is muted. */
async function soundLevelOf(page: Page): Promise<SoundLevel> {
  return dialogOf(page)
    .locator("audio")
    .evaluate((audio) => ({ volume: (audio as HTMLMediaElement).volume, isMuted: (audio as HTMLMediaElement).muted }));
}

/** Waits at most 250 ms (at once, a few frames) until the sound element has `volume` and `isMuted`. */
async function expectSoundLevel(page: Page, { volume, isMuted }: SoundLevel): Promise<void> {
  await expect.poll(() => soundLevelOf(page), { timeout: 250 }).toEqual({ volume: expect.closeTo(volume, 6), isMuted });
}

/** The volume slider shows `percent`, and the sound element plays at that level, not muted. */
async function expectVolume(page: Page, percent: number): Promise<void> {
  await expect(volumeOf(page)).toHaveAttribute("aria-valuetext", `${percent}%`);
  await expectSoundLevel(page, { volume: percent / 100, isMuted: false });
}

/** Mutes with a click and waits until the button says so. */
async function mute(page: Page): Promise<void> {
  await muteOf(page).click();
  await expect(unmuteOf(page)).toHaveAttribute("aria-pressed", "true");
}

/** Unmutes with a click and waits until the button says so. */
async function unmute(page: Page): Promise<void> {
  await unmuteOf(page).click();
  await expect(muteOf(page)).toHaveAttribute("aria-pressed", "false");
}

/** Plays for `durationMs` and checks that the narration and the progress went on together, in step. */
async function expectNarrationGoesOnFor(page: Page, durationMs: number): Promise<void> {
  const before = await readSound(page);
  await page.waitForTimeout(durationMs);
  const after = await readSound(page);
  expect(after.isPaused).toBe(false);
  expect(after.positionMs).toBeGreaterThan(before.positionMs + durationMs / 2);
  expect(after.progressMs).toBeGreaterThan(before.progressMs + durationMs / 2);
  expect(gapOf(after)).toBeLessThan(GAP_LIMIT_MS);
}

test.describe("story player volume and mute", () => {
  test("should open with Mute not pressed and the volume at 100%, the element at volume 1 and not muted", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);

    await expect(muteOf(page)).toHaveAttribute("aria-pressed", "false");
    await expect(volumeOf(page)).toHaveValue("1");
    await expectVolume(page, 100);
  });

  test("should set the element's volume to the slider's at once, playing and paused, and to its ends with a click", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 6000);

    await volumeOf(page).fill("0.3");
    await expectVolume(page, 30);
    expect((await readSound(page)).isPaused).toBe(false);

    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    await volumeOf(page).fill("0.6");
    await expectVolume(page, 60);

    const box = await boxOf(volumeOf(page));
    await volumeOf(page).click({ position: { x: 1, y: box.height / 2 } });
    await expectVolume(page, 0);
    await volumeOf(page).click({ position: { x: box.width - 1, y: box.height / 2 } });
    await expectVolume(page, 100);
  });

  test("should reach Mute and then Volume with Tab, switch Mute with Space and Enter, step the volume by 5% within 0 and 100%, and show focus outlines", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    await tabTo(page, muteOf(page));
    await expectFocusOutline(muteOf(page));

    await page.keyboard.press("Space");
    await expect(unmuteOf(page)).toHaveAttribute("aria-pressed", "true");
    await expect(unmuteOf(page)).toBeFocused();
    await expectSoundLevel(page, { volume: 1, isMuted: true });
    await page.keyboard.press("Enter");
    await expect(muteOf(page)).toHaveAttribute("aria-pressed", "false");
    await expect(muteOf(page)).toBeFocused();
    await expectSoundLevel(page, { volume: 1, isMuted: false });

    await page.keyboard.press("Tab");
    await expect(volumeOf(page)).toBeFocused();
    await expectFocusOutline(volumeOf(page));
    for (const [key, percent] of [
      ["ArrowRight", 100],
      ["ArrowLeft", 95],
      ["ArrowLeft", 90],
      ["ArrowRight", 95],
    ] as const) {
      await page.keyboard.press(key);
      await expectVolume(page, percent);
    }

    await volumeOf(page).fill("0.05");
    await expectVolume(page, 5);
    for (const percent of [0, 0]) {
      await page.keyboard.press("ArrowLeft");
      await expectVolume(page, percent);
    }
  });

  test("should mute without changing the volume, position, progress, captions or picture, and unmute to the volume set before", async ({
    page,
  }) => {
    /** The artwork's transform once the paused story stands at `timeMs`. */
    const pictureAt = async (timeMs: number): Promise<string> => {
      await sliderOf(page).fill(String(timeMs));
      await settledProgressOf(page);
      return transformOf(artworkOf(page));
    };
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 6000);
    await volumeOf(page).fill("0.3");
    await expectVolume(page, 30);

    await mute(page);

    await expectSoundLevel(page, { volume: 0.3, isMuted: true });
    await expect(volumeOf(page)).toHaveAttribute("aria-valuetext", "30%");
    await expectNarrationGoesOnFor(page, 2000);
    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    for (const { timeMs, caption } of CAPTIONS_AT.filter(({ timeMs }) => timeMs > NARRATION_START_MS)) {
      await sliderOf(page).fill(String(timeMs));
      await expect(dialogOf(page).locator(".story-caption")).toHaveText(caption);
    }
    const startPicture = await pictureAt(0);
    const mutedPicture = await pictureAt(20000);
    expect(mutedPicture).not.toBe("none");
    expect(mutedPicture).not.toBe(startPicture);

    await unmute(page);

    await expectVolume(page, 30);
    await pictureAt(50000);
    expect(await pictureAt(20000)).toBe(mutedPicture);
  });

  test("should play on silently at volume 0 without muting, and stay at volume 0 after mute and unmute", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 6000);

    await volumeOf(page).fill("0");

    await expectVolume(page, 0);
    await expect(muteOf(page)).toHaveAttribute("aria-pressed", "false");
    await expectNarrationGoesOnFor(page, 1000);

    await mute(page);
    await expectSoundLevel(page, { volume: 0, isMuted: true });
    await unmute(page);
    await expectVolume(page, 0);
  });

  test("should keep the element muted through a seek, a pause and a resume", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await playFrom(page, 6000);
    await mute(page);

    await playFrom(page, 20000);
    await expectSoundLevel(page, { volume: 1, isMuted: true });
    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    await expectSoundLevel(page, { volume: 1, isMuted: true });
    await toolOf(page, "Play").click();
    await firstReadingWhere(page, (reading) => !reading.isPaused);

    await expectSoundLevel(page, { volume: 1, isMuted: true });
    await expect(unmuteOf(page)).toHaveAttribute("aria-pressed", "true");
  });

  test("should start a new opening of the player at volume 100%, not muted", async ({ page }) => {
    await startStory(page, NARRATED_PAGE);
    await volumeOf(page).fill("0.3");
    await mute(page);
    await toolOf(page, "Close").click();
    await expect(dialogOf(page)).toHaveCount(0);

    await page.getByRole("button", START).click();
    await expect(toolOf(page, "Pause")).toBeVisible();

    await expect(muteOf(page)).toHaveAttribute("aria-pressed", "false");
    await expect(volumeOf(page)).toHaveValue("1");
    await expectVolume(page, 100);
  });

  test("should offer neither Mute nor Volume for the story of 004", async ({ page }) => {
    await startStory(page);
    await expect(toolOf(page, "Pause")).toBeVisible();

    await expect(muteOf(page)).toHaveCount(0);
    await expect(unmuteOf(page)).toHaveCount(0);
    await expect(volumeOf(page)).toHaveCount(0);
  });
});

// Spec 005 FR-029, SC-003: the whole scenario on the narrated sample in one test.

test("should play the narrated sample through start, pause, seek, mute, transcript, Reduced Motion and close with only GETs to its own site", async ({
  page,
  baseURL,
}) => {
  const requests = collectRequests(page);
  await openPage(page, NARRATED_PAGE);
  await page.getByRole("button", START).click();
  await expect(toolOf(page, "Pause")).toBeVisible();

  // The narration starts at S (the lead-in shortened by a seek to 4 500 ms) and grows with the story time.
  await sliderOf(page).fill("4500");
  const leadIn = await firstReadingWhere(page, (reading) => reading.progressMs >= 4500 && reading.progressMs < 4900);
  expect({ isPaused: leadIn.isPaused, positionMs: leadIn.positionMs }).toEqual({ isPaused: true, positionMs: 0 });
  const started = await firstReadingWhere(page, (reading) => !reading.isPaused && reading.positionMs > 0);
  expect(started.progressMs).toBeGreaterThanOrEqual(NARRATION_START_MS);
  await expectNarrationGoesOnFor(page, 1000);

  // Pause: both stand still.
  await toolOf(page, "Pause").click();
  await expect(toolOf(page, "Play")).toBeVisible();
  const paused = await firstReadingWhere(page, (reading) => reading.isPaused && hasClockTheReport(reading));
  await page.waitForTimeout(1000);
  const later = await readSound(page);
  expect({ isPaused: later.isPaused, positionMs: later.positionMs }).toEqual({
    isPaused: true,
    positionMs: paused.positionMs,
  });
  expect(Math.abs(later.progressMs - paused.progressMs)).toBeLessThanOrEqual(ROUNDING_GAP_MS);

  // Seek inside the span, in scene 1: both at the target.
  await sliderOf(page).fill("10000");
  const atTarget = await firstReadingWhere(
    page,
    (reading) => Math.abs(reading.positionMs - 5000) <= 50 && Math.abs(reading.progressMs - 10000) <= 50,
  );
  expect(atTarget.isPaused).toBe(true);

  await mute(page);
  await expectSoundLevel(page, { volume: 1, isMuted: true });

  await showTranscript(page);
  await expect(transcriptOf(page)).toHaveText(NARRATED_TRANSCRIPT);

  // Reduced Motion: scene 1's still (its region) differs from the moving picture at 10 000 ms.
  const moving = await transformOf(artworkOf(page));
  await toolOf(page, "Reduced motion").click();
  await expect(toolOf(page, "Reduced motion")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => transformOf(artworkOf(page))).not.toBe(moving);

  // Close: the narration is silent and gone, and no frame is requested.
  const element = await dialogOf(page).locator("audio").elementHandle();
  await toolOf(page, "Close").click();
  await expect(dialogOf(page)).toHaveCount(0);
  await expect(page.locator("audio")).toHaveCount(0);
  expect(await element.evaluate((audio) => (audio as HTMLMediaElement).paused)).toBe(true);
  const calls = await frameCalls(page);
  await page.waitForTimeout(500);
  expect(await frameCalls(page)).toBe(calls);

  expect(requests.some((request) => isNarrationRequest(request.url()))).toBe(true);
  expectOnlyOwnGets(requests, baseURL, []);
});
