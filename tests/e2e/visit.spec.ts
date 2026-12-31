import { expect, test } from "@playwright/test";

import {
  busyStates,
  canvasOf,
  clickInOverview,
  controlOf,
  expectCutTo,
  expectOverviewDrawn,
  galleryOf,
  hungOf,
  isSamePicture,
  moveBy,
  NEXT_ARTWORK,
  NOTHING_HAPPENS_MS,
  pictureOf,
  recordBusy,
  statusOf,
  viewingInSample,
  VISIT_ORDER,
  WHOLE_ROOM,
} from "./gallery-support.js";
import {
  animationsMade,
  ARTWORK_SOURCE,
  CAPTION_1,
  CAPTION_2,
  collectRequests,
  dialogOf,
  enterExhibition,
  expectNoAnimation,
  expectOnlyOwnGets,
  expectPressed,
  finishAnimations,
  goToPage,
  GRID_VIEW,
  gridOf,
  heldAnimationsOf,
  holdAnimations,
  introOf,
  LAST_CAPTION,
  pauseAt,
  PICTURE_MOVE_MS,
  progressOf,
  reducedMotionOf,
  ROOM_VIEW,
  SAMPLE_STORY_SIZE_IMAGES,
  SECOND_SCENE_MS,
  sliderOf,
  START,
  switchOf,
  switchPressed,
  toolOf,
} from "./support.js";

// Spec 007 FR-031, FR-032; SC-003, SC-004; AC-04, AC-08, AC-11, AC-14. The whole visit in one run (HLD §13.3,
// workflows 7 to 11): the intro, a story from the room with its opening and closing moves, the grid view and a story
// played to its end there, and the page's Reduced Motion back in the room, where an artwork is reached by a cut and its
// story opens without a move. Each step has its own detailed tests in the `visit-*.spec.ts` and `story-*.spec.ts`
// files; this one checks that they work one after the other on one page. The moves' animations are held at their start
// by `holdAnimations` and let end by the test, so the scenario does not wait on them.

const [FIRST_ARTWORK, CHAIR] = VISIT_ORDER;
/** A time 1.5 s before the sample story's end (65 000 ms), in its last scene. */
const NEAR_THE_END_MS = 63_500;
/** How long the story played from `NEAR_THE_END_MS` may take to reach its end and close. */
const END_REACHED_WITHIN_MS = 5000;
/** The story-size images of the sample's artworks other than the chair, whose stories are never started here. */
const UNSTARTED_STORY_SIZE_IMAGES = SAMPLE_STORY_SIZE_IMAGES.filter((url) => url !== ARTWORK_SOURCE);

test.use({ viewport: { width: 1280, height: 720 } });

test.describe("the whole visit", () => {
  test("should take the Visitor from the intro through a story in the room, the grid view and a story played to its end, to a story opened without a move under Reduced Motion, with only GET requests to the own site", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    await holdAnimations(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const requests = collectRequests(page);

    // Open the sample and pass the intro.
    await goToPage(page);
    await expect(introOf(page)).toBeVisible();
    await enterExhibition(page);
    await expect(introOf(page)).toHaveCount(0);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectOverviewDrawn(page);
    await recordBusy(page);

    // Click the artwork with a story: the camera moves to it (busy, then at rest).
    const toChair = await moveBy(page, () => clickInOverview(page, hungOf(CHAIR).center));
    expect(busyStates(toChair)).toEqual([true, false]);
    await expect(statusOf(page)).toHaveText(viewingInSample(CHAIR));
    const facingChair = await pictureOf(page);

    // Start Story in the room: the opening move, then the story plays.
    await page.waitForLoadState("networkidle");
    const requestsBeforeStart = requests.length;
    const madeBeforeStart = await animationsMade(page);
    await controlOf(page, START.name).click();
    const opening = await heldAnimationsOf(page, madeBeforeStart);
    expect(opening.every((duration) => duration === PICTURE_MOVE_MS)).toBe(true);
    await finishAnimations(page);
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);

    // Pause, seek, play.
    await pauseAt(page, SECOND_SCENE_MS);
    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    expect(await progressOf(page)).toBe(SECOND_SCENE_MS);
    await toolOf(page, "Play").click();
    await expect(toolOf(page, "Pause")).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(SECOND_SCENE_MS);

    // Close: the closing move, then the room shows the same artwork as before the story.
    const madeBeforeClose = await animationsMade(page);
    await toolOf(page, "Close").click();
    const closing = await heldAnimationsOf(page, madeBeforeClose);
    expect(closing.every((duration) => duration === PICTURE_MOVE_MS)).toBe(true);
    await finishAnimations(page);
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(statusOf(page)).toHaveText(viewingInSample(CHAIR));
    await expect(controlOf(page, START.name)).toBeFocused();
    await expect(async () => {
      expect(isSamePicture(await pictureOf(page), facingChair)).toBe(true);
    }).toPass({ timeout: 5000 });

    // "Grid view", and Start Story there.
    await switchOf(page, GRID_VIEW).click();
    await expect(gridOf(page)).toBeVisible();
    await expect(canvasOf(page)).toHaveCount(0);
    const gridStart = gridOf(page).getByRole("button", START);
    await gridStart.click();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);

    // The story is left to reach its end, from its last scene: it closes and the grid is back.
    await sliderOf(page).fill(String(NEAR_THE_END_MS));
    await expect(dialogOf(page).getByText(LAST_CAPTION)).toBeVisible();
    await expect(toolOf(page, "Pause")).toBeVisible();
    await expect(dialogOf(page)).toHaveCount(0, { timeout: END_REACHED_WITHIN_MS });
    await expect(gridOf(page)).toBeVisible();
    await expect(gridStart).toBeFocused();

    // "Reduced motion" on, then "3D room".
    await switchPressed(reducedMotionOf(gridOf(page)), true);
    await switchOf(page, ROOM_VIEW).click();
    await expect(canvasOf(page)).toHaveCount(1);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectPressed(reducedMotionOf(galleryOf(page)), true);
    await expectOverviewDrawn(page);
    // The room's region is a new element after the switch: its busy state is recorded again.
    await recordBusy(page);

    // Artworks reached by a cut. Each change starts from another artwork, or from the overview whose middle shows the
    // back wall's artwork, so the middle of the canvas shows the goal's colour only once the camera has the goal's pose.
    await expectCutTo(page, () => controlOf(page, NEXT_ARTWORK).click(), { artworkId: FIRST_ARTWORK });
    await expectCutTo(page, () => controlOf(page, NEXT_ARTWORK).click(), { artworkId: CHAIR });

    // Its story opens without a move.
    const madeBeforeLastStart = await animationsMade(page);
    await controlOf(page, START.name).click();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
    await expectNoAnimation(page, madeBeforeLastStart);

    // Over the whole run: only GETs to the own site, no story-size image before the first Start Story, and none but the
    // chair's, the one whose story was started.
    await page.waitForLoadState("networkidle");
    expectOnlyOwnGets(requests, baseURL, UNSTARTED_STORY_SIZE_IMAGES);
    expectOnlyOwnGets(requests.slice(0, requestsBeforeStart), baseURL, SAMPLE_STORY_SIZE_IMAGES);
    expect(requests.map((request) => new URL(request.url()).pathname)).toContain(ARTWORK_SOURCE);
  });
});
