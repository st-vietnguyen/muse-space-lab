import { expect, type Page, test } from "@playwright/test";

import {
  canvasOf,
  centreOf,
  chairDrawnAtRest,
  edgesOf,
  expectEdgesNear,
  faceChair,
  FRAME_TOLERANCE_PX,
  NOTHING_HAPPENS_MS,
  openRoom,
  type ScreenRect,
  startInRoom,
} from "./gallery-support.js";
import {
  boxOf,
  CAPTION_1,
  closeIntoMove,
  closeWithButton,
  dialogOf,
  finishAnimations,
  heldAnimationsOf,
  holdAnimations,
  pictureBoxOf,
  type ScreenBox,
  seekAnimations,
} from "./support.js";

// Spec 007 FR-004, FR-009, SC-001 with classic scrollbars, which take their width from the page; Playwright's headless
// Chromium hides them unless told not to (`--hide-scrollbars`). In a window where the page scrolls, the room behind the
// player stays in its place when a story opens and when it closes, and the story's picture starts on the artwork as
// the room draws it then and ends on it as the room draws it once the player is gone. Browser options can be set only
// at the top of a file.
/** A window in which the sample's page is taller than the window, so that it scrolls. */
const PAGE_SCROLLS_WINDOW = { width: 1280, height: 640 };
/** A window as wide, in which the sample's page fits, so that it does not scroll. */
const PAGE_FITS_WINDOW = { width: 1280, height: 900 };

test.use({
  launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
  viewport: PAGE_SCROLLS_WINDOW,
});

/** The page's scrollbar: how wide it is, and whether the page is taller than the window, so that it scrolls. */
function scrollbarOf(page: Page): Promise<{ width: number; isPageScrolling: boolean }> {
  return page.evaluate(() => ({
    width: window.innerWidth - document.documentElement.clientWidth,
    isPageScrolling: document.documentElement.scrollHeight > document.documentElement.clientHeight,
  }));
}

/** Whether the page scrolls, and whether its scrollbar takes a width. */
async function scrollingOf(page: Page): Promise<{ isPageScrolling: boolean; hasScrollbarWidth: boolean }> {
  const { width, isPageScrolling } = await scrollbarOf(page);
  return { isPageScrolling, hasScrollbarWidth: width > 0 };
}

/** Where the room draws `frame`, read while its 3D view had the box `from`, once the view has the box `to`. */
function frameMovedWith(frame: ScreenRect, from: ScreenBox, to: ScreenBox): ScreenRect {
  const across = to.x - from.x;
  const down = to.y - from.y;
  return { left: frame.left + across, right: frame.right + across, top: frame.top + down, bottom: frame.bottom + down };
}

test.describe("A story in the room with classic scrollbars", () => {
  test("should keep the room in its place while the story opens and closes, and start and end the picture's moves on the artwork as the room draws it, in a window where the page scrolls", async ({
    page,
  }) => {
    await holdAnimations(page);
    await openRoom(page);
    const frame = await faceChair(page);
    const scrollbar = await scrollbarOf(page);
    // Without a scrollbar of some width on a page that scrolls, the checks below would hold whatever the page does.
    expect(scrollbar.isPageScrolling).toBe(true);
    expect(scrollbar.width).toBeGreaterThan(0);
    // The 3D view's box, read without scrolling it into view (`canvasBoxOf` would scroll it).
    const stage = await boxOf(canvasOf(page));

    await startInRoom(page);
    await heldAnimationsOf(page);

    const stageWhileOpening = await boxOf(canvasOf(page));
    expectEdgesNear(
      edgesOf(await pictureBoxOf(page, centreOf(frame))),
      frameMovedWith(frame, stage, stageWhileOpening),
      FRAME_TOLERANCE_PX,
    );
    expect(stageWhileOpening).toEqual(stage);

    await finishAnimations(page);
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await closeIntoMove(page, closeWithButton);
    await seekAnimations(page, 1);
    const end = await pictureBoxOf(page, centreOf(frame));
    const stageWhileClosing = await boxOf(canvasOf(page));
    await finishAnimations(page);
    await expect(dialogOf(page)).toHaveCount(0);

    const stageAfter = await boxOf(canvasOf(page));
    expectEdgesNear(edgesOf(end), frameMovedWith(frame, stage, stageAfter), FRAME_TOLERANCE_PX);
    expect(stageWhileClosing).toEqual(stage);
    expect(stageAfter).toEqual(stage);
  });

  // The story's edge "Given I resized the window during the story, When it closes, Then the picture arrives on the frame
  // the room has for the new window": a resize by which the page starts or stops scrolling brings its scrollbar back or
  // takes it away. The room stays where it was during the story once the player is gone, and the closing move ends on
  // the artwork as the room draws it then.
  for (const { opensIn, resizedTo, change } of [
    { opensIn: PAGE_SCROLLS_WINDOW, resizedTo: PAGE_FITS_WINDOW, change: "no longer scrolls" },
    { opensIn: PAGE_FITS_WINDOW, resizedTo: PAGE_SCROLLS_WINDOW, change: "starts to scroll" },
  ]) {
    const isScrollingBefore = opensIn === PAGE_SCROLLS_WINDOW;

    test(`should keep the room where it was during the story after the close, and end the picture's closing move on the artwork as the room draws it then, when a resize during the story makes the page that ${change}`, async ({
      page,
    }) => {
      await page.setViewportSize(opensIn);
      await holdAnimations(page);
      await openRoom(page);
      await faceChair(page);
      // Without a page that starts or stops scrolling, with a scrollbar of some width, the checks below would hold
      // whatever the page does.
      expect(await scrollingOf(page)).toEqual({
        isPageScrolling: isScrollingBefore,
        hasScrollbarWidth: isScrollingBefore,
      });

      await startInRoom(page);
      await heldAnimationsOf(page);
      await finishAnimations(page);
      await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
      await page.setViewportSize(resizedTo);
      await page.waitForTimeout(NOTHING_HAPPENS_MS);
      // The 3D view's box, read without scrolling it into view (`canvasBoxOf` would scroll it).
      const stageWhileOpen = await boxOf(canvasOf(page));

      await closeIntoMove(page, closeWithButton);
      await seekAnimations(page, 1);
      const end = await pictureBoxOf(page, centreOf(edgesOf(stageWhileOpen)));
      await finishAnimations(page);
      await expect(dialogOf(page)).toHaveCount(0);

      expect(await scrollingOf(page)).toEqual({
        isPageScrolling: !isScrollingBefore,
        hasScrollbarWidth: !isScrollingBefore,
      });
      const stageAfter = await boxOf(canvasOf(page));
      // `chairDrawnAtRest` brings the 3D view into view first, which can scroll the page.
      const frameAfter = await chairDrawnAtRest(page);
      const stageWhereDrawn = await boxOf(canvasOf(page));
      expectEdgesNear(edgesOf(end), frameMovedWith(frameAfter, stageWhereDrawn, stageAfter), FRAME_TOLERANCE_PX);
      expect(stageAfter).toEqual(stageWhileOpen);
    });
  }
});
