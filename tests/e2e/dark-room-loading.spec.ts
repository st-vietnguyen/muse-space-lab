import { expect, type Page, type Request, test } from "@playwright/test";

import darkJson from "../../apps/web/public/snapshots/exhibitions/sample-dark.json" with { type: "json" };
import { dark } from "../gallery-layout/rooms.js";
import {
  artworkDrawnAtRest,
  canvasOf,
  type CanvasView,
  clickInOverview,
  coloursAt,
  controlOf,
  EDGE_TOLERANCE_PX,
  edgesOnScreen,
  ENVIRONMENT_MADE,
  ENVIRONMENT_MARKERS,
  ENVIRONMENT_USED,
  expectDarkRoomDrawn,
  expectEdgesNear,
  GALLERY_FAILED,
  galleryOf,
  hungOf,
  LOADING_GALLERY,
  luminanceOf,
  midwayBetweenPlaces,
  moveBy,
  NEXT_ARTWORK,
  NOTHING_HAPPENS_MS,
  openRoom,
  overviewOf,
  pointBeside,
  recordBusy,
  recordShaders,
  type Rgb,
  ROOM_SETTLING_TIMEOUT_MS,
  type RoomSample,
  screenPointOf,
  type ScreenRect,
  screenRectOf,
  shaderTimeOf,
  SHARP_FILES,
  SHARP_NAME,
  sharpLoadsOf,
  statusOf,
  viewingInSample,
  viewOf,
  visitOrderOf,
  WHOLE_ROOM,
} from "./gallery-support.js";
import {
  bytesBefore,
  collectRequests,
  countDrawCalls,
  type DrawCounter,
  gridOf,
  holdBack,
  nextFrames,
  openPage,
  type sample,
  type ScreenPoint,
} from "./support.js";

// Spec 007b T007, FR-011–FR-014 (plan.md "Loading", "Surfaces"): the dark room is first shown with its base surfaces;
// its sharp surfaces (the 2048 px pictures) load after that first view, in the full look only, and each replaces its base
// picture with no jump of the camera and no flash. The environment map that gives the surfaces their sheen is made after
// the first view too, in both looks, and keeps FR-005's darkening. A sharp surface that fails is let go. Before the first
// view the dark sample downloads at most 3 MB, the page and its code included.
// The first view is the moment the 3D view's status first reads "Viewing the whole room" (the room's `Ready`).

const DARK_PATH = "/e/sample-dark";
const FULL_PAGE = `${DARK_PATH}?measure&look=full`;
const LIGHTER_PAGE = `${DARK_PATH}?measure&look=lighter`;
const DARK: RoomSample = { snapshot: darkJson as typeof sample, room: dark() };
const LOOKS = ["full", "lighter"] as const;
// FR-014, HLD §12.1: at most 3 MB before the first view, counted in decimal megabytes, the smaller reading.
const DOWNLOAD_BUDGET_BYTES = 3_000_000;
// The sharp surfaces: each picture of each surface at 2048 px (plan.md "File sizes"); the build adds a hash to each name.
const SHARP_URL = "**/*-2048-*.webp";
// A base file of the room, held back while the intro is passed: the room draws nothing behind the intro (spec 007
// FR-006), so a room shown behind it would draw its first frame only once the intro is gone.
const BASE_FILE_URL = "**/wall-normal-512-*.webp";
// One sharp surface, for the test that makes one fail.
const ONE_SHARP_URL = "**/wall-normal-2048-*.webp";
// FR-012: no change of brightness a Visitor can see as a flash. The wall's mean brightness (0–255) over a patch changes
// by less than this when a sharp surface or the environment map arrives.
const WALL_STEP = 4;
// The patch of wall beside the faced artwork, past its frame's shadow: from this far (m) beyond the shadow's side, this
// far along, and this far above and below the artwork's centre, read at a grid of points on each side.
const PATCH_START = 0.1;
const PATCH_LENGTH = 0.3;
const PATCH_HALF_HEIGHT = 0.3;
const PATCH_STEPS = 4;
// The half-size (px) of the square read around each point of a wall patch in a drawn frame.
const PATCH_SQUARE_PX = 12;
// The size (px) of the square cells in which a drawn frame's picture is kept.
const CELL_PX = 8;

test.use({ viewport: { width: 1280, height: 720 } });

type FirstViewLog = { __firstViewAt: number | null };

/** From the page's start on, notes the time of the page's clock when a status first reads "Viewing the whole room". */
async function recordFirstView(page: Page): Promise<void> {
  await page.addInitScript((text) => {
    const log = window as unknown as FirstViewLog;
    log.__firstViewAt = null;
    const observer = new MutationObserver(() => {
      const statuses = Array.from(document.querySelectorAll('[role="status"]'));
      if (!statuses.some(({ textContent }) => textContent === text)) return;
      log.__firstViewAt = performance.now();
      observer.disconnect();
    });
    observer.observe(document, { subtree: true, childList: true, characterData: true });
  }, WHOLE_ROOM);
}

/** The time noted by `recordFirstView`; fails when the room has not been shown. */
async function firstViewAt(page: Page): Promise<number> {
  const time = await page.evaluate(() => (window as unknown as FirstViewLog).__firstViewAt);
  if (time === null) throw new Error("The room has not been shown");
  return time;
}

/**
 * A frame in which the page drew with WebGL to the screen: when its drawing ended on the page's clock, and its picture
 * as the mean colour of each square cell of `CELL_PX`, row by row from the top left; `scale` is the drawing's pixels per
 * pixel of the page.
 */
type DrawnFrame = { at: number; scale: number; columns: number; colours: Rgb[] };
type FrameLog = { __drawnFrames: DrawnFrame[] };

/**
 * From the page's start on, keeps each animation frame in which the page made a WebGL draw call and then had the screen
 * bound, read right after the frame's callback, before the browser shows it (with `countDrawCalls`).
 */
async function recordDrawnFrames(page: Page): Promise<void> {
  await countDrawCalls(page);
  await page.addInitScript((cellPx) => {
    const frames: DrawnFrame[] = [];
    (window as unknown as FrameLog).__drawnFrames = frames;
    const counter = window as unknown as DrawCounter;
    const pixelsOfCell = (cell: number, columns: number) => {
      const [row, column] = [Math.floor(cell / columns), cell % columns];
      return Array.from({ length: cellPx * cellPx }, (_, pixel) => ({
        x: column * cellPx + (pixel % cellPx),
        y: row * cellPx + Math.floor(pixel / cellPx),
      }));
    };
    const read = (context: WebGL2RenderingContext) => {
      if (context.getParameter(context.DRAW_FRAMEBUFFER_BINDING) !== null) return;
      if (context.getParameter(context.READ_FRAMEBUFFER_BINDING) !== null) return;
      const { drawingBufferWidth: width, drawingBufferHeight: height } = context;
      const pixels = new Uint8Array(width * height * 4);
      context.readPixels(0, 0, width, height, context.RGBA, context.UNSIGNED_BYTE, pixels);
      const columns = Math.floor(width / cellPx);
      const rows = Math.floor(height / cellPx);
      const colours = Array.from({ length: rows * columns }, (_, cell) => {
        const sums = pixelsOfCell(cell, columns).reduce(
          (sum, { x, y }) => {
            // The drawing's rows count from its bottom.
            const index = ((height - 1 - y) * width + x) * 4;
            return {
              red: sum.red + (pixels[index] ?? 0),
              green: sum.green + (pixels[index + 1] ?? 0),
              blue: sum.blue + (pixels[index + 2] ?? 0),
            };
          },
          { red: 0, green: 0, blue: 0 },
        );
        const count = cellPx * cellPx;
        return { red: sums.red / count, green: sums.green / count, blue: sums.blue / count };
      });
      const canvas = context.canvas as HTMLCanvasElement;
      frames.push({ at: performance.now(), scale: width / canvas.clientWidth, columns, colours });
    };
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback: FrameRequestCallback) =>
      original((time) => {
        const drawsBefore = counter.__drawCalls;
        callback(time);
        if (counter.__drawCalls === drawsBefore) return;
        const context = document.querySelector("canvas")?.getContext("webgl2");
        if (context) read(context);
      });
  }, CELL_PX);
}

async function drawnFramesOf(page: Page): Promise<DrawnFrame[]> {
  return page.evaluate(() => (window as unknown as FrameLog).__drawnFrames);
}

/**
 * The mean brightness of a drawn frame over rectangles of the page: the mean of the cells whose centres lie inside one
 * of them, for a canvas at `box`.
 */
function meanLuminanceOver(frame: DrawnFrame, box: CanvasView["box"], rects: readonly ScreenRect[]): number {
  const luminances = frame.colours
    .filter((_, cell) => {
      const x = box.x + (((cell % frame.columns) + 0.5) * CELL_PX) / frame.scale;
      const y = box.y + ((Math.floor(cell / frame.columns) + 0.5) * CELL_PX) / frame.scale;
      return rects.some(({ left, top, right, bottom }) => x >= left && x <= right && y >= top && y <= bottom);
    })
    .map(luminanceOf);
  expect(luminances.length, "cells in the patch").toBeGreaterThan(0);
  return luminances.reduce((sum, luminance) => sum + luminance, 0) / luminances.length;
}

/** The surface and picture of each sharp surface among `requests` (`collectRequests`), in the order of their names. */
function sharpFilesOf(requests: readonly Request[]): string[] {
  return requests.flatMap((request) => SHARP_NAME.exec(new URL(request.url()).pathname)?.[1] ?? []).toSorted();
}

/** How many responses to a sharp surface the page has received in full from now on; read it with the function given. */
function countSharpFinished(page: Page): () => number {
  let finished = 0;
  page.on("requestfinished", (request) => {
    if (SHARP_NAME.test(new URL(request.url()).pathname)) finished += 1;
  });
  return () => finished;
}

/**
 * The points of the wall on both sides of a faced artwork, past its frame's shadow, at which its brightness is read.
 */
function wallBesidePoints(view: CanvasView, artworkId: string): ScreenPoint[] {
  const hung = hungOf(artworkId, DARK);
  const { border, shadow } = DARK.room.realism?.frame ?? { border: 0, shadow: { spread: 0 } };
  const start = hung.width / 2 + border + shadow.spread + PATCH_START;
  const steps = Array.from({ length: PATCH_STEPS }, (_, step) => step / (PATCH_STEPS - 1));
  return [-1, 1].flatMap((side) =>
    steps.flatMap((across) =>
      steps.map((down) =>
        screenPointOf(
          view,
          pointBeside(hung, {
            along: side * (start + across * PATCH_LENGTH),
            up: PATCH_HALF_HEIGHT - down * 2 * PATCH_HALF_HEIGHT,
          }),
        ),
      ),
    ),
  );
}

/** Squares of `PATCH_SQUARE_PX` around points of the page, the patch read in each drawn frame. */
function squaresAround(points: readonly ScreenPoint[]): ScreenRect[] {
  return points.map(({ x, y }) => ({
    left: x - PATCH_SQUARE_PX,
    top: y - PATCH_SQUARE_PX,
    right: x + PATCH_SQUARE_PX,
    bottom: y + PATCH_SQUARE_PX,
  }));
}

/** Squares around each point of the wall midway between places, as the overview shows them. */
function overviewWallPatch(view: CanvasView): ScreenRect[] {
  return squaresAround(midwayBetweenPlaces(DARK.room).map((point) => screenPointOf(view, point)));
}

/** What `expectNoFlash` compares: the times of the page's clock, the view and the wall's patch, and a name. */
type FlashCheck = { before: number; after: number; view: CanvasView; patch: readonly ScreenRect[]; what: string };

/**
 * Checks that every frame (`recordDrawnFrames`) drawn after the time `after` of the page's clock shows the wall's patch
 * within `WALL_STEP` of the last frame drawn before the time `before`, and that at least one was drawn: no flash and no
 * blank frame while something arrives (FR-012). `what` names the arrival in the failure messages.
 */
async function expectNoFlash(page: Page, { before, after, view, patch, what }: FlashCheck): Promise<void> {
  const frames = await drawnFramesOf(page);
  const lastBefore = frames.filter(({ at }) => at < before).at(-1);
  const checked = frames.filter(({ at }) => at > after);
  if (lastBefore === undefined) throw new Error(`No frame was drawn before ${what}`);
  expect(checked.length, `frames drawn with ${what}`).toBeGreaterThan(0);
  const luminanceBefore = meanLuminanceOver(lastBefore, view.box, patch);
  expect(
    checked.map((frame) => Math.abs(meanLuminanceOver(frame, view.box, patch) - luminanceBefore) < WALL_STEP),
    `the wall's brightness in each frame with ${what}, against the last frame without it`,
  ).toEqual(checked.map(() => true));
}

function isSameColours(first: readonly Rgb[], second: readonly Rgb[]): boolean {
  return first.every(
    (colour, index) =>
      colour.red === second[index]?.red && colour.green === second[index].green && colour.blue === second[index].blue,
  );
}

/**
 * Opens a page of the dark sample with a base file of the room held back until its intro is passed, then waits until
 * the room shows the whole room: so the room is first shown when it can draw at once.
 */
async function openRoomPastIntro(page: Page, path: string): Promise<void> {
  const release = await holdBack(page, BASE_FILE_URL);
  await openPage(page, path);
  await expect(statusOf(page)).toHaveText(LOADING_GALLERY);
  release();
  await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
}

test.describe("3D gallery, the dark room's loading", () => {
  test("should download at most 3 MB before the dark room is first shown, the page and its code included", async ({
    page,
  }) => {
    await recordFirstView(page);
    await openRoom(page, DARK_PATH);
    // A response is counted once it has ended, so every request started before the first view is waited for.
    await page.waitForLoadState("networkidle");

    const bytes = await bytesBefore(page, await firstViewAt(page));

    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(DOWNLOAD_BUDGET_BYTES);
  });

  test("should request no sharp surface before the first view and each of the nine after it in the full look", async ({
    page,
  }) => {
    await recordFirstView(page);
    await openRoom(page, FULL_PAGE);

    await expect.poll(async () => (await sharpLoadsOf(page)).map(({ file }) => file).toSorted()).toEqual(SHARP_FILES);
    const shownAt = await firstViewAt(page);
    const loads = await sharpLoadsOf(page);
    expect(loads.map(({ file, startedAt }) => ({ file, isAfterFirstView: startedAt >= shownAt }))).toEqual(
      loads.map(({ file }) => ({ file, isAfterFirstView: true })),
    );
  });

  test("should request no sharp surface in the lighter look", async ({ page }) => {
    const requests = collectRequests(page);
    await openRoom(page, LIGHTER_PAGE);

    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    expect(sharpFilesOf(requests)).toEqual([]);
    await expect(galleryOf(page)).toHaveAttribute("data-look", "lighter");
  });

  test("should show the room and view an artwork with a click and with Next while the sharp surfaces are held back, and keep the artwork's edges and the wall's brightness when they arrive", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const requests = collectRequests(page);
    const sharpFinished = countSharpFinished(page);
    await recordShaders(page, ENVIRONMENT_MARKERS);
    await recordDrawnFrames(page);
    const release = await holdBack(page, SHARP_URL);
    await openRoom(page, FULL_PAGE);
    await recordBusy(page);
    const [first, second] = visitOrderOf(DARK);
    if (first === undefined || second === undefined) throw new Error("The dark sample has fewer than two artworks");

    await moveBy(page, () => clickInOverview(page, hungOf(first, DARK).center, DARK));
    await expect(statusOf(page)).toHaveText(viewingInSample(first, DARK));
    await moveBy(page, () => controlOf(page, NEXT_ARTWORK).click());
    await expect(statusOf(page)).toHaveText(viewingInSample(second, DARK));
    await artworkDrawnAtRest(page, second, DARK);
    await expect.poll(() => sharpFilesOf(requests)).toEqual(SHARP_FILES);
    // The environment map arrives after the first view too; the picture before the release is taken once it is made and
    // drawn, so what changes after the release is the sharp surfaces' doing alone.
    await shaderTimeOf(page, ENVIRONMENT_MADE, ROOM_SETTLING_TIMEOUT_MS);
    await nextFrames(page);
    const view = await viewOf(page, second, DARK);
    const points = wallBesidePoints(view, second);
    const before = await coloursAt(page, points);

    const releasedAt = await page.evaluate(() => performance.now());
    release();
    await expect.poll(sharpFinished).toBe(SHARP_FILES.length);
    // The sharper surfaces are drawn: the wall's pixels change.
    await expect.poll(async () => isSameColours(await coloursAt(page, points), before)).toBe(false);
    await nextFrames(page);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expectNoFlash(page, {
      before: releasedAt,
      after: releasedAt,
      view,
      patch: squaresAround(points),
      what: "the sharp surfaces",
    });
    await artworkDrawnAtRest(page, second, DARK);
    await expect(statusOf(page)).toHaveText(viewingInSample(second, DARK));
  });

  test("should keep the room shown with no failure text and no grid when a sharp surface answers 404", async ({
    page,
  }) => {
    let answered = 0;
    await page.route(ONE_SHARP_URL, async (route) => {
      answered += 1;
      await route.fulfill({ status: 404, body: "" });
    });
    await openRoom(page, FULL_PAGE);

    await expect.poll(() => answered).toBeGreaterThan(0);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expect(canvasOf(page)).toHaveCount(1);
    await expect(page.getByText(GALLERY_FAILED)).toHaveCount(0);
    await expect(gridOf(page)).toHaveCount(0);
    await expect(galleryOf(page)).toHaveAttribute("data-look", "full");
  });

  for (const look of LOOKS) {
    test(`should make the environment map after the first view in the ${look} look, and keep the wall's brightness and the artworks' edges when it arrives`, async ({
      page,
    }) => {
      await recordFirstView(page);
      await recordShaders(page, ENVIRONMENT_MARKERS);
      await recordDrawnFrames(page);
      const sharpFinished = countSharpFinished(page);
      await openRoomPastIntro(page, `${DARK_PATH}?measure&look=${look}`);

      const madeAt = await shaderTimeOf(page, ENVIRONMENT_MADE, ROOM_SETTLING_TIMEOUT_MS);
      const usedAt = await shaderTimeOf(page, ENVIRONMENT_USED);
      // In the full look the sharp surfaces arrive too; the frames read below come after every arrival.
      if (look === "full") await expect.poll(sharpFinished).toBe(SHARP_FILES.length);
      await nextFrames(page);
      await page.waitForTimeout(NOTHING_HAPPENS_MS);

      expect(madeAt, "the environment map made after the room is shown").toBeGreaterThan(await firstViewAt(page));
      // The surfaces' shader that uses an environment map is ready before the map arrives, so its arrival compiles none.
      expect(usedAt, "the surfaces' shader with an environment map, before the map is made").toBeLessThan(madeAt);
      const view = await overviewOf(page, DARK);
      await expectNoFlash(page, {
        before: madeAt,
        after: madeAt,
        view,
        patch: overviewWallPatch(view),
        what: "the environment map",
      });
      const [, backWallArtwork] = visitOrderOf(DARK);
      if (backWallArtwork === undefined) throw new Error("The dark sample has fewer than two artworks");
      expectEdgesNear(
        await edgesOnScreen(page, view, backWallArtwork, DARK),
        screenRectOf(view, hungOf(backWallArtwork, DARK)),
        EDGE_TOLERANCE_PX,
      );
      await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    });
  }

  for (const look of LOOKS) {
    test(`should still draw the darkening where walls meet the floor and the ceiling, the pools, the frames and their shadows once the environment map is in use in the ${look} look`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await recordShaders(page, ENVIRONMENT_MARKERS);
      await openRoom(page, `${DARK_PATH}?measure&look=${look}`);
      await shaderTimeOf(page, ENVIRONMENT_MADE, ROOM_SETTLING_TIMEOUT_MS);
      await nextFrames(page);

      await expectDarkRoomDrawn(page, DARK);
    });
  }
});
