import { expect, type Locator, type Page, test } from "@playwright/test";

import darkJson from "../../apps/web/public/snapshots/exhibitions/sample-dark.json" with { type: "json" };
import { dark } from "../gallery-layout/rooms.js";
import {
  canvasOf,
  controlOf,
  galleryOf,
  moveBy,
  NEXT_ARTWORK,
  openRoom,
  recordBusy,
  type RoomSample,
  startInRoom,
  statusOf,
  viewingInSample,
} from "./gallery-support.js";
import {
  boxOf,
  collectRequests,
  countFrames,
  dialogOf,
  expectNoFramesFor,
  expectOnlyOwnGets,
  progressOf,
  type sample,
} from "./support.js";

// Spec 007b T004, FR-021 (plan.md "Measurement switch", "Engine props"): `?measure` in the page's address shows, under
// the 3D view, a panel with the time to the first view, the download before it, the look, the room's frame rate while
// it draws and the page's frame rate, also while a story plays; `look=full` or `look=lighter` with it fixes the look,
// which the 3D view's `data-look` names too. Without the switch nothing of it is shown and nothing of it runs: the room
// at rest asks for no frame (006 FR-021).
// The panel is a region named "Measurement"; each reading is its label, then its value (on the same line after a colon,
// or on the next line, as a list of terms and values shows it). A number may carry a unit after it.

const DARK_PATH = "/e/sample-dark";
const DARK: RoomSample = { snapshot: darkJson as typeof sample, room: dark() };
const PANEL = { name: "Measurement" };
const TIME_TO_FIRST_VIEW = "Time to first view";
const DOWNLOAD = "Download before first view";
const LOOK = "Look";
const ROOM_FRAME_RATE = "Room frame rate";
const PAGE_FRAME_RATE = "Page frame rate";
const LOOKS = ["full", "lighter"] as const;
const CHAIR = "the-chair-by-the-window";

// Once the test sets `__delayFrames`, each frame callback runs this much later, so the page draws about 9 frames per
// second; a page frame rate under `SLOW_PAGE_FRAME_RATE` is then read only from a counter that still runs.
const FRAME_DELAY_MS = 100;
const SLOW_PAGE_FRAME_RATE = 20;

type FrameDelay = { __delayFrames: boolean };

test.use({ viewport: { width: 1280, height: 720 } });

/**
 * From when the test sets `__delayFrames` on the window, runs each `requestAnimationFrame` callback `FRAME_DELAY_MS`
 * after its frame. The frame's id stays the browser's, so a frame cancelled before it comes is still cancelled.
 */
async function delayFramesOnSignal(page: Page): Promise<void> {
  await page.addInitScript((delayMs) => {
    const signal = window as unknown as FrameDelay;
    signal.__delayFrames = false;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback: FrameRequestCallback) =>
      original((time) => {
        if (!signal.__delayFrames) {
          callback(time);
          return;
        }
        setTimeout(() => callback(performance.now()), delayMs);
      });
  }, FRAME_DELAY_MS);
}

function panelOf(page: Page): Locator {
  return page.getByRole("region", PANEL);
}

/** The value the panel shows after a label, or `undefined` when it shows no such label. */
async function readingOf(page: Page, label: string): Promise<string | undefined> {
  const text = await panelOf(page).innerText();
  return new RegExp(`^${label}:?[ \\t]*\\n?[ \\t]*(\\S.*)$`, "m").exec(text)?.[1]?.trim();
}

/** The first number of a reading, `NaN` when it has none (no value yet). */
async function numberOf(page: Page, label: string): Promise<number> {
  const number = /\d[\d,]*(?:\.\d+)?/.exec((await readingOf(page, label)) ?? "")?.[0];
  return number === undefined ? Number.NaN : Number.parseFloat(number.replaceAll(",", ""));
}

/**
 * From the overview, moves to the next artwork twice and waits each time until the room rests: the second is the
 * chair, the dark sample's artwork with a story.
 */
async function browse(page: Page): Promise<void> {
  const next = () => controlOf(page, NEXT_ARTWORK).click();
  await recordBusy(page);
  await moveBy(page, next);
  await moveBy(page, next);
  await expect(statusOf(page)).toHaveText(viewingInSample(CHAIR, DARK));
}

test.describe("Measurement switch", () => {
  test("should show no panel and request no frame while the room rests without the switch", async ({ page }) => {
    await countFrames(page);
    await openRoom(page, DARK_PATH);
    await expect(canvasOf(page)).toBeVisible();

    await expectNoFramesFor(page, 1000);
    await expect(panelOf(page)).toHaveCount(0);
  });

  test("should show under the 3D view the time to the first view, the download before it and the full look, then both frame rates after a move", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openRoom(page, `${DARK_PATH}?measure`);

    await expect(panelOf(page)).toBeVisible();
    const canvas = await boxOf(canvasOf(page));
    expect((await boxOf(panelOf(page))).y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 1);
    expect(await numberOf(page, TIME_TO_FIRST_VIEW)).toBeGreaterThan(0);
    expect(await numberOf(page, DOWNLOAD)).toBeGreaterThan(0);
    expect(await readingOf(page, LOOK)).toBe("full");

    await browse(page);

    await expect.poll(() => numberOf(page, ROOM_FRAME_RATE)).toBeGreaterThan(0);
    await expect.poll(() => numberOf(page, PAGE_FRAME_RATE)).toBeGreaterThan(0);
  });

  for (const look of LOOKS) {
    test(`should show the fixed look ${look}, name it in the 3D view's data-look, and show the room's frame rate after a move`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await openRoom(page, `${DARK_PATH}?measure&look=${look}`);

      await expect(panelOf(page)).toBeVisible();
      expect(await readingOf(page, LOOK)).toBe(look);
      await expect(galleryOf(page)).toHaveAttribute("data-look", look);

      await browse(page);

      await expect.poll(() => numberOf(page, ROOM_FRAME_RATE)).toBeGreaterThan(0);
      expect(await readingOf(page, LOOK)).toBe(look);
      await expect(galleryOf(page)).toHaveAttribute("data-look", look);
    });
  }

  test("should keep the panel while a story plays, showing the page's frame rate as it falls", async ({ page }) => {
    test.setTimeout(60_000);
    await delayFramesOnSignal(page);
    await openRoom(page, `${DARK_PATH}?measure&look=full`);
    await browse(page);

    await startInRoom(page);
    await expect(dialogOf(page)).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
    await expect(panelOf(page)).toBeVisible();
    await expect.poll(() => numberOf(page, PAGE_FRAME_RATE)).toBeGreaterThanOrEqual(SLOW_PAGE_FRAME_RATE);

    await page.evaluate(() => {
      (window as unknown as FrameDelay).__delayFrames = true;
    });

    // Only a counter that still runs while the story plays reads the slower frames.
    await expect.poll(() => numberOf(page, PAGE_FRAME_RATE), { timeout: 10_000 }).toBeLessThan(SLOW_PAGE_FRAME_RATE);
    expect(await numberOf(page, PAGE_FRAME_RATE)).toBeGreaterThan(0);
    await expect(dialogOf(page)).toBeVisible();
  });

  test("should make only GET requests to the page's own site while the panel measures", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    const requests = collectRequests(page);

    await openRoom(page, `${DARK_PATH}?measure`);
    await expect(panelOf(page)).toBeVisible();
    await browse(page);
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(requests, baseURL, []);
  });
});
