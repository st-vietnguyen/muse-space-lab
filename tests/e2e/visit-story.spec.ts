import { expect, type Locator, type Page, test } from "@playwright/test";

import narratedSample from "../../apps/web/public/snapshots/exhibitions/sample-narrated.json" with { type: "json" };
import {
  clickInOverview,
  coloursAt,
  controlOf,
  edgesOnScreen,
  everyColour,
  expectMiddleColour,
  expectNothingChanges,
  galleryOf,
  HARBOUR_GALLERY_URL,
  hungOf,
  LOADING_GALLERY,
  middleOf,
  moveBy,
  nearestColour,
  NEXT_ARTWORK,
  NOTHING_HAPPENS_MS,
  PREVIOUS_ARTWORK,
  recordBusy,
  type Rgb,
  sampleArtworkOf,
  type ScreenPoint,
  type ScreenRect,
  screenRectOf,
  statusOf,
  surfaceColours,
  viewingInSample,
  viewOf,
  VISIT_ORDER,
  WHOLE_ROOM,
  WHOLE_ROOM_CONTROL,
} from "./gallery-support.js";
import {
  animationDurationsOf,
  animationsMade,
  ARTWORK_SOURCE,
  artworkOf,
  type Box,
  CAPTION_1,
  collectRequests,
  countDrawCalls,
  countFrames,
  dialogOf,
  drawCalls,
  expectFocusKeptInDialog,
  expectNoFramesFor,
  expectOnlyOwnGets,
  expectPressed,
  finishAnimations,
  FIRST_PHOTO,
  frameCalls,
  goToPage,
  GRID_VIEW,
  heldAnimationsOf,
  holdAnimations,
  holdBack,
  isNarrationRequest,
  NARRATED_PAGE,
  NARRATION_PATH,
  NARRATION_START_MS,
  openPage,
  pauseAt,
  playbackRecordOf,
  playerStatusOf,
  playFrom,
  progressOf,
  readSound,
  recordPlayback,
  reducedMotionOf,
  sample,
  SAMPLE_STORY_SIZE_IMAGES,
  seekAnimations,
  serveSnapshot,
  shownPicturesOf,
  sliderOf,
  START,
  switchPressed,
  TITLE,
  toolOf,
} from "./support.js";

// Spec 007 FR-001, FR-002, FR-004, FR-005, FR-006, FR-018 (a story), FR-031; SC-001, SC-002; AC-11. Start Story in the
// room, the dimmed and paused room behind the player, and the opening move: the story-size picture goes from the
// artwork's frame to the story's first place, and the story starts after it. FR-007, FR-009 to FR-011 (T010): the
// closing move back onto the frame, the room as before after it, and one story at a time. The moves' animations are
// held at their start by `holdAnimations`, so a test looks at them at any time without waiting on real time.

const [FIRST_ARTWORK, CHAIR, PEARS] = VISIT_ORDER;
/** The story-size image of the chair, the one artwork of the samples with a story. */
const CHAIR_IMAGE_URL = `**${ARTWORK_SOURCE}`;
const START_STORY = START.name;
/** Spec 007 FR-004: the opening move lasts 600 ms. */
const OPENING_MOVE_MS = 600;
/** Spec 007 FR-009: the closing move lasts 600 ms too. */
const CLOSING_MOVE_MS = 600;
// The page requests fewer frames than this while a closing move is held for `NOTHING_HAPPENS_MS`: the room's own
// redraw takes a few (2 to 4 in the trial), a story that still played one per screen refresh (about 30).
const FRAMES_WHILE_HELD_BELOW = 10;
// The sample story's length and last caption; a time in its second scene, where the picture is zoomed in on the chair
// and the archival image is shown beside it (wholly, after its fade of 1 500 ms from 15 000 ms on).
const STORY_LENGTH_MS = 65_000;
const LAST_CAPTION = "The whole room, and the empty chair.";
const SECOND_SCENE_MS = 20_000;
// How long before the story's end it is paused, to play from there to its end.
const END_LEAD_MS = 500;
// A story started from time 0 is less than this far in when its first caption is read: the time from its start to the
// reading, with room for a slow machine (the bound of the "started again" checks of story-player.spec.ts).
const STARTED_NEAR_ZERO_MS = 1500;
// How far the picture's edge may be from the artwork's drawn edge at the start of the move (FR-004, SC-001); the
// drawn edges are whole pixels.
const FRAME_TOLERANCE_PX = 2;
// How far the picture's edge may be from the story's first place at the end of the move (FR-004, SC-001).
const PLACE_TOLERANCE_PX = 1;
// How far the drawn artwork's edge may be from the projected one when the room rests facing it (spec 006).
const EDGE_TOLERANCE_PX = 2;
// Where the wall beside the chair is read: this many pixels left of the chair's projected left edge, at its middle.
const WALL_GAP_PX = 20;
// The room dimmed behind the player (FR-002): each channel of the wall at most this share of its own colour, so it is
// darker, and at least the second share, so it is still visible and not black. The browser's default backdrop alone
// leaves about 0.9 of the wall's colour ((227, 224, 218) to (203, 201, 195)), so it is not taken for the player's dim
// (`rgb(0 0 0 / 0.6)` over a transparent backdrop: about 0.4).
const DIMMED_AT_MOST = 0.8;
const DIMMED_AT_LEAST = 0.2;
// Shares of the move's time at which its picture is read: a tenth, the middle and nine tenths. An eased move has gone
// less than a tenth of the way after a tenth of its time, and more than nine tenths after nine tenths (FR-004).
const EARLY_SHARE = 0.1;
const MIDDLE_SHARE = 0.5;
const LATE_SHARE = 0.9;
/**
 * The player's black (`--player-background`). Once the story plays, a window corner the picture leaves free shows it
 * exactly: the room dimmed behind a player that stayed see-through would show the page there, about (6, 6, 6).
 */
const BLACK: Rgb = { red: 0, green: 0, blue: 0 };
const WINDOW_CORNER: ScreenPoint = { x: 1, y: 1 };
// A time in the sample story's third scene, the final reveal: with Reduced Motion its still is the whole artwork, which
// leaves the window's corners free; scene 1's still, its region, covers the whole window.
const FINAL_REVEAL_MS = 50_000;
const WIDE_WINDOW = { width: 1280, height: 720 };
const TALL_WINDOW = { width: 1100, height: 900 };

/**
 * The story's first place (004 FR-013) for the sample's story-size picture, 1600 × 1000, in a window: the whole artwork
 * fills 90% of the window in the deciding direction, centred. At 1280 × 720: scale = min(0.9·1280 / 1600,
 * 0.9·720 / 1000) = 0.648, so 1036.8 × 648 at ((1280 − 1036.8) / 2, (720 − 648) / 2). At 1100 × 900: scale =
 * min(0.61875, 0.81) = 0.61875, so 990 × 618.75 at ((1100 − 990) / 2, (900 − 618.75) / 2).
 */
const FIRST_PLACE_WIDE: Box = { x: 121.6, y: 36, width: 1036.8, height: 648 };
const FIRST_PLACE_TALL: Box = { x: 55, y: 140.625, width: 990, height: 618.75 };
test.use({ viewport: WIDE_WINDOW });

test.beforeEach(async ({ page }) => {
  await countFrames(page);
  await countDrawCalls(page);
});

function startOf(page: Page): Locator {
  return controlOf(page, START_STORY);
}

/** Opens a page and waits until its room shows the whole room. */
async function openRoom(page: Page, path?: string): Promise<void> {
  await openPage(page, path);
  await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
}

/**
 * Clicks the chair in the overview and waits until the room rests facing it, drawn where the pose that faces it puts it
 * (with a move or a cut); gives the chair's edges as drawn on screen.
 */
async function faceChair(page: Page): Promise<ScreenRect> {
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
async function chairDrawnAtRest(page: Page): Promise<ScreenRect> {
  let drawn: ScreenRect = { left: Number.NaN, top: Number.NaN, right: Number.NaN, bottom: Number.NaN };
  await expect(async () => {
    const view = await viewOf(page, CHAIR);
    const projected = screenRectOf(view, hungOf(CHAIR));
    drawn = await edgesOnScreen(page, view, CHAIR);
    for (const side of ["left", "top", "right", "bottom"] as const) {
      expect(Math.abs(drawn[side] - projected[side])).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    }
  }).toPass({ timeout: 5000 });
  return drawn;
}

/** A point of the wall beside the chair, in the pose that faces it. */
async function wallBesideChair(page: Page): Promise<ScreenPoint> {
  const rect = screenRectOf(await viewOf(page, CHAIR), hungOf(CHAIR));
  return { x: rect.left - WALL_GAP_PX, y: (rect.top + rect.bottom) / 2 };
}

/** The colour at `point` now; checks first that it is the wall's colour, as the room shows it at rest. */
async function wallColourAt(page: Page, point: ScreenPoint): Promise<Rgb> {
  const [colour] = await coloursAt(page, [point]);
  if (colour === undefined) throw new Error("No colour at the wall's point");
  expect(nearestColour(colour, everyColour())).toEqual(surfaceColours().wall);
  return colour;
}

/** Checks that the wall at `point` is darker than `wall`, its colour at rest, and not black (FR-002). */
async function expectDimmedWall(page: Page, point: ScreenPoint, wall: Rgb): Promise<void> {
  const [colour] = await coloursAt(page, [point]);
  for (const channel of ["red", "green", "blue"] as const) {
    expect(colour?.[channel]).toBeLessThanOrEqual(DIMMED_AT_MOST * wall[channel]);
    expect(colour?.[channel]).toBeGreaterThanOrEqual(DIMMED_AT_LEAST * wall[channel]);
  }
}

/** The middle of the window, which the chair's frame and the story's first place both cover in both windows. */
function windowMiddleOf(page: Page): ScreenPoint {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error("The page has no viewport");
  return { x: viewport.width / 2, y: viewport.height / 2 };
}

/**
 * The box of the player's picture: checks that the story-size picture of the chair is the one picture of the story
 * shown, wholly opaque and seen at `point` (the middle of the window unless given), and gives its box.
 */
async function pictureBoxOf(page: Page, point: ScreenPoint = windowMiddleOf(page)): Promise<Box> {
  const pictures = await shownPicturesOf(page, [ARTWORK_SOURCE, FIRST_PHOTO], point);
  expect(pictures.map(({ source, opacity, isAtPoint }) => ({ source, opacity, isAtPoint }))).toEqual([
    { source: ARTWORK_SOURCE, opacity: 1, isAtPoint: true },
  ]);
  const [picture] = pictures;
  if (picture === undefined) throw new Error("No picture is shown");
  return picture.box;
}

/** A box's edges, as `edgesOnScreen` gives them. */
const edgesOf = ({ x, y, width, height }: Box): ScreenRect => ({
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
});

/** Checks that each edge of `box` is within `tolerance` of `expected`'s. */
function expectEdgesNear(box: Box, expected: ScreenRect, tolerance: number): void {
  const edges = edgesOf(box);
  for (const side of ["left", "top", "right", "bottom"] as const) {
    expect(Math.abs(edges[side] - expected[side]), side).toBeLessThanOrEqual(tolerance);
  }
}

/** How far along the way from `start` to `end` each edge of `box` is: 0 at the start, 1 at the end. */
function sharesOfWay(start: Box, end: Box, box: Box): number[] {
  const [from, to, now] = [edgesOf(start), edgesOf(end), edgesOf(box)];
  return (["left", "top", "right", "bottom"] as const).map(
    (side) => (now[side] - from[side]) / (to[side] - from[side]),
  );
}

/**
 * Checks that the page has no animation now and has made none since `holdAnimations`, or none beyond the `madeBefore`
 * it had made then.
 */
async function expectNoAnimation(page: Page, madeBefore = 0): Promise<void> {
  expect(await animationDurationsOf(page)).toEqual([]);
  expect(await animationsMade(page)).toBe(madeBefore);
}

/** Uses an unavailable Start Story with a click and with Enter, and checks that it is announced so and opens nothing. */
async function expectStartsNothing(page: Page): Promise<void> {
  await expect(startOf(page)).toHaveAttribute("aria-disabled", "true");
  // `force`: Playwright waits for a control announced as unavailable to become available before it clicks.
  await startOf(page).click({ force: true });
  await startOf(page).focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(NOTHING_HAPPENS_MS);
  await expect(dialogOf(page)).toHaveCount(0);
}

/** What the room shows at rest facing the chair, to compare with once a story has closed (FR-010). */
type RoomAtRest = { status: string; wallPoint: ScreenPoint; wall: Rgb };

/** Reads the room at rest facing the chair: its status text, a point of the wall beside the chair and its colour. */
async function roomAtRest(page: Page): Promise<RoomAtRest> {
  const wallPoint = await wallBesideChair(page);
  const wall = await wallColourAt(page, wallPoint);
  return { status: (await statusOf(page).textContent()) ?? "", wallPoint, wall };
}

/**
 * Checks that the room is back as it was before the story (FR-010): no dialog, the same status text, the focus on
 * Start Story, and the wall beside the chair at its own colour again.
 */
async function expectRoomBack(page: Page, { status, wallPoint, wall }: RoomAtRest): Promise<void> {
  await expect(dialogOf(page)).toHaveCount(0);
  await expect(statusOf(page)).toHaveText(status);
  await expect(startOf(page)).toBeFocused();
  await expect.poll(async () => coloursAt(page, [wallPoint])).toEqual([wall]);
}

/** Starts the chair's story with Start Story, lets the held opening move end and waits for the first caption. */
async function startPastOpeningMove(page: Page): Promise<void> {
  const madeBefore = await animationsMade(page);
  await startOf(page).click();
  await heldAnimationsOf(page, madeBefore);
  await finishAnimations(page);
  await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
}

/**
 * Closes the playing story with `close` and waits for the closing move's animations, held at their start; gives the
 * duration of each animation the page has then.
 */
async function closeIntoMove(page: Page, close: (page: Page) => Promise<void>): Promise<number[]> {
  const madeBefore = await animationsMade(page);
  await close(page);
  return heldAnimationsOf(page, madeBefore);
}

const closeWithButton = (page: Page): Promise<void> => toolOf(page, "Close").click();

/** Pauses the story just before its end, then plays it to its end (FR-008). */
async function playToTheEnd(page: Page): Promise<void> {
  await pauseAt(page, STORY_LENGTH_MS - END_LEAD_MS);
  await expect(dialogOf(page).getByText(LAST_CAPTION)).toBeVisible();
  await toolOf(page, "Play").click();
}

/**
 * Checks that the story has stopped and its parts have gone while the player is still there (FR-009): no caption, no
 * control and no sound element.
 */
async function expectStoryGone(page: Page): Promise<void> {
  await expect(dialogOf(page)).toBeVisible();
  for (const caption of [CAPTION_1, LAST_CAPTION]) await expect(dialogOf(page).getByText(caption)).toHaveCount(0);
  await expect(dialogOf(page).getByRole("button")).toHaveCount(0);
  await expect(dialogOf(page).getByRole("slider")).toHaveCount(0);
  await expect(page.locator("audio")).toHaveCount(0);
}

/**
 * Checks that the held move takes the picture from `start` to `end` slowly at the start and at the end (FR-004,
 * FR-009): at a tenth of its time each edge has gone less than a tenth of the way, at the middle strictly between, at
 * nine tenths more than nine tenths of the way. A move that jumps or runs at an even pace fails.
 */
async function expectEasedMove(page: Page, start: Box, end: Box): Promise<void> {
  await seekAnimations(page, EARLY_SHARE);
  const early = sharesOfWay(start, end, await pictureBoxOf(page));
  await seekAnimations(page, MIDDLE_SHARE);
  const middle = sharesOfWay(start, end, await pictureBoxOf(page));
  await seekAnimations(page, LATE_SHARE);
  const late = sharesOfWay(start, end, await pictureBoxOf(page));

  for (const share of early) expect(share).toBeLessThan(EARLY_SHARE);
  for (const share of middle) {
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(1);
  }
  for (const share of late) expect(share).toBeGreaterThan(LATE_SHARE);
}

/**
 * Checks that the wall at `point` shows again (FR-009, the room back from dark): each channel at least the share of
 * its colour at rest `wall` that the dimmed room keeps, so neither black nor hidden.
 */
async function expectWallShown(page: Page, point: ScreenPoint, wall: Rgb): Promise<void> {
  const [colour] = await coloursAt(page, [point]);
  for (const channel of ["red", "green", "blue"] as const) {
    expect(colour?.[channel]).toBeGreaterThanOrEqual(DIMMED_AT_LEAST * wall[channel]);
  }
}

/** The middle of a rectangle on screen. */
const centreOf = ({ left, top, right, bottom }: ScreenRect): ScreenPoint => ({
  x: (left + right) / 2,
  y: (top + bottom) / 2,
});

/** The largest distance between an edge of `one` and the same edge of `other`. */
const largestEdgeGap = (one: ScreenRect, other: ScreenRect): number =>
  Math.max(...(["left", "top", "right", "bottom"] as const).map((side) => Math.abs(one[side] - other[side])));

/** An address as the browser asks for it: its path and its query. */
const addressOf = (url: string): string => {
  const { pathname, search } = new URL(url);
  return `${pathname}${search}`;
};

test.describe("Start Story in the room", () => {
  test("should offer Start Story after the room's other buttons once the room is shown, and not while it loads", async ({
    page,
  }) => {
    const release = await holdBack(page, HARBOUR_GALLERY_URL);
    await goToPage(page);
    await expect(statusOf(page)).toHaveText(LOADING_GALLERY);
    await expect(startOf(page)).toHaveCount(0);

    release();

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expect(galleryOf(page).getByRole("button")).toHaveText([
      PREVIOUS_ARTWORK,
      NEXT_ARTWORK,
      WHOLE_ROOM_CONTROL,
      START_STORY,
      GRID_VIEW,
      "Reduced motion",
    ]);
  });

  test("should announce Start Story as unavailable and open nothing with a click or Enter for the whole room, during a move and for an artwork without a story", async ({
    page,
  }) => {
    await openRoom(page);
    await recordBusy(page);

    await expectStartsNothing(page);

    await moveBy(page, () => controlOf(page, NEXT_ARTWORK).click());
    await expect(statusOf(page)).toHaveText(viewingInSample(FIRST_ARTWORK));
    await expectStartsNothing(page);

    await moveBy(page, async () => {
      await controlOf(page, NEXT_ARTWORK).click();
      await expect(galleryOf(page)).toHaveAttribute("aria-busy", "true");
      await expectStartsNothing(page);
    });
    await expect(statusOf(page)).toHaveText(viewingInSample(CHAIR));
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(startOf(page)).not.toHaveAttribute("aria-disabled", "true");
  });

  test("should keep the focus on Start Story and the arrow keys working while the view changes", async ({ page }) => {
    await openRoom(page);
    await recordBusy(page);
    await startOf(page).focus();
    await expect(startOf(page)).toBeFocused();

    // Start Story becomes available facing the chair and unavailable again after it, and keeps the focus each time.
    for (const [key, artworkId, isAvailable] of [
      ["ArrowRight", FIRST_ARTWORK, false],
      ["ArrowRight", CHAIR, true],
      ["ArrowLeft", FIRST_ARTWORK, false],
    ] as const) {
      await moveBy(page, () => page.keyboard.press(key));

      await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
      await expect.poll(async () => (await startOf(page).getAttribute("aria-disabled")) === "true").toBe(!isAvailable);
      await expect(startOf(page)).toBeFocused();
    }
  });

  test("should open the player over the dimmed room with Loading story… while the story-size image is held back, and keep Tab in the player", async ({
    page,
  }) => {
    const release = await holdBack(page, CHAIR_IMAGE_URL);
    await openRoom(page);
    await faceChair(page);
    const wallPoint = await wallBesideChair(page);
    const wall = await wallColourAt(page, wallPoint);

    await startOf(page).click();

    await expect(dialogOf(page)).toBeVisible();
    await expect(playerStatusOf(page)).toHaveText("Loading story…");
    await expectDimmedWall(page, wallPoint, wall);
    await expectFocusKeptInDialog(page);
    release();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
  });
});

for (const window of [WIDE_WINDOW, TALL_WINDOW]) {
  test.describe(`The opening move at ${window.width} × ${window.height}`, () => {
    test.use({ viewport: window });

    test("should move the picture from the artwork's frame to the story's first place over 600 ms, eased, with only Close offered, and end on the player's black", async ({
      page,
    }) => {
      await holdAnimations(page);
      const release = await holdBack(page, CHAIR_IMAGE_URL);
      await openRoom(page);
      const frame = await faceChair(page);
      await startOf(page).click();
      await expect(playerStatusOf(page)).toHaveText("Loading story…");
      expect(await animationDurationsOf(page)).toEqual([]);

      release();
      const durations = await heldAnimationsOf(page);

      expect(durations.every((duration) => duration === OPENING_MOVE_MS)).toBe(true);
      const start = await pictureBoxOf(page);
      expectEdgesNear(start, frame, FRAME_TOLERANCE_PX);
      expect(await progressOf(page)).toBe(0);
      await expect(sliderOf(page)).toBeDisabled();
      await expect(dialogOf(page).getByRole("button")).toHaveText(["Close"]);
      await expect(dialogOf(page).getByText(CAPTION_1)).toHaveCount(0);

      await seekAnimations(page, 1);
      const end = await pictureBoxOf(page);
      expect(await coloursAt(page, [WINDOW_CORNER])).toEqual([BLACK]);
      await seekAnimations(page, EARLY_SHARE);
      const early = sharesOfWay(start, end, await pictureBoxOf(page));
      await seekAnimations(page, MIDDLE_SHARE);
      const middle = sharesOfWay(start, end, await pictureBoxOf(page));
      await seekAnimations(page, LATE_SHARE);
      const late = sharesOfWay(start, end, await pictureBoxOf(page));

      for (const share of middle) {
        expect(share).toBeGreaterThan(0);
        expect(share).toBeLessThan(1);
      }
      for (const share of early) expect(share).toBeLessThan(EARLY_SHARE);
      for (const share of late) expect(share).toBeGreaterThan(LATE_SHARE);

      await finishAnimations(page);
      await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
      await pauseAt(page, 0);
      expectEdgesNear(end, edgesOf(await pictureBoxOf(page)), PLACE_TOLERANCE_PX);
      // The room is hidden once the story plays: the player is opaque again, with no animation holding its black.
      expect(await coloursAt(page, [WINDOW_CORNER])).toEqual([BLACK]);
    });
  });
}

test.describe("The story after the opening move", () => {
  test("should keep the story and its narration at 0 while the move is held, then start it with the focus on Pause", async ({
    page,
  }) => {
    await holdAnimations(page);
    await openRoom(page, NARRATED_PAGE);
    await faceChair(page);
    await startOf(page).click();
    await heldAnimationsOf(page);

    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    expect(await readSound(page)).toEqual({ progressMs: 0, positionMs: 0, isPaused: true });
    await expect(dialogOf(page).getByText(CAPTION_1)).toHaveCount(0);

    await finishAnimations(page);

    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
    await expect(toolOf(page, "Pause")).toBeFocused();
  });

  test("should make no draw call from Start Story on while the player is open, across two window resizes", async ({
    page,
  }) => {
    await openRoom(page);
    await faceChair(page);
    const before = await drawCalls(page);

    await startOf(page).click();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await page.setViewportSize(TALL_WINDOW);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await page.setViewportSize(WIDE_WINDOW);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    // A counter that counts nothing would pass the comparison below whatever the room does.
    expect(before).toBeGreaterThan(0);
    expect(await drawCalls(page)).toBe(before);
    await expect(dialogOf(page)).toBeVisible();
  });

  test("should end a move held at its middle on the first place for the window it began in, and play on the first place for the window resized to", async ({
    page,
  }) => {
    await holdAnimations(page);
    await openRoom(page);
    await faceChair(page);
    await startOf(page).click();
    await heldAnimationsOf(page);
    await seekAnimations(page, MIDDLE_SHARE);

    await page.setViewportSize(TALL_WINDOW);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await seekAnimations(page, 1);

    expectEdgesNear(await pictureBoxOf(page), edgesOf(FIRST_PLACE_WIDE), PLACE_TOLERANCE_PX);
    await finishAnimations(page);
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await pauseAt(page, 0);
    expectEdgesNear(await pictureBoxOf(page), edgesOf(FIRST_PLACE_TALL), PLACE_TOLERANCE_PX);
  });

  test("should show the room with the same artwork, status and colours, drawn again, and the focus on Start Story after Close", async ({
    page,
  }) => {
    await openRoom(page);
    await faceChair(page);
    const wallPoint = await wallBesideChair(page);
    const wall = await wallColourAt(page, wallPoint);
    await startOf(page).click();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    // Two resizes while the room draws nothing change the size of its drawing and with it clear it, so the room is
    // seen again only once it has drawn again.
    await page.setViewportSize(TALL_WINDOW);
    await page.setViewportSize(WIDE_WINDOW);
    const drawnWhileOpen = await drawCalls(page);

    await toolOf(page, "Close").click();

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(statusOf(page)).toHaveText(viewingInSample(CHAIR));
    await expect(startOf(page)).toBeFocused();
    await expectMiddleColour(page, CHAIR);
    await expect.poll(async () => coloursAt(page, [wallPoint])).toEqual([wall]);
    expect(await drawCalls(page)).toBeGreaterThan(drawnWhileOpen);
  });

  test("should make only GET requests to the page's own site, and request the story-size image only after Start Story", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);
    await openRoom(page);
    await faceChair(page);
    await page.waitForLoadState("networkidle");
    expectOnlyOwnGets(requests, baseURL, SAMPLE_STORY_SIZE_IMAGES);

    await startOf(page).click();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(requests, baseURL, []);
    expect(requests.map((request) => new URL(request.url()).pathname)).toContain(ARTWORK_SOURCE);
  });
});

test.describe("The opening move and Reduced Motion", () => {
  test("should open the story without any animation, over the dimmed room while the image is held back, once the page's Reduced motion is on", async ({
    page,
  }) => {
    await holdAnimations(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const release = await holdBack(page, CHAIR_IMAGE_URL);
    await openRoom(page);
    await switchPressed(reducedMotionOf(page), true);
    await faceChair(page);
    const wallPoint = await wallBesideChair(page);
    const wall = await wallColourAt(page, wallPoint);

    await startOf(page).click();

    await expect(playerStatusOf(page)).toHaveText("Loading story…");
    await expectDimmedWall(page, wallPoint, wall);
    await expectNoAnimation(page);
    release();
    await expect(dialogOf(page).getByRole("img", { name: TITLE, exact: true })).toBeVisible();
    await expectNoAnimation(page);
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
    await expectNoAnimation(page);
    // The room is hidden once the story plays.
    await pauseAt(page, FINAL_REVEAL_MS);
    expect(await coloursAt(page, [WINDOW_CORNER])).toEqual([BLACK]);
  });

  test("should let a move held at its middle end on the story's first place and start the story when the system's setting is switched on", async ({
    page,
  }) => {
    await holdAnimations(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openRoom(page);
    await faceChair(page);
    await startOf(page).click();
    const durations = await heldAnimationsOf(page);
    await seekAnimations(page, MIDDLE_SHARE);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    expect(await animationDurationsOf(page)).toEqual(durations);
    expect(await animationsMade(page)).toBe(durations.length);
    await seekAnimations(page, 1);
    expectEdgesNear(await pictureBoxOf(page), edgesOf(FIRST_PLACE_WIDE), PLACE_TOLERANCE_PX);
    await finishAnimations(page);
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
  });
});

// The three ways a story closes (FR-008), each from the room.
const CLOSINGS = [
  { way: "Close", close: closeWithButton },
  { way: "Escape", close: (page: Page) => page.keyboard.press("Escape") },
  { way: "the story's end", close: playToTheEnd },
] as const;

test.describe("The closing move", () => {
  for (const { way, close } of CLOSINGS) {
    test(`should stop the story, move the picture onto the artwork's frame over 600 ms, eased, while the room comes back from dark, and show the room as before, with only GET requests to the own site, after ${way}`, async ({
      page,
      baseURL,
    }) => {
      await holdAnimations(page);
      const requests = collectRequests(page);
      await openRoom(page, NARRATED_PAGE);
      const frame = await faceChair(page);
      const room = await roomAtRest(page);
      await startPastOpeningMove(page);
      const drawnWhileOpen = await drawCalls(page);

      const durations = await closeIntoMove(page, close);

      expect(durations.every((duration) => duration === CLOSING_MOVE_MS)).toBe(true);
      await expectStoryGone(page);
      const frames = await frameCalls(page);
      await page.waitForTimeout(NOTHING_HAPPENS_MS);
      expect((await frameCalls(page)) - frames).toBeLessThan(FRAMES_WHILE_HELD_BELOW);
      // The room draws again while the picture moves (FR-009).
      expect(await drawCalls(page)).toBeGreaterThan(drawnWhileOpen);
      // The room comes back from dark while the picture moves (FR-009): the move starts on the player's black, which
      // the story's first place leaves free only outside the room's canvas, and ends with the wall beside the frame shown.
      await seekAnimations(page, 0);
      const start = await pictureBoxOf(page);
      expect(await coloursAt(page, [WINDOW_CORNER])).toEqual([BLACK]);
      await seekAnimations(page, 1);
      const end = await pictureBoxOf(page);
      expectEdgesNear(end, frame, FRAME_TOLERANCE_PX);
      await expectWallShown(page, room.wallPoint, room.wall);
      await expectEasedMove(page, start, end);

      await finishAnimations(page);

      await expectRoomBack(page, room);
      await expectNoFramesFor(page, NOTHING_HAPPENS_MS);
      await page.waitForLoadState("networkidle");
      expectOnlyOwnGets(requests, baseURL, []);
    });
  }

  test("should start the closing move from the box the zoomed-in picture has, with the archival image gone", async ({
    page,
  }) => {
    await holdAnimations(page);
    await openRoom(page);
    await faceChair(page);
    await startPastOpeningMove(page);
    await pauseAt(page, SECOND_SCENE_MS);
    const archival = await shownPicturesOf(page, [FIRST_PHOTO], windowMiddleOf(page));
    const zoomed = await artworkOf(page).boundingBox();
    if (zoomed === null) throw new Error("The picture has no box");
    // Zoomed in: larger than the whole artwork at the story's first place, and beside the archival image.
    expect(zoomed.width).toBeGreaterThan(FIRST_PLACE_WIDE.width);
    expect(archival.map(({ opacity }) => opacity)).toEqual([1]);

    await closeIntoMove(page, closeWithButton);
    await seekAnimations(page, 0);

    expectEdgesNear(await pictureBoxOf(page), edgesOf(zoomed), PLACE_TOLERANCE_PX);
    await finishAnimations(page);
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test("should end the closing move on the artwork's frame for the window it was resized to during the story", async ({
    page,
  }) => {
    await holdAnimations(page);
    await openRoom(page);
    const wideFrame = await faceChair(page);
    await startPastOpeningMove(page);
    await page.setViewportSize(TALL_WINDOW);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await closeIntoMove(page, closeWithButton);
    await seekAnimations(page, 1);
    const end = await pictureBoxOf(page);
    await finishAnimations(page);
    await expect(dialogOf(page)).toHaveCount(0);

    const tallFrame = await chairDrawnAtRest(page);
    expect(largestEdgeGap(tallFrame, wideFrame)).toBeGreaterThan(FRAME_TOLERANCE_PX);
    expectEdgesNear(end, tallFrame, FRAME_TOLERANCE_PX);
  });

  test("should end a closing move held at its middle on the frame of the window it began in, and then draw the artwork for the window resized to", async ({
    page,
  }) => {
    await holdAnimations(page);
    await openRoom(page);
    const frame = await faceChair(page);
    await startPastOpeningMove(page);
    await closeIntoMove(page, closeWithButton);
    await seekAnimations(page, MIDDLE_SHARE);

    await page.setViewportSize(TALL_WINDOW);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await seekAnimations(page, 1);

    expectEdgesNear(await pictureBoxOf(page, centreOf(frame)), frame, FRAME_TOLERANCE_PX);
    await finishAnimations(page);
    await expect(dialogOf(page)).toHaveCount(0);
    // `chairDrawnAtRest` checks the drawn chair against the calculation for the window now.
    expect(largestEdgeGap(await chairDrawnAtRest(page), frame)).toBeGreaterThan(FRAME_TOLERANCE_PX);
  });

  test("should keep a closing move held at its middle, with the same animations, through three Escapes and a click where Close was, then show the room", async ({
    page,
  }) => {
    await holdAnimations(page);
    await openRoom(page);
    await faceChair(page);
    const room = await roomAtRest(page);
    await startPastOpeningMove(page);
    const closeBox = await toolOf(page, "Close").boundingBox();
    if (closeBox === null) throw new Error("Close has no box");
    const durations = await closeIntoMove(page, closeWithButton);
    const madeByMove = await animationsMade(page);
    await seekAnimations(page, MIDDLE_SHARE);
    const middle = await pictureBoxOf(page);

    for (const key of ["Escape", "Escape", "Escape"]) await page.keyboard.press(key);
    const { x, y } = middleOf(closeBox);
    await page.mouse.click(x, y);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expect(dialogOf(page)).toBeVisible();
    expect(await animationsMade(page)).toBe(madeByMove);
    expect(await animationDurationsOf(page)).toEqual(durations);
    expect(await pictureBoxOf(page)).toEqual(middle);
    await finishAnimations(page);
    await expectRoomBack(page, room);
  });

  test("should keep Tab in the player and leave the room unchanged by a click on Previous artwork during the closing move", async ({
    page,
  }) => {
    await holdAnimations(page);
    await openRoom(page);
    await faceChair(page);
    await recordBusy(page);
    const previous = await controlOf(page, PREVIOUS_ARTWORK).boundingBox();
    if (previous === null) throw new Error("Previous artwork has no box");
    await startPastOpeningMove(page);
    const drawnWhileOpen = await drawCalls(page);
    await closeIntoMove(page, closeWithButton);
    // The room draws again during the move; the picture `expectNothingChanges` compares is the one drawn then.
    await expect.poll(() => drawCalls(page)).toBeGreaterThan(drawnWhileOpen);

    await expectFocusKeptInDialog(page);
    const { x, y } = middleOf(previous);
    await expectNothingChanges(page, () => page.mouse.click(x, y));
    await expect(dialogOf(page)).toBeVisible();
  });

  test("should let a closing move held at its middle end on the frame and show the room when the system's setting is switched on", async ({
    page,
  }) => {
    await holdAnimations(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openRoom(page);
    const frame = await faceChair(page);
    const room = await roomAtRest(page);
    await startPastOpeningMove(page);
    const durations = await closeIntoMove(page, closeWithButton);
    const madeByMove = await animationsMade(page);
    await seekAnimations(page, MIDDLE_SHARE);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expect(dialogOf(page)).toBeVisible();
    expect(await animationDurationsOf(page)).toEqual(durations);
    expect(await animationsMade(page)).toBe(madeByMove);
    await seekAnimations(page, 1);
    expectEdgesNear(await pictureBoxOf(page), frame, FRAME_TOLERANCE_PX);
    await finishAnimations(page);
    await expectRoomBack(page, room);
  });
});

test.describe("Closing without a move", () => {
  test("should show the room again at once, without any animation, and request no frame at rest, when closed while the story-size image is held back", async ({
    page,
  }) => {
    await holdAnimations(page);
    await holdBack(page, CHAIR_IMAGE_URL);
    await openRoom(page);
    await faceChair(page);
    const room = await roomAtRest(page);
    await startOf(page).click();
    await expect(playerStatusOf(page)).toHaveText("Loading story…");

    await closeWithButton(page);

    await expectRoomBack(page, room);
    await expectNoFramesFor(page, NOTHING_HAPPENS_MS);
    await expectNoAnimation(page);
  });

  test("should show This story cannot be played over the dimmed room when the story-size image fails, and the room again at once without any animation, and no frame at rest, after Close", async ({
    page,
  }) => {
    await holdAnimations(page);
    await page.route(CHAIR_IMAGE_URL, (route) => route.fulfill({ status: 500, body: "" }));
    await openRoom(page);
    await faceChair(page);
    const room = await roomAtRest(page);
    await startOf(page).click();
    await expect(dialogOf(page).getByRole("alert")).toHaveText("This story cannot be played");
    await expectDimmedWall(page, room.wallPoint, room.wall);

    await closeWithButton(page);

    await expectRoomBack(page, room);
    await expectNoFramesFor(page, NOTHING_HAPPENS_MS);
    await expectNoAnimation(page);
  });
});

test.describe("Closing with the player's own Reduced Motion", () => {
  test("should show the room again at once, without any animation and with no frame at rest, when Reduced motion was switched on in the player, and leave the page's control off", async ({
    page,
  }) => {
    await holdAnimations(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openRoom(page);
    await faceChair(page);
    const room = await roomAtRest(page);
    await startPastOpeningMove(page);
    await switchPressed(reducedMotionOf(dialogOf(page)), true);
    const madeBefore = await animationsMade(page);

    await closeWithButton(page);

    await expectRoomBack(page, room);
    await expectNoFramesFor(page, NOTHING_HAPPENS_MS);
    await expectNoAnimation(page, madeBefore);
    await expectPressed(reducedMotionOf(galleryOf(page)), false);
  });

  test("should run the closing move onto the frame when the page's Reduced motion is on and the player's was switched off, and leave the page's control on", async ({
    page,
  }) => {
    await holdAnimations(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openRoom(page);
    await switchPressed(reducedMotionOf(galleryOf(page)), true);
    const frame = await faceChair(page);
    await startOf(page).click();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expectNoAnimation(page);
    await switchPressed(reducedMotionOf(dialogOf(page)), false);

    const durations = await closeIntoMove(page, closeWithButton);

    expect(durations.every((duration) => duration === CLOSING_MOVE_MS)).toBe(true);
    await seekAnimations(page, 1);
    expectEdgesNear(await pictureBoxOf(page), frame, FRAME_TOLERANCE_PX);
    await finishAnimations(page);
    await expect(dialogOf(page)).toHaveCount(0);
    await expectPressed(reducedMotionOf(galleryOf(page)), true);
  });
});

test.describe("Closed during the opening move", () => {
  test("should move the picture back to the frame from where the opening move was held, with the progress never past 0 and the narration never played", async ({
    page,
  }) => {
    await holdAnimations(page);
    await recordPlayback(page);
    await openRoom(page, NARRATED_PAGE);
    const frame = await faceChair(page);
    await startOf(page).click();
    await heldAnimationsOf(page);
    await seekAnimations(page, MIDDLE_SHARE);
    const middle = await pictureBoxOf(page);

    await closeIntoMove(page, closeWithButton);
    await seekAnimations(page, 0);

    expectEdgesNear(await pictureBoxOf(page), edgesOf(middle), PLACE_TOLERANCE_PX);
    await seekAnimations(page, 1);
    expectEdgesNear(await pictureBoxOf(page), frame, FRAME_TOLERANCE_PX);
    await finishAnimations(page);
    await expect(dialogOf(page)).toHaveCount(0);
    expect(await playbackRecordOf(page)).toEqual({ highestProgressMs: 0, narrationPlays: 0 });

    // The record sees a story that does play: the same story started again, its narration reached.
    await startPastOpeningMove(page);
    await playFrom(page, NARRATION_START_MS + 1000);
    const played = await playbackRecordOf(page);
    expect(played.highestProgressMs).toBeGreaterThan(0);
    expect(played.narrationPlays).toBeGreaterThan(0);
  });
});

/** The second story's narration: the narrated sample's sound file at an address of its own. */
const SECOND_NARRATION = `${NARRATION_PATH}?as=second`;
/** The second story's first caption. */
const SECOND_CAPTION_1 = "Three pears, part 1.";

/**
 * Serves the sample with two stories: the chair's narrated story of the narrated sample, and for the pears the same
 * story with captions and a narration address of its own ("Three pears, part 1." and so on).
 */
async function serveTwoStories(page: Page): Promise<void> {
  const [narratedChair] = narratedSample.artworks;
  if (narratedChair === undefined) throw new Error("The narrated sample has no artwork");
  const chairStory = narratedChair.story;
  const pearsStory = {
    ...chairStory,
    narration: { ...chairStory.narration, assetId: "second-narration" },
    scenes: chairStory.scenes.map((scene, index) => ({ ...scene, caption: `Three pears, part ${index + 1}.` })),
  };
  const stories: Record<string, unknown> = { [CHAIR]: chairStory, [PEARS]: pearsStory };
  await serveSnapshot(page, {
    ...sample,
    artworks: sample.artworks.map((artwork) => ({ ...artwork, story: stories[artwork.id] })),
    assets: { ...narratedSample.assets, "second-narration": { url: SECOND_NARRATION } },
  });
}

test.describe("One story at a time", () => {
  test("should play only the second artwork's story, from 0 with its own picture, caption and narration and only GET requests to the own site, after the first was watched and closed", async ({
    page,
    baseURL,
  }) => {
    await serveTwoStories(page);
    const requests = collectRequests(page);
    await openRoom(page);
    await recordBusy(page);
    await faceChair(page);
    await startOf(page).click();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await playFrom(page, NARRATION_START_MS + 1000);
    await closeWithButton(page);
    await expect(dialogOf(page)).toHaveCount(0);
    const requestsOfFirst = requests.length;

    await moveBy(page, () => controlOf(page, NEXT_ARTWORK).click());
    await expect(statusOf(page)).toHaveText(viewingInSample(PEARS));
    await startOf(page).click();

    await expect(dialogOf(page).getByText(SECOND_CAPTION_1)).toBeVisible();
    expect(await progressOf(page)).toBeLessThan(STARTED_NEAR_ZERO_MS);
    await expect(dialogOf(page).getByText(CAPTION_1)).toHaveCount(0);
    await expect(dialogOf(page).getByRole("img", { name: sampleArtworkOf(PEARS).title, exact: true })).toBeVisible();
    await expect(artworkOf(page)).toHaveCount(0);
    await playFrom(page, NARRATION_START_MS + 1000);
    await expect(page.locator("audio")).toHaveCount(1);
    expect(addressOf(await page.locator("audio").evaluate((audio) => (audio as HTMLMediaElement).src))).toBe(
      SECOND_NARRATION,
    );
    const narrationsAsked = requests
      .slice(requestsOfFirst)
      .filter((request) => isNarrationRequest(request.url()))
      .map((request) => addressOf(request.url()));
    expect(narrationsAsked).toContain(SECOND_NARRATION);
    expect(narrationsAsked).not.toContain(NARRATION_PATH);
    await page.waitForLoadState("networkidle");
    expectOnlyOwnGets(requests, baseURL, []);
  });
});
