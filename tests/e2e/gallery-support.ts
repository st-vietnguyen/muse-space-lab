import { expect, type Locator, type Page } from "@playwright/test";

import {
  artworkPose,
  type HungArtwork,
  overviewPose,
  type Point3,
  type Pose,
} from "../../packages/gallery-layout/src/index.js";
import {
  artworkCorners,
  projectedArtworkRect,
  projectToScreen,
  type ScreenBox,
  type ScreenPoint,
  type ScreenRect,
  type ScreenView,
} from "../gallery-layout/projection.js";
import { hung, minimal } from "../gallery-layout/rooms.js";
import { boxOf, dialogOf, gridOf, openPage, openStory, progressOf, sample, showGrid, START, TITLE } from "./support.js";

// The room of spec 006 and the grid view that replaces the list below it (spec 007), for every browser test that looks
// at them.

const GALLERY = { name: "3D gallery" };
export const WHOLE_ROOM = "Viewing the whole room";
export const LOADING_GALLERY = "Loading gallery…";
export const GALLERY_FAILED = "The 3D gallery cannot be shown";
export const PREVIOUS_ARTWORK = "Previous artwork";
export const NEXT_ARTWORK = "Next artwork";
export const WHOLE_ROOM_CONTROL = "Whole room";
/** Two of the sample's gallery images, for tests that hold one back or make it fail. */
export const HARBOUR_GALLERY_URL = "**/snapshots/media/harbour-at-dawn-gallery.svg";
export const PEARS_GALLERY_URL = "**/snapshots/media/three-pears-gallery.svg";
/** The sample's artworks in the order of their places in the room (left wall, back wall, right wall). */
export const VISIT_ORDER = ["harbour-at-dawn", "the-chair-by-the-window", "three-pears"] as const;
// How long a test waits to see that something did not happen.
export const NOTHING_HAPPENS_MS = 500;
// Room for the frame in which a move starts or ends after the change that the page reports.
export const FRAME_MARGIN_MS = 200;
// How far a drawn edge may be from the projected one: anti-aliasing blends the edge pixel, and the projected
// edge falls between whole pixels.
export const EDGE_TOLERANCE_PX = 2;
// How far the story's picture's edge may be from the artwork's drawn edge at the start of the opening move and at the
// end of the closing move (spec 007 FR-004, FR-009, SC-001); the drawn edges are whole pixels.
export const FRAME_TOLERANCE_PX = 2;
/** The sample's artwork with a story. */
const [, CHAIR] = VISIT_ORDER;

export type Rgb = { red: number; green: number; blue: number };
export type { ScreenRect } from "../gallery-layout/projection.js";
/** Where the canvas is on the page and the camera pose it shows. */
export type CanvasView = { box: ScreenBox; pose: Pose };

function rgbOf(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return { red: (value >> 16) & 255, green: (value >> 8) & 255, blue: value & 255 };
}

/** The flat colours of a gallery drawing. */
export type DrawingColours = { border: Rgb; middle: Rgb; mark: Rgb };

// The three flat colours of each gallery drawing (apps/web/public/snapshots/media/*-gallery.svg): a band along the
// four edges, a fifth of each side wide; a block in the middle; and a mark over the band's top-left corner, a fifth of
// the width wide and a fifth of the height high, which a mirrored or upside-down drawing shows in another corner.
const DRAWING_COLOURS: Record<string, DrawingColours> = {
  "the-chair-by-the-window": { border: rgbOf("#6b3f2a"), middle: rgbOf("#c0392b"), mark: rgbOf("#20c997") },
  "harbour-at-dawn": { border: rgbOf("#1f3a5f"), middle: rgbOf("#f2a541"), mark: rgbOf("#9b59b6") },
  "three-pears": { border: rgbOf("#2e5e3a"), middle: rgbOf("#e3c84b"), mark: rgbOf("#3b5bdb") },
};

export const ALL_DRAWING_COLOURS: Rgb[] = Object.values(DRAWING_COLOURS).flatMap(({ border, middle, mark }) => [
  border,
  middle,
  mark,
]);

export function surfaceColours(): { wall: Rgb; floor: Rgb; ceiling: Rgb } {
  const { wall, floor, ceiling } = minimal().surfaces;
  return { wall: rgbOf(wall), floor: rgbOf(floor), ceiling: rgbOf(ceiling) };
}

/** Every colour of the drawings and of the room. */
export function everyColour(): Rgb[] {
  const { wall, floor, ceiling } = surfaceColours();
  return [...ALL_DRAWING_COLOURS, wall, floor, ceiling];
}

export function colourOf(artworkId: string): DrawingColours {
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
 * Brings the canvas into view, then gives its box in the viewport. A scroll may make the 3D view measure itself again,
 * so a test counts its frames before calling this, never between the two.
 */
export async function canvasBoxOf(page: Page): Promise<CanvasView["box"]> {
  await canvasOf(page).scrollIntoViewIfNeeded();
  return boxOf(canvasOf(page));
}

/**
 * Brings the canvas into view, then gives its box in the viewport and, for its shape, the pose that faces a sample's
 * artwork, or the overview pose for `null` (see `canvasBoxOf` about counting frames).
 */
export async function viewOf(page: Page, artworkId: string | null): Promise<CanvasView> {
  const box = await canvasBoxOf(page);
  const aspect = box.width / box.height;
  return {
    box,
    pose: artworkId === null ? overviewPose(minimal(), aspect) : artworkPose(minimal(), hungOf(artworkId), aspect),
  };
}

/** The canvas's box and the overview pose for its shape (see `canvasBoxOf` about counting frames). */
export async function overviewOf(page: Page): Promise<CanvasView> {
  return viewOf(page, null);
}

/** Where a point of the room shows in the viewport, by the projection of the layout tests scaled to the canvas. */
export function screenPointOf(view: CanvasView, point: Point3): ScreenPoint {
  return projectToScreen(screenViewOf(view), point);
}

/** The box a hung artwork takes in the viewport. */
export function screenRectOf(view: CanvasView, hung: HungArtwork): ScreenRect {
  return projectedArtworkRect(screenViewOf(view), hung);
}

// A canvas's view with the field of view of minimal@1.
function screenViewOf(view: CanvasView): ScreenView {
  return { ...view, verticalFovDegrees: minimal().camera.verticalFovDegrees };
}

/**
 * A share of a hung artwork's width from its left edge and of its height from its top edge, as a person facing it
 * sees them.
 */
export type ArtworkShare = { across: number; down: number };

/** The point of the room at a share of a hung artwork's width and height. */
export function pointOnArtwork(hung: HungArtwork, { across, down }: ArtworkShare): Point3 {
  // artworkCorners gives the bottom left, top left, bottom right and top right corner, as seen from the front.
  const [bottomLeft, topLeft, , topRight] = artworkCorners(hung);
  if (bottomLeft === undefined || topLeft === undefined || topRight === undefined) {
    throw new Error("The artwork has no four corners");
  }
  const between = (axis: keyof Point3) =>
    topLeft[axis] + (topRight[axis] - topLeft[axis]) * across + (bottomLeft[axis] - topLeft[axis]) * down;
  return { x: between("x"), y: between("y"), z: between("z") };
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

/**
 * Starts a story with `open`, the first artwork's from the grid view unless given, and checks that it opens and plays.
 */
export async function expectStoryPlays(page: Page, open: (page: Page) => Promise<void> = openStory): Promise<void> {
  await open(page);
  await expect(dialogOf(page)).toBeVisible();
  await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
}

/** Starts the viewed artwork's story with the room's Start Story (spec 007 FR-001), for `expectStoryPlays`. */
export async function startInRoom(page: Page): Promise<void> {
  await controlOf(page, START.name).click();
}

/** Shows the grid view and checks that it shows each title. */
export async function expectList(page: Page): Promise<void> {
  await showGrid(page);
  for (const { title } of sample.artworks) {
    await expect(gridOf(page).getByRole("heading", { level: 2, name: title })).toBeVisible();
  }
}

/**
 * Checks that the page shows the grid view instead of the room, with "The 3D gallery cannot be shown" as a status above
 * the grid's list (spec 007 FR-013).
 */
export async function expectGalleryFailedAboveGrid(page: Page): Promise<void> {
  const failure = page.getByRole("status").filter({ hasText: GALLERY_FAILED });
  await expect(failure).toHaveText(GALLERY_FAILED);
  await expect(failure).toBeVisible();
  await expect(gridOf(page)).toBeVisible();
  await expect(galleryOf(page)).toHaveCount(0);
  const failureBox = await failure.boundingBox();
  const listBox = await gridOf(page).getByRole("list").boundingBox();
  if (failureBox === null || listBox === null) throw new Error("The status or the grid's list has no box");
  expect(failureBox.y + failureBox.height).toBeLessThanOrEqual(listBox.y);
}

/**
 * Where a sample's artwork's edges are on screen in a view: along the projected middle row and the projected middle
 * column, from a quarter of its size outside the projected rectangle, an edge is the first or last pixel whose nearest
 * colour, of all the drawings' and the room's colours, is one of the artwork's two. Where that range reaches the
 * canvas's edge it stops at the last pixel wholly inside the canvas: the canvas's box can start or end part of the way
 * into a pixel, and such a pixel shows the page around it. An edge that is not found is `NaN`.
 */
export async function edgesOnScreen(page: Page, view: CanvasView, artworkId: string): Promise<ScreenRect> {
  const { border, middle } = colourOf(artworkId);
  const rect = screenRectOf(view, hungOf(artworkId));
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  const middleX = (rect.left + rect.right) / 2;
  const middleY = (rect.top + rect.bottom) / 2;
  const pixelsBetween = (from: number, to: number) =>
    Array.from({ length: Math.max(0, Math.ceil(to) - Math.floor(from)) }, (_, index) => Math.floor(from) + index);
  const columns = pixelsBetween(
    Math.max(Math.ceil(view.box.x), rect.left - width / 4),
    Math.min(Math.floor(view.box.x + view.box.width), rect.right + width / 4),
  );
  const rows = pixelsBetween(
    Math.max(Math.ceil(view.box.y), rect.top - height / 4),
    Math.min(Math.floor(view.box.y + view.box.height), rect.bottom + height / 4),
  );
  const colours = await coloursAt(page, [
    ...columns.map((column) => ({ x: column + 0.5, y: middleY })),
    ...rows.map((row) => ({ x: middleX, y: row + 0.5 })),
  ]);
  const isArtwork = (colour: Rgb) => {
    const nearest = nearestColour(colour, everyColour());
    return [border, middle].some(
      (own) => own.red === nearest?.red && own.green === nearest.green && own.blue === nearest.blue,
    );
  };
  const rowHits = colours.slice(0, columns.length).map(isArtwork);
  const columnHits = colours.slice(columns.length).map(isArtwork);
  return {
    left: columns[rowHits.indexOf(true)] ?? Number.NaN,
    right: (columns[rowHits.lastIndexOf(true)] ?? Number.NaN) + 1,
    top: rows[columnHits.indexOf(true)] ?? Number.NaN,
    bottom: (rows[columnHits.lastIndexOf(true)] ?? Number.NaN) + 1,
  };
}

/** A box's edges, as `edgesOnScreen` gives them. */
export function edgesOf({ x, y, width, height }: ScreenBox): ScreenRect {
  return { left: x, top: y, right: x + width, bottom: y + height };
}

/** Checks that each of `edges` is within `tolerance` of the same edge of `expected` (`edgesOf` gives a box's). */
export function expectEdgesNear(edges: ScreenRect, expected: ScreenRect, tolerance: number): void {
  for (const side of ["left", "top", "right", "bottom"] as const) {
    expect(Math.abs(edges[side] - expected[side]), side).toBeLessThanOrEqual(tolerance);
  }
}

/** The middle of a rectangle on screen. */
export function centreOf({ left, top, right, bottom }: ScreenRect): ScreenPoint {
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

export function statusOf(page: Page): Locator {
  return galleryOf(page).getByRole("status");
}

/** Opens a page, the sample unless given, and waits until its room shows the whole room. */
export async function openRoom(page: Page, path?: string): Promise<void> {
  await openPage(page, path);
  await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
}

/**
 * Clicks the chair in the overview and waits until the room rests facing it, drawn where the pose that faces it puts it
 * (with a move or a cut); gives the chair's edges as drawn on screen.
 */
export async function faceChair(page: Page): Promise<ScreenRect> {
  await clickInOverview(page, hungOf(CHAIR).center);
  await expect(statusOf(page)).toContainText(`Viewing ${TITLE},`);
  const drawn = await chairDrawnAtRest(page);
  await expect(galleryOf(page)).not.toHaveAttribute("aria-busy", "true");
  return drawn;
}

/**
 * Waits until the room draws the chair where the pose that faces it puts it for the window of now, and gives the
 * chair's edges as drawn on screen.
 */
export async function chairDrawnAtRest(page: Page): Promise<ScreenRect> {
  let drawn: ScreenRect = { left: Number.NaN, top: Number.NaN, right: Number.NaN, bottom: Number.NaN };
  await expect(async () => {
    const view = await viewOf(page, CHAIR);
    const projected = screenRectOf(view, hungOf(CHAIR));
    drawn = await edgesOnScreen(page, view, CHAIR);
    expectEdgesNear(drawn, projected, EDGE_TOLERANCE_PX);
  }).toPass({ timeout: 5000 });
  return drawn;
}

/** One of the 3D view's buttons, by its accessible name. */
export function controlOf(page: Page, name: string): Locator {
  return galleryOf(page).getByRole("button", { name, exact: true });
}

/** The status while an artwork is viewed: its title, its number in the visiting order and the number of artworks. */
export function viewingText(title: string, number: number, count: number): string {
  return `Viewing ${title}, artwork ${number} of ${count}`;
}

/** One of the sample's artworks, for tests that need it to exist. */
export function sampleArtworkOf(artworkId: string): (typeof sample.artworks)[number] {
  const artwork = sample.artworks.find(({ id }) => id === artworkId);
  if (artwork === undefined) throw new Error(`The sample has no artwork ${artworkId}`);
  return artwork;
}

/** The status while one of the sample's artworks is viewed. */
export function viewingInSample(artworkId: (typeof VISIT_ORDER)[number]): string {
  return viewingText(sampleArtworkOf(artworkId).title, VISIT_ORDER.indexOf(artworkId) + 1, VISIT_ORDER.length);
}

/** The 3D view became busy (`aria-busy="true"`) or at rest, at a time of the page's clock in milliseconds. */
export type BusyChange = { isBusy: boolean; at: number };
type BusyLog = { __busyChanges: BusyChange[] };

/** Records from now on every time the 3D view becomes busy or at rest; read them with `busyChanges`. */
export async function recordBusy(page: Page): Promise<void> {
  await galleryOf(page).evaluate((region) => {
    const changes: BusyChange[] = [];
    (window as unknown as BusyLog).__busyChanges = changes;
    const isBusyNow = () => region.getAttribute("aria-busy") === "true";
    let isBusy = isBusyNow();
    new MutationObserver(() => {
      if (isBusyNow() === isBusy) return;
      isBusy = isBusyNow();
      changes.push({ isBusy, at: performance.now() });
    }).observe(region, { attributes: true, attributeFilter: ["aria-busy"] });
  });
}

/** Every change recorded since `recordBusy`. */
export async function busyChanges(page: Page): Promise<BusyChange[]> {
  return page.evaluate(() => (window as unknown as BusyLog).__busyChanges);
}

type InputLog = { __inputTimes: number[] };

/**
 * Records from now on the time of every click and key press in the page, on the clock of `recordBusy`, before the page
 * itself handles it; read them with `inputTimes`.
 */
export async function recordInputs(page: Page): Promise<void> {
  await page.evaluate(() => {
    const times: number[] = [];
    (window as unknown as InputLog).__inputTimes = times;
    const record = () => times.push(performance.now());
    window.addEventListener("click", record, { capture: true });
    window.addEventListener("keydown", record, { capture: true });
  });
}

/** The times recorded since `recordInputs`, in the order of the inputs. */
export async function inputTimes(page: Page): Promise<number[]> {
  return page.evaluate(() => (window as unknown as InputLog).__inputTimes);
}

/** A key pressed in the page, named as Playwright names it (`Alt+ArrowRight`), and whether the page cancelled it. */
export type KeyPress = { press: string; isPrevented: boolean };
type KeyPressLog = { __keyPresses: KeyPress[] };

/**
 * Records from now on every key pressed in the page, except the modifier keys themselves, and whether the page
 * cancelled the browser's own action for it: read in the bubble phase on `window`, after the page's own handlers.
 * Read them with `keyPresses`.
 */
export async function recordKeyPresses(page: Page): Promise<void> {
  await page.evaluate(() => {
    const presses: KeyPress[] = [];
    (window as unknown as KeyPressLog).__keyPresses = presses;
    window.addEventListener("keydown", (event) => {
      if (["Alt", "Control", "Shift", "Meta"].includes(event.key)) return;
      const modifiers = [
        event.altKey ? "Alt" : "",
        event.ctrlKey ? "Control" : "",
        event.shiftKey ? "Shift" : "",
        event.metaKey ? "Meta" : "",
      ].filter((modifier) => modifier !== "");
      presses.push({ press: [...modifiers, event.key].join("+"), isPrevented: event.defaultPrevented });
    });
  });
}

/** The key presses recorded since `recordKeyPresses`, in their order. */
export async function keyPresses(page: Page): Promise<KeyPress[]> {
  return page.evaluate(() => (window as unknown as KeyPressLog).__keyPresses);
}

/** Whether the view was busy at each recorded change. */
export function busyStates(changes: readonly BusyChange[]): boolean[] {
  return changes.map(({ isBusy }) => isBusy);
}

/** How long the view was busy, from the first recorded change to the last. */
export function busyFor(changes: readonly BusyChange[]): number {
  return (changes.at(-1)?.at ?? Number.NaN) - (changes[0]?.at ?? Number.NaN);
}

/** The middle of the canvas's box, on the page. */
export function middleOf({ x, y, width, height }: CanvasView["box"]): ScreenPoint {
  return { x: x + width / 2, y: y + height / 2 };
}

/** Waits until the middle of the canvas shows a sample's artwork's middle colour. */
export async function expectMiddleColour(page: Page, artworkId: string): Promise<void> {
  await expect(async () => {
    const colours = await coloursAt(page, [middleOf(await canvasBoxOf(page))]);
    expect(colours).toEqual([colourOf(artworkId).middle]);
  }).toPass({ timeout: 5000 });
}

/** Waits until the room is drawn in the overview: the back wall's artwork shows its middle colour at its place. */
export async function expectOverviewDrawn(page: Page): Promise<void> {
  const [, backWallArtwork] = VISIT_ORDER;
  await expect(async () => {
    const view = await overviewOf(page);
    const [colour] = await coloursAt(page, [screenPointOf(view, hungOf(backWallArtwork).center)]);
    expect(colour).toEqual(colourOf(backWallArtwork).middle);
  }).toPass({ timeout: 5000 });
}

/**
 * Does `action` and checks that it was a cut to a sample's artwork: the status names it and the first reading of the
 * canvas's middle after that shows its colour, with no change of the 3D view's busy state (after `recordBusy`).
 */
export async function expectCutTo(
  page: Page,
  action: () => Promise<void>,
  artworkId: (typeof VISIT_ORDER)[number],
): Promise<void> {
  const middle = middleOf(await canvasBoxOf(page));
  const earlier = (await busyChanges(page)).length;

  await action();

  await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
  expect(await coloursAt(page, [middle])).toEqual([colourOf(artworkId).middle]);
  expect((await busyChanges(page)).slice(earlier)).toEqual([]);
}

/** Clicks a point of the room where the overview shows it. */
export async function clickInOverview(page: Page, point: Point3): Promise<void> {
  const { x, y } = screenPointOf(await overviewOf(page), point);
  await page.mouse.click(x, y);
}

/** Whether the 3D view has become busy and is at rest again, by the changes recorded since a move was asked for. */
export function hasComeToRest(changes: readonly BusyChange[]): boolean {
  return changes.length > 0 && changes.at(-1)?.isBusy === false;
}

/**
 * Does `action`, then waits, at most 3 s, until the 3D view has become busy and is at rest again; gives the changes
 * from the start of `action` (after `recordBusy`).
 */
export async function moveBy(page: Page, action: () => Promise<void>): Promise<BusyChange[]> {
  const earlier = (await busyChanges(page)).length;
  await action();
  await expect.poll(async () => hasComeToRest((await busyChanges(page)).slice(earlier)), { timeout: 3000 }).toBe(true);
  return (await busyChanges(page)).slice(earlier);
}

/** A screenshot of the canvas at a box in the viewport. */
async function screenshotAt(page: Page, box: CanvasView["box"]): Promise<Uint8Array> {
  // Playwright types the screenshot as Node's Buffer, which has no types in this repo; a Buffer is a Uint8Array.
  const picture: Uint8Array = await page.screenshot({ clip: box });
  return picture;
}

/** A screenshot of the whole canvas, brought into view first (see `canvasBoxOf` about counting frames). */
export async function pictureOf(page: Page): Promise<Uint8Array> {
  return screenshotAt(page, await canvasBoxOf(page));
}

export function isSamePicture(first: Uint8Array, second: Uint8Array): boolean {
  return first.length === second.length && first.every((byte, index) => byte === second[index]);
}

/**
 * Does `action` and checks, half a second later, that the status, the canvas's picture and whether the view is busy
 * have not changed (after `recordBusy`).
 */
export async function expectNothingChanges(page: Page, action: () => Promise<void>): Promise<void> {
  const status = await statusOf(page).textContent();
  const picture = await pictureOf(page);
  const earlier = (await busyChanges(page)).length;

  await action();
  await page.waitForTimeout(NOTHING_HAPPENS_MS);

  await expect(statusOf(page)).toHaveText(status ?? "");
  expect((await busyChanges(page)).slice(earlier)).toEqual([]);
  expect(isSamePicture(await pictureOf(page), picture)).toBe(true);
}
