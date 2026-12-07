import { expect, type Locator, type Page, test } from "@playwright/test";

import { MOVE_MS } from "../../packages/gallery-engine/src/camera-move.js";
import type { Point3 } from "../../packages/gallery-layout/src/index.js";
import { minimal, slotOf } from "../gallery-layout/rooms.js";
import {
  ALL_DRAWING_COLOURS,
  type ArtworkShare,
  type BusyChange,
  busyChanges,
  canvasBoxOf,
  canvasOf,
  type CanvasView,
  colourOf,
  coloursAt,
  controlOf,
  edgesOnScreen,
  everyColour,
  expectList,
  expectNothingChanges,
  expectStoryPlays,
  GALLERY_FAILED,
  galleryOf,
  hasComeToRest,
  hungOf,
  hungSample,
  inputTimes,
  isSamePicture,
  keyPresses,
  LOADING_GALLERY,
  moveBy,
  nearestColour,
  NEXT_ARTWORK,
  overviewOf,
  pictureOf,
  pointOnArtwork,
  PREVIOUS_ARTWORK,
  recordBusy,
  recordInputs,
  recordKeyPresses,
  type Rgb,
  sampleArtworkOf,
  type ScreenPoint,
  screenPointOf,
  screenRectOf,
  statusOf,
  surfaceColours,
  viewingInSample,
  viewingText,
  viewOf,
  VISIT_ORDER,
  WHOLE_ROOM,
  WHOLE_ROOM_CONTROL,
} from "./gallery-support.js";
import {
  collectRequests,
  countFrames,
  expectNoScriptRan,
  expectOnlyOwnGets,
  frameCalls,
  holdBack,
  MARKUP,
  sample,
  SAMPLE_STORY_SIZE_IMAGES,
  serveSnapshot,
  START,
} from "./support.js";

// Spec 006, T007: the room on the exhibition page, its loading and failure states, and drawing only on change.
// T008: moving between artworks with the mouse and the keyboard. T009: the view turns during a move instead of flipping.

const BACK_ARTWORK = "the-chair-by-the-window";
const SIDE_ARTWORKS = ["harbour-at-dawn", "three-pears"];
const HARBOUR_GALLERY_URL = "**/snapshots/media/harbour-at-dawn-gallery.svg";
// How far a drawn edge may be from the projected one: anti-aliasing blends the edge pixel, and the projected
// edge falls between whole pixels.
const EDGE_TOLERANCE_PX = 2;
// Artworks 1, 2 and 3 of the sample in the order Next visits them.
const [FIRST_ARTWORK, SECOND_ARTWORK, THIRD_ARTWORK] = VISIT_ORDER;
// Where a viewed artwork's edge colour is checked: this share of its size inside each edge.
const INSIDE_SHARE = 0.1;
// The middle of a drawing's mark, over the top-left corner of its band (a fifth of each side), and the points where a
// drawing mirrored left to right or turned upside down would show it; both show the band's colour when it is drawn right.
const MARK_MIDDLE: ArtworkShare = { across: 0.1, down: 0.1 };
const MIRRORED_MARK_MIDDLE: ArtworkShare = { across: 0.9, down: 0.1 };
const FLIPPED_MARK_MIDDLE: ArtworkShare = { across: 0.1, down: 0.9 };
// Where the wall is checked around a viewed artwork: this many pixels outside each edge, beyond the edge's tolerance.
const OUTSIDE_PX = EDGE_TOLERANCE_PX + 2;
// A change of view that reaches its goal sooner than this, on the page's clock, is a cut, not a smooth move.
const SHORTEST_MOVE_MS = 800;
// Room for the frame in which a move starts or ends after the change that the page reports.
const FRAME_MARGIN_MS = 200;
// How much later than MOVE_MS after its goal a move may come to rest, on the page's clock: room for the frames in
// which it starts and ends and for React, and still far below the 2 100 ms after the second goal at which a move that
// first finished the old one would rest.
const REST_MARGIN_MS = 500;
// While the page's clock is stopped, the whole canvas is pictured after each step of PICTURE_STEP_MS through a move;
// every picture from MOVE_PICTURES_FROM_MS to MOVE_PICTURES_TO_MS after the move is asked for must be unlike the start
// and the end.
const PICTURE_STEP_MS = 100;
const MOVE_PICTURES_FROM_MS = 200;
const MOVE_PICTURES_TO_MS = 1000;
// When a second goal is chosen during a move, on the page's clock; when the window is resized while a move runs.
const SECOND_GOAL_AFTER_MS = 300;
const MID_MOVE_MS = 400;
// A window so low that the 3D view, 16:9 at the page's width but at most 80% of the window's height, becomes flatter:
// about 960 × 400. A shape (width ÷ height) above FLAT_SHAPE is clearly no longer 16:9 (about 1.78).
const LOW_WINDOW = { width: 1280, height: 500 };
const FLAT_SHAPE = 2.2;
// On the way between the two side walls the camera faces the back wall about half way through the move, for some tens
// of milliseconds only; the page's clock is stopped and moved on in steps of CLOCK_STEP_MS, and the middle of the canvas
// is read at each step from MIDDLE_FROM_MS to MIDDLE_TO_MS after the move is asked for.
const CLOCK_STEP_MS = 20;
const MIDDLE_FROM_MS = 400;
const MIDDLE_TO_MS = 800;

test.use({ viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
  await countFrames(page);
});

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
  await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
  await expectOverview(page);
}

async function expectNoFramesFor(page: Page, milliseconds: number): Promise<void> {
  const calls = await frameCalls(page);
  await page.waitForTimeout(milliseconds);
  expect(await frameCalls(page)).toBe(calls);
}

type ArtworkCheck = { view: CanvasView; artworkId: string; insideShare?: number };

/**
 * Checks that a sample's artwork is drawn wholly where a view puts it, at its size and the right way round: its middle
 * colour at its projected centre, its edge colour a share (10% unless given) of its size inside each projected edge,
 * its mark at the projected middle of the mark and its edge colour at the points a mirrored or upside-down drawing
 * would put the mark, each of its edges found on screen within 2 px of the projected one, and the wall just outside
 * each edge. Every sample artwork hangs on a wall with wall all around it, in the overview and in the pose that faces
 * it (at most 70% of the view, FR-007), so no outside point is floor or off the canvas.
 */
async function expectArtworkAt(
  page: Page,
  { view, artworkId, insideShare = INSIDE_SHARE }: ArtworkCheck,
): Promise<void> {
  const { border, middle, mark } = colourOf(artworkId);
  const { wall } = surfaceColours();
  const hung = hungOf(artworkId);
  const rect = screenRectOf(view, hung);
  const middleX = (rect.left + rect.right) / 2;
  const middleY = (rect.top + rect.bottom) / 2;
  const insideX = insideShare * (rect.right - rect.left);
  const insideY = insideShare * (rect.bottom - rect.top);

  // One screenshot for every point: the centre and the inside-edge points, the mark's three points, the outside points.
  const insidePoints = [
    screenPointOf(view, hung.center),
    { x: rect.left + insideX, y: middleY },
    { x: rect.right - insideX, y: middleY },
    { x: middleX, y: rect.top + insideY },
    { x: middleX, y: rect.bottom - insideY },
  ];
  const markPoints = [MARK_MIDDLE, MIRRORED_MARK_MIDDLE, FLIPPED_MARK_MIDDLE].map((share) =>
    screenPointOf(view, pointOnArtwork(hung, share)),
  );
  const outsidePoints = [
    { x: rect.left - OUTSIDE_PX, y: middleY },
    { x: rect.right + OUTSIDE_PX, y: middleY },
    { x: middleX, y: rect.top - OUTSIDE_PX },
    { x: middleX, y: rect.bottom + OUTSIDE_PX },
  ];
  const allColours = await coloursAt(page, [...insidePoints, ...markPoints, ...outsidePoints]);
  const colours = allColours.slice(0, insidePoints.length);
  const corners = allColours.slice(insidePoints.length, insidePoints.length + markPoints.length);
  const outside = allColours.slice(insidePoints.length + markPoints.length);
  const found = await edgesOnScreen(page, view, artworkId);

  expect(colours).toEqual([middle, border, border, border, border]);
  expect(corners).toEqual([mark, border, border]);
  expect(outside.map((colour) => nearestColour(colour, everyColour()))).toEqual([wall, wall, wall, wall]);
  for (const side of ["left", "right", "top", "bottom"] as const) {
    expect(Math.abs(found[side] - rect[side])).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  }
}

/** The middle of the canvas's box, on the page. */
function middleOf({ x, y, width, height }: CanvasView["box"]): ScreenPoint {
  return { x: x + width / 2, y: y + height / 2 };
}

/** Waits until the middle of the canvas shows a sample's artwork's middle colour. */
async function expectMiddleColour(page: Page, artworkId: string): Promise<void> {
  await expect(async () => {
    const colours = await coloursAt(page, [middleOf(await canvasBoxOf(page))]);
    expect(colours).toEqual([colourOf(artworkId).middle]);
  }).toPass({ timeout: 5000 });
}

/** Waits until a viewed artwork is in the middle of the canvas and wholly visible at the size of its pose (FR-007). */
async function expectViewing(page: Page, artworkId: string): Promise<void> {
  await expectMiddleColour(page, artworkId);
  await expect(async () => expectArtworkAt(page, { view: await viewOf(page, artworkId), artworkId })).toPass({
    timeout: 5000,
  });
}

/**
 * Waits until the whole room is shown in the overview for the canvas's present shape: each artwork's colour at its
 * place and the back wall's artwork wholly where that overview puts it.
 */
async function expectWholeRoom(page: Page): Promise<void> {
  await expectOverview(page);
  await expect(async () => expectArtworkAt(page, { view: await overviewOf(page), artworkId: BACK_ARTWORK })).toPass({
    timeout: 5000,
  });
}

/** Does `action` and checks that the view moved to a sample's artwork: named by the status, its colour in the middle. */
async function viewBy(page: Page, action: () => Promise<void>, artworkId: (typeof VISIT_ORDER)[number]): Promise<void> {
  await moveBy(page, action);
  await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
  await expectMiddleColour(page, artworkId);
}

/** Whether the view was busy at each recorded change. */
function busyStates(changes: readonly BusyChange[]): boolean[] {
  return changes.map(({ isBusy }) => isBusy);
}

/** How long the view was busy, from the first recorded change to the last. */
function busyFor(changes: readonly BusyChange[]): number {
  return (changes.at(-1)?.at ?? Number.NaN) - (changes[0]?.at ?? Number.NaN);
}

/** The canvas's shape: the width of its box divided by its height. */
async function canvasShapeOf(page: Page): Promise<number> {
  const { width, height } = await canvasBoxOf(page);
  return width / height;
}

type ClockSteps = {
  stepMs: number;
  untilMs: number;
  action: () => Promise<void>;
  // Called after each step with the time since the end of `action` on the page's clock.
  atStep: (elapsed: number) => Promise<void>;
  // Asked after each step's `atStep`; the steps stop early once it gives true.
  isDone?: () => Promise<boolean>;
};

/**
 * Stops the page's clock, does `action` (which may move the stopped clock on itself) and moves the clock on in steps of
 * `stepMs` up to `untilMs`, or until `isDone`, calling `atStep` after each step, then lets the clock run again. The
 * page's clock must have been installed (`page.clock.install()`) before the page loaded.
 */
async function stepClockAfter(page: Page, { stepMs, untilMs, action, atStep, isDone }: ClockSteps): Promise<void> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + stepMs);
  await action();
  const steps = Array.from({ length: Math.floor(untilMs / stepMs) }, (_, step) => (step + 1) * stepMs);
  for (const elapsed of steps) {
    await page.clock.runFor(stepMs);
    await atStep(elapsed);
    if (isDone !== undefined && (await isDone())) break;
  }
  await page.clock.resume();
}

/**
 * Stops the page's clock, does `action` and moves the clock on in steps of CLOCK_STEP_MS up to MIDDLE_TO_MS; gives the
 * colour at the middle of the canvas at each step from MIDDLE_FROM_MS on, then lets the clock run again (see
 * `stepClockAfter`).
 */
async function middleColoursDuringMove(page: Page, action: () => Promise<void>): Promise<Rgb[]> {
  const middle = middleOf(await canvasBoxOf(page));
  const colours: Rgb[] = [];
  await stepClockAfter(page, {
    stepMs: CLOCK_STEP_MS,
    untilMs: MIDDLE_TO_MS,
    action,
    atStep: async (elapsed) => {
      if (elapsed >= MIDDLE_FROM_MS) colours.push(...(await coloursAt(page, [middle])));
    },
  });
  return colours;
}

/** A screenshot of the whole canvas and when it was taken: this many milliseconds after the last goal was chosen. */
type TimedPicture = { elapsed: number; picture: Uint8Array };

/**
 * Stops the page's clock, does `action`, which ends by choosing the last goal, and moves the clock on in steps of
 * PICTURE_STEP_MS until the view is at rest, or MOVE_MS + REST_MARGIN_MS at most; gives a picture of the whole canvas
 * after each step, then lets the clock run again (see `stepClockAfter`, and `recordBusy` before it).
 */
async function picturesDuringMove(page: Page, action: () => Promise<void>): Promise<TimedPicture[]> {
  const earlier = (await busyChanges(page)).length;
  const pictures: TimedPicture[] = [];
  await stepClockAfter(page, {
    stepMs: PICTURE_STEP_MS,
    untilMs: MOVE_MS + REST_MARGIN_MS,
    action,
    atStep: async (elapsed) => {
      pictures.push({ elapsed, picture: await pictureOf(page) });
    },
    isDone: async () => hasComeToRest((await busyChanges(page)).slice(earlier)),
  });
  return pictures;
}

/**
 * The pictures of a move: those taken while the view was still busy, before the time the page reported the rest. Both
 * times are on the page's clock; `lastGoalAt` is when the last goal was chosen, from which the pictures' times count.
 */
function picturesOfMove(
  pictures: readonly TimedPicture[],
  { lastGoalAt, restAt }: { lastGoalAt: number; restAt: number },
): TimedPicture[] {
  return pictures.filter(({ elapsed }) => elapsed < restAt - lastGoalAt);
}

/** Clicks a point of the room where the overview shows it. */
async function clickInOverview(page: Page, point: Point3): Promise<void> {
  const { x, y } = screenPointOf(await overviewOf(page), point);
  await page.mouse.click(x, y);
}

test.describe("3D gallery", () => {
  test("should show a region named 3D gallery with a canvas above the list, viewing the whole room", async ({
    page,
  }) => {
    await page.goto("/e/sample-exhibition");

    const gallery = galleryOf(page);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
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
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await expectOverview(page);
  });

  test("should draw the back wall's artwork in the overview with its edges within 2 px of the projected ones, its edge colour 5% inside them, the wall outside them and its mark in its top-left corner", async ({
    page,
  }) => {
    await openRoom(page);

    await expectArtworkAt(page, { view: await overviewOf(page), artworkId: BACK_ARTWORK, insideShare: 0.05 });
  });

  test("should show Loading gallery… and no canvas while a gallery image is held back, then the whole room", async ({
    page,
  }) => {
    const release = await holdBack(page, HARBOUR_GALLERY_URL);

    await page.goto("/e/sample-exhibition");

    await expect(statusOf(page)).toHaveText(LOADING_GALLERY);
    await expect(statusOf(page)).toBeVisible();
    await expect(canvasOf(page)).toHaveCount(0);

    release();

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expect(galleryOf(page).getByText(LOADING_GALLERY)).toHaveCount(0);
    await expectOverview(page);
  });

  test("should show The 3D gallery cannot be shown and no canvas when a gallery image fails, and keep the list and the story", async ({
    page,
  }) => {
    await page.route(HARBOUR_GALLERY_URL, (route) => route.abort("failed"));

    await page.goto("/e/sample-exhibition");

    await expect(statusOf(page)).toHaveText(GALLERY_FAILED);
    await expect(statusOf(page)).toBeVisible();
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
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectOverview(page);
  });

  test("should make only GET requests to the page's own site and none for a story-size image while showing the room", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);

    await openRoom(page);
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(requests, baseURL, SAMPLE_STORY_SIZE_IMAGES);
  });
});

test.describe("3D gallery, moving between artworks", () => {
  test("should name the back wall's artwork, be busy and then at rest with it wholly in the middle after a click on it", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);

    const changes = await moveBy(page, () => clickInOverview(page, hungOf(BACK_ARTWORK).center));

    await expect(statusOf(page)).toHaveText("Viewing The Chair by the Window, artwork 2 of 3");
    expect(busyStates(changes)).toEqual([true, false]);
    await expectViewing(page, BACK_ARTWORK);
  });

  test("should move for at least 800 ms through pictures unlike the start and the end, requesting frames only while it moves", async ({
    page,
  }) => {
    await page.clock.install();
    // The installed clock replaces the page's requestAnimationFrame, and with it the counter of the beforeEach: the
    // frames are counted again, on the clock's.
    await countFrames(page);
    await openRoom(page);
    await recordBusy(page);
    await recordInputs(page);
    const before = await pictureOf(page);
    const framesBefore = await frameCalls(page);
    let pictures: TimedPicture[] = [];

    const changes = await moveBy(page, async () => {
      pictures = await picturesDuringMove(page, () => clickInOverview(page, hungOf(BACK_ARTWORK).center));
    });
    const clickAt = (await inputTimes(page)).at(-1) ?? Number.NaN;
    const restAt = changes.at(-1)?.at ?? Number.NaN;
    const during = picturesOfMove(pictures, { lastGoalAt: clickAt, restAt });
    await expectMiddleColour(page, BACK_ARTWORK);
    const framesAtRest = await frameCalls(page);
    const atRest = await pictureOf(page);
    const isUnlikeStartAndEnd = (picture: Uint8Array) =>
      !isSamePicture(picture, before) && !isSamePicture(picture, atRest);
    const middleSteps = Array.from(
      { length: (MOVE_PICTURES_TO_MS - MOVE_PICTURES_FROM_MS) / PICTURE_STEP_MS + 1 },
      (_, step) => MOVE_PICTURES_FROM_MS + step * PICTURE_STEP_MS,
    );

    expect(busyStates(changes)).toEqual([true, false]);
    expect(busyFor(changes)).toBeGreaterThanOrEqual(SHORTEST_MOVE_MS);
    expect(busyFor(changes)).toBeLessThanOrEqual(MOVE_MS + REST_MARGIN_MS);
    expect(during.some(({ picture }) => isUnlikeStartAndEnd(picture))).toBe(true);
    // Every moment from MOVE_PICTURES_FROM_MS to MOVE_PICTURES_TO_MS is pictured during the move, unlike both.
    expect(
      during
        .filter(({ elapsed }) => elapsed >= MOVE_PICTURES_FROM_MS && elapsed <= MOVE_PICTURES_TO_MS)
        .map(({ elapsed, picture }) => ({ elapsed, isUnlikeStartAndEnd: isUnlikeStartAndEnd(picture) })),
    ).toEqual(middleSteps.map((elapsed) => ({ elapsed, isUnlikeStartAndEnd: true })));
    // A counter that counts nothing would pass the comparisons below whatever the view does.
    expect(framesBefore).toBeGreaterThan(0);
    expect(framesAtRest).toBeGreaterThan(framesBefore);
    await expectNoFramesFor(page, 1000);
  });

  test("should change neither the status nor the picture after a click on the wall between two slots, the floor or an empty slot", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);
    const [left, right] = [slotOf(minimal(), "back-1").center, slotOf(minimal(), "back-2").center];
    const betweenSlots = { x: (left.x + right.x) / 2, y: left.y, z: left.z };
    const floor = { x: 0, y: 0, z: 0 };
    const emptySlot = slotOf(minimal(), "back-3").center;
    expect(hungSample().map(({ slotId }) => slotId)).not.toContain("back-3");

    for (const point of [betweenSlots, floor, emptySlot]) {
      await expectNothingChanges(page, () => clickInOverview(page, point));
    }

    await moveBy(page, () => clickInOverview(page, hungOf(BACK_ARTWORK).center));
    await expect(statusOf(page)).toHaveText(viewingInSample(BACK_ARTWORK));
  });

  test("should ignore the arrow keys on the region while the room is loading and then show the whole room at rest", async ({
    page,
  }) => {
    const release = await holdBack(page, HARBOUR_GALLERY_URL);
    await page.goto("/e/sample-exhibition");
    await expect(statusOf(page)).toHaveText(LOADING_GALLERY);
    await recordBusy(page);

    await galleryOf(page).focus();
    await expect(galleryOf(page)).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await expect(statusOf(page)).toHaveText(LOADING_GALLERY);
    release();

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectOverview(page);
    await expectNoFramesFor(page, 1000);
    expect(await busyChanges(page)).toEqual([]);
  });

  test("should keep the status and stay at rest after a click on the artwork already viewed", async ({ page }) => {
    await openRoom(page);
    await recordBusy(page);
    await viewBy(page, () => clickInOverview(page, hungOf(BACK_ARTWORK).center), BACK_ARTWORK);

    await expectNothingChanges(page, async () => {
      const middle = middleOf(await canvasBoxOf(page));
      await page.mouse.click(middle.x, middle.y);
    });
  });

  test("should view artworks 1, 2, 3 and 1 with Next, 3 with Previous from 1, and 3 with Previous from the whole room", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openRoom(page);
    await recordBusy(page);
    const next = () => controlOf(page, NEXT_ARTWORK).click();
    const previous = () => controlOf(page, PREVIOUS_ARTWORK).click();

    await viewBy(page, next, FIRST_ARTWORK);
    await viewBy(page, next, SECOND_ARTWORK);
    await viewBy(page, next, THIRD_ARTWORK);
    await viewBy(page, next, FIRST_ARTWORK);
    await viewBy(page, previous, THIRD_ARTWORK);
    await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await viewBy(page, previous, THIRD_ARTWORK);
  });

  test("should do what Next and Previous do with the arrow keys on the region or a button, and nothing on Start Story", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openRoom(page);
    await recordBusy(page);

    await page.getByRole("button", START).focus();
    await expectNothingChanges(page, async () => {
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowLeft");
    });

    await galleryOf(page).focus();
    await expect(galleryOf(page)).toBeFocused();
    for (const [key, artworkId] of [
      ["ArrowRight", FIRST_ARTWORK],
      ["ArrowRight", SECOND_ARTWORK],
      ["ArrowLeft", FIRST_ARTWORK],
      ["ArrowLeft", THIRD_ARTWORK],
    ] as const) {
      await page.keyboard.press(key);
      await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
    }
    for (const [control, key, artworkId] of [
      [PREVIOUS_ARTWORK, "ArrowRight", FIRST_ARTWORK],
      [NEXT_ARTWORK, "ArrowRight", SECOND_ARTWORK],
      [WHOLE_ROOM_CONTROL, "ArrowLeft", FIRST_ARTWORK],
    ] as const) {
      await controlOf(page, control).focus();
      await page.keyboard.press(key);
      await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
    }
    await expect(galleryOf(page)).not.toHaveAttribute("aria-busy", "true", { timeout: 3000 });
    await expectMiddleColour(page, FIRST_ARTWORK);
  });

  test("should ignore an arrow key held with Alt, Control, Shift or Meta on the region and still step with the plain key", async ({
    page,
  }) => {
    const withModifier = [
      "Alt+ArrowRight",
      "Control+ArrowRight",
      "Shift+ArrowRight",
      "Meta+ArrowRight",
      "Shift+ArrowLeft",
    ];
    await openRoom(page);
    await recordBusy(page);
    await recordKeyPresses(page);
    await galleryOf(page).focus();
    await expect(galleryOf(page)).toBeFocused();

    await expectNothingChanges(page, async () => {
      for (const key of withModifier) {
        await page.keyboard.press(key);
      }
    });
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await page.keyboard.press("ArrowRight");
    await expect(statusOf(page)).toHaveText(viewingInSample(FIRST_ARTWORK));
    // The browser keeps its own action for a key held with a modifier (Alt+Left is Back); only the plain key is taken.
    expect(await keyPresses(page)).toEqual([
      ...withModifier.map((press) => ({ press, isPrevented: false })),
      { press: "ArrowRight", isPrevented: true },
    ]);
  });

  test("should change nothing and leave the key to the browser for a key named constructor on the region", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);
    await recordKeyPresses(page);
    await galleryOf(page).focus();
    await expect(galleryOf(page)).toBeFocused();

    // No keyboard has a key of this name, so the test sends the event itself: it bubbles from the focused region to the
    // page's root, where React listens, like a key pressed there.
    await expectNothingChanges(page, () =>
      galleryOf(page).dispatchEvent("keydown", { key: "constructor", bubbles: true, cancelable: true }),
    );

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    expect(await keyPresses(page)).toEqual([{ press: "constructor", isPrevented: false }]);
  });

  test("should show the whole room again with Whole room after viewing an artwork", async ({ page }) => {
    await openRoom(page);
    await recordBusy(page);
    await viewBy(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);

    await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectOverview(page);
  });

  test("should turn to a new goal during a move without a break and without first arriving at the old one", async ({
    page,
  }) => {
    // Two moves at rest first, then a picture after each step of the third: on a slow machine this takes more than 30 s.
    test.setTimeout(60_000);
    await page.clock.install();
    await openRoom(page);
    await recordBusy(page);
    await viewBy(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);
    const firstAtRest = await pictureOf(page);
    await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
    await expectOverview(page);
    const overviewAtRest = await pictureOf(page);
    await recordInputs(page);
    let pictures: TimedPicture[] = [];

    const changes = await moveBy(page, async () => {
      pictures = await picturesDuringMove(page, async () => {
        await controlOf(page, NEXT_ARTWORK).click();
        await page.clock.runFor(SECOND_GOAL_AFTER_MS);
        await controlOf(page, WHOLE_ROOM_CONTROL).click();
      });
    });
    const secondGoalAt = (await inputTimes(page)).at(-1) ?? Number.NaN;
    const restAt = changes.at(-1)?.at ?? Number.NaN;
    const during = picturesOfMove(pictures, { lastGoalAt: secondGoalAt, restAt }).map(({ picture }) => picture);

    expect(busyStates(changes)).toEqual([true, false]);
    // The second goal starts a move of its own, so the view rests no sooner than MOVE_MS after it.
    expect(busyFor(changes)).toBeGreaterThanOrEqual(SECOND_GOAL_AFTER_MS + MOVE_MS - FRAME_MARGIN_MS);
    // ...and no later: a goal kept waiting until the first move ends would rest about 2 × MOVE_MS after it.
    expect(restAt - secondGoalAt).toBeLessThanOrEqual(MOVE_MS + REST_MARGIN_MS);
    expect(during.length).toBeGreaterThan(0);
    // Right after the second goal the camera is still part of the way towards artwork 1, not back in the overview.
    expect(isSamePicture(during[0] ?? overviewAtRest, overviewAtRest)).toBe(false);
    expect(during.some((picture) => isSamePicture(picture, firstAtRest))).toBe(false);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectOverview(page);
  });

  test("should face the back wall's artwork on the way from the last artwork to the first with Next and back with Previous, and rest with each wholly in the middle", async ({
    page,
  }) => {
    await page.clock.install();
    await openRoom(page);
    await recordBusy(page);
    await viewBy(page, () => controlOf(page, PREVIOUS_ARTWORK).click(), THIRD_ARTWORK);

    for (const { control, artworkId } of [
      { control: NEXT_ARTWORK, artworkId: FIRST_ARTWORK },
      { control: PREVIOUS_ARTWORK, artworkId: THIRD_ARTWORK },
    ]) {
      let during: Rgb[] = [];
      await moveBy(page, async () => {
        during = await middleColoursDuringMove(page, () => controlOf(page, control).click());
      });

      expect(during).toContainEqual(colourOf(BACK_ARTWORK).middle);
      await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
      await expectViewing(page, artworkId);
    }
  });

  test("should reach the region and its three buttons with Tab, each named and outlined, and work with Enter and Space", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);
    const outlineWidthOf = (locator: Locator) =>
      locator.evaluate((element) => Number.parseFloat(getComputedStyle(element).outlineWidth));

    await page.keyboard.press("Tab");
    await expect(galleryOf(page)).toBeFocused();
    expect(await outlineWidthOf(galleryOf(page))).toBeGreaterThan(0);
    for (const name of [PREVIOUS_ARTWORK, NEXT_ARTWORK, WHOLE_ROOM_CONTROL]) {
      await page.keyboard.press("Tab");
      await expect(controlOf(page, name)).toBeFocused();
      expect(await outlineWidthOf(controlOf(page, name))).toBeGreaterThan(0);
    }

    await page.keyboard.press("Shift+Tab");
    await expect(controlOf(page, NEXT_ARTWORK)).toBeFocused();
    await moveBy(page, () => page.keyboard.press("Enter"));
    await expect(statusOf(page)).toHaveText(viewingInSample(FIRST_ARTWORK));
    await page.keyboard.press("Tab");
    await expect(controlOf(page, WHOLE_ROOM_CONTROL)).toBeFocused();
    await moveBy(page, () => page.keyboard.press("Space"));
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
  });

  test("should not react to the arrow keys or a click on an artwork while the story player is open", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);
    const before = await pictureOf(page);
    const { x, y } = screenPointOf(await overviewOf(page), hungOf(BACK_ARTWORK).center);
    await expectStoryPlays(page);

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await page.mouse.click(x, y);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    expect(await busyChanges(page)).toEqual([]);
    expect(isSamePicture(await pictureOf(page), before)).toBe(true);
    // Once the player is closed, the room answers the keyboard again.
    await galleryOf(page).focus();
    await viewBy(page, () => page.keyboard.press("ArrowRight"), FIRST_ARTWORK);
  });

  test("should keep the viewed artwork in the middle and wholly visible after a resize to 1280 × 500, which flattens the view, at rest", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);
    await viewBy(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);

    await page.setViewportSize(LOW_WINDOW);

    await expect.poll(() => canvasShapeOf(page)).toBeGreaterThan(FLAT_SHAPE);
    await expect(statusOf(page)).toHaveText(viewingInSample(FIRST_ARTWORK));
    await expectViewing(page, FIRST_ARTWORK);
  });

  test("should stay busy until the move ends and then show the artwork wholly in the middle after a resize to 1280 × 500, which flattens the view, during the move", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);

    const changes = await moveBy(page, async () => {
      await clickInOverview(page, hungOf(BACK_ARTWORK).center);
      await page.waitForTimeout(MID_MOVE_MS);
      await page.setViewportSize(LOW_WINDOW);
    });

    expect(busyStates(changes)).toEqual([true, false]);
    expect(busyFor(changes)).toBeGreaterThanOrEqual(MOVE_MS - FRAME_MARGIN_MS);
    expect(await canvasShapeOf(page)).toBeGreaterThan(FLAT_SHAPE);
    await expect(statusOf(page)).toHaveText(viewingInSample(BACK_ARTWORK));
    await expectViewing(page, BACK_ARTWORK);
  });

  // The sample's artworks are faced from the same distance at both shapes (their height decides); the overview's
  // distance changes with the shape, so these two show whether the pose is worked out again for the new shape.
  test("should show the whole room as the overview for the new shape after a resize to 1280 × 500 at rest", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);
    await viewBy(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);
    await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());

    await page.setViewportSize(LOW_WINDOW);

    await expect.poll(() => canvasShapeOf(page)).toBeGreaterThan(FLAT_SHAPE);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectWholeRoom(page);
  });

  test("should stay busy until the move ends and then show the overview for the new shape after a resize to 1280 × 500 during a move to the whole room", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);
    await viewBy(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);

    const changes = await moveBy(page, async () => {
      await controlOf(page, WHOLE_ROOM_CONTROL).click();
      await page.waitForTimeout(MID_MOVE_MS);
      await page.setViewportSize(LOW_WINDOW);
    });

    expect(busyStates(changes)).toEqual([true, false]);
    expect(busyFor(changes)).toBeGreaterThanOrEqual(MOVE_MS - FRAME_MARGIN_MS);
    expect(await canvasShapeOf(page)).toBeGreaterThan(FLAT_SHAPE);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectWholeRoom(page);
  });

  test("should view the artwork on each side wall after a click at its centre in the overview", async ({ page }) => {
    await openRoom(page);
    await recordBusy(page);

    for (const artworkId of [FIRST_ARTWORK, THIRD_ARTWORK]) {
      await moveBy(page, () => clickInOverview(page, hungOf(artworkId).center));
      await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
      await expectViewing(page, artworkId);
      await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
    }
  });

  test("should view the only artwork with Next and with Previous in an exhibition of one", async ({ page }) => {
    const chair = sampleArtworkOf(BACK_ARTWORK);
    await serveSnapshot(page, { ...sample, artworks: [chair] });
    await page.goto("/e/sample-exhibition");
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await recordBusy(page);
    const viewingTheOne = viewingText(chair.title, 1, 1);

    await moveBy(page, () => controlOf(page, NEXT_ARTWORK).click());
    await expect(statusOf(page)).toHaveText(viewingTheOne);
    await expectMiddleColour(page, BACK_ARTWORK);
    await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await moveBy(page, () => controlOf(page, PREVIOUS_ARTWORK).click());
    await expect(statusOf(page)).toHaveText(viewingTheOne);
    await expectMiddleColour(page, BACK_ARTWORK);
  });

  test("should show the empty room and stay on the whole room with Next, Previous and Whole room in an exhibition of none", async ({
    page,
  }) => {
    await serveSnapshot(page, { ...sample, artworks: [] });
    await page.goto("/e/sample-exhibition");
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await recordBusy(page);
    const { wall } = surfaceColours();
    await expect(async () => {
      const view = await overviewOf(page);
      const [colour] = await coloursAt(page, [screenPointOf(view, slotOf(minimal(), "back-2").center)]);
      expect(colour && nearestColour(colour, everyColour())).toEqual(wall);
    }).toPass({ timeout: 5000 });

    for (const control of [NEXT_ARTWORK, PREVIOUS_ARTWORK, WHOLE_ROOM_CONTROL]) {
      await expectNothingChanges(page, () => controlOf(page, control).click());
    }
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
  });

  test("should show an artwork title with markup literally in the status and run no script", async ({ page }) => {
    const title = `Art ${MARKUP}`;
    await serveSnapshot(page, { ...sample, artworks: [{ ...sampleArtworkOf(BACK_ARTWORK), title }] });
    await page.goto("/e/sample-exhibition");
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await controlOf(page, NEXT_ARTWORK).click();

    await expect(statusOf(page)).toHaveText(viewingText(title, 1, 1));
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await expectNoScriptRan(page);
  });

  test("should show an artwork title written in the translations' own syntax literally in the status", async ({
    page,
  }) => {
    const title = "$t(exhibition.loading) {{total}} {{title}}";
    await serveSnapshot(page, { ...sample, artworks: [{ ...sampleArtworkOf(BACK_ARTWORK), title }] });
    await page.goto("/e/sample-exhibition");
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await controlOf(page, NEXT_ARTWORK).click();

    await expect(statusOf(page)).toHaveText(viewingText(title, 1, 1));
  });

  // Spec 006 FR-024: the whole scenario a Visitor goes through, on every push.
  test("should open the sample, view artworks by click, buttons and arrow keys in a circle, return to the room and rest, with only GET requests to its own site", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    const requests = collectRequests(page);

    await openRoom(page);
    await expect(async () => expectArtworkAt(page, { view: await overviewOf(page), artworkId: BACK_ARTWORK })).toPass({
      timeout: 5000,
    });
    await recordBusy(page);

    const changes = await moveBy(page, () => clickInOverview(page, hungOf(SECOND_ARTWORK).center));
    expect(busyStates(changes)).toEqual([true, false]);
    await expect(statusOf(page)).toHaveText(viewingInSample(SECOND_ARTWORK));
    await expectMiddleColour(page, SECOND_ARTWORK);

    await viewBy(page, () => controlOf(page, NEXT_ARTWORK).click(), THIRD_ARTWORK);
    await viewBy(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);
    await viewBy(page, () => controlOf(page, PREVIOUS_ARTWORK).click(), THIRD_ARTWORK);
    await galleryOf(page).focus();
    await viewBy(page, () => page.keyboard.press("ArrowRight"), FIRST_ARTWORK);
    await viewBy(page, () => page.keyboard.press("ArrowLeft"), THIRD_ARTWORK);

    await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectOverview(page);
    await expectNoFramesFor(page, 1000);
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(requests, baseURL, SAMPLE_STORY_SIZE_IMAGES);
  });
});
