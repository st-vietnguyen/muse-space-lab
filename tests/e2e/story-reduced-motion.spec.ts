import { expect, type JSHandle, type Locator, type Page, test } from "@playwright/test";

import {
  artworkOf,
  CAPTION_1,
  dialogOf,
  expectFocusOutline,
  FIRST_PHOTO,
  GAP_LIMIT_MS,
  gapOf,
  holdBack,
  isFocused,
  NARRATED_PAGE,
  NARRATION_URL,
  openPage,
  pauseAt,
  playFrom,
  playIntoTheStall,
  progressOf,
  readSound,
  sample,
  SECOND_PHOTO,
  seekTo,
  serveNarrationInParts,
  serveTwoPhotos,
  sliderOf,
  type SoundReading,
  START,
  startStory,
  tabTo,
  toolOf,
} from "./support.js";

// Spec 005 FR-018–FR-021 (Reduced Motion in the player), AC-08, AC-14; the picture itself is tested without a
// browser (tests/story-runtime/reduced-motion.test.ts). The control is a button "Reduced motion" whose
// `aria-pressed` says whether Reduced Motion is on. A "picture" is an image of the dialog the Visitor can see: shown,
// with an opacity above 0, where its opacity is its own times its ancestors' (a layer may carry it); the upper one is
// the first in the browser's stacking order at a point both cover.

test.use({ viewport: { width: 1920, height: 1080 } });

type SystemSetting = "reduce" | "no-preference";
type Box = { x: number; y: number; width: number; height: number };
type Picture = { source: string; opacity: number; transform: string; box: Box; isAtPoint: boolean };
type Placement = { scale: number; left: number; top: number };
type Point = { x: number; y: number };

const ARTWORK_SOURCE = "/snapshots/media/the-chair-by-the-window.svg";
/** Inside the artwork's stage in both stills of a fade (the left 60% of the window beside an archival image). */
const ARTWORK_POINT = { x: 576, y: 540 };
/** The centre of the archival image's box beside the stage (`ARCHIVAL_BESIDE`). */
const ARCHIVAL_POINT = { x: 1536, y: 540 };

// What the still pictures of the sample's story (artwork 1600 × 1000; scenes of 15 000, 25 000 and 25 000 ms;
// region x 0.38, y 0.42, width 0.3, height 0.4) look like in a window of 1920 × 1080, worked out from 004 FR-010 and
// FR-013: the view fills 90% of its stage in the deciding direction, centred, kept inside a 5% margin.
/**
 * Scene 1 ends on the region, stage = the window: scale = min(0.9·1920 / (0.3·1600), 0.9·1080 / (0.4·1000)) =
 * min(3.6, 2.43) = 2.43; artwork 3888 × 2430; left = 960 − (0.38·3888 + 0.3·3888 / 2) = −1100.64;
 * top = 540 − (0.42·2430 + 0.4·2430 / 2) = −966.6 (the margin's bound too).
 */
const REGION_IN_WINDOW: Placement = { scale: 2.43, left: -1100.64, top: -966.6 };
/**
 * Scene 2 (Memory Reveal, beside) holds the region on a stage of the left 60%, 1152 × 1080: scale =
 * min(0.9·1152 / 480, 2.43) = 2.16; artwork 3456 × 2160; left = 576 − (1313.28 + 518.4) = −1255.68;
 * top = 540 − (907.2 + 432) = −799.2.
 */
const REGION_BESIDE: Placement = { scale: 2.16, left: -1255.68, top: -799.2 };
/** Scene 3 (Final Reveal), the whole artwork: scale = min(1728 / 1600, 972 / 1000) = 0.972; 1555.2 × 972 centred. */
const WHOLE_IN_WINDOW: Placement = { scale: 0.972, left: 182.4, top: 54 };
/**
 * Scene 1's region in a window of 1000 × 1200: scale = min(900 / 480, 1080 / 400) = 1.875; artwork 3000 × 1875;
 * left = 500 − (1140 + 450) = −1090, so the region runs from x 50 (the 5% margin) and is 900 px wide;
 * top = 600 − (787.5 + 375) = −562.5.
 */
const REGION_AT_1000_BY_1200: Placement = { scale: 1.875, left: -1090, top: -562.5 };
/**
 * The archival image (800 × 1000) beside, fully shown: the right 40% of the window, 768 px from x 1152; scale =
 * min(0.9·768 / 800, 0.9·1080 / 1000) = 0.864; 691.2 × 864, centred in that part.
 */
const ARCHIVAL_BESIDE: Box = { x: 1190.4, y: 108, width: 691.2, height: 864 };

const [sampleArtwork] = sample.artworks;
if (!sampleArtwork) throw new Error("the sample has no artwork");
/** The sample story's caption of each scene, from its data. */
const CAPTIONS = sampleArtwork.story.scenes.map((scene) => String(scene.caption));

const reducedMotionOf = (page: Page): Locator => toolOf(page, "Reduced motion");

/** Sets the system's motion setting, then opens the story of `path` (the sample of 004 by default). */
async function openWith(page: Page, setting: SystemSetting, path?: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: setting });
  await startStory(page, path);
}

async function expectReducedMotion(page: Page, isOn: boolean): Promise<void> {
  await expect(reducedMotionOf(page)).toHaveAttribute("aria-pressed", String(isOn));
}

/** Uses the control with the mouse and waits until it says `isOn`. */
async function switchReducedMotion(page: Page, isOn: boolean): Promise<void> {
  await reducedMotionOf(page).click({ timeout: 5000 });
  await expectReducedMotion(page, isOn);
}

type SourcedImage = { image: HTMLImageElement; source: string };

/**
 * Calls `use` with every image of the dialog whose address is one of `sources`, shown or not, with that address: path
 * and query, as the browser shows it; the handle is disposed of after. The one way this file finds an image by its
 * address.
 */
async function withImagesOf<Result>(
  page: Page,
  sources: readonly string[],
  use: (images: JSHandle<SourcedImage[]>) => Promise<Result>,
): Promise<Result> {
  const images = await dialogOf(page).evaluateHandle((dialog, sources) => {
    const sourceOf = (image: HTMLImageElement): string => {
      const url = new URL(image.src);
      return `${url.pathname}${url.search}`;
    };
    return Array.from(dialog.querySelectorAll("img"))
      .map((image) => ({ image, source: sourceOf(image) }))
      .filter(({ source }) => sources.includes(source));
  }, sources);
  try {
    return await use(images);
  } finally {
    await images.dispose();
  }
}

/**
 * The pictures of the images at `sources` the Visitor can see in the dialog, the upper one at `point` first; a picture
 * that does not reach `point` comes after those that do.
 */
async function shownPicturesOf(page: Page, sources: readonly string[], point: Point): Promise<Picture[]> {
  return withImagesOf(page, sources, (images) =>
    dialogOf(page).evaluate(
      (dialog, { images, point }) => {
        const opacityOf = (element: Element): number => {
          let opacity = 1;
          for (let node: Element | null = element; node && node !== dialog; node = node.parentElement) {
            opacity *= Number(getComputedStyle(node).opacity);
          }
          return opacity;
        };
        const stack = document.elementsFromPoint(point.x, point.y);
        const depthOf = (element: Element): number => {
          const depth = stack.indexOf(element);
          return depth === -1 ? Number.POSITIVE_INFINITY : depth;
        };
        return images
          .map(({ image, source }) => ({
            image,
            source,
            rect: image.getBoundingClientRect(),
            opacity: opacityOf(image),
          }))
          .filter(
            ({ image, rect, opacity }) =>
              rect.width > 0 && rect.height > 0 && opacity > 0 && getComputedStyle(image).visibility === "visible",
          )
          .sort((one, other) => depthOf(one.image) - depthOf(other.image))
          .map(({ image, source, rect, opacity }) => ({
            source,
            opacity,
            transform: getComputedStyle(image).transform,
            box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            isAtPoint: stack.includes(image),
          }));
      },
      { images, point },
    ),
  );
}

const shownArtworksOf = (page: Page) => shownPicturesOf(page, [ARTWORK_SOURCE], ARTWORK_POINT);
const shownArchivalsOf = (page: Page) => shownPicturesOf(page, [FIRST_PHOTO], ARCHIVAL_POINT);

/** The one artwork picture the Visitor sees outside a fade. */
async function shownArtworkOf(page: Page): Promise<Picture> {
  const pictures = await shownArtworksOf(page);
  expect(pictures).toHaveLength(1);
  const [picture] = pictures;
  if (!picture) throw new Error("no artwork picture is shown");
  return picture;
}

function placementOf(transform: string): Placement {
  const values = /^matrix\((.+)\)$/.exec(transform)?.[1]?.split(",").map(Number);
  if (values?.length !== 6) throw new Error(`not a 2D matrix: ${transform}`);
  const [scale = Number.NaN, , , , left = Number.NaN, top = Number.NaN] = values;
  return { scale, left, top };
}

const scaleOf = async (page: Page): Promise<number> => placementOf((await shownArtworkOf(page)).transform).scale;

/** The transform places the artwork as `expected`, to a thousandth of the scale and a twentieth of a pixel. */
function expectPlacement(transform: string | undefined, expected: Placement): void {
  const placement = placementOf(transform ?? "");
  expect(placement.scale).toBeCloseTo(expected.scale, 3);
  expect(placement.left).toBeCloseTo(expected.left, 1);
  expect(placement.top).toBeCloseTo(expected.top, 1);
}

/** The box is `expected` to half a pixel. */
function expectBox(box: Box | undefined, expected: Box): void {
  if (!box) throw new Error("no box");
  expect(box.x).toBeCloseTo(expected.x, 0);
  expect(box.y).toBeCloseTo(expected.y, 0);
  expect(box.width).toBeCloseTo(expected.width, 0);
  expect(box.height).toBeCloseTo(expected.height, 0);
}

/** Whether a shown artwork picture reaches the point: inside its stage, not clipped away. */
const isArtworkAt = async (page: Page, point: Point): Promise<boolean> =>
  (await shownPicturesOf(page, [ARTWORK_SOURCE], point)).some(({ isAtPoint }) => isAtPoint);

/** At `timeMs` (paused) the one picture shown is scene 1's still: the region, fully shown, no archival image. */
async function expectFirstStillAt(page: Page, timeMs: number): Promise<void> {
  await seekTo(page, timeMs);
  const pictures = await shownPicturesOf(page, [ARTWORK_SOURCE, FIRST_PHOTO], ARTWORK_POINT);
  expect(pictures).toHaveLength(1);
  expect(pictures[0]?.source).toBe(ARTWORK_SOURCE);
  expect(pictures[0]?.opacity).toBe(1);
  expectPlacement(pictures[0]?.transform, REGION_IN_WINDOW);
}

test.describe("Reduced Motion in the story player", () => {
  for (const { setting, isOn } of [
    { setting: "reduce", isOn: true },
    { setting: "no-preference", isOn: false },
  ] as const) {
    test(`should open with the Reduced motion button ${isOn ? "pressed" : "not pressed"} when the system setting is ${setting}`, async ({
      page,
    }) => {
      await openWith(page, setting);

      await expectReducedMotion(page, isOn);
    });
  }

  test("should hold scene 1 on the view it ends on at 2 000 and 12 000 ms, unlike the moving picture, without moving the story time", async ({
    page,
  }) => {
    await openWith(page, "no-preference");
    await pauseAt(page, 14999);
    const movingEnd = (await shownArtworkOf(page)).transform;
    expectPlacement(movingEnd, REGION_IN_WINDOW);
    await seekTo(page, 2000);
    const moving = (await shownArtworkOf(page)).transform;
    expect(placementOf(moving).scale).toBeLessThan(REGION_IN_WINDOW.scale - 0.1);

    await switchReducedMotion(page, true);

    await expect.poll(async () => (await shownArtworkOf(page)).transform).not.toBe(moving);
    const still = await shownArtworkOf(page);
    expectPlacement(still.transform, REGION_IN_WINDOW);
    expect(still.opacity).toBe(1);
    expect(await progressOf(page)).toBe(2000);
    await expect(toolOf(page, "Play")).toBeVisible();
    await seekTo(page, 12000);
    expect((await shownArtworkOf(page)).transform).toBe(still.transform);
  });

  test("should show scene 1's still from time 0 and at 500 ms, one picture fully shown with no fade, and again after Replay", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    await expectReducedMotion(page, true);
    await pauseAt(page, 0);

    await expectFirstStillAt(page, 0);
    await expectFirstStillAt(page, 500);

    await seekTo(page, 65000);
    await toolOf(page, "Replay").click();
    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    expect(await progressOf(page)).toBeLessThan(15000);
    await expectFirstStillAt(page, await progressOf(page));
    await expectFirstStillAt(page, 0);
    await expectFirstStillAt(page, 500);
  });

  test("should keep scene 1's still picture, fully shown, while it plays for 1 500 ms as the progress grows", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    await expectReducedMotion(page, true);
    const first = { progress: await progressOf(page), picture: await shownArtworkOf(page) };
    expect(first.progress).toBeLessThan(13000);
    expectPlacement(first.picture.transform, REGION_IN_WINDOW);
    expect(first.picture.opacity).toBe(1);

    const transforms: string[] = [];
    for (let reading = 0; reading < 5; reading += 1) {
      await page.waitForTimeout(300);
      transforms.push((await shownArtworkOf(page)).transform);
    }

    expect(transforms).toEqual(Array.from({ length: 5 }, () => first.picture.transform));
    expect(await progressOf(page)).toBeGreaterThan(first.progress + 1000);
    await expect(toolOf(page, "Pause")).toBeVisible();
  });

  test("should show the archival image fully, beside and in one box through scene 2, with the artwork clipped to the left 60%", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    await pauseAt(page, 16000);

    for (const timeMs of [16000, 20000, 39000, 39999]) {
      await seekTo(page, timeMs);
      const archivals = await shownArchivalsOf(page);
      expect(archivals).toHaveLength(1);
      expect(archivals[0]?.opacity).toBe(1);
      expectBox(archivals[0]?.box, ARCHIVAL_BESIDE);
      expectPlacement((await shownArtworkOf(page)).transform, REGION_BESIDE);
      expect(await isArtworkAt(page, { x: 1147, y: 10 })).toBe(true);
      expect(await isArtworkAt(page, { x: 1157, y: 10 })).toBe(false);
    }
  });

  test("should fade scene 2's still in over scene 1's from 15 000 ms for 1 000 ms, the pictures standing still", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    const fadeAt = async (timeMs: number) => {
      await seekTo(page, timeMs);
      return { artworks: await shownArtworksOf(page), archivals: await shownArchivalsOf(page) };
    };
    await pauseAt(page, 15500);

    const middle = await fadeAt(15500);
    expect(middle.artworks.map(({ opacity }) => opacity)).toEqual([0.5, 1]);
    expectPlacement(middle.artworks[0]?.transform, REGION_BESIDE);
    expectPlacement(middle.artworks[1]?.transform, REGION_IN_WINDOW);
    expect(middle.archivals.map(({ opacity }) => opacity)).toEqual([0.5]);
    await expect(artworkOf(page)).toHaveCount(1);

    const early = await fadeAt(15200);
    const late = await fadeAt(15800);
    expect(early.artworks.map(({ opacity }) => opacity)).toEqual([expect.closeTo(0.2, 6), 1]);
    expect(late.artworks.map(({ opacity }) => opacity)).toEqual([expect.closeTo(0.8, 6), 1]);
    expect(late.artworks.map(({ box, transform }) => ({ box, transform }))).toEqual(
      early.artworks.map(({ box, transform }) => ({ box, transform })),
    );
    expect(late.archivals.map(({ box }) => box)).toEqual(early.archivals.map(({ box }) => box));
    expectBox(late.archivals[0]?.box, ARCHIVAL_BESIDE);

    const after = await fadeAt(16000);
    expect(after.artworks.map(({ opacity }) => opacity)).toEqual([1]);
    expectPlacement(after.artworks[0]?.transform, REGION_BESIDE);
    expect(after.archivals.map(({ opacity }) => opacity)).toEqual([1]);
  });

  test("should keep scene 2's still with its archival image fully shown under scene 3's as it fades in", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    await pauseAt(page, 40500);

    const artworks = await shownArtworksOf(page);
    expect(artworks.map(({ opacity }) => opacity)).toEqual([0.5, 1]);
    expectPlacement(artworks[0]?.transform, WHOLE_IN_WINDOW);
    expectPlacement(artworks[1]?.transform, REGION_BESIDE);
    expect((await shownArchivalsOf(page)).map(({ opacity }) => opacity)).toEqual([1]);

    await seekTo(page, 41000);
    expectPlacement((await shownArtworkOf(page)).transform, WHOLE_IN_WINDOW);
    expect(await shownArchivalsOf(page)).toEqual([]);
  });

  test("should fade one Memory Reveal's archival image in over the one before, and leave only the new one after the fade", async ({
    page,
  }) => {
    await serveTwoPhotos(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openPage(page);
    await page.getByRole("button", START).click();
    await expect(dialogOf(page).getByText("one", { exact: true })).toBeVisible();
    await pauseAt(page, 15500);
    const photosOf = async () =>
      (await shownPicturesOf(page, [FIRST_PHOTO, SECOND_PHOTO], ARCHIVAL_POINT)).map(({ source, opacity }) => ({
        source,
        opacity,
      }));

    expect(await photosOf()).toEqual([
      { source: SECOND_PHOTO, opacity: 0.5 },
      { source: FIRST_PHOTO, opacity: 1 },
    ]);

    await seekTo(page, 16000);
    expect(await photosOf()).toEqual([{ source: SECOND_PHOTO, opacity: 1 }]);
  });

  test("should keep one artwork image in the dialog with Reduced Motion off, also at a fade's time", async ({
    page,
  }) => {
    await openWith(page, "no-preference");
    await expectReducedMotion(page, false);
    await pauseAt(page, 15500);
    const artworkImageCount = () =>
      withImagesOf(page, [ARTWORK_SOURCE], (images) => images.evaluate((found) => found.length));
    await expect.poll(artworkImageCount).toBe(1);

    await switchReducedMotion(page, true);
    await expect.poll(async () => (await shownArtworksOf(page)).length).toBe(2);
    await switchReducedMotion(page, false);

    await expect.poll(artworkImageCount).toBe(1);
  });

  test("should switch with the mouse while playing: the still picture at once, the story time going on, the moving one back", async ({
    page,
  }) => {
    await openWith(page, "no-preference");
    await sliderOf(page).fill("7000");
    await expect.poll(() => progressOf(page)).toBeGreaterThanOrEqual(7000);
    const startedAt = Date.now();
    const before = await progressOf(page);

    await switchReducedMotion(page, true);
    await expect.poll(() => scaleOf(page), { timeout: 1000 }).toBeCloseTo(REGION_IN_WINDOW.scale, 3);
    const after = await progressOf(page);
    const elapsedMs = Date.now() - startedAt;

    expectPlacement((await shownArtworkOf(page)).transform, REGION_IN_WINDOW);
    expect(after).toBeGreaterThanOrEqual(before);
    expect(after - before).toBeLessThanOrEqual(elapsedMs + 50);
    await expect(toolOf(page, "Pause")).toBeVisible();

    await switchReducedMotion(page, false);
    await expect.poll(() => scaleOf(page), { timeout: 1000 }).toBeLessThan(REGION_IN_WINDOW.scale - 0.01);
    expect(await scaleOf(page)).toBeGreaterThan(WHOLE_IN_WINDOW.scale + 0.01);
  });

  test("should reach the Reduced motion button with Tab, switch it with Space and Enter, and show a focus outline", async ({
    page,
  }) => {
    await openWith(page, "no-preference");
    await pauseAt(page, 2000);
    const button = reducedMotionOf(page);
    await tabTo(page, button);
    await expectFocusOutline(button);

    await page.keyboard.press("Space");
    await expectReducedMotion(page, true);
    await expect(button).toBeFocused();
    await expect.poll(() => scaleOf(page)).toBeCloseTo(REGION_IN_WINDOW.scale, 3);

    await page.keyboard.press("Enter");
    await expectReducedMotion(page, false);
    await expect(button).toBeFocused();
    await expect.poll(() => scaleOf(page)).toBeLessThan(REGION_IN_WINDOW.scale - 0.1);
  });

  test("should keep the Transcript button after Reduced motion in the Tab order, with the shown transcript the next stop", async ({
    page,
  }) => {
    await startStory(page, NARRATED_PAGE);
    const transcriptButton = toolOf(page, "Transcript");
    const transcript = dialogOf(page).getByRole("region", { name: "Transcript", exact: true });
    await transcriptButton.click();
    await expect(transcript).toBeVisible();
    await tabTo(page, reducedMotionOf(page));

    const passed: string[] = [];
    for (let press = 0; press < 8 && !(await isFocused(transcriptButton)); press += 1) {
      await page.keyboard.press("Tab");
      if (await isFocused(toolOf(page, "Pause"))) passed.push("Pause");
      if (await isFocused(transcript)) passed.push("Transcript region");
    }
    await expect(transcriptButton).toBeFocused();
    expect(passed).toEqual([]);

    await page.keyboard.press("Tab");
    await expect(transcript).toBeFocused();
  });

  test("should follow the system setting while open until the Visitor uses the button, and keep the Visitor's choice after", async ({
    page,
  }) => {
    await openWith(page, "no-preference");
    await pauseAt(page, 2000);
    await expectReducedMotion(page, false);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectReducedMotion(page, true);
    await expect.poll(() => scaleOf(page)).toBeCloseTo(REGION_IN_WINDOW.scale, 3);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expectReducedMotion(page, false);

    await switchReducedMotion(page, true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForTimeout(300);
    await expectReducedMotion(page, true);
    expectPlacement((await shownArtworkOf(page)).transform, REGION_IN_WINDOW);

    await switchReducedMotion(page, false);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(300);
    await expectReducedMotion(page, false);
  });

  for (const { setting, isOn } of [
    { setting: "no-preference", isOn: false },
    { setting: "reduce", isOn: true },
  ] as const) {
    test(`should start a new opening from the system setting ${setting} again after the Visitor switched it`, async ({
      page,
    }) => {
      await openWith(page, setting);
      await expectReducedMotion(page, isOn);
      await switchReducedMotion(page, !isOn);

      await toolOf(page, "Close").click();
      await expect(dialogOf(page)).toHaveCount(0);
      await page.getByRole("button", START).click();
      await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();

      await expectReducedMotion(page, isOn);
    });
  }

  for (const setting of ["reduce", "no-preference"] as const) {
    test(`should offer no Reduced motion button while Loading story… is shown, and offer it once the story plays, with the system setting ${setting}`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: setting });
      await openPage(page, NARRATED_PAGE);
      const release = await holdBack(page, NARRATION_URL);
      await page.getByRole("button", START).click();
      await expect(page.getByText("Loading story…")).toBeVisible();
      await page.waitForTimeout(500);

      await expect(toolOf(page, "Close")).toBeVisible();
      await expect(reducedMotionOf(page)).toHaveCount(0);

      release();
      await expect(toolOf(page, "Pause")).toBeVisible();
      await expectReducedMotion(page, setting === "reduce");
    });

    test(`should offer no Reduced motion button when the story cannot be played from its opening, with the system setting ${setting}`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: setting });
      await page.route(NARRATION_URL, (route) => route.fulfill({ status: 404 }));
      await openPage(page, NARRATED_PAGE);
      await page.getByRole("button", START).click();

      await expect(dialogOf(page).getByText("This story cannot be played")).toBeVisible();
      await page.waitForTimeout(500);
      await expect(toolOf(page, "Close")).toBeVisible();
      await expect(reducedMotionOf(page)).toHaveCount(0);
    });

    test(`should remove the Reduced motion button when the story fails while the narration waits, with the system setting ${setting}`, async ({
      page,
      request,
    }) => {
      await page.emulateMedia({ reducedMotion: setting });
      const parts = await serveNarrationInParts(page, request);
      await playIntoTheStall(page);
      await expectReducedMotion(page, setting === "reduce");

      parts.failRest();

      await expect(dialogOf(page).getByText("This story cannot be played")).toBeVisible();
      await expect(reducedMotionOf(page)).toHaveCount(0);
      await expect(toolOf(page, "Close")).toBeVisible();
    });
  }

  test("should show the same captions and progress values with Reduced Motion on as the moving picture does", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    await expectReducedMotion(page, true);
    await pauseAt(page, 0);

    for (const [index, timeMs] of [2000, 20000, 50000].entries()) {
      await seekTo(page, timeMs);
      await expect(dialogOf(page).getByText(CAPTIONS[index] ?? "", { exact: true })).toBeVisible();
    }

    await seekTo(page, 2000);
    await toolOf(page, "Skip").click();
    await expect.poll(() => progressOf(page)).toBe(15000);
    await seekTo(page, 20000);
    await sliderOf(page).focus();
    for (const [key, expected] of [
      ["ArrowRight", 25000],
      ["ArrowLeft", 20000],
      ["Home", 0],
      ["End", 65000],
    ] as const) {
      await page.keyboard.press(key);
      await expect.poll(() => progressOf(page)).toBe(expected);
    }
    await expect(toolOf(page, "Replay")).toBeVisible();
  });

  test("should show the same pictures at a fade's time whether it is reached by playing, from 0 or from 30 000 ms", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    await expectReducedMotion(page, true);
    const picturesOf = async () => ({ artworks: await shownArtworksOf(page), archivals: await shownArchivalsOf(page) });
    await pauseAt(page, 0);
    await seekTo(page, 15500);
    const fromStart = await picturesOf();
    await seekTo(page, 30000);
    await seekTo(page, 15500);

    expect(await picturesOf()).toEqual(fromStart);
    expect(fromStart.artworks).toHaveLength(2);

    await seekTo(page, 15100);
    await toolOf(page, "Play").click();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(15200);
    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    const pausedAt = await progressOf(page);
    const played = await picturesOf();
    await seekTo(page, 30000);
    await seekTo(page, pausedAt);

    expect(await picturesOf()).toEqual(played);
    if (pausedAt < 16000) expect(played.artworks[0]?.opacity).toBeCloseTo((pausedAt - 15000) / 1000, 3);
  });

  test("should follow a resize while paused in scene 1, the region inside the 5% margin and 900 px wide at 1000 x 1200", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    await pauseAt(page, 2000);
    expectPlacement((await shownArtworkOf(page)).transform, REGION_IN_WINDOW);

    await page.setViewportSize({ width: 1000, height: 1200 });

    await expect.poll(() => scaleOf(page)).toBeCloseTo(REGION_AT_1000_BY_1200.scale, 3);
    expectPlacement((await shownArtworkOf(page)).transform, REGION_AT_1000_BY_1200);
    expect(await progressOf(page)).toBe(2000);
  });

  test("should leave the narration playing in step on the narrated sample with Reduced Motion on", async ({ page }) => {
    await openWith(page, "reduce", NARRATED_PAGE);
    await expectReducedMotion(page, true);
    await playFrom(page, 6000);
    const still = (await shownArtworkOf(page)).transform;

    const readings: SoundReading[] = [];
    for (let reading = 0; reading < 20; reading += 1) {
      readings.push(await readSound(page));
      expect((await shownArtworkOf(page)).transform).toBe(still);
      await page.waitForTimeout(100);
    }

    for (const reading of readings) {
      expect(reading.isPaused).toBe(false);
      expect(gapOf(reading)).toBeLessThan(GAP_LIMIT_MS);
    }
    const [first, last] = [readings[0], readings.at(-1)];
    if (!first || !last) throw new Error("no readings");
    expect(last.positionMs).toBeGreaterThan(first.positionMs + 1000);
    expect(last.progressMs).toBeGreaterThan(first.progressMs + 1000);
    expectPlacement(still, REGION_IN_WINDOW);
    await expect(dialogOf(page).locator("audio")).toHaveCount(1);
  });

  // FR-020: everything of the picture before fades out under the new one, also where the new picture draws nothing
  // (at 40 500 ms a strip of scene 2's archival image lies outside scene 3's whole artwork). So the element that carries
  // the fade covers the whole window with an opaque background, not only the new picture's images.
  test("should fade the upper picture in on an opaque box of the whole window at 15 500 and 40 500 ms", async ({
    page,
  }) => {
    await openWith(page, "reduce");
    await pauseAt(page, 15500);
    const fadeCarriersAt = async (timeMs: number) => {
      await seekTo(page, timeMs);
      return withImagesOf(page, [ARTWORK_SOURCE], (images) =>
        dialogOf(page).evaluate(
          (dialog, { images, point }) => {
            const upper = document
              .elementsFromPoint(point.x, point.y)
              .find((element) => images.some(({ image }) => image === element));
            const carriers: { box: Box; background: string }[] = [];
            for (let node = upper?.parentElement; node && node !== dialog; node = node.parentElement) {
              const style = getComputedStyle(node);
              if (Number(style.opacity) !== 0.5) continue;
              const rect = node.getBoundingClientRect();
              carriers.push({
                box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
                background: style.backgroundColor,
              });
            }
            return carriers;
          },
          { images, point: ARTWORK_POINT },
        ),
      );
    };
    const alphaOf = (color: string): number => {
      const channels = /^rgba?\((.+)\)$/
        .exec(color)?.[1]
        ?.split(/[\s,/]+/)
        .map(Number);
      if (!channels || channels.length < 3) throw new Error(`not an rgb colour: ${color}`);
      return channels[3] ?? 1;
    };

    for (const timeMs of [15500, 40500]) {
      const carriers = await fadeCarriersAt(timeMs);
      expect(carriers).toHaveLength(1);
      expectBox(carriers[0]?.box, { x: 0, y: 0, width: 1920, height: 1080 });
      expect(alphaOf(carriers[0]?.background ?? "")).toBe(1);
    }
  });
});
