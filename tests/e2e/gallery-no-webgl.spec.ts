import { expect, test } from "@playwright/test";

import { canvasOf, expectGalleryFailedAboveGrid, expectList, expectStoryPlays } from "./gallery-support.js";
import {
  enterExhibition,
  goToPage,
  GRID_HINT,
  gridOf,
  introOf,
  openPage,
  reducedMotionOf,
  ROOM_HINT,
  ROOM_VIEW,
  switchOf,
} from "./support.js";

// Spec 006 FR-015, spec 007 FR-013: a browser that cannot draw 3D. Browser options can be set only at the top of a file.
test.use({ launchOptions: { args: ["--disable-webgl"] } });

test.describe("3D gallery without WebGL", () => {
  test("should open in the grid view with The 3D gallery cannot be shown above it, no canvas, no 3D room and no page error, and play the story from it", async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    await openPage(page);
    // Read at once, without waiting: the page shows the grid as its first view, not after a room view.
    expect(await gridOf(page).isVisible()).toBe(true);

    const contexts = await page.evaluate(() =>
      ["webgl2", "webgl"].map((kind) => document.createElement("canvas").getContext(kind) !== null),
    );
    expect(contexts).toEqual([false, false]);
    await expectGalleryFailedAboveGrid(page);
    await expect(canvasOf(page)).toHaveCount(0);
    await expect(switchOf(page, ROOM_VIEW)).toHaveCount(0);
    // Spec 007 FR-017: the page's Reduced Motion control is offered in the grid view without WebGL too.
    await expect(reducedMotionOf(gridOf(page))).toHaveCount(1);
    await expectList(page);
    await expectStoryPlays(page);
    expect(pageErrors).toEqual([]);
  });

  // Spec 007 FR-020, FR-021: the intro over the grid view names what to do there, and gives the focus to the grid.
  test("should show the grid view's hint in the intro and move the focus to the region Artworks after Enter exhibition", async ({
    page,
  }) => {
    await goToPage(page);

    await expect(introOf(page)).toBeVisible();
    await expect(introOf(page).getByText(GRID_HINT, { exact: true })).toBeVisible();
    await expect(introOf(page).getByText(ROOM_HINT, { exact: true })).toHaveCount(0);
    await expect(gridOf(page)).toHaveCount(1);

    await enterExhibition(page);

    await expect(introOf(page)).toHaveCount(0);
    await expect(gridOf(page)).toBeFocused();
  });
});
