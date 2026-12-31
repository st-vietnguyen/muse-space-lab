import { expect, type Locator, type Page } from "@playwright/test";

import {
  artworkPose,
  type GalleryTemplate,
  type HungArtwork,
  overviewPose,
  type Point3,
  type Pose,
  type Slot,
} from "../../packages/gallery-layout/src/index.js";
import {
  artworkCorners,
  projectedArtworkRect,
  projectToScreen,
  type ScreenBox,
  type ScreenPoint,
  type ScreenRect,
} from "../gallery-layout/projection.js";
import { hung, minimal } from "../gallery-layout/rooms.js";
import {
  boxOf,
  dialogOf,
  gridOf,
  nextFrames,
  openPage,
  openStory,
  progressOf,
  sample,
  showGrid,
  START,
  TITLE,
} from "./support.js";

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
/** Where the canvas is on the page, the camera pose it shows and the room's field of view. */
export type CanvasView = { box: ScreenBox; pose: Pose; verticalFovDegrees: number };
/** A sample exhibition as the browser tests read it, and the room it names. */
export type RoomSample = { snapshot: typeof sample; room: GalleryTemplate };
/** The first sample, in minimal@1: what the helpers below look at unless given another. */
export const FIRST_SAMPLE: RoomSample = { snapshot: sample, room: minimal() };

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
  // The dark sample's own two (spec 007b T008, FR-024): a wide drawing and a tall one.
  "evening-on-the-river": { border: rgbOf("#0f7a73"), middle: rgbOf("#e8743b"), mark: rgbOf("#f5f56a") },
  "the-blue-vase": { border: rgbOf("#7a1f4d"), middle: rgbOf("#5fa8e8"), mark: rgbOf("#b8e04a") },
};

export const ALL_DRAWING_COLOURS: Rgb[] = Object.values(DRAWING_COLOURS).flatMap(({ border, middle, mark }) => [
  border,
  middle,
  mark,
]);

export function surfaceColours(room: GalleryTemplate = minimal()): { wall: Rgb; floor: Rgb; ceiling: Rgb } {
  const { wall, floor, ceiling } = room.surfaces;
  return { wall: rgbOf(wall), floor: rgbOf(floor), ceiling: rgbOf(ceiling) };
}

/** The colour of a realistic room's frames, from its data. */
export function frameColourOf(room: GalleryTemplate): Rgb {
  if (room.realism === undefined) throw new Error(`The room ${room.id}@${room.version} has no frames`);
  return rgbOf(room.realism.frame.colour);
}

/** Every colour of the drawings and of a room (minimal@1 unless given), its frames' too in a realistic room. */
export function everyColour(room: GalleryTemplate = minimal()): Rgb[] {
  const { wall, floor, ceiling } = surfaceColours(room);
  const frames = room.realism === undefined ? [] : [frameColourOf(room)];
  return [...ALL_DRAWING_COLOURS, wall, floor, ceiling, ...frames];
}

/** The brightness of a colour on screen, 0–255: the sRGB weights of its three channels. */
export function luminanceOf({ red, green, blue }: Rgb): number {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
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

/** A sample's artworks (the first's unless given) hung in its room by their gallery images' sizes, as the page does. */
export function hungSample({ snapshot, room }: RoomSample = FIRST_SAMPLE): HungArtwork[] {
  return hung(
    room,
    snapshot.artworks.map(({ id, slotId, galleryImage }) => ({
      artworkId: id,
      slotId,
      image: { width: galleryImage.width, height: galleryImage.height },
    })),
  );
}

export function hungOf(artworkId: string, of: RoomSample = FIRST_SAMPLE): HungArtwork {
  const hung = hungSample(of).find((artwork) => artwork.artworkId === artworkId);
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
 * Brings the canvas into view, then gives its box in the viewport and, for its shape, the pose that faces an artwork of
 * a sample (the first unless given), or its room's overview pose for `null` (see `canvasBoxOf` about counting frames).
 */
export async function viewOf(page: Page, artworkId: string | null, of: RoomSample = FIRST_SAMPLE): Promise<CanvasView> {
  const box = await canvasBoxOf(page);
  const aspect = box.width / box.height;
  const { room } = of;
  return {
    box,
    pose: artworkId === null ? overviewPose(room, aspect) : artworkPose(room, hungOf(artworkId, of), aspect),
    verticalFovDegrees: room.camera.verticalFovDegrees,
  };
}

/**
 * The canvas's box and the overview pose of a sample's room (the first's unless given) for its shape (see `canvasBoxOf`
 * about counting frames).
 */
export async function overviewOf(page: Page, of: RoomSample = FIRST_SAMPLE): Promise<CanvasView> {
  return viewOf(page, null, of);
}

/** Where a point of the room shows in the viewport, by the projection of the layout tests scaled to the canvas. */
export function screenPointOf(view: CanvasView, point: Point3): ScreenPoint {
  return projectToScreen(view, point);
}

/** The box a hung artwork takes in the viewport. */
export function screenRectOf(view: CanvasView, hung: HungArtwork): ScreenRect {
  return projectedArtworkRect(view, hung);
}

/**
 * A share of a hung artwork's width from its left edge and of its height from its top edge, as a person facing it
 * sees them.
 */
export type ArtworkShare = { across: number; down: number };

/**
 * A point on the plane of a hung artwork, `along` metres from its centre towards its right edge as a person facing it
 * sees it (negative: towards its left edge), and `up` metres above its centre (negative: below it).
 */
export function pointBeside(
  { center, normal }: Pick<HungArtwork, "center" | "normal">,
  { along, up }: { along: number; up: number },
): Point3 {
  // Along the wall as artworkCorners takes it: the world's up crossed with the wall's normal.
  return { x: center.x + normal.z * along, y: center.y + up, z: center.z - normal.x * along };
}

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

// Where an artwork's own colours are read when it is faced: this share of its size inside each edge; the middle of its
// mark over the top-left corner of its band, and the points where a mirrored or upside-down drawing would show it.
const INSIDE_SHARE = 0.1;
const MARK_MIDDLE: ArtworkShare = { across: 0.1, down: 0.1 };
const MIRRORED_MARK_MIDDLE: ArtworkShare = { across: 0.9, down: 0.1 };
const FLIPPED_MARK_MIDDLE: ArtworkShare = { across: 0.1, down: 0.9 };

/**
 * Checks, facing an artwork of a sample at rest, that its pixels are the drawing's own (spec 007b FR-007): its middle
 * colour at its centre, its band's colour a share inside each edge, its mark in its top-left corner and the band where
 * a mirrored or upside-down drawing would put the mark.
 */
export async function expectOwnColours(page: Page, artworkId: string, of: RoomSample): Promise<void> {
  const { border, middle, mark } = colourOf(artworkId);
  const hung = hungOf(artworkId, of);
  const view = await viewOf(page, artworkId, of);
  const shares: ArtworkShare[] = [
    { across: 0.5, down: 0.5 },
    { across: INSIDE_SHARE, down: 0.5 },
    { across: 1 - INSIDE_SHARE, down: 0.5 },
    { across: 0.5, down: INSIDE_SHARE },
    { across: 0.5, down: 1 - INSIDE_SHARE },
    MARK_MIDDLE,
    MIRRORED_MARK_MIDDLE,
    FLIPPED_MARK_MIDDLE,
  ];

  const colours = await coloursAt(
    page,
    shares.map((share) => screenPointOf(view, pointOnArtwork(hung, share))),
  );

  expect(colours, artworkId).toEqual([middle, border, border, border, border, mark, border, border]);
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
export async function edgesOnScreen(
  page: Page,
  view: CanvasView,
  artworkId: string,
  of: RoomSample = FIRST_SAMPLE,
): Promise<ScreenRect> {
  const { border, middle } = colourOf(artworkId);
  const rect = screenRectOf(view, hungOf(artworkId, of));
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
    const nearest = nearestColour(colour, everyColour(of.room));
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
  return artworkDrawnAtRest(page, CHAIR);
}

/**
 * Waits until the room draws an artwork of a sample (the first unless given) where the pose that faces it puts it for
 * the window of now, and gives the artwork's edges as drawn on screen.
 */
export async function artworkDrawnAtRest(
  page: Page,
  artworkId: string,
  of: RoomSample = FIRST_SAMPLE,
): Promise<ScreenRect> {
  let drawn: ScreenRect = { left: Number.NaN, top: Number.NaN, right: Number.NaN, bottom: Number.NaN };
  await expect(async () => {
    const view = await viewOf(page, artworkId, of);
    const projected = screenRectOf(view, hungOf(artworkId, of));
    drawn = await edgesOnScreen(page, view, artworkId, of);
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

/** One of a sample's artworks (the first sample's unless given), for tests that need it to exist. */
export function sampleArtworkOf(
  artworkId: string,
  { snapshot }: RoomSample = FIRST_SAMPLE,
): (typeof sample.artworks)[number] {
  const artwork = snapshot.artworks.find(({ id }) => id === artworkId);
  if (artwork === undefined) throw new Error(`The sample has no artwork ${artworkId}`);
  return artwork;
}

/** A sample's artworks in the order of their places in its room: the order Next visits them. */
export function visitOrderOf(of: RoomSample): string[] {
  const slotIds = of.room.slots.map(({ id }) => id);
  const placeOf = ({ slotId }: HungArtwork) => slotIds.indexOf(slotId);
  return hungSample(of)
    .toSorted((first, second) => placeOf(first) - placeOf(second))
    .map(({ artworkId }) => artworkId);
}

/** The status while an artwork of a sample (the first unless given) is viewed. */
export function viewingInSample(artworkId: string, of: RoomSample = FIRST_SAMPLE): string {
  const order = visitOrderOf(of);
  return viewingText(sampleArtworkOf(artworkId, of).title, order.indexOf(artworkId) + 1, order.length);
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
 * Does `action` and checks that it was a cut to an artwork of a sample (the first unless given): the status names it and
 * the first reading of the canvas's middle after that shows its colour, with no change of the 3D view's busy state
 * (after `recordBusy`).
 */
export async function expectCutTo(
  page: Page,
  action: () => Promise<void>,
  { artworkId, of = FIRST_SAMPLE }: { artworkId: string; of?: RoomSample },
): Promise<void> {
  const middle = middleOf(await canvasBoxOf(page));
  const earlier = (await busyChanges(page)).length;

  await action();

  await expect(statusOf(page)).toHaveText(viewingInSample(artworkId, of));
  expect(await coloursAt(page, [middle])).toEqual([colourOf(artworkId).middle]);
  expect((await busyChanges(page)).slice(earlier)).toEqual([]);
}

/** Clicks a point of a sample's room (the first's unless given) where the overview shows it. */
export async function clickInOverview(page: Page, point: Point3, of: RoomSample = FIRST_SAMPLE): Promise<void> {
  const { x, y } = screenPointOf(await overviewOf(page, of), point);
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

// Spec 007b FR-005, FR-006 and the edge case "more places than artworks": how a realistic room's walls, light and
// frames show on screen, read as brightness with margins, since its walls are dark and grainy (plan.md, "Risks").
// The wall midway between two places, outside every spotlight's pool, is at most this bright (0–255); minimal@1's light
// walls are far brighter.
const DARK_WALL_LUMINANCE = 60;
// A wall in a spotlight's pool is at least this many times as bright as the brightest wall midway between places.
const POOL_RATIO = 1.5;
// The wall just below a frame, in its shadow, is at most this share of the brightness of the wall beside the shadow.
const SHADOW_RATIO = 0.85;
// The frame's points around an artwork differ by at most this much in any channel: one surface, one colour.
const FRAME_CHANNEL_SPREAD = 12;
// How far from the frame's edge a wall point is taken: past its shadow's soft edge (above it, beside it), or inside the
// shadow (below the frame, in from its corner).
const PAST_SHADOW = 0.03;
const INTO_SHADOW = 0.02;
// Where the walls meet the floor and the ceiling: the wall this far (m) from the line is at most EDGE_RATIO of the
// brightness of the wall at the same point along it, EDGE_AWAY from the line.
const EDGE_NEAR = 0.15;
const EDGE_AWAY = 1;
const EDGE_RATIO = 0.9;
// Across the place where an empty frame's top and bottom border would be: from this far (m) inside it to this far
// outside it, no pixel is darker than this share of the darker of the two ends.
const ACROSS_BORDER = 0.1;
const NO_FRAME_RATIO = 0.7;

/** The points of a room's walls midway between each two neighbouring places on the same wall, at the places' height. */
export function midwayBetweenPlaces({ slots }: GalleryTemplate): Point3[] {
  const isSameWall = (one: Slot, other: Slot) => one.normal.x === other.normal.x && one.normal.z === other.normal.z;
  const firstOfEachWall = slots.filter((slot, index) => slots.findIndex((other) => isSameWall(slot, other)) === index);
  return firstOfEachWall.flatMap((first) => {
    // Each slot's distance along its wall: the world's up crossed with the wall's normal, as `pointBeside` takes it.
    const alongOf = ({ center }: Slot) => center.x * first.normal.z - center.z * first.normal.x;
    const inOrder = slots
      .filter((slot) => isSameWall(slot, first))
      .toSorted((one, other) => alongOf(one) - alongOf(other));
    return inOrder.slice(1).map(({ center }, index) => {
      const before = inOrder[index]?.center ?? center;
      return { x: (before.x + center.x) / 2, y: (before.y + center.y) / 2, z: (before.z + center.z) / 2 };
    });
  });
}

/** The whole pixels on screen on the straight line from one point to another, both ends included. */
function pixelsBetween(from: ScreenPoint, to: ScreenPoint): ScreenPoint[] {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y))));
  return Array.from({ length: steps + 1 }, (_, step) => ({
    x: from.x + ((to.x - from.x) * step) / steps,
    y: from.y + ((to.y - from.y) * step) / steps,
  }));
}

/** The largest difference between two colours in any one channel. */
function channelSpreadOf(colours: readonly Rgb[]): number {
  return Math.max(
    ...(["red", "green", "blue"] as const).map(
      (channel) =>
        Math.max(...colours.map((colour) => colour[channel])) - Math.min(...colours.map((colour) => colour[channel])),
    ),
  );
}

/**
 * Checks that a sample in a realistic room is drawn as spec 007b FR-005 and FR-006 ask, from the overview at rest:
 * - in the overview, the wall midway between neighbouring places is dark, and darker still just above the floor and
 *   just below the ceiling; the centre of each empty place is lit by its spotlight, as bright as a pool, and no dark
 *   band crosses it where the top or bottom border of an empty frame would be;
 * - facing each artwork in turn (a click on it, then Whole room back): the wall just above its frame is in a pool of
 *   light; a ring just outside the artwork has one colour, nearest the frame's (not the wall's or the artwork's), and
 *   darker than that lit wall; the wall just below the frame is darker than the wall beside the shadow at the same
 *   height.
 * The floor's reflection is not checked here: the lighter look (T006) drops it.
 * It records the busy state anew (`recordBusy`) and ends in the overview.
 */
export async function expectDarkRoomDrawn(page: Page, of: RoomSample): Promise<void> {
  const { room } = of;
  if (room.realism === undefined) throw new Error(`The room ${room.id}@${room.version} is not a realistic room`);
  const { border, shadow } = room.realism.frame;
  const hungArtworks = hungSample(of);
  const hungSlotIds = new Set(hungArtworks.map(({ slotId }) => slotId));
  const emptyPlaces = room.slots.filter(({ id }) => !hungSlotIds.has(id));
  const midway = midwayBetweenPlaces(room);
  expect(emptyPlaces.length, "empty places").toBeGreaterThan(0);
  expect(midway.length, "points between places").toBeGreaterThan(0);
  let darkestPool = Number.NaN;
  let brightestMidway = Number.NaN;

  await expect(async () => {
    const view = await overviewOf(page, of);
    const colours = await coloursAt(page, [
      ...midway.map((point) => screenPointOf(view, point)),
      ...emptyPlaces.map(({ center }) => screenPointOf(view, center)),
    ]);
    const luminances = colours.map(luminanceOf);
    const midwayLuminances = luminances.slice(0, midway.length);
    const placeLuminances = luminances.slice(midway.length);
    brightestMidway = Math.max(...midwayLuminances);
    darkestPool = Math.min(...placeLuminances);

    expect(brightestMidway, "the wall midway between places").toBeLessThan(DARK_WALL_LUMINANCE);
    expect(darkestPool, "the centre of an empty place").toBeGreaterThan(brightestMidway * POOL_RATIO);
  }).toPass({ timeout: 5000 });

  // The darkening where the walls meet the floor and the ceiling, at each point midway between places.
  const { height } = room.room;
  const view = await overviewOf(page, of);
  const edgeHeights = [EDGE_NEAR, EDGE_AWAY, height - EDGE_NEAR, height - EDGE_AWAY];
  const edgeLuminances = (
    await coloursAt(
      page,
      midway.flatMap((point) => edgeHeights.map((y) => screenPointOf(view, { ...point, y }))),
    )
  ).map(luminanceOf);
  midway.forEach((point, index) => {
    const [nearFloor = Number.NaN, awayFromFloor = 0, nearCeiling = Number.NaN, awayFromCeiling = 0] =
      edgeLuminances.slice(index * edgeHeights.length, (index + 1) * edgeHeights.length);
    const where = `the wall at (${point.x}, ${point.z})`;
    expect(nearFloor, `${where} just above the floor`).toBeLessThan(awayFromFloor * EDGE_RATIO);
    expect(nearCeiling, `${where} just below the ceiling`).toBeLessThan(awayFromCeiling * EDGE_RATIO);
  });

  // No empty frame: across the line where the top and the bottom border of a frame of the largest size would be, the
  // lit wall shows no dark band.
  for (const place of emptyPlaces) {
    const borderLines = [1, -1].map((side) =>
      pixelsBetween(
        screenPointOf(view, pointBeside(place, { along: 0, up: side * (place.maxHeight / 2 - ACROSS_BORDER) })),
        screenPointOf(
          view,
          pointBeside(place, { along: 0, up: side * (place.maxHeight / 2 + border + ACROSS_BORDER) }),
        ),
      ),
    );
    for (const line of borderLines) {
      const luminances = (await coloursAt(page, line)).map(luminanceOf);
      const darkerEnd = Math.min(luminances[0] ?? Number.NaN, luminances.at(-1) ?? Number.NaN);
      expect(Math.min(...luminances), `the border of an empty frame at ${place.id}`).toBeGreaterThanOrEqual(
        darkerEnd * NO_FRAME_RATIO,
      );
    }
  }

  await recordBusy(page);
  for (const hung of hungArtworks) {
    await moveBy(page, () => clickInOverview(page, hung.center, of));
    await artworkDrawnAtRest(page, hung.artworkId, of);
    const view = await viewOf(page, hung.artworkId, of);
    const halfWidth = hung.width / 2;
    const halfHeight = hung.height / 2;
    const frameEdge = { along: halfWidth + border, up: halfHeight + border };
    const ring = [
      { along: 0, up: halfHeight + border / 2 },
      { along: 0, up: -(halfHeight + border / 2) },
      { along: -(halfWidth + border / 2), up: 0 },
      { along: halfWidth + border / 2, up: 0 },
    ];
    // The shadow falls `drop` lower than the frame and fades over `spread` around it.
    const shadowHeight = -(frameEdge.up + shadow.drop - INTO_SHADOW);
    const wallPoints = [
      // Above the frame, past the top of its shadow.
      { along: 0, up: frameEdge.up + Math.max(0, shadow.spread - shadow.drop) + PAST_SHADOW },
      // Below the frame, in its shadow, in from its left corner.
      { along: -(frameEdge.along - INTO_SHADOW), up: shadowHeight },
      // At the same height, left of the frame, past the side of its shadow.
      { along: -(frameEdge.along + shadow.spread + PAST_SHADOW), up: shadowHeight },
    ];
    const colours = await coloursAt(
      page,
      [...ring, ...wallPoints].map((offset) => screenPointOf(view, pointBeside(hung, offset))),
    );
    const ringColours = colours.slice(0, ring.length);
    const [aboveFrame, inShadow, besideShadow] = colours.slice(ring.length).map(luminanceOf);
    const drawing = colourOf(hung.artworkId);
    const frame = frameColourOf(room);
    const candidates = [frame, surfaceColours(room).wall, drawing.border, drawing.middle, drawing.mark];

    expect(aboveFrame, `the wall above ${hung.artworkId}'s frame`).toBeGreaterThan(brightestMidway * POOL_RATIO);
    expect(
      ringColours.map((colour) => nearestColour(colour, candidates)),
      `${hung.artworkId}'s frame`,
    ).toEqual(ring.map(() => frame));
    // The frame is darker than the lit wall just above it, so the ring is not that wall.
    expect(Math.max(...ringColours.map(luminanceOf)), `${hung.artworkId}'s frame`).toBeLessThan(aboveFrame ?? 0);
    expect(channelSpreadOf(ringColours), `the colours of ${hung.artworkId}'s frame`).toBeLessThanOrEqual(
      FRAME_CHANNEL_SPREAD,
    );
    expect(inShadow, `the wall below ${hung.artworkId}'s frame`).toBeLessThan((besideShadow ?? 0) * SHADOW_RATIO);
    await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
  }
  await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
}

// Spec 007b FR-005, FR-016: the floor's reflection and the glow around the lamps, read in the overview at rest. The full
// look draws both; the lighter look drops both.
// The floor where it mirrors an artwork is at least this many times as bright as where it mirrors the dark wall beside
// it when the floor reflects (the reflection's strength in dark@1 is 0.25 of a bright drawing against a dark wall).
export const REFLECTION_RATIO = 1.2;
// The glow around a fitting's lens: a point at the lens's height just outside the lens (its radius is 0.05 m), towards
// the room's open front, is at least this many times as bright as a point farther that way when the lens glows.
export const GLOW_RATIO = 4;
const NEAR_LENS = 0.1;
const AWAY_FROM_LENS = 0.4;
// How far a fitting's lens is below its position: half the height of its housing (realistic-room.tsx).
const LENS_DROP = 0.08;

/** The brightness of the floor where the overview sees an artwork mirrored in it, and where it sees the dark wall. */
export type FloorReflection = { artworkId: string; artwork: number; wall: number };

/**
 * For each artwork of a sample on the back wall that the overview sees mirrored in the floor: the floor's brightness
 * where it mirrors the artwork's centre, and where it mirrors the point midway between places nearest to it on its wall.
 * Checks that there is at least one such artwork.
 */
export async function floorReflectionsOf(page: Page, of: RoomSample): Promise<FloorReflection[]> {
  const view = await overviewOf(page, of);
  const camera = view.pose.position;
  const { width, depth } = of.room.room;
  // The point of the floor (height 0) where the overview's camera sees a point of the room mirrored in it.
  const floorShowing = (point: Point3): Point3 => {
    const share = camera.y / (camera.y + point.y);
    return { x: camera.x + (point.x - camera.x) * share, y: 0, z: camera.z + (point.z - camera.z) * share };
  };
  const isOnFloor = ({ x, z }: Point3) => Math.abs(x) < width / 2 && Math.abs(z) < depth / 2;
  const midway = midwayBetweenPlaces(of.room);
  // Each artwork seen in the floor, with the wall midway between places nearest to it on its wall, seen in the floor.
  const pairs = hungSample(of)
    .filter(({ normal }) => normal.z === 1)
    .map(({ artworkId, center }) => {
      const nearest = midway
        .filter(({ z }) => z === center.z)
        .toSorted((one, other) => Math.abs(one.x - center.x) - Math.abs(other.x - center.x))[0];
      return { artworkId, artwork: floorShowing(center), wall: nearest && floorShowing(nearest) };
    })
    .filter(({ artwork, wall }) => isOnFloor(artwork) && wall !== undefined && isOnFloor(wall));
  expect(pairs.length, "artworks on the back wall seen in the floor").toBeGreaterThan(0);

  const luminances = (
    await coloursAt(
      page,
      pairs.flatMap(({ artwork, wall }) => [artwork, wall ?? artwork].map((point) => screenPointOf(view, point))),
    )
  ).map(luminanceOf);
  return pairs.map(({ artworkId }, index) => ({
    artworkId,
    artwork: luminances[2 * index] ?? Number.NaN,
    wall: luminances[2 * index + 1] ?? Number.NaN,
  }));
}

/** The brightness just outside a fitting's lens and farther from it, towards the room's open front. */
export type LensSurround = { slotId: string; nearLens: number; awayFromLens: number };

/**
 * For each fitting above a place on a side wall of a sample's room, in the overview: the brightness at the lens's height
 * just outside the lens and farther from it, towards the room's open front (+z). Checks that there is such a fitting.
 */
export async function lensSurroundsOf(page: Page, of: RoomSample): Promise<LensSurround[]> {
  const view = await overviewOf(page, of);
  const sideSlotIds = new Set(of.room.slots.filter(({ normal }) => normal.x !== 0).map(({ id }) => id));
  const fittings = (of.room.realism?.spotlights ?? []).filter(({ slotId }) => sideSlotIds.has(slotId));
  expect(fittings.length, "fittings on a side wall").toBeGreaterThan(0);
  const towardsFront = ({ x, y, z }: Point3, distance: number): Point3 => ({ x, y: y - LENS_DROP, z: z + distance });

  const luminances = (
    await coloursAt(
      page,
      fittings.flatMap(({ position }) =>
        [NEAR_LENS, AWAY_FROM_LENS].map((distance) => screenPointOf(view, towardsFront(position, distance))),
      ),
    )
  ).map(luminanceOf);
  return fittings.map(({ slotId }, index) => ({
    slotId,
    nearLens: luminances[2 * index] ?? Number.NaN,
    awayFromLens: luminances[2 * index + 1] ?? Number.NaN,
  }));
}

// Spec 007b FR-012: what a realistic room loads after its first view, for the tests that wait for it.

// The sharp surfaces: each picture of each surface at 2048 px (plan.md "File sizes"), by surface and picture.
export const SHARP_FILES = ["wall", "floor", "ceiling"]
  .flatMap((surface) => ["detail", "normal", "roughness"].map((map) => `${surface}-${map}`))
  .toSorted();
// The address of a sharp surface as the build names it, with the surface and picture it holds.
export const SHARP_NAME = /\/([a-z]+-[a-z]+)-2048-[^/]*\.webp$/;
// Shader code Three.js writes for a material that uses an environment map, and for the GGX filtering with which its
// PMREMGenerator makes one from a scene, with or without a blur (plan.md "Surfaces": `RoomEnvironment` through
// `PMREMGenerator`; its materials `PMREMGGXConvolution` and `PMREMGGXIntegration` in Three.js 0.187.0).
export const ENVIRONMENT_USED = "#define USE_ENVMAP";
export const ENVIRONMENT_MADE = "#define SHADER_NAME PMREMGGX";
export const ENVIRONMENT_MARKERS = [ENVIRONMENT_USED, ENVIRONMENT_MADE];
// How long a wait on what a realistic room makes or loads after its first view may take (ms): the test browser's
// software drawing makes the environment map in more than a second, and longer while other work shares the computer.
export const ROOM_SETTLING_TIMEOUT_MS = 20_000;

export type ShaderLog = { __shadersAt: Record<string, number> };

/** From the page's start on, notes the time of the page's clock when a WebGL shader first holds each of `markers`. */
export async function recordShaders(page: Page, markers: readonly string[]): Promise<void> {
  await page.addInitScript((markers) => {
    const times: Record<string, number> = {};
    (window as unknown as ShaderLog).__shadersAt = times;
    const original = WebGL2RenderingContext.prototype.shaderSource;
    WebGL2RenderingContext.prototype.shaderSource = function (this: WebGL2RenderingContext, shader, source) {
      for (const marker of markers.filter((marker) => times[marker] === undefined && source.includes(marker))) {
        times[marker] = performance.now();
      }
      original.call(this, shader, source);
    };
  }, markers);
}

/** The times noted by `recordShaders`, by marker; a marker no shader has held yet is missing. */
async function shadersAt(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => (window as unknown as ShaderLog).__shadersAt);
}

/** The time noted by `recordShaders` for a marker, once a shader has held it, waiting at most `timeout` ms. */
export async function shaderTimeOf(page: Page, marker: string, timeout?: number): Promise<number> {
  await expect.poll(async () => (await shadersAt(page))[marker], { message: marker, timeout }).toBeGreaterThan(0);
  return (await shadersAt(page))[marker] ?? Number.NaN;
}

/** Each sharp surface the page has received, answered or failed, with the time of the page's clock its request started. */
export async function sharpLoadsOf(page: Page): Promise<Array<{ file: string; startedAt: number }>> {
  const entries = await page.evaluate(() =>
    performance.getEntriesByType("resource").map(({ name, startTime }) => ({ name, startTime })),
  );
  return entries.flatMap(({ name, startTime }) => {
    const file = SHARP_NAME.exec(new URL(name).pathname)?.[1];
    return file === undefined ? [] : [{ file, startedAt: startTime }];
  });
}

/**
 * Opens a page of the dark sample and waits until the room has settled after its first view (spec 007b FR-012): its
 * environment map made and drawn, and, when `hasSharpSurfaces` (the room was opened in the full look), every sharp
 * surface answered, loaded or let go. For the tests of how the room looks and moves, not of how it loads.
 */
export async function openSettledRoom(
  page: Page,
  { path, hasSharpSurfaces }: { path: string; hasSharpSurfaces: boolean },
): Promise<void> {
  await recordShaders(page, ENVIRONMENT_MARKERS);
  await openRoom(page, path);
  await shaderTimeOf(page, ENVIRONMENT_MADE, ROOM_SETTLING_TIMEOUT_MS);
  if (hasSharpSurfaces) {
    await expect
      .poll(async () => (await sharpLoadsOf(page)).length, { timeout: ROOM_SETTLING_TIMEOUT_MS })
      .toBe(SHARP_FILES.length);
  }
  // A surface that has arrived is drawn once the page has decoded it and drawn a frame.
  await nextFrames(page);
  await page.waitForTimeout(NOTHING_HAPPENS_MS);
  await nextFrames(page);
}
