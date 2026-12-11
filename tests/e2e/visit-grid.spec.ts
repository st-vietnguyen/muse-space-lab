import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  canvasOf,
  coloursAt,
  controlOf,
  expectGalleryFailedAboveGrid,
  galleryOf,
  HARBOUR_GALLERY_URL,
  LOADING_GALLERY,
  NEXT_ARTWORK,
  NOTHING_HAPPENS_MS,
  PEARS_GALLERY_URL,
  statusOf,
  viewingInSample,
  WHOLE_ROOM,
} from "./gallery-support.js";
import {
  CAPTION_1,
  dialogOf,
  enterExhibition,
  expectFocusOutline,
  expectImageLoaded,
  expectPressed,
  goToPage,
  GRID_VIEW,
  gridOf,
  holdBack,
  openPage,
  playerStatusOf,
  progressOf,
  reducedMotionOf,
  ROOM_VIEW,
  sample,
  serveSnapshot,
  showGrid,
  START,
  switchOf,
  switchPressed,
  tabTo,
} from "./support.js";

// Spec 007 FR-012 to FR-016, FR-028, FR-030; AC-04. The page shows one of two views: the room view, or the grid view, a
// region "Artworks" that lists the artworks. "Grid view" and "3D room" switch between them. The page's own Reduced
// Motion control (FR-017) is offered in both: in the grid view it stands in the region "Artworks", after "3D room" and
// before the list. The request check of the grid view (FR-031, AC-11) is in `exhibition-page.spec.ts`, whose tests of
// the requests show the grid.

const PEARS_STORY_SIZE_URL = "**/snapshots/media/three-pears.svg";
/** The colour of the story player's background (`--player-background`). */
const PLAYER_BLACK = { red: 0, green: 0, blue: 0 };

test.use({ viewport: { width: 1280, height: 720 } });

const [chair, harbour, pears] = sample.artworks;
if (chair === undefined || harbour === undefined || pears === undefined)
  throw new Error("The sample has no 3 artworks");
/** The sample with the first artwork's story given to the third as well: a grid with two Start Story controls. */
const TWO_STORIES = { ...sample, artworks: [chair, harbour, { ...pears, story: chair.story }] };

function itemsOf(page: Page): Locator {
  return gridOf(page).getByRole("listitem");
}

/** The Start Story control of the grid's item at `index`, in the snapshot's order. */
function startOf(page: Page, index: number): Locator {
  return itemsOf(page).nth(index).getByRole("button", START);
}

/** The region's height and where the "Grid view" control and the status are, on the page. */
async function roomLayoutOf(page: Page): Promise<{ regionHeight: number; switchTop: number; statusTop: number }> {
  const [region, gridSwitch, status] = await Promise.all([
    galleryOf(page).boundingBox(),
    switchOf(page, GRID_VIEW).boundingBox(),
    statusOf(page).boundingBox(),
  ]);
  if (region === null || gridSwitch === null || status === null) throw new Error("The room view has no box");
  return { regionHeight: region.height, switchTop: gridSwitch.y, statusTop: status.y };
}

test.describe("the room view and the switch to the grid", () => {
  test("should open in the room view with no artwork heading, no artwork image and no list, and offer Grid view", async ({
    page,
  }) => {
    await openPage(page);

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expect(canvasOf(page)).toHaveCount(1);
    await expect(switchOf(page, GRID_VIEW)).toBeVisible();
    await expect(gridOf(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 2 })).toHaveCount(0);
    await expect(page.getByRole("img")).toHaveCount(0);
    await expect(page.getByRole("list")).toHaveCount(0);
  });

  test("should offer Grid view while a gallery image is held back, and show the grid with it", async ({ page }) => {
    await holdBack(page, PEARS_GALLERY_URL);
    await goToPage(page);
    await enterExhibition(page);
    await expect(statusOf(page)).toHaveText(LOADING_GALLERY);

    await switchOf(page, GRID_VIEW).click();

    await expect(gridOf(page)).toBeVisible();
    await expect(itemsOf(page)).toHaveCount(sample.artworks.length);
    await expect(galleryOf(page)).toHaveCount(0);
    await expect(switchOf(page, ROOM_VIEW)).toBeVisible();
  });

  test("should replace the room by the grid after Grid view: each artwork in the snapshot's order with its loaded gallery image, its title as a heading and Start Story only with a story, and the focus on 3D room", async ({
    page,
  }) => {
    await openPage(page);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await switchOf(page, GRID_VIEW).click();

    await expect(canvasOf(page)).toHaveCount(0);
    await expect(galleryOf(page)).toHaveCount(0);
    await expect(itemsOf(page)).toHaveCount(sample.artworks.length);
    for (const [index, artwork] of sample.artworks.entries()) {
      const item = itemsOf(page).nth(index);
      await expect(item.getByRole("heading", { level: 2 })).toHaveText(artwork.title);
      await expectImageLoaded(item, artwork.title, true);
      const image = item.getByRole("img", { name: artwork.title, exact: true });
      const source = await image.evaluate((element) => (element as HTMLImageElement).currentSrc);
      expect(new URL(source).pathname).toBe(artwork.galleryImage.url);
      await expect(item.getByRole("button", START)).toHaveCount("story" in artwork ? 1 : 0);
    }
    await expect(switchOf(page, ROOM_VIEW)).toBeFocused();
  });

  test("should show the room again at the whole room after 3D room, also after an artwork was viewed, with the focus on Grid view", async ({
    page,
  }) => {
    await openPage(page);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await controlOf(page, NEXT_ARTWORK).click();
    await expect(statusOf(page)).toHaveText(viewingInSample("harbour-at-dawn"));
    await switchOf(page, GRID_VIEW).click();
    await expect(gridOf(page)).toBeVisible();

    await switchOf(page, ROOM_VIEW).click();

    await expect(gridOf(page)).toHaveCount(0);
    await expect(canvasOf(page)).toHaveCount(1);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expect(switchOf(page, GRID_VIEW)).toBeFocused();
  });
});

test.describe("the page's Reduced motion control in the grid view", () => {
  test("should be offered in the grid region, follow the system setting there, keep a choice made in the grid back in the room, and show the room's choice in the grid", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openPage(page);
    await showGrid(page);
    const inGrid = reducedMotionOf(gridOf(page));
    await expect(reducedMotionOf(page)).toHaveCount(1);
    await expectPressed(inGrid, false);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectPressed(inGrid, true);
    await switchPressed(inGrid, false);

    await switchOf(page, ROOM_VIEW).click();
    const inRoom = reducedMotionOf(galleryOf(page));
    await expectPressed(inRoom, false);
    await switchPressed(inRoom, true);

    await switchOf(page, GRID_VIEW).click();
    await expectPressed(inGrid, true);
  });
});

test.describe("the grid view with the keyboard", () => {
  test("should reach 3D room, Reduced motion and each Start Story with Tab in the order shown, each outlined, and work the switches, Reduced motion and each Start Story with Enter and Space", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await serveSnapshot(page, TWO_STORIES);
    await openPage(page);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await tabTo(page, switchOf(page, GRID_VIEW));
    await expectFocusOutline(switchOf(page, GRID_VIEW));
    await page.keyboard.press("Enter");
    await expect(gridOf(page)).toBeVisible();
    await expect(switchOf(page, ROOM_VIEW)).toBeFocused();
    await expectFocusOutline(switchOf(page, ROOM_VIEW));
    await page.keyboard.press("Space");
    await expect(canvasOf(page)).toHaveCount(1);
    await expect(switchOf(page, GRID_VIEW)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(switchOf(page, ROOM_VIEW)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(canvasOf(page)).toHaveCount(1);
    await expect(switchOf(page, GRID_VIEW)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(switchOf(page, ROOM_VIEW)).toBeFocused();

    const reducedMotion = reducedMotionOf(gridOf(page));
    for (const control of [reducedMotion, startOf(page, 0), startOf(page, 2)]) {
      await page.keyboard.press("Tab");
      await expect(control).toBeFocused();
      await expectFocusOutline(control);
    }
    await reducedMotion.focus();
    await page.keyboard.press("Space");
    await expectPressed(reducedMotion, true);
    await page.keyboard.press("Enter");
    await expectPressed(reducedMotion, false);

    for (const index of [0, 2]) {
      for (const key of ["Enter", "Space"]) {
        await startOf(page, index).focus();
        await page.keyboard.press(key);
        await expect(dialogOf(page)).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialogOf(page)).toHaveCount(0);
      }
    }
  });
});

test.describe("a story from the grid view", () => {
  test("should open at once on the player's black with no running animation, play, and show the grid with the focus on its Start Story after Close", async ({
    page,
  }) => {
    await serveSnapshot(page, TWO_STORIES);
    const release = await holdBack(page, PEARS_STORY_SIZE_URL);
    await openPage(page);
    await showGrid(page);

    await startOf(page, 2).click();

    await expect(playerStatusOf(page)).toHaveText("Loading story…");
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect(await coloursAt(page, [{ x: 1, y: 1 }])).toEqual([PLAYER_BLACK]);

    release();

    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);

    await dialogOf(page).getByRole("button", { name: "Close" }).click();

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(gridOf(page)).toBeVisible();
    await expect(canvasOf(page)).toHaveCount(0);
    await expect(startOf(page, 2)).toBeFocused();
  });
});

test.describe("the grid view instead of the room", () => {
  test("should show the grid with The 3D gallery cannot be shown above it, no canvas and no 3D room when a gallery image is answered with status 500", async ({
    page,
  }) => {
    await page.route(HARBOUR_GALLERY_URL, (route) => route.fulfill({ status: 500, body: "" }));

    await goToPage(page);

    await expectGalleryFailedAboveGrid(page);
    await expect(itemsOf(page)).toHaveCount(sample.artworks.length);
    await expect(canvasOf(page)).toHaveCount(0);
    await expect(switchOf(page, ROOM_VIEW)).toHaveCount(0);
    await expect(switchOf(page, GRID_VIEW)).toHaveCount(0);
    // Spec 007 FR-017: the page's Reduced Motion control is offered in the grid view after a failure too.
    await expect(reducedMotionOf(gridOf(page))).toHaveCount(1);
  });

  test("should move the keyboard focus to the region Artworks when a gallery image held back while the focus is on Grid view is answered with status 500", async ({
    page,
  }) => {
    const release = await holdBack(page, HARBOUR_GALLERY_URL, (route) => route.fulfill({ status: 500, body: "" }));
    await goToPage(page);
    await enterExhibition(page);
    await expect(statusOf(page)).toHaveText(LOADING_GALLERY);
    await tabTo(page, switchOf(page, GRID_VIEW));

    release();

    await expectGalleryFailedAboveGrid(page);
    await expect(gridOf(page)).toBeFocused();
  });

  // FR-013's other half, added after the code of T011: the grid takes the focus only from a room that had it, also after
  // the intro gave the room the focus (FR-021). Outside the room's region the page has no control in the room view (its
  // switch and its Reduced Motion control stand in the region), so a click on the page's heading leaves the focus on no
  // element.
  test("should leave the keyboard focus on no element when a gallery image held back after the focus left the room's region is answered with status 500", async ({
    page,
  }) => {
    const isNothingFocused = () => page.evaluate(() => document.activeElement === document.body);
    const release = await holdBack(page, HARBOUR_GALLERY_URL, (route) => route.fulfill({ status: 500, body: "" }));
    await goToPage(page);
    await enterExhibition(page);
    await expect(statusOf(page)).toHaveText(LOADING_GALLERY);
    await expect(galleryOf(page)).toBeFocused();
    await page.getByRole("heading", { level: 1 }).click();
    expect(await isNothingFocused()).toBe(true);

    release();

    await expectGalleryFailedAboveGrid(page);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await expect(gridOf(page)).not.toBeFocused();
    expect(await isNothingFocused()).toBe(true);
  });

  test("should say This exhibition has no artworks in the grid view of a snapshot without artworks", async ({
    page,
  }) => {
    await serveSnapshot(page, { ...sample, artworks: [] });
    await goToPage(page);
    await enterExhibition(page);

    await switchOf(page, GRID_VIEW).click();

    await expect(gridOf(page).getByText("This exhibition has no artworks")).toBeVisible();
    await expect(itemsOf(page)).toHaveCount(0);
  });
});

test.describe("the room view's height", () => {
  for (const size of [null, { width: 1100, height: 300 }]) {
    test(`should keep the room view's height and the places of Grid view and the status from Loading gallery… to the shown room ${size === null ? "at 1280 x 720" : "after a resize to 1100 x 300"}`, async ({
      page,
    }) => {
      const release = await holdBack(page, PEARS_GALLERY_URL);
      await goToPage(page);
      await expect(statusOf(page)).toHaveText(LOADING_GALLERY);
      await expect(switchOf(page, GRID_VIEW)).toBeVisible();
      if (size !== null) await page.setViewportSize(size);
      const whileLoading = await roomLayoutOf(page);

      release();

      await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
      await expect(canvasOf(page)).toHaveCount(1);
      expect(await roomLayoutOf(page)).toEqual(whileLoading);
    });
  }
});
