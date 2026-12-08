import { expect, test } from "@playwright/test";

import { canvasOf, expectList, expectStoryPlays, GALLERY_FAILED, statusOf } from "./gallery-support.js";
import { openPage } from "./support.js";

// Spec 006 FR-015: a browser that cannot draw 3D. Browser options can be set only at the top of a file.
test.use({ launchOptions: { args: ["--disable-webgl"] } });

test.describe("3D gallery without WebGL", () => {
  test("should show The 3D gallery cannot be shown, no canvas and no page error, and keep the list and the story", async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    await openPage(page);

    const contexts = await page.evaluate(() =>
      ["webgl2", "webgl"].map((kind) => document.createElement("canvas").getContext(kind) !== null),
    );
    expect(contexts).toEqual([false, false]);
    await expect(statusOf(page)).toHaveText(GALLERY_FAILED);
    await expect(statusOf(page)).toBeVisible();
    await expect(canvasOf(page)).toHaveCount(0);
    await expectList(page);
    await expectStoryPlays(page);
    expect(pageErrors).toEqual([]);
  });
});
