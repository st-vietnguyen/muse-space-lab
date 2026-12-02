import { expect, type Locator, type Page } from "@playwright/test";

import { type HungArtwork, overviewPose, type Point3, type Pose } from "../../packages/gallery-layout/src/index.js";
import { artworkCorners, projectPoint } from "../gallery-layout/projection.js";
import { hung, minimal } from "../gallery-layout/rooms.js";
import { sample, START } from "./support.js";

// Shared by the browser tests of the 3D view (spec 006).

export const GALLERY = { name: "3D gallery" };
export const WHOLE_ROOM = "Viewing the whole room";
export const LOADING_GALLERY = "Loading gallery…";
export const GALLERY_FAILED = "The 3D gallery cannot be shown";

export type Rgb = { red: number; green: number; blue: number };
/** A point in the page's viewport, in CSS pixels. */
export type ScreenPoint = { x: number; y: number };
/** Where the canvas is on the page and the camera pose it shows. */
export type CanvasView = { box: { x: number; y: number; width: number; height: number }; pose: Pose };
/** The box a hung artwork takes on the screen. */
export type ScreenRect = { left: number; right: number; top: number; bottom: number };

function rgbOf(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return { red: (value >> 16) & 255, green: (value >> 8) & 255, blue: value & 255 };
}

// The two flat colours of each gallery drawing (apps/web/public/snapshots/media/*-gallery.svg): a band along the
// four edges, a fifth of each side wide, and a block in the middle.
export const DRAWING_COLOURS: Record<string, { border: Rgb; middle: Rgb }> = {
  "the-chair-by-the-window": { border: rgbOf("#6b3f2a"), middle: rgbOf("#c0392b") },
  "harbour-at-dawn": { border: rgbOf("#1f3a5f"), middle: rgbOf("#f2a541") },
  "three-pears": { border: rgbOf("#2e5e3a"), middle: rgbOf("#e3c84b") },
};

export const ALL_DRAWING_COLOURS: Rgb[] = Object.values(DRAWING_COLOURS).flatMap(({ border, middle }) => [
  border,
  middle,
]);

export function surfaceColours(): { wall: Rgb; floor: Rgb; ceiling: Rgb } {
  const { wall, floor, ceiling } = minimal().surfaces;
  return { wall: rgbOf(wall), floor: rgbOf(floor), ceiling: rgbOf(ceiling) };
}

export function colourOf(artworkId: string): { border: Rgb; middle: Rgb } {
  const colours = DRAWING_COLOURS[artworkId];
  if (colours === undefined) throw new Error(`No drawing colours for ${artworkId}`);
  return colours;
}

/** The candidate with the smallest distance to `colour` in RGB space. */
export function nearestColour(colour: Rgb, candidates: readonly Rgb[]): Rgb | undefined {
  const distance = (other: Rgb) =>
    (colour.red - other.red) ** 2 + (colour.green - other.green) ** 2 + (colour.blue - other.blue) ** 2;
  return candidates.reduce<Rgb | undefined>(
    (best, candidate) => (best === undefined || distance(candidate) < distance(best) ? candidate : best),
    undefined,
  );
}

/** The sample's artworks hung in minimal@1 by their gallery images' sizes, as the page hangs them. */
export function hungSample(): HungArtwork[] {
  return hung(
    minimal(),
    sample.artworks.map(({ id, slotId, galleryImage }) => ({
      artworkId: id,
      slotId,
      image: { width: galleryImage.width, height: galleryImage.height },
    })),
  );
}

export function hungOf(artworkId: string): HungArtwork {
  const hung = hungSample().find((artwork) => artwork.artworkId === artworkId);
  if (hung === undefined) throw new Error(`The sample has no artwork ${artworkId}`);
  return hung;
}

export function galleryOf(page: Page): Locator {
  return page.getByRole("region", GALLERY);
}

export function canvasOf(page: Page): Locator {
  return galleryOf(page).locator("canvas");
}

/**
 * Brings the canvas into view, then gives its box in the viewport and the overview pose for its shape. A scroll may
 * make the 3D view measure itself again, so a test counts its frames before calling this, never between the two.
 */
export async function overviewOf(page: Page): Promise<CanvasView> {
  await canvasOf(page).scrollIntoViewIfNeeded();
  const box = await canvasOf(page).boundingBox();
  if (box === null) throw new Error("The canvas has no box");
  return { box, pose: overviewPose(minimal(), box.width / box.height) };
}

/** Where a point of the room shows in the viewport, by the projection of the layout tests scaled to the canvas. */
export function screenPointOf({ box, pose }: CanvasView, point: Point3): ScreenPoint {
  const { x, y, isInFront } = projectPoint({
    point,
    pose,
    verticalFovDegrees: minimal().camera.verticalFovDegrees,
    aspect: box.width / box.height,
  });
  if (!isInFront) throw new Error("The point is behind the camera");
  return { x: box.x + ((x + 1) / 2) * box.width, y: box.y + ((1 - y) / 2) * box.height };
}

/** The box a hung artwork takes in the viewport. */
export function screenRectOf(view: CanvasView, hung: HungArtwork): ScreenRect {
  const corners = artworkCorners(hung).map((corner) => screenPointOf(view, corner));
  const lefts = corners.map(({ x }) => x);
  const tops = corners.map(({ y }) => y);
  return { left: Math.min(...lefts), right: Math.max(...lefts), top: Math.min(...tops), bottom: Math.max(...tops) };
}

/** The colours on screen at points of the viewport, read from a screenshot decoded in the page. */
export async function coloursAt(page: Page, points: readonly ScreenPoint[]): Promise<Rgb[]> {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error("The page has no viewport");
  const pixels = points.map(({ x, y }) => ({ x: Math.floor(x), y: Math.floor(y) }));
  for (const { x, y } of pixels) {
    if (x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) throw new Error(`(${x}, ${y}) is off screen`);
  }
  // Playwright types the screenshot as Node's Buffer, which has no types in this repo; a Buffer is a Uint8Array.
  const screenshot: Uint8Array = await page.screenshot();
  const png = btoa(Array.from(screenshot, (byte) => String.fromCharCode(byte)).join(""));
  return page.evaluate(
    async ({ png, wanted }) => {
      const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("No 2D context to read the screenshot");
      context.drawImage(bitmap, 0, 0);
      return wanted.map(({ x, y }) => {
        const [red = -1, green = -1, blue = -1] = context.getImageData(x, y, 1, 1).data;
        return { red, green, blue };
      });
    },
    { png, wanted: pixels },
  );
}

/** Starts the first artwork's story from the list and checks that it opens and plays. */
export async function expectStoryPlays(page: Page): Promise<void> {
  await page.getByRole("button", START).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const slider = dialog.getByRole("slider", { name: "Progress" });
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0);
}

/** Checks that the list of artworks shows each title. */
export async function expectList(page: Page): Promise<void> {
  for (const { title } of sample.artworks) {
    await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  }
}
