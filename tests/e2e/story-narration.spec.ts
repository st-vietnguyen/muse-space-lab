import { type APIRequestContext, expect, type Page, type Route, test } from "@playwright/test";

import {
  artworkOf,
  CAPTION_1,
  collectRequests,
  countFrames,
  dialogOf,
  frameCalls,
  holdBack,
  openPage,
  originOf,
  sliderOf,
  START,
  startStory,
  TITLE,
  toolOf,
  transformOf,
} from "./support.js";

// Spec 005 FR-001–FR-009, FR-028 (the narrated sample), AC-06, AC-07 (wider limits than the unit tests, HLD §13.1),
// AC-11. "The element" is the dialog's <audio>; "the gap" is |progress − (S + its position)|.

const NARRATED_PAGE = "/e/sample-narrated";
const NARRATION_PATH = "/snapshots/media/the-chair-by-the-window-narration.mp3";
const NARRATION_URL = `**${NARRATION_PATH}`;
const NARRATION_START_MS = 5000;
const GAP_LIMIT_MS = 250;
/** How far the progress may move across a pause (spec 005 FR-004, AC-07). */
const PAUSE_DRIFT_LIMIT_MS = 50;
/** How far the progress may move once the narration waits for data (spec 005 FR-025, AC-07). */
const STALL_DRIFT_LIMIT_MS = 100;
/** The first answer of a sound file served in two parts: about 8.1 s of the narration (plan, "Stall in the browser tests"). */
const FIRST_PART_BYTES = 65_536;

test.use({ viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
  await countFrames(page);
});

type SoundReading = { progressMs: number; positionMs: number; isPaused: boolean };

/** The progress bar and the element read together, in one turn of the page. */
async function readSound(page: Page): Promise<SoundReading> {
  return dialogOf(page).evaluate((dialog) => {
    const audio = dialog.querySelector("audio");
    const slider = dialog.querySelector<HTMLInputElement>('input[type="range"]');
    if (!audio || !slider) throw new Error("the dialog has no sound element or no progress bar");
    return { progressMs: Number(slider.value), positionMs: audio.currentTime * 1000, isPaused: audio.paused };
  });
}

const gapOf = (reading: SoundReading): number =>
  Math.abs(reading.progressMs - (NARRATION_START_MS + reading.positionMs));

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

/** Reads until `isWanted` holds, and returns that reading; fails after `timeoutMs`. */
async function firstReadingWhere(
  page: Page,
  isWanted: (reading: SoundReading) => boolean,
  timeoutMs = 2000,
): Promise<SoundReading> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const reading = await readSound(page);
    if (isWanted(reading)) return reading;
  }
  throw new Error("no reading matched in time");
}

const isNarrationRequest = (url: string) => new URL(url).pathname === NARRATION_PATH;

/** Seeks while playing and waits until the element plays. */
async function playFrom(page: Page, timeMs: number): Promise<SoundReading> {
  await sliderOf(page).fill(String(timeMs));
  return firstReadingWhere(page, (reading) => !reading.isPaused);
}

type PartedAnswer = { release: () => void; failRest: () => void };

/**
 * Answers the sound file in two parts: the first request gets the first `FIRST_PART_BYTES`, every request for the
 * rest is held until the test releases it (then answered) or fails it (then answered with a server error).
 */
async function serveNarrationInParts(page: Page, request: APIRequestContext): Promise<PartedAnswer> {
  const answer = await request.get(NARRATION_PATH);
  expect(answer.headers()["content-type"]).toBe("audio/mpeg");
  const file = await answer.body();
  let isReleased = false;
  let decide: (isReleasing: boolean) => void = () => {};
  const decision = new Promise<boolean>((resolve) => {
    decide = resolve;
  });
  const partOf = (start: number, end: number) => ({
    status: 206,
    headers: {
      "content-type": "audio/mpeg",
      "accept-ranges": "bytes",
      "content-range": `bytes ${start}-${end - 1}/${file.length}`,
    },
    body: file.subarray(start, end),
  });
  await page.route(NARRATION_URL, async (route) => {
    const start = Number(/bytes=(\d+)-/.exec(route.request().headers().range ?? "")?.[1] ?? 0);
    if (start === 0 && !isReleased) {
      await route.fulfill(partOf(0, FIRST_PART_BYTES));
      return;
    }
    if (await decision) await route.fulfill(partOf(start, file.length));
    else await route.fulfill({ status: 500, body: "" });
  });
  return {
    release: () => {
      isReleased = true;
      decide(true);
    },
    failRest: () => decide(false),
  };
}

/** Plays from 11 000 ms until the narration runs out of its first part and the player shows that it waits. */
async function playIntoTheStall(page: Page): Promise<void> {
  await startStory(page, NARRATED_PAGE);
  await playFrom(page, 11000);
  // Past the seek target (6 s), so the short wait of the seek itself is not taken for the stall.
  await firstReadingWhere(page, (reading) => reading.positionMs > 6500);
  await expect(dialogOf(page).getByRole("status")).toHaveText("Loading…", { timeout: 6000 });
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

    release();

    await expect(toolOf(page, "Pause")).toBeVisible();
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

    parts.failRest();

    await expect(dialogOf(page).getByText("This story cannot be played")).toBeVisible();
    await expect(dialogOf(page).getByText(CAPTION_1)).toHaveCount(0);
    await expect(sliderOf(page)).toHaveValue("0");
    await expect(artworkOf(page)).toHaveCount(0);
    await expect(toolOf(page, "Pause")).toHaveCount(0);
    await expect(toolOf(page, "Play")).toHaveCount(0);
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
