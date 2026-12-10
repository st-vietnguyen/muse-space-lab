import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  clickInOverview,
  coloursAt,
  controlOf,
  edgesOnScreen,
  everyColour,
  expectMiddleColour,
  galleryOf,
  HARBOUR_GALLERY_URL,
  hungOf,
  LOADING_GALLERY,
  moveBy,
  nearestColour,
  NEXT_ARTWORK,
  NOTHING_HAPPENS_MS,
  PREVIOUS_ARTWORK,
  recordBusy,
  type Rgb,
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
  type Box,
  CAPTION_1,
  collectRequests,
  countDrawCalls,
  countFrames,
  dialogOf,
  drawCalls,
  expectFocusKeptInDialog,
  expectOnlyOwnGets,
  finishAnimations,
  FIRST_PHOTO,
  goToPage,
  GRID_VIEW,
  heldAnimationsOf,
  holdAnimations,
  holdBack,
  NARRATED_PAGE,
  openPage,
  pauseAt,
  playerStatusOf,
  progressOf,
  readSound,
  reducedMotionOf,
  SAMPLE_STORY_SIZE_IMAGES,
  seekAnimations,
  shownPicturesOf,
  sliderOf,
  START,
  switchPressed,
  TITLE,
  toolOf,
} from "./support.js";

// Spec 007 FR-001, FR-002, FR-004, FR-005, FR-006, FR-018 (a story), FR-031; SC-001, SC-002; AC-11. Start Story in the
// room, the dimmed and paused room behind the player, and the opening move: the story-size picture goes from the
// artwork's frame to the story's first place, and the story starts after it. A story still closes at once (T010 adds
// the closing move). The move's animations are held at their start by `holdAnimations`, so a test looks at them at
// any time without waiting on real time.

const [FIRST_ARTWORK, CHAIR] = VISIT_ORDER;
/** The story-size image of the chair, the one artwork of the samples with a story. */
const CHAIR_IMAGE_URL = `**${ARTWORK_SOURCE}`;
const START_STORY = START.name;
/** Spec 007 FR-004: the opening move lasts 600 ms. */
const OPENING_MOVE_MS = 600;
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
  let drawn: ScreenRect = { left: Number.NaN, top: Number.NaN, right: Number.NaN, bottom: Number.NaN };
  await expect(async () => {
    const view = await viewOf(page, CHAIR);
    const projected = screenRectOf(view, hungOf(CHAIR));
    drawn = await edgesOnScreen(page, view, CHAIR);
    for (const side of ["left", "top", "right", "bottom"] as const) {
      expect(Math.abs(drawn[side] - projected[side])).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    }
  }).toPass({ timeout: 5000 });
  await expect(galleryOf(page)).not.toHaveAttribute("aria-busy", "true");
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
 * shown, wholly opaque and seen at the middle of the window, and gives its box.
 */
async function pictureBoxOf(page: Page): Promise<Box> {
  const pictures = await shownPicturesOf(page, [ARTWORK_SOURCE, FIRST_PHOTO], windowMiddleOf(page));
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

/** Checks that the page has no animation now and has made none since `holdAnimations`. */
async function expectNoAnimation(page: Page): Promise<void> {
  expect(await animationDurationsOf(page)).toEqual([]);
  expect(await animationsMade(page)).toBe(0);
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
