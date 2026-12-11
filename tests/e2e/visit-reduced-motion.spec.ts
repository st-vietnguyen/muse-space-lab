import { expect, type Locator, type Page, test } from "@playwright/test";

import { MOVE_MS } from "../../packages/gallery-engine/src/camera-move.js";
import {
  busyChanges,
  busyFor,
  busyStates,
  canvasBoxOf,
  clickInOverview,
  colourOf,
  coloursAt,
  controlOf,
  expectMiddleColour,
  FRAME_MARGIN_MS,
  galleryOf,
  hungOf,
  isSamePicture,
  LOADING_GALLERY,
  middleOf,
  moveBy,
  NEXT_ARTWORK,
  NOTHING_HAPPENS_MS,
  overviewOf,
  PEARS_GALLERY_URL,
  pictureOf,
  PREVIOUS_ARTWORK,
  recordBusy,
  screenPointOf,
  statusOf,
  viewingInSample,
  VISIT_ORDER,
  WHOLE_ROOM,
  WHOLE_ROOM_CONTROL,
} from "./gallery-support.js";
import {
  collectRequests,
  countFrames,
  dialogOf,
  enterExhibition,
  expectFirstStillAt,
  expectFocusOutline,
  expectNoFramesFor,
  expectOnlyOwnGets,
  expectPressed,
  goToPage,
  gridOf,
  holdBack,
  openPage,
  openStory,
  pauseAt,
  reducedMotionOf,
  SAMPLE_STORY_SIZE_IMAGES,
  showGrid,
  switchPressed,
  type SystemSetting,
  tabTo,
  toolOf,
} from "./support.js";

// Spec 007 FR-017, FR-018 (the camera), FR-028, FR-031; AC-08. The page's own Reduced Motion state and its control, a
// button "Reduced motion" whose `aria-pressed` says whether Reduced Motion is on; with it on, every change of view is
// a cut: the next picture drawn has the goal's pose, and the 3D view is never marked busy. Where a story is open, the
// page's control is found in the grid's region and the player's in the dialog.

type Artwork = (typeof VISIT_ORDER)[number];

const [FIRST_ARTWORK, SECOND_ARTWORK, THIRD_ARTWORK] = VISIT_ORDER;

test.use({ viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
  await countFrames(page);
});

/**
 * Sets the system's motion setting, opens the sample and waits until the room is drawn in the overview (the back
 * wall's artwork at its place); gives the overview's picture.
 */
async function openRoomWith(page: Page, setting: SystemSetting): Promise<Uint8Array> {
  await page.emulateMedia({ reducedMotion: setting });
  await openPage(page);
  await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
  await expect(async () => {
    const view = await overviewOf(page);
    const [colour] = await coloursAt(page, [screenPointOf(view, hungOf(SECOND_ARTWORK).center)]);
    expect(colour).toEqual(colourOf(SECOND_ARTWORK).middle);
  }).toPass({ timeout: 5000 });
  await recordBusy(page);
  return pictureOf(page);
}

/**
 * Does `action` and checks that it was a cut to a sample's artwork: the status names it and the first reading of the
 * canvas's middle after that shows its colour, with no change of the 3D view's busy state.
 */
async function expectCutTo(page: Page, action: () => Promise<void>, artworkId: Artwork): Promise<void> {
  const middle = middleOf(await canvasBoxOf(page));
  const earlier = (await busyChanges(page)).length;

  await action();

  await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
  expect(await coloursAt(page, [middle])).toEqual([colourOf(artworkId).middle]);
  expect((await busyChanges(page)).slice(earlier)).toEqual([]);
}

/** Like `expectCutTo`, for the whole room: the first reading of the canvas after the change is the overview's picture. */
async function expectCutToWholeRoom(page: Page, action: () => Promise<void>, overview: Uint8Array): Promise<void> {
  const earlier = (await busyChanges(page)).length;

  await action();

  await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
  expect(isSamePicture(await pictureOf(page), overview)).toBe(true);
  expect((await busyChanges(page)).slice(earlier)).toEqual([]);
}

/** Does `action` and checks that it was a move to a sample's artwork, as in spec 006: busy, then at rest on it. */
async function expectMoveTo(page: Page, action: () => Promise<void>, artworkId: Artwork): Promise<void> {
  const changes = await moveBy(page, action);

  expect(busyStates(changes)).toEqual([true, false]);
  expect(busyFor(changes)).toBeGreaterThanOrEqual(MOVE_MS - FRAME_MARGIN_MS);
  await expect(statusOf(page)).toHaveText(viewingInSample(artworkId));
  await expectMiddleColour(page, artworkId);
}

test.describe("Reduced Motion on the page, the system's setting on", () => {
  test("should cut to the goal on a click on an artwork, Next, Previous, the arrow keys and Whole room, never be busy, and request no frame after", async ({
    page,
  }) => {
    const overview = await openRoomWith(page, "reduce");

    // Each change starts from another artwork, or from the overview whose middle shows the back wall's artwork, so the
    // middle of the canvas shows the goal's colour only once the camera has the goal's pose.
    await expectCutTo(page, () => clickInOverview(page, hungOf(THIRD_ARTWORK).center), THIRD_ARTWORK);
    await expectCutTo(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);
    await expectCutTo(page, () => controlOf(page, PREVIOUS_ARTWORK).click(), THIRD_ARTWORK);
    await galleryOf(page).focus();
    await expectCutTo(page, () => page.keyboard.press("ArrowLeft"), SECOND_ARTWORK);
    await expectCutTo(page, () => page.keyboard.press("ArrowRight"), THIRD_ARTWORK);
    await expectCutToWholeRoom(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click(), overview);

    expect(await busyChanges(page)).toEqual([]);
    await expectNoFramesFor(page, 1000);
  });
});

test.describe("The page's Reduced motion control", () => {
  // Not pressed with the system setting off: the test below starts there.
  test("should be pressed when the page opens with the system setting reduce", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });

    await openPage(page);

    await expectPressed(reducedMotionOf(page), true);
  });

  test("should follow the system setting while the page is open until the Visitor uses it, and keep the Visitor's choice after", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openPage(page);
    await expectPressed(reducedMotionOf(page), false);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectPressed(reducedMotionOf(page), true);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expectPressed(reducedMotionOf(page), false);

    await switchPressed(reducedMotionOf(page), true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await expectPressed(reducedMotionOf(page), true);

    await switchPressed(reducedMotionOf(page), false);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await expectPressed(reducedMotionOf(page), false);
  });

  test("should make the next change of view a cut once switched on with the system setting off, and a move again once switched off", async ({
    page,
  }) => {
    await openRoomWith(page, "no-preference");

    await switchPressed(reducedMotionOf(page), true);
    await expectCutTo(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);

    await switchPressed(reducedMotionOf(page), false);
    await expectMoveTo(page, () => controlOf(page, NEXT_ARTWORK).click(), SECOND_ARTWORK);
  });

  test("should make the next change of view a move once switched off with the system setting reduce", async ({
    page,
  }) => {
    await openRoomWith(page, "reduce");

    await switchPressed(reducedMotionOf(page), false);

    await expectMoveTo(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);
  });

  test("should let a running move finish when the system setting is switched on during it, and cut on the change after it", async ({
    page,
  }) => {
    await openRoomWith(page, "no-preference");

    await expectMoveTo(
      page,
      async () => {
        await controlOf(page, NEXT_ARTWORK).click();
        await expect(galleryOf(page)).toHaveAttribute("aria-busy", "true");
        await page.emulateMedia({ reducedMotion: "reduce" });
      },
      FIRST_ARTWORK,
    );
    await expectPressed(reducedMotionOf(page), true);

    await expectCutTo(page, () => controlOf(page, NEXT_ARTWORK).click(), SECOND_ARTWORK);
  });

  test("should cut to a new view chosen during a move once the system setting is switched on, and end the move then", async ({
    page,
  }) => {
    await openRoomWith(page, "no-preference");
    const middle = middleOf(await canvasBoxOf(page));
    const earlier = (await busyChanges(page)).length;
    await controlOf(page, PREVIOUS_ARTWORK).click();
    await expect(galleryOf(page)).toHaveAttribute("aria-busy", "true");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectPressed(reducedMotionOf(page), true);
    // Still under way, so the new view below is chosen during the move.
    expect(await galleryOf(page).getAttribute("aria-busy")).toBe("true");

    // From the third artwork Next goes to the first; neither the start, the overview with the back wall's artwork in
    // its middle, nor the way to the third shows the first in the middle, so only a cut does at the first reading.
    await controlOf(page, NEXT_ARTWORK).click();

    await expect(statusOf(page)).toHaveText(viewingInSample(FIRST_ARTWORK));
    expect(await coloursAt(page, [middle])).toEqual([colourOf(FIRST_ARTWORK).middle]);
    await expect(galleryOf(page)).toHaveAttribute("aria-busy", "false");
    const changes = (await busyChanges(page)).slice(earlier);
    expect(busyStates(changes)).toEqual([true, false]);
    // A move carried on to the new view would be busy for MOVE_MS at least.
    expect(busyFor(changes)).toBeLessThan(MOVE_MS - FRAME_MARGIN_MS);
  });

  test("should be reached with Tab, show a focus outline, and switch with Space and Enter", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openPage(page);
    const control = reducedMotionOf(page);

    await tabTo(page, control);
    await expectFocusOutline(control);

    await page.keyboard.press("Space");
    await expectPressed(reducedMotionOf(page), true);
    await expect(control).toBeFocused();

    await page.keyboard.press("Enter");
    await expectPressed(reducedMotionOf(page), false);
    await expect(control).toBeFocused();
  });

  test("should be offered and work while the room loads, and keep the choice once the room is shown", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const release = await holdBack(page, PEARS_GALLERY_URL);
    await goToPage(page);
    await enterExhibition(page);
    await expect(statusOf(page)).toHaveText(LOADING_GALLERY);

    await expect(reducedMotionOf(page)).toBeVisible();
    await expectPressed(reducedMotionOf(page), false);
    await switchPressed(reducedMotionOf(page), true);
    release();

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectPressed(reducedMotionOf(page), true);
  });

  test("should make only GET requests to the page's own site and none for a story-size image while the control is used and the view cuts", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);
    const overview = await openRoomWith(page, "no-preference");

    await switchPressed(reducedMotionOf(page), true);
    await expectCutTo(page, () => controlOf(page, NEXT_ARTWORK).click(), FIRST_ARTWORK);
    await expectCutToWholeRoom(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click(), overview);
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(requests, baseURL, SAMPLE_STORY_SIZE_IMAGES);
  });
});

// Spec 007 FR-019: a story opens with the page's Reduced Motion state as the player's starting state; a change in the
// player lasts for that opening. Stories open from the grid (T008); the window has the size of the stills' helpers.
test.describe("A story opened with the page's Reduced Motion state", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  const pageControlOf = (page: Page): Locator => reducedMotionOf(gridOf(page));
  const playerControlOf = (page: Page): Locator => reducedMotionOf(dialogOf(page));

  /** Sets the system's motion setting, opens the sample and shows the grid with the page's control in it. */
  async function openGridWith(page: Page, setting: SystemSetting): Promise<void> {
    await page.emulateMedia({ reducedMotion: setting });
    await openPage(page);
    await showGrid(page);
  }

  test("should open the story with the player's control pressed and scene 1's still once the page's control is on, and again after it was switched off in the player", async ({
    page,
  }) => {
    await openGridWith(page, "no-preference");
    await switchPressed(pageControlOf(page), true);

    await openStory(page);

    await expectPressed(playerControlOf(page), true);
    await pauseAt(page, 0);
    await expectFirstStillAt(page, 0);
    await expectFirstStillAt(page, 500);

    await switchPressed(playerControlOf(page), false);
    await toolOf(page, "Close").click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expectPressed(pageControlOf(page), true);

    await openStory(page);

    await expectPressed(playerControlOf(page), true);
  });

  test("should open the story following the system setting and its changes when the Visitor made no choice on the page", async ({
    page,
  }) => {
    await openGridWith(page, "reduce");
    await expectPressed(pageControlOf(page), true);

    await openStory(page);

    await expectPressed(playerControlOf(page), true);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expectPressed(playerControlOf(page), false);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectPressed(playerControlOf(page), true);
  });

  test("should open the story with the player's control not pressed, whatever the system setting does, once the page's control is switched off with the system setting reduce", async ({
    page,
  }) => {
    await openGridWith(page, "reduce");
    await switchPressed(pageControlOf(page), false);

    await openStory(page);

    await expectPressed(playerControlOf(page), false);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await expectPressed(playerControlOf(page), false);
  });
});
