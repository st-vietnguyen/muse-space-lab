import { expect, type Page, test } from "@playwright/test";

import { minimal } from "../gallery-layout/rooms.js";
import {
  ALL_DRAWING_COLOURS,
  canvasOf,
  colourOf,
  coloursAt,
  expectList,
  expectStoryPlays,
  GALLERY_FAILED,
  galleryOf,
  hungOf,
  hungSample,
  LOADING_GALLERY,
  nearestColour,
  overviewOf,
  type Rgb,
  screenPointOf,
  screenRectOf,
  surfaceColours,
  WHOLE_ROOM,
} from "./gallery-support.js";
import { collectRequests, countFrames, frameCalls, holdBack, originOf, sample } from "./support.js";

// Spec 006, T007: the room on the exhibition page, its loading and failure states, and drawing only on change.

const BACK_ARTWORK = "the-chair-by-the-window";
const SIDE_ARTWORKS = ["harbour-at-dawn", "three-pears"];
const HARBOUR_GALLERY_URL = "**/snapshots/media/harbour-at-dawn-gallery.svg";
// How far a drawn edge may be from the projected one: anti-aliasing blends the edge pixel, and the projected
// edge falls between whole pixels.
const EDGE_TOLERANCE_PX = 2;

test.use({ viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
  await countFrames(page);
});

function everyColour(): Rgb[] {
  const { wall, floor, ceiling } = surfaceColours();
  return [...ALL_DRAWING_COLOURS, wall, floor, ceiling];
}

/** In the overview: each artwork's colour at its projected centre, and wall at the empty slots. */
async function expectOverview(page: Page): Promise<void> {
  const { wall } = surfaceColours();
  const hungSlotIds = new Set(hungSample().map(({ slotId }) => slotId));
  const emptySlots = minimal().slots.filter(({ id }) => !hungSlotIds.has(id));
  expect(emptySlots).toHaveLength(2);
  await expect(async () => {
    const view = await overviewOf(page);
    const centres = [
      ...[BACK_ARTWORK, ...SIDE_ARTWORKS].map((id) => hungOf(id).center),
      ...emptySlots.map(({ center }) => center),
    ];
    const [back, firstSide, secondSide, ...empties] = await coloursAt(
      page,
      centres.map((centre) => screenPointOf(view, centre)),
    );

    expect(back).toEqual(colourOf(BACK_ARTWORK).middle);
    expect([firstSide, secondSide].map((colour) => colour && nearestColour(colour, everyColour()))).toEqual(
      SIDE_ARTWORKS.map((id) => colourOf(id).middle),
    );
    expect(empties.map((colour) => nearestColour(colour, [wall, ...ALL_DRAWING_COLOURS]))).toEqual([wall, wall]);
  }).toPass({ timeout: 5000 });
}

/** Opens the sample and waits until the room is drawn in the overview. */
async function openRoom(page: Page): Promise<void> {
  await page.goto("/e/sample-exhibition");
  await expect(galleryOf(page).getByRole("status")).toHaveText(WHOLE_ROOM);
  await expectOverview(page);
}

async function expectNoFramesFor(page: Page, milliseconds: number): Promise<void> {
  const calls = await frameCalls(page);
  await page.waitForTimeout(milliseconds);
  expect(await frameCalls(page)).toBe(calls);
}

test.describe("3D gallery", () => {
  test("should show a region named 3D gallery with a canvas above the list, viewing the whole room", async ({
    page,
  }) => {
    await page.goto("/e/sample-exhibition");

    const gallery = galleryOf(page);
    await expect(gallery.getByRole("status")).toHaveText(WHOLE_ROOM);
    await expect(canvasOf(page)).toHaveCount(1);
    const galleryBox = await gallery.boundingBox();
    const firstTitleBox = await page.getByRole("heading", { level: 2, name: sample.artworks[0]?.title }).boundingBox();
    if (galleryBox === null || firstTitleBox === null) throw new Error("The region or the list has no box");
    expect(galleryBox.y + galleryBox.height).toBeLessThanOrEqual(firstTitleBox.y);
  });

  test("should show each artwork's colour at its projected centre in the overview and wall at the empty slots", async ({
    page,
  }) => {
    await page.goto("/e/sample-exhibition");
    await expect(galleryOf(page).getByRole("status")).toHaveText(WHOLE_ROOM);

    await expectOverview(page);
  });

  test("should draw the back wall's artwork with its edges within 2 px of the projected ones and its edge colour 5% inside them", async ({
    page,
  }) => {
    await openRoom(page);
    const { border, middle } = colourOf(BACK_ARTWORK);
    const view = await overviewOf(page);
    const rect = screenRectOf(view, hungOf(BACK_ARTWORK));
    const width = rect.right - rect.left;
    const height = rect.bottom - rect.top;
    const middleX = (rect.left + rect.right) / 2;
    const middleY = (rect.top + rect.bottom) / 2;
    // Whole pixels from a quarter of the artwork's size outside each projected edge, never off the canvas.
    const pixelsBetween = (from: number, to: number) =>
      Array.from({ length: Math.max(0, Math.ceil(to) - Math.floor(from)) }, (_, index) => Math.floor(from) + index);
    const columns = pixelsBetween(
      Math.max(view.box.x, rect.left - width / 4),
      Math.min(view.box.x + view.box.width, rect.right + width / 4),
    );
    const rows = pixelsBetween(
      Math.max(view.box.y, rect.top - height / 4),
      Math.min(view.box.y + view.box.height, rect.bottom + height / 4),
    );
    const inside = [
      { x: rect.left + 0.05 * width, y: middleY },
      { x: rect.right - 0.05 * width, y: middleY },
      { x: middleX, y: rect.top + 0.05 * height },
      { x: middleX, y: rect.bottom - 0.05 * height },
    ];

    const colours = await coloursAt(page, [
      ...inside,
      ...columns.map((column) => ({ x: column + 0.5, y: middleY })),
      ...rows.map((row) => ({ x: middleX, y: row + 0.5 })),
    ]);

    const isArtwork = (colour: Rgb) => {
      const nearest = nearestColour(colour, everyColour());
      return [border, middle].some(
        (own) => own.red === nearest?.red && own.green === nearest.green && own.blue === nearest.blue,
      );
    };
    const rowHits = colours.slice(inside.length, inside.length + columns.length).map(isArtwork);
    const columnHits = colours.slice(inside.length + columns.length).map(isArtwork);
    const left = columns[rowHits.indexOf(true)] ?? Number.NaN;
    const right = (columns[rowHits.lastIndexOf(true)] ?? Number.NaN) + 1;
    const top = rows[columnHits.indexOf(true)] ?? Number.NaN;
    const bottom = (rows[columnHits.lastIndexOf(true)] ?? Number.NaN) + 1;

    expect(colours.slice(0, inside.length)).toEqual([border, border, border, border]);
    for (const [found, projected] of [
      [left, rect.left],
      [right, rect.right],
      [top, rect.top],
      [bottom, rect.bottom],
    ] as const) {
      expect(Math.abs(found - projected)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    }
  });

  test("should show Loading gallery… and no canvas while a gallery image is held back, then the whole room", async ({
    page,
  }) => {
    const release = await holdBack(page, HARBOUR_GALLERY_URL);

    await page.goto("/e/sample-exhibition");

    await expect(galleryOf(page).getByText(LOADING_GALLERY)).toBeVisible();
    await expect(canvasOf(page)).toHaveCount(0);

    release();

    await expect(galleryOf(page).getByRole("status")).toHaveText(WHOLE_ROOM);
    await expect(galleryOf(page).getByText(LOADING_GALLERY)).toHaveCount(0);
    await expectOverview(page);
  });

  test("should show The 3D gallery cannot be shown and no canvas when a gallery image fails, and keep the list and the story", async ({
    page,
  }) => {
    await page.route(HARBOUR_GALLERY_URL, (route) => route.abort("failed"));

    await page.goto("/e/sample-exhibition");

    await expect(galleryOf(page).getByText(GALLERY_FAILED)).toBeVisible();
    await expect(canvasOf(page)).toHaveCount(0);
    await expectList(page);
    await expectStoryPlays(page);
  });

  test("should request no frame in the second after the room is shown", async ({ page }) => {
    await openRoom(page);

    await expectNoFramesFor(page, 1000);
  });

  test("should show the three artworks at their new places after a resize to 900 × 900, then request no frame", async ({
    page,
  }) => {
    await openRoom(page);
    const before = await overviewOf(page);

    await page.setViewportSize({ width: 900, height: 900 });

    await expect
      .poll(async () => {
        const { box } = await overviewOf(page);
        return { width: box.width, height: box.height };
      })
      .not.toEqual({ width: before.box.width, height: before.box.height });
    await expectOverview(page);
    await expectNoFramesFor(page, 1000);
  });

  test("should request no frame after a story from the list is closed, and still show the whole room", async ({
    page,
  }) => {
    await openRoom(page);
    await expectStoryPlays(page);

    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await expectNoFramesFor(page, 500);
    await expect(galleryOf(page).getByRole("status")).toHaveText(WHOLE_ROOM);
    await expectOverview(page);
  });

  test("should make only GET requests to the page's own site and none for a story-size image while showing the room", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);
    const storySizeImages = sample.artworks.map(({ image }) => image.url);

    await openRoom(page);
    await page.waitForLoadState("networkidle");

    expect(requests.length).toBeGreaterThan(0);
    const origin = originOf(baseURL);
    for (const request of requests) {
      expect(request.method()).toBe("GET");
      expect(new URL(request.url()).origin).toBe(origin);
      expect(storySizeImages).not.toContain(new URL(request.url()).pathname);
    }
  });
});
