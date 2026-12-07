import { expect, type Locator, type Page, type Request, test } from "@playwright/test";

import {
  collectRequests,
  countFrames,
  frameCalls,
  isNarrationRequest,
  NARRATION_PATH,
  originOf,
  serveNarrationInParts,
} from "./support.js";

// Spec 005 FR-023 to FR-026, FR-029 (the timing check's run in the test browser, with wider limits than the page's
// own, HLD §13.1), AC-07, AC-11. How a measurement becomes a verdict is tested in tests/web/timing-measure.test.ts.
// Page shape decided by the tests: a heading "Timing check", the instructions and a button "Start"; a table with one
// row per measurement, named by its row header, with three cells: the value, the limit, the verdict ("pass", "fail"
// or "not measured"); a refused start says "refused" in its row and offers a button "Continue"; the buttons "Measure a
// stall", "Skip" and "End"; one text box with the text to copy.

const TIMING_PAGE = "/timing-check";
/** The narrated sample's snapshot, whose story the timing check runs (FR-023). */
const NARRATED_SNAPSHOT_PATH = "/snapshots/exhibitions/sample-narrated.json";
/** How long the main run may take in the test browser (about 22 s of planned steps, plus loading). */
const RUN_TIMEOUT_MS = 40_000;

/** The page's own limits (FR-024, FR-025), and the wider ones the run is held to in the test browser. */
const MAIN_ROWS = [
  { name: "Start", limitMs: 100, wideLimitMs: 250 },
  { name: "In step", limitMs: 100, wideLimitMs: 250 },
  { name: "Pause", limitMs: 50, wideLimitMs: 150 },
  { name: "Seek", limitMs: 100, wideLimitMs: 250 },
  { name: "Close", limitMs: 200, wideLimitMs: 500 },
];
const STALL = { name: "Stall", limitMs: 100, wideLimitMs: 250 };

/** FR-024's minimums for the main run, and the seek targets of the plan as narration positions (S = 5 000). */
const UNDISTURBED_MS = 10_000;
const NARRATION_FIRST_SECOND_MS = 1_000;
const PAUSED_MS = 3_000;
const SEEK_TARGETS_MS = [20_020, 41_000, 7_500];
/** How far a written position may be from a seek target: the clock's reading is taken a moment after the seek. */
const SEEK_TARGET_TOLERANCE_MS = 5;
/** Undisturbed play may come out a few frames short: a frame that calls `play()` late, or a dropped frame. */
const STEP_ALLOWANCE_MS = 100;
/** A pause may come out short only by the time between a frame's timestamp and the page's call in its callback. */
const PAUSE_ALLOWANCE_MS = 20;

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** The table row of the measurement named `name`. */
const rowOf = (page: Page, name: string): Locator =>
  page.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });

type RowCells = { value: string; limit: string; verdict: string };

/** The value, limit and verdict of the row named `name`. */
async function cellsOf(page: Page, name: string): Promise<RowCells> {
  const row = rowOf(page, name);
  await expect(row).toHaveCount(1);
  const [value = "", limit = "", verdict = ""] = await row.getByRole("cell").allInnerTexts();
  return { value, limit, verdict: verdict.trim() };
}

/**
 * Expects the row to show a number inside `wideLimitMs`, its limit `limitMs`, and the verdict that number gets against
 * that limit (a value at its limit passes).
 */
async function expectMeasured(page: Page, { name, limitMs, wideLimitMs }: (typeof MAIN_ROWS)[number]) {
  const cells = await cellsOf(page, name);
  const valueMs = Number.parseFloat(cells.value);
  expect(Number.isFinite(valueMs), `${name} shows a number: ${cells.value}`).toBe(true);
  expect(valueMs, name).toBeGreaterThanOrEqual(0);
  expect(valueMs, name).toBeLessThan(wideLimitMs);
  const shownLimitMs = Number.parseFloat(cells.limit);
  expect(shownLimitMs, name).toBe(limitMs);
  expect(cells.verdict, name).toBe(valueMs <= shownLimitMs ? "pass" : "fail");
}

/** Opens the timing check, starts it and waits until the main run has ended and the stall step is offered. */
async function runMainSteps(page: Page): Promise<void> {
  await page.goto(TIMING_PAGE);
  await button(page, "Start").click();
  await expectStallOffered(page);
}

async function expectStallOffered(page: Page): Promise<void> {
  await expect(button(page, "Measure a stall")).toBeVisible({ timeout: RUN_TIMEOUT_MS });
  await expect(button(page, "Skip")).toBeVisible();
}

/** One call the page made on a sound element: `play()`, `pause()` or a write to `currentTime` (with its seconds). */
type SoundCall = { elementId: number; call: "play" | "pause" | "currentTime"; atMs: number; seconds?: number };
type SoundLog = { __played: HTMLMediaElement[]; __soundCalls: SoundCall[] };

/**
 * Keeps every sound element the page plays, also one that is not in the document (`new Audio()`), and every call of
 * `play()` and `pause()` and every write to `currentTime` with its `performance.now()`. With `isFirstPlayRefused`, the
 * first `play()` is refused as a browser refuses sound without a user action, and later ones go through. One init
 * script does both, so the refusal and the record wrap `play()` once.
 */
async function recordSound(page: Page, { isFirstPlayRefused = false } = {}): Promise<void> {
  await page.addInitScript((isRefusing) => {
    const log = window as unknown as SoundLog;
    log.__played = [];
    log.__soundCalls = [];
    const elementIds = new Map<HTMLMediaElement, number>();
    const idOf = (element: HTMLMediaElement) => {
      if (!elementIds.has(element)) elementIds.set(element, elementIds.size);
      return elementIds.get(element) ?? -1;
    };
    const note = (element: HTMLMediaElement, call: SoundCall["call"], seconds?: number) =>
      log.__soundCalls.push({ elementId: idOf(element), call, atMs: performance.now(), seconds });

    let isNextPlayRefused = isRefusing;
    const originalPlay = HTMLMediaElement.prototype.play;
    const originalPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
      log.__played.push(this);
      note(this, "play");
      if (!isNextPlayRefused) return originalPlay.call(this);
      isNextPlayRefused = false;
      return Promise.reject(new DOMException("", "NotAllowedError"));
    };
    HTMLMediaElement.prototype.pause = function pause(this: HTMLMediaElement) {
      note(this, "pause");
      originalPause.call(this);
    };
    const position = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    const { get: readPosition, set: writePosition } = position ?? {};
    if (!readPosition || !writePosition) throw new Error("HTMLMediaElement has no currentTime accessor");
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      configurable: true,
      enumerable: position?.enumerable ?? true,
      get: readPosition,
      set(this: HTMLMediaElement, seconds: number) {
        note(this, "currentTime", seconds);
        writePosition.call(this, seconds);
      },
    });
  }, isFirstPlayRefused);
}

/** How many sound elements the page has played, and how many of them are not paused. */
async function playedSound(page: Page): Promise<{ count: number; playingCount: number }> {
  return page.evaluate(() => {
    const { __played: played } = window as unknown as SoundLog;
    return { count: played.length, playingCount: played.filter((element) => !element.paused).length };
  });
}

/** The position of the sound element the page played last. */
async function lastPlayedPositionMs(page: Page): Promise<number> {
  return page.evaluate(() => ((window as unknown as SoundLog).__played.at(-1)?.currentTime ?? 0) * 1000);
}

/** Every call the page made on a sound element, in order. */
async function soundCalls(page: Page): Promise<SoundCall[]> {
  return page.evaluate(() => (window as unknown as SoundLog).__soundCalls);
}

/** The calls on the sound element the page played first: the main run's narration. */
function mainRunCallsOf(calls: SoundCall[]): SoundCall[] {
  const mainId = calls.find(({ call }) => call === "play")?.elementId;
  return calls.filter(({ elementId }) => elementId === mainId);
}

/**
 * For each target, in order, the index of the first position write within the tolerance after the one found for the
 * target before; -1 when there is none (the targets after it then no longer need to be in order).
 */
const seekWriteIndexes = (calls: SoundCall[], targetsMs: number[]): number[] =>
  targetsMs.reduce<number[]>((indexes, targetMs) => {
    const from = (indexes.at(-1) ?? -1) + 1;
    const found = calls.findIndex(
      ({ call, seconds = Number.NaN }, index) =>
        index >= from && call === "currentTime" && Math.abs(seconds * 1000 - targetMs) <= SEEK_TARGET_TOLERANCE_MS,
    );
    return [...indexes, found];
  }, []);

/** The first `pause()` that the next `play()` follows only after `PAUSED_MS` or more, with its index. */
function longPauseOf(calls: SoundCall[]): { index: number; pausedForMs: number } | undefined {
  const pauses = calls.flatMap(({ call, atMs }, index) => {
    const resume = calls.slice(index + 1).find((later) => later.call === "play");
    return call === "pause" && resume ? [{ index, pausedForMs: resume.atMs - atMs }] : [];
  });
  return pauses.find(({ pausedForMs }) => pausedForMs >= PAUSED_MS - PAUSE_ALLOWANCE_MS);
}

/**
 * Expects FR-024's minimums in the calls on the narration of a run: the seeks to the plan's targets in order, a pause
 * of at least 3 s, and before it at least 10 s of play with no pause and no position write, after the
 * `startRowMs` of play that belong to the start row.
 */
function expectRunMinimums(calls: SoundCall[], { startRowMs }: { startRowMs: number }): void {
  expect(seekWriteIndexes(calls, SEEK_TARGETS_MS), "the seek targets in order").not.toContain(-1);
  const pause = longPauseOf(calls);
  expect(pause, "a pause of at least 3 s").toBeDefined();
  const { index: pauseIndex = 0 } = pause ?? {};
  const beforePause = calls[pauseIndex - 1];
  expect(beforePause?.call, "the call before the pause").toBe("play");
  const playedForMs = (calls[pauseIndex]?.atMs ?? 0) - (beforePause?.atMs ?? 0);
  expect(playedForMs - startRowMs, "undisturbed play").toBeGreaterThanOrEqual(UNDISTURBED_MS - STEP_ALLOWANCE_MS);
}

const isStallRequest = (url: URL) => url.pathname === NARRATION_PATH && url.searchParams.has("stall");

/** The requests that are not a GET to the page's own site. */
const foreignRequests = (requests: Request[], origin: string) =>
  requests.filter((request) => request.method() !== "GET" || new URL(request.url()).origin !== origin);

async function expectNoFrameRequested(page: Page): Promise<void> {
  const calls = await frameCalls(page);
  await page.waitForTimeout(500);
  expect(await frameCalls(page)).toBe(calls);
}

test.beforeEach(async ({ page }) => {
  await countFrames(page);
});

test.describe("timing check page", () => {
  test("should show a heading, the instructions and a Start control at /timing-check", async ({ page }) => {
    await page.goto(TIMING_PAGE);

    await expect(page.getByRole("heading", { level: 1, name: "Timing check" })).toBeVisible();
    await expect(page.getByText(/Network Link Conditioner/)).toBeVisible();
    await expect(button(page, "Start")).toBeVisible();
  });

  test("should show Page not found at /timing-check/x", async ({ page }) => {
    await page.goto(`${TIMING_PAGE}/x`);

    await expect(page.getByText("Page not found")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Timing check" })).toHaveCount(0);
  });

  test("should say that the check cannot run, and offer no Start, when the narrated sample's snapshot is not found", async ({
    page,
  }) => {
    await page.route(`**${NARRATED_SNAPSHOT_PATH}`, (route) => route.fulfill({ status: 404, body: "" }));
    await page.goto(TIMING_PAGE);

    await expect(page.getByText("The timing check cannot run: the narrated sample could not be loaded.")).toBeVisible();
    await expect(button(page, "Start")).toHaveCount(0);
  });
});

test.describe("timing check run", () => {
  test.describe.configure({ timeout: 120_000 });

  test("should measure start, in step, pause, seek and close by itself with FR-024's minimums, leave the stall not measured after Skip, give the text to copy, and end with no frame, no sound and only GET requests to its own site", async ({
    page,
    baseURL,
  }) => {
    await recordSound(page);
    const requests = collectRequests(page);
    await runMainSteps(page);

    await test.step("every main row shows a number inside the wider limit, its limit and its verdict", async () => {
      for (const row of MAIN_ROWS) await expectMeasured(page, row);
    });

    await test.step("the run keeps FR-024's minimums for in step, pause and seek", async () => {
      expectRunMinimums(mainRunCallsOf(await soundCalls(page)), { startRowMs: NARRATION_FIRST_SECOND_MS });
    });

    await test.step("Skip leaves the stall row not measured with its limit", async () => {
      await button(page, "Skip").click();

      await expect.poll(async () => (await cellsOf(page, STALL.name)).verdict).toBe("not measured");
      const stall = await cellsOf(page, STALL.name);
      expect(stall.value).not.toMatch(/\d/);
      expect(Number.parseFloat(stall.limit)).toBe(STALL.limitMs);
    });

    await test.step("the browser's description and the text to copy with every row", async () => {
      const browser = await page.evaluate(() => navigator.userAgent);
      await expect(page.getByText(browser, { exact: true }).and(page.locator(":not(textarea)"))).toBeVisible();
      const text = await page.getByRole("textbox").inputValue();
      expect(text).toContain(browser);
      for (const { name } of [...MAIN_ROWS, STALL]) expect(text).toContain(name);
      expect(text).toMatch(/Stall[^\n]*not measured/);
    });

    await test.step("after the run no frame, no sound, and only GET requests to its own site", async () => {
      await expectNoFrameRequested(page);
      const sound = await playedSound(page);
      expect(sound.count).toBeGreaterThan(0);
      expect(sound.playingCount).toBe(0);
      const paths = requests.map((request) => new URL(request.url()).pathname);
      expect(paths).toContain(NARRATED_SNAPSHOT_PATH);
      expect(requests.some((request) => isNarrationRequest(request.url()))).toBe(true);
      expect(foreignRequests(requests, originOf(baseURL))).toEqual([]);
    });
  });

  test("should fail the start row as refused when the browser refuses to start the narration, hold the run until Continue, and then measure the other rows with FR-024's minimums", async ({
    page,
  }) => {
    await recordSound(page, { isFirstPlayRefused: true });
    await page.goto(TIMING_PAGE);
    await button(page, "Start").click();
    await expect(button(page, "Continue")).toBeVisible({ timeout: RUN_TIMEOUT_MS });

    await test.step("while Continue is offered, the start row says why and the run is held", async () => {
      await expect(rowOf(page, "Start").getByRole("cell").nth(2)).toHaveText("fail");
      await expect(rowOf(page, "Start")).toContainText("refused");
      await page.waitForTimeout(1500);
      const calls = await soundCalls(page);
      const refusedIndex = calls.findIndex(({ call }) => call === "play");
      expect(calls.slice(refusedIndex + 1), "the calls after the refused play()").toEqual([]);
      for (const { name } of MAIN_ROWS.slice(1)) {
        const values = await rowOf(page, name).getByRole("cell").first().allInnerTexts();
        expect(
          values.filter((value) => /\d/.test(value)),
          `${name} before Continue`,
        ).toEqual([]);
      }
    });

    await button(page, "Continue").click();
    await expectStallOffered(page);

    await test.step("after Continue the other rows are measured and the run keeps FR-024's minimums", async () => {
      expect((await cellsOf(page, "Start")).verdict).toBe("fail");
      await expect(rowOf(page, "Start")).toContainText("refused");
      for (const row of MAIN_ROWS.slice(1)) await expectMeasured(page, row);
      const calls = mainRunCallsOf(await soundCalls(page));
      const refusedIndex = calls.findIndex(({ call }) => call === "play");
      expectRunMinimums(calls.slice(refusedIndex + 1), { startRowMs: 1_000 });
      expect(await page.getByRole("textbox").inputValue()).toMatch(/Start[^\n]*refused/);
    });
  });

  // FR-031: the record's lines follow the rows; how they are built is tested in tests/web/timing-record.test.ts.
  test("should end the text to copy with the record's head lines for start, paused, resume and the three seeks, after the rows as before, and show it all without scrolling", async ({
    page,
  }) => {
    await runMainSteps(page);
    await button(page, "Skip").click();
    await expect.poll(async () => (await cellsOf(page, STALL.name)).verdict).toBe("not measured");

    const textBox = page.getByRole("textbox");
    const lines = (await textBox.inputValue()).split("\n");
    const rowLines = lines.slice(2, 2 + MAIN_ROWS.length + 1);
    expect(lines[0]).toBe("Timing check results");
    expect(lines[1]).toMatch(/^Browser: /);
    expect(rowLines.map((line) => line.split(":")[0])).toEqual([...MAIN_ROWS, STALL].map(({ name }) => name));
    const recordLines = lines.slice(2 + rowLines.length);
    for (const moment of ["start", "paused", "resume", "seek 1", "seek 2", "seek 3"]) {
      expect(
        lines.filter((line) => line.startsWith(`${moment}: `)),
        moment,
      ).toHaveLength(1);
      expect(
        recordLines.filter((line) => line.startsWith(`${moment}: `)),
        moment,
      ).toHaveLength(1);
    }
    expect(recordLines.length).toBeLessThanOrEqual(40);
    expect(await textBox.evaluate((area) => area.scrollHeight <= area.clientHeight)).toBe(true);
  });

  test("should leave the stall row not measured when the file is served at full speed and the narration never waits", async ({
    page,
  }) => {
    await recordSound(page);
    await runMainSteps(page);

    await button(page, "Measure a stall").click();
    await expect.poll(() => lastPlayedPositionMs(page), { timeout: 10_000 }).toBeGreaterThan(3_000);
    await button(page, "End").click();

    await expect(button(page, "End")).toHaveCount(0);
    const stall = await cellsOf(page, STALL.name);
    expect(stall.verdict).toBe("not measured");
    expect(stall.value).not.toMatch(/\d/);
  });

  test("should load the sound file afresh for the stall step, measure its wait, end on End, and make only GET requests to its own site", async ({
    page,
    request,
    baseURL,
  }) => {
    await recordSound(page);
    const requests = collectRequests(page);
    await runMainSteps(page);
    const usedUrls = requests.map((used) => used.url());
    expect(usedUrls.filter(isNarrationRequest)).not.toEqual([]);
    const parts = await serveNarrationInParts(page, request, isStallRequest);

    await button(page, "Measure a stall").click();

    await expect.poll(() => requests.filter((sent) => isStallRequest(new URL(sent.url()))).length).toBeGreaterThan(0);
    const stallUrls = requests.filter((sent) => isStallRequest(new URL(sent.url()))).map((sent) => sent.url());
    expect(stallUrls.filter((url) => usedUrls.includes(url))).toEqual([]);
    // The narration plays its first part (about 8.1 s), then stands still waiting for the rest.
    await expect
      .poll(
        async () => {
          const positionMs = await lastPlayedPositionMs(page);
          await page.waitForTimeout(300);
          return { hasPlayed: positionMs > 1000, movedMs: (await lastPlayedPositionMs(page)) - positionMs };
        },
        { timeout: 20_000 },
      )
      .toEqual({ hasPlayed: true, movedMs: 0 });
    // A wait long enough that its length could not pass for the story time it moved.
    await page.waitForTimeout(1500);
    const stalledMs = await lastPlayedPositionMs(page);

    parts.release();

    await expect.poll(() => lastPlayedPositionMs(page)).toBeGreaterThan(stalledMs + 500);
    await expect(button(page, "End")).toBeVisible();
    await button(page, "End").click();

    await expect(button(page, "End")).toHaveCount(0);
    await expectMeasured(page, STALL);
    expect((await playedSound(page)).playingCount).toBe(0);
    await expectNoFrameRequested(page);
    expect(foreignRequests(requests, originOf(baseURL))).toEqual([]);
  });
});
