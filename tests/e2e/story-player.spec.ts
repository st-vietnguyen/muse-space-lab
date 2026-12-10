import { expect, type Locator, type Page, test } from "@playwright/test";

import narratedSample from "../../apps/web/public/snapshots/exhibitions/sample-narrated.json" with { type: "json" };
import { statusOf, WHOLE_ROOM } from "./gallery-support.js";
import {
  artworkOf,
  CAPTION_1,
  collectRequests,
  countFrames,
  dialogOf,
  expectFocusOutline,
  expectNoFramesFor,
  expectNoScriptRan,
  expectOnlyOwnGets,
  FIRST_PHOTO,
  frameCalls,
  gridOf,
  holdBack,
  holdPlayerStatus,
  MARKUP,
  NARRATED_PAGE,
  openPage,
  openStory,
  pauseAt,
  playerStatusOf,
  progressOf,
  sample,
  SECOND_PHOTO,
  serveSnapshot,
  serveTwoPhotos,
  showGrid,
  showTranscript,
  sliderOf,
  START,
  startStory,
  tabTo,
  toolOf,
  transcriptOf,
  transformOf,
} from "./support.js";

const ARTWORK_URL = "**/snapshots/media/the-chair-by-the-window.svg";
const ARCHIVAL_URL = "**/snapshots/media/her-reading-letters.svg";
const REGION = { x: 0.38, y: 0.42, width: 0.3, height: 0.4 };

test.use({ viewport: { width: 1920, height: 1080 } });

test.beforeEach(async ({ page }) => {
  await countFrames(page);
});

function archivalOf(page: Page): Locator {
  return dialogOf(page).locator('img[src$="her-reading-letters.svg"]');
}
async function focusRegion(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await artworkOf(page).boundingBox();
  if (!box) throw new Error("artwork has no box");
  return {
    x: box.x + REGION.x * box.width,
    y: box.y + REGION.y * box.height,
    width: REGION.width * box.width,
    height: REGION.height * box.height,
  };
}
async function expectRegionInsideViewport(page: Page): Promise<void> {
  const view = page.viewportSize()!;
  await expect
    .poll(async () => {
      const r = await focusRegion(page);
      return (
        r.x >= 0.05 * view.width - 1 &&
        r.y >= 0.05 * view.height - 1 &&
        r.x + r.width <= 0.95 * view.width + 1 &&
        r.y + r.height <= 0.95 * view.height + 1
      );
    })
    .toBe(true);
}

type ButtonNameLog = { __buttonNames: string[] };

/**
 * Records, from now on, the text and any `aria-label` of every button of the player each time one is added or either
 * changes, also in the last turn before the dialog is removed; read the names with the function it gives.
 */
async function recordPlayerButtonNames(page: Page): Promise<() => Promise<string[]>> {
  await dialogOf(page).evaluate((dialog) => {
    const log = window as unknown as ButtonNameLog;
    log.__buttonNames = [];
    const recordButtonsOf = (node: Node | null) => {
      const element = node instanceof Element ? node : (node?.parentElement ?? null);
      if (!element) return;
      const buttons = [element.closest("button"), ...Array.from(element.querySelectorAll("button"))];
      for (const button of buttons) {
        if (!button) continue;
        log.__buttonNames.push(button.textContent ?? "");
        const label = button.getAttribute("aria-label");
        if (label !== null) log.__buttonNames.push(label);
      }
    };
    recordButtonsOf(dialog);
    new MutationObserver((records) => {
      for (const record of records) {
        recordButtonsOf(record.target);
        record.addedNodes.forEach(recordButtonsOf);
      }
    }).observe(dialog, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["aria-label"],
    });
  });
  return () => page.evaluate(() => (window as unknown as ButtonNameLog).__buttonNames);
}

test.describe("story player", () => {
  test("should load the artwork image and the archival image of the sample once the story plays", async ({ page }) => {
    await startStory(page);

    for (const image of [artworkOf(page), archivalOf(page)]) {
      await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
  });

  test("should open a dialog with the first caption and move the progress and the artwork within 2 s", async ({
    page,
  }) => {
    await startStory(page);
    const first = await transformOf(artworkOf(page));

    await expect.poll(() => progressOf(page), { timeout: 2000 }).toBeGreaterThan(0);
    await expect.poll(() => transformOf(artworkOf(page)), { timeout: 2000 }).not.toBe(first);
  });

  test("should keep the same artwork image element after a seek into each scene", async ({ page }) => {
    await startStory(page);
    await artworkOf(page).evaluate((el) => {
      (el as unknown as { __mark: number }).__mark = 42;
    });

    const captions = [CAPTION_1, "She read her letters here every morning.", "The whole room, and the empty chair."];
    for (const [ms, index] of [
      [500, 0],
      [16000, 1],
      [50000, 2],
    ] as const) {
      await sliderOf(page).fill(String(ms));
      await expect(dialogOf(page).getByText(captions[index]!)).toBeVisible();
      for (const [other, text] of captions.entries()) {
        if (other !== index) await expect(dialogOf(page).getByText(text)).toHaveCount(0);
      }
      await expect(artworkOf(page)).toHaveCount(1);
      expect(await artworkOf(page).evaluate((el) => (el as unknown as { __mark?: number }).__mark)).toBe(42);
    }
  });

  test("should freeze progress, transform and caption while paused and resume from the paused value", async ({
    page,
  }) => {
    await startStory(page);
    await expect.poll(() => progressOf(page)).toBeGreaterThan(300);
    await dialogOf(page).getByRole("button", { name: "Pause" }).click();
    await expect(dialogOf(page).getByRole("button", { name: "Play" })).toBeVisible();
    await expect(dialogOf(page).getByRole("button", { name: "Pause" })).toHaveCount(0);

    const read = async () => ({
      progress: await progressOf(page),
      transform: await transformOf(artworkOf(page)),
      caption: await dialogOf(page).getByText(CAPTION_1).count(),
    });
    const before = await read();
    await page.waitForTimeout(1500);
    const after = await read();
    expect(after).toEqual(before);

    await dialogOf(page).getByRole("button", { name: "Play" }).click();
    await expect(dialogOf(page).getByRole("button", { name: "Pause" })).toBeVisible();
    const firstAfterResume = await progressOf(page);
    expect(firstAfterResume).toBeLessThan(before.progress + 500);
    await expect.poll(() => progressOf(page)).toBeGreaterThan(before.progress);
  });

  test("should freeze the archival image opacity and progress while paused in the middle of its fade-in", async ({
    page,
  }) => {
    await startStory(page);
    await pauseAt(page, 15750);
    const opacityOf = async () => Number(await archivalOf(page).evaluate((el) => getComputedStyle(el).opacity));

    await expect.poll(opacityOf).toBeGreaterThan(0);
    const first = { opacity: await opacityOf(), progress: await progressOf(page) };
    expect(first.opacity).toBeLessThan(1);
    await page.waitForTimeout(500);

    expect({ opacity: await opacityOf(), progress: await progressOf(page) }).toEqual(first);
  });

  for (const key of ["Space", "Enter"]) {
    test(`should pause and resume with the keyboard alone using ${key}`, async ({ page }) => {
      await startStory(page);
      await pauseWithKeyboard(page, key);
    });
  }

  async function pauseWithKeyboard(page: Page, key: string): Promise<void> {
    await tabTo(page, toolOf(page, "Pause"), 8);

    await page.keyboard.press(key);
    await expect(dialogOf(page).getByRole("button", { name: "Play", exact: true })).toBeFocused();
    const frozen = await progressOf(page);
    await page.waitForTimeout(300);
    expect(await progressOf(page)).toBe(frozen);

    await page.keyboard.press(key);
    await expect(dialogOf(page).getByRole("button", { name: "Pause", exact: true })).toBeFocused();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(frozen);
  }

  for (const size of [
    { width: 1000, height: 1200, deciding: "width", expected: 900 },
    { width: 2400, height: 800, deciding: "height", expected: 720 },
  ] as const) {
    test(`should keep the focus region inside the stage with a 5% margin at ${size.width} x ${size.height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await startStory(page);
      await pauseAt(page, 14990);

      await expectRegionInsideViewport(page);
      // The largest possible scale: the region touches the margin in the deciding direction.
      await expect.poll(async () => Math.abs((await focusRegion(page))[size.deciding] - size.expected) <= 1).toBe(true);
    });
  }

  test("should move the picture when the window is resized while paused, without resuming", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 1200 });
    await startStory(page);
    await pauseAt(page, 14990);
    const before = await transformOf(artworkOf(page));
    const boxBefore = await artworkOf(page).boundingBox();

    await page.setViewportSize({ width: 2400, height: 800 });

    await expectRegionInsideViewport(page);
    expect(await artworkOf(page).boundingBox()).not.toEqual(boxBefore);
    expect(await transformOf(artworkOf(page))).not.toBe(before);
    expect(await progressOf(page)).toBe(14990);
    await expect(dialogOf(page).getByRole("button", { name: "Play" })).toBeVisible();
  });

  for (const how of ["the Close button", "Escape"] as const) {
    test(`should close with ${how}, return focus to Start Story, request no frame after and restart near 0`, async ({
      page,
    }) => {
      await startStory(page);
      const framesBefore = await frameCalls(page);
      await expect.poll(() => frameCalls(page)).toBeGreaterThan(framesBefore);
      await sliderOf(page).fill("30000");
      await expect.poll(() => progressOf(page)).toBeGreaterThanOrEqual(30000);

      if (how === "Escape") await page.keyboard.press("Escape");
      else await dialogOf(page).getByRole("button", { name: "Close" }).click();

      await expect(dialogOf(page)).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
      await expect(page.getByRole("button", START)).toBeFocused();
      await expectNoFramesFor(page, 500);

      await openStory(page);
      await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
      expect(await progressOf(page)).toBeLessThan(1500);
    });
  }

  test("should never move the focus to Start Story behind the dialog with Tab or Shift+Tab", async ({ page }) => {
    await startStory(page);
    const startFocused = () => page.evaluate(() => document.activeElement?.textContent?.trim() === "Start Story");

    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press(i % 4 === 3 ? "Shift+Tab" : "Tab");
      expect(await startFocused()).toBe(false);
      // Inside the dialog, or on no element of the page (the browser's own controls).
      expect(
        await dialogOf(page).evaluate(
          (el) => el.contains(document.activeElement) || document.activeElement === document.body,
        ),
      ).toBe(true);
    }
  });

  test("should show This story cannot be played when the archival image fails, and still close", async ({ page }) => {
    await page.route(ARCHIVAL_URL, (route) => route.abort("failed"));
    await openPage(page);
    await openStory(page);

    await expect(page.getByText("This story cannot be played")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(sliderOf(page)).toHaveValue("0");

    await dialogOf(page).getByRole("button", { name: "Close" }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByRole("button", START)).toBeFocused();
  });

  test("should show This story cannot be played when the artwork image fails inside the player", async ({ page }) => {
    // The page asks for the story-size image only when the story starts (spec 006 FR-014); the route is set up first.
    await page.route(ARTWORK_URL, (route) => route.abort("failed"));
    await openPage(page);

    await openStory(page);

    await expect(page.getByText("This story cannot be played")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(sliderOf(page)).toHaveValue("0");
    await dialogOf(page).getByRole("button", { name: "Close" }).click();
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test("should show Loading story… with progress 0 while an image is held back, and close then", async ({ page }) => {
    await openPage(page);
    await holdBack(page, ARCHIVAL_URL);

    await openStory(page);

    await expect(page.getByText("Loading story…")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(sliderOf(page)).toHaveValue("0");
    await dialogOf(page).getByRole("button", { name: "Close" }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
    await expect(page.getByRole("button", START)).toBeFocused();
  });

  // Review of the whole branch, RF3 (spec 005 FR-007, FR-009): one status from the opening, the same element, whose
  // text goes away when the story cannot be played; the failure is an alert of its own.
  test("should keep one status, the same element, from Loading story… to empty beside the alert when the held back image fails", async ({
    page,
  }) => {
    await openPage(page);
    const fail = await holdBack(page, ARCHIVAL_URL, (route) => route.abort("failed"));
    await openStory(page);
    await expect(playerStatusOf(page)).toHaveCount(1);
    await expect(playerStatusOf(page)).toHaveText("Loading story…");
    const status = await holdPlayerStatus(page);

    fail();

    await expect(dialogOf(page).getByRole("alert")).toHaveText("This story cannot be played");
    await expect(playerStatusOf(page)).toHaveCount(1);
    await expect(playerStatusOf(page)).toHaveText("");
    expect(await status.isStill()).toBe(true);
  });

  test("should start near 0 when the held back image is let through", async ({ page }) => {
    await openPage(page);
    const release = await holdBack(page, ARCHIVAL_URL);
    await openStory(page);
    await expect(page.getByText("Loading story…")).toBeVisible();
    await page.waitForTimeout(2000);

    release();

    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect(page.getByText("Loading story…")).toHaveCount(0);
    expect(await progressOf(page)).toBeLessThan(1000);
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
  });

  test("should open one dialog and one artwork image and play at normal speed after a double click", async ({
    page,
  }) => {
    await openPage(page);
    await showGrid(page);

    await page.getByRole("button", START).dblclick();

    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect(dialogOf(page)).toHaveCount(1);
    await expect(artworkOf(page)).toHaveCount(1);
    await page.waitForTimeout(1000);
    const value = await progressOf(page);
    expect(value).toBeGreaterThan(600);
    expect(value).toBeLessThan(1600);
  });

  test("should show a focus outline on each control reached with Tab", async ({ page }) => {
    await startStory(page);
    const controls = [
      dialogOf(page).getByRole("button", { name: "Pause", exact: true }),
      dialogOf(page).getByRole("button", { name: "Close", exact: true }),
      sliderOf(page),
    ];
    for (const control of controls) {
      await tabTo(page, control);
      await expectFocusOutline(control);
    }
  });

  test("should show a caption with markup as literal text and run no script", async ({ page }) => {
    const story = sample.artworks[0]!.story;
    await serveSnapshot(page, {
      ...sample,
      artworks: [
        {
          ...sample.artworks[0]!,
          story: { ...story, scenes: [{ ...story.scenes[0], caption: MARKUP }, ...story.scenes.slice(1)] },
        },
      ],
    });
    await openPage(page);
    await openStory(page);

    await expect(dialogOf(page).getByText(MARKUP)).toBeVisible();
    await expect(dialogOf(page).locator('img[src="x"]')).toHaveCount(0);
    await expectNoScriptRan(page);
  });

  test("should play a story without archival images, show one image, and no caption in a scene without one", async ({
    page,
  }) => {
    const first = sample.artworks[0]!;
    const region = { x: 0.38, y: 0.42, width: 0.3, height: 0.4 };
    await serveSnapshot(page, {
      ...sample,
      artworks: [
        {
          ...first,
          story: {
            schemaVersion: 1,
            scenes: [
              {
                id: "focus",
                durationMs: 15000,
                caption: "Focus caption.",
                effect: { type: "cinematic-focus", params: { region } },
              },
              { id: "silent", durationMs: 15000, effect: { type: "final-reveal", params: {} } },
            ],
          },
        },
      ],
    });
    await openPage(page);
    await openStory(page);

    await expect(dialogOf(page).getByText("Focus caption.")).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
    await expect(dialogOf(page).getByRole("img")).toHaveCount(1);
    await expect(dialogOf(page).locator("img")).toHaveCount(1);

    await sliderOf(page).fill("20000");

    await expect(dialogOf(page).getByText("Focus caption.")).toHaveCount(0);
    await expect(dialogOf(page).locator(".story-caption")).toHaveCount(0);
  });

  /** The address of every archival image the Visitor can see (opacity above 0), as the browser shows it. */
  const visibleArchival = (page: Page) =>
    dialogOf(page)
      .locator("img.story-archival")
      .evaluateAll((images) =>
        images
          .filter((el) => Number(getComputedStyle(el).opacity) > 0)
          // A picture the Visitor sees must be loaded: a swapped element still loading shows the old one or none.
          .filter((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)
          .map((el) => {
            const url = new URL((el as HTMLImageElement).currentSrc || "about:blank");
            return url.pathname + url.search;
          }),
      );

  test("should show only the archival image of each Memory Reveal scene when two scenes use two assets", async ({
    page,
  }) => {
    await serveTwoPhotos(page);
    await openPage(page);
    await openStory(page);
    await expect(dialogOf(page).getByText("one", { exact: true })).toBeVisible();

    await sliderOf(page).fill("7000");
    await expect.poll(() => visibleArchival(page)).toEqual([FIRST_PHOTO]);

    await sliderOf(page).fill("22000");
    await expect(dialogOf(page).getByText("two", { exact: true })).toBeVisible();
    await expect.poll(() => visibleArchival(page)).toEqual([SECOND_PHOTO]);
  });

  test("should show the second asset's image at the first frame after a seek, never two archival images", async ({
    page,
  }) => {
    await serveTwoPhotos(page);
    // After the story plays, every new request for the second asset is held back: an image that has to load
    // again after a seek (one element with a swapped address) keeps showing the previous picture.
    let armed = false;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.searchParams.get("as") === "second",
      async (route) => {
        if (armed) await gate;
        const response = await route.fetch();
        await route.fulfill({ response, headers: { ...response.headers(), "cache-control": "no-store" } });
      },
    );
    await openPage(page);
    await openStory(page);
    await expect(dialogOf(page).getByText("one", { exact: true })).toBeVisible();
    armed = true;

    try {
      for (const [ms, expected] of [
        [7000, FIRST_PHOTO],
        [22000, SECOND_PHOTO],
        [7000, FIRST_PHOTO],
        [22000, SECOND_PHOTO],
      ] as const) {
        await sliderOf(page).fill(String(ms));
        // One read right after the seek, no waiting for a load.
        expect(await visibleArchival(page)).toEqual([expected]);
      }
      await expect(dialogOf(page).locator("img.story-archival")).toHaveCount(2);
    } finally {
      release();
    }
  });
});

test.describe("story player seek, skip and end", () => {
  const CAPTION_2 = "She read her letters here every morning.";
  const CAPTION_3 = "The whole room, and the empty chair.";
  const LENGTH = 65000;
  const opacityOf = async (page: Page) => Number(await archivalOf(page).evaluate((el) => getComputedStyle(el).opacity));
  async function expectFrozenAt(page: Page, value: number): Promise<void> {
    await expect.poll(() => progressOf(page)).toBe(value);
    await page.waitForTimeout(500);
    expect(await progressOf(page)).toBe(value);
  }
  /**
   * The story has closed (spec 007 FR-008, FR-015): no dialog, the grid it was started from shown, the focus on its
   * Start Story. `timeout` gives a story that still plays to its end the time it needs.
   */
  async function expectClosedToGrid(page: Page, timeout?: number): Promise<void> {
    await expect(dialogOf(page)).toHaveCount(0, { timeout });
    await expect(gridOf(page)).toBeVisible();
    await expect(gridOf(page).getByRole("button", START)).toBeFocused();
  }
  /** Checks that a story started again plays from time 0 (spec 007 FR-007): the first caption, playing, near 0. */
  async function expectStartedAgainFromZero(page: Page): Promise<void> {
    await openStory(page);
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect(toolOf(page, "Pause")).toBeVisible();
    expect(await progressOf(page)).toBeLessThan(1500);
    await expect.poll(() => progressOf(page)).toBeGreaterThan(0);
  }

  test("should seek to the middle on a mouse click, show scene 2 with the archival image beside, and keep playing", async ({
    page,
  }) => {
    await startStory(page);
    const box = await sliderOf(page).boundingBox();
    if (!box) throw new Error("slider has no box");

    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    const first = await progressOf(page);
    expect(first).toBeGreaterThan(30500);
    expect(first).toBeLessThan(35000);
    await expect.poll(() => progressOf(page)).toBeGreaterThan(first);
    await expect(toolOf(page, "Pause")).toBeVisible();
    await expect.poll(() => opacityOf(page)).toBe(1);
    const view = page.viewportSize()!;
    const archival = await archivalOf(page).boundingBox();
    expect(archival!.x).toBeGreaterThanOrEqual(0.6 * view.width - 1);
    expect(archival!.x + archival!.width).toBeLessThanOrEqual(view.width + 1);
  });

  test("should draw the archival image, not the artwork, in the right part of the window at full fade", async ({
    page,
  }) => {
    await startStory(page);
    await pauseAt(page, 30000);
    await expect.poll(() => opacityOf(page)).toBe(1);
    const view = page.viewportSize()!;
    const box = (await archivalOf(page).boundingBox())!;
    const outside = [
      { x: 0.6 * view.width + 5, y: 10 },
      { x: view.width - 5, y: 10 },
    ];
    for (const point of outside) {
      expect(point.y < box.y || point.x < box.x || point.x > box.x + box.width).toBe(true);
    }

    const hits = await artworkOf(page).evaluate(
      (artwork, args) => {
        const hit = (x: number, y: number) => document.elementFromPoint(x, y);
        return {
          outside: args.outside.map((p) => hit(p.x, p.y) === artwork),
          centre: hit(args.centre.x, args.centre.y)?.getAttribute("src") ?? null,
        };
      },
      { outside, centre: { x: box.x + box.width / 2, y: box.y + box.height / 2 } },
    );

    expect(hits.outside).toEqual([false, false]);
    expect(hits.centre).toMatch(/her-reading-letters\.svg$/);
  });

  test("should keep the focus region inside the stage narrowed by the archival image, with its 5% margin", async ({
    page,
  }) => {
    await startStory(page);
    await pauseAt(page, 30000);
    await expect.poll(() => opacityOf(page)).toBe(1);
    const view = page.viewportSize()!;
    const stageWidth = 0.6 * view.width;

    // The stage is the left 60% of the window; the region fills its 90% of width (the deciding direction here).
    await expect
      .poll(async () => {
        const r = await focusRegion(page);
        return {
          insideX: r.x >= 0.05 * stageWidth - 1 && r.x + r.width <= 0.95 * stageWidth + 1,
          insideY: r.y >= 0.05 * view.height - 1 && r.y + r.height <= 0.95 * view.height + 1,
          widthIsLargest: Math.abs(r.width - 0.9 * stageWidth) <= 1,
        };
      })
      .toEqual({ insideX: true, insideY: true, widthIsLargest: true });
  });

  test("should draw the archival image centred at 70% of the window, over a full-width artwork, with placement over", async ({
    page,
  }) => {
    await serveSnapshot(page, {
      ...sample,
      artworks: [
        {
          ...sample.artworks[0]!,
          story: {
            schemaVersion: 1,
            scenes: [
              {
                id: "over",
                durationMs: 15000,
                caption: "Over caption.",
                effect: { type: "memory-reveal", params: { assetId: "photo", placement: "over" } },
              },
            ],
          },
        },
      ],
      assets: { photo: { url: "/snapshots/media/her-reading-letters.svg" } },
    });
    await openPage(page);
    await openStory(page);
    await expect(dialogOf(page).getByText("Over caption.")).toBeVisible();
    await pauseAt(page, 7500);
    await expect.poll(() => opacityOf(page)).toBe(1);
    const view = page.viewportSize()!;

    const clip = (await dialogOf(page).locator(".story-clip").boundingBox())!;
    expect(Math.abs(clip.width - view.width)).toBeLessThanOrEqual(1);
    const box = (await archivalOf(page).boundingBox())!;
    const natural = await archivalOf(page).evaluate((el) => ({
      width: (el as HTMLImageElement).naturalWidth,
      height: (el as HTMLImageElement).naturalHeight,
    }));
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThanOrEqual(1);
    expect(box.width).toBeLessThanOrEqual(0.7 * view.width + 1);
    expect(box.height).toBeLessThanOrEqual(0.7 * view.height + 1);
    // One side is exactly 70% of the window, and the proportions are the image's.
    expect(
      Math.min(Math.abs(box.width - 0.7 * view.width), Math.abs(box.height - 0.7 * view.height)),
    ).toBeLessThanOrEqual(1);
    expect(Math.abs(box.width / box.height - natural.width / natural.height)).toBeLessThan(0.01);
    const centreSrc = await archivalOf(page).evaluate(
      (_el, point) => document.elementFromPoint(point.x, point.y)?.getAttribute("src") ?? null,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    expect(centreSrc).toMatch(/her-reading-letters\.svg$/);
  });

  test("should seek to the release position of a drag on the progress bar and keep playing", async ({ page }) => {
    await startStory(page);
    const box = (await sliderOf(page).boundingBox())!;
    // The thumb is 16 px wide, so its centre runs over the bar's width minus 16 px.
    const at = (fraction: number) => box.x + 8 + fraction * (box.width - 16);
    const y = box.y + box.height / 2;

    await page.mouse.move(at(0.25), y);
    await page.mouse.down();
    await page.mouse.move(at(0.5), y, { steps: 10 });
    // Mid-drag: near 50% of 65 000 ms (the time that passes while Playwright reads is small).
    const middle = await progressOf(page);
    expect(middle).toBeGreaterThan(0.5 * LENGTH - 500);
    expect(middle).toBeLessThan(0.5 * LENGTH + 1500);
    await page.mouse.move(at(0.75), y, { steps: 10 });
    await page.mouse.up();

    // Tolerance: a few hundred ms for the pixel rounding of the thumb, up to 1.5 s of playing since the release.
    const released = await progressOf(page);
    expect(released).toBeGreaterThan(0.75 * LENGTH - 500);
    expect(released).toBeLessThan(0.75 * LENGTH + 1500);
    await expect(toolOf(page, "Pause")).toBeVisible();
    await expect.poll(() => progressOf(page)).toBeGreaterThan(released);
  });

  test("should keep the page behind at its scroll position for the wheel and the scrolling keys while open, and scroll again after Close", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 300 });
    await openPage(page);
    // The room's region grows when the room has loaded, and the browser then moves the scroll position with the page.
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    // Spec 007 FR-012, FR-015: the list is in the grid view, which stays behind the story it opens.
    await showGrid(page);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(300);
    await openStory(page);
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    const scrollY = () => page.evaluate(() => window.scrollY);
    const before = await scrollY();
    const away = before === 0;

    await page.mouse.move(400, 150);
    await page.mouse.wheel(0, away ? 300 : -300);
    await page.waitForTimeout(300);
    expect(await scrollY()).toBe(before);

    // Keys that scroll a page, pressed while the focus is on a button (Close or Pause: neither uses them) and
    // not on the progress bar, where End and Home seek. Towards the side the page can still scroll to.
    for (const key of away ? ["PageDown", "End"] : ["PageUp", "Home"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(300);
      expect(await scrollY()).toBe(before);
    }

    await toolOf(page, "Close").click();
    await expect(dialogOf(page)).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scrollY()).toBe(0);
    await page.mouse.wheel(0, 300);
    await expect.poll(scrollY).toBeGreaterThan(0);
  });

  test("should focus Pause once the story plays, and pause on Space with the dialog still open", async ({ page }) => {
    await startStory(page);

    await expect(toolOf(page, "Pause")).toBeFocused();
    await page.keyboard.press("Space");

    await expect(toolOf(page, "Play")).toBeVisible();
    await expect(dialogOf(page)).toBeVisible();
  });

  test("should not move the focus when the story starts if the Visitor moved it off Close while loading", async ({
    page,
  }) => {
    await openPage(page);
    const release = await holdBack(page, ARCHIVAL_URL);
    await openStory(page);
    await expect(page.getByText("Loading story…")).toBeVisible();
    await expect(toolOf(page, "Close")).toBeFocused();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());

    release();

    await expect(toolOf(page, "Pause")).toBeVisible();
    await page.waitForTimeout(300);
    await expect(toolOf(page, "Pause")).not.toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  });

  test("should stay paused after a seek while paused and show the picture of the target", async ({ page }) => {
    await startStory(page);
    await pauseAt(page, 5000);
    const before = await transformOf(artworkOf(page));

    await sliderOf(page).fill("50000");

    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();
    await expect(toolOf(page, "Play")).toBeVisible();
    expect(await transformOf(artworkOf(page))).not.toBe(before);
    await expectFrozenAt(page, 50000);
    await expect(toolOf(page, "Pause")).toHaveCount(0);
  });

  test("should show the same picture at 14 000 ms reached by seeking forward and by seeking back", async ({ page }) => {
    await startStory(page);
    await pauseAt(page, 0);
    const read = async () => ({
      transform: await transformOf(artworkOf(page)),
      caption: await dialogOf(page).getByText(CAPTION_1).count(),
      opacity: await opacityOf(page),
    });

    await sliderOf(page).fill("14000");
    await expect.poll(() => progressOf(page)).toBe(14000);
    const forward = await read();

    await sliderOf(page).fill("30000");
    await expect.poll(() => transformOf(artworkOf(page))).not.toBe(forward.transform);
    await sliderOf(page).fill("14000");
    await expect.poll(() => progressOf(page)).toBe(14000);
    await expect.poll(async () => (await read()).transform).toBe(forward.transform);
    const back = await read();

    expect(back).toEqual(forward);
    expect(forward.caption).toBe(1);
    expect(forward.transform).not.toBe("none");
  });

  // Spec 007 FR-008: End seeks to the end, which closes the story.
  test("should seek 5 s with the arrow keys and to 0 with Home, within the range, and close the story with End", async ({
    page,
  }) => {
    await startStory(page);
    await pauseAt(page, 20000);
    await sliderOf(page).focus();

    await page.keyboard.press("ArrowRight");
    await expectFrozenAt(page, 25000);
    await page.keyboard.press("ArrowLeft");
    await expectFrozenAt(page, 20000);
    await page.keyboard.press("Home");
    await expectFrozenAt(page, 0);
    await page.keyboard.press("ArrowLeft");
    await expectFrozenAt(page, 0);
    await page.keyboard.press("ArrowRight");
    await expectFrozenAt(page, 5000);

    await page.keyboard.press("End");

    await expectClosedToGrid(page);
  });

  test("should keep playing after one ArrowRight on the focused progress bar while playing", async ({ page }) => {
    await startStory(page);
    await sliderOf(page).focus();
    const before = await progressOf(page);

    await page.keyboard.press("ArrowRight");

    await expect(toolOf(page, "Pause")).toBeVisible();
    const after = await progressOf(page);
    expect(after).toBeGreaterThan(before + 4000);
    expect(after).toBeLessThan(before + 7000);
    await expect.poll(() => progressOf(page)).toBeGreaterThan(after);
  });

  // Spec 007 FR-008 (it replaces 004 FR-022): the story closes when it plays to its end, and offers no Replay.
  test("should close by itself at its end, with no control named Replay at any moment of the last scene, and request no frame after", async ({
    page,
  }) => {
    await startStory(page);

    await sliderOf(page).fill("63500");
    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();
    await expect(toolOf(page, "Pause")).toBeVisible();
    const buttonNames = await recordPlayerButtonNames(page);

    await expectClosedToGrid(page, 3500);
    await expectNoFramesFor(page, 500);
    const names = await buttonNames();
    expect(names).toContain("Pause");
    expect(names).not.toContain("Replay");
  });

  // Spec 007 FR-008: Skip in the last scene goes to the end, which closes the story.
  test("should skip to the start of the next scene, and close the story with Skip in the last scene", async ({
    page,
  }) => {
    await startStory(page);

    await toolOf(page, "Skip").click();
    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    const second = await progressOf(page);
    expect(second).toBeGreaterThanOrEqual(15000);
    expect(second).toBeLessThan(16500);

    await toolOf(page, "Skip").click();
    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();
    const third = await progressOf(page);
    expect(third).toBeGreaterThanOrEqual(40000);
    expect(third).toBeLessThan(41500);

    await toolOf(page, "Skip").click();

    await expectClosedToGrid(page);
  });

  test("should skip with Enter after Tab to Skip, and close with Enter after Tab to Close", async ({ page }) => {
    await startStory(page);

    await tabTo(page, toolOf(page, "Skip"));
    await page.keyboard.press("Enter");
    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    expect(await progressOf(page)).toBeGreaterThanOrEqual(15000);
    expect(await progressOf(page)).toBeLessThan(16500);

    await tabTo(page, toolOf(page, "Close"));
    await page.keyboard.press("Enter");
    await expect(dialogOf(page)).toHaveCount(0);
  });

  // Spec 007 FR-007, FR-008: a seek to the end closes the story, which plays from time 0 when started again.
  test("should close the story on a click at the end of the progress bar, and play it from time 0 when started again", async ({
    page,
  }) => {
    await startStory(page);
    // Paused far from the end, so only the seek can bring the story to its end.
    await pauseAt(page, 20000);
    const box = await sliderOf(page).boundingBox();
    if (!box) throw new Error("slider has no box");

    // Past the thumb's centre at the bar's end (8 px from its edge), so the value is the bar's maximum.
    await page.mouse.click(box.x + box.width - 2, box.y + box.height / 2);

    await expectClosedToGrid(page);
    await expectStartedAgainFromZero(page);
  });

  test("should run the whole scenario with static reads only and no frame after close", async ({ page, baseURL }) => {
    const requests = collectRequests(page);

    await startStory(page);
    const first = await progressOf(page);
    await expect.poll(() => progressOf(page)).toBeGreaterThan(first);
    const moving = await transformOf(artworkOf(page));
    await expect.poll(() => transformOf(artworkOf(page))).not.toBe(moving);

    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    const frozen = { progress: await progressOf(page), transform: await transformOf(artworkOf(page)) };
    await page.waitForTimeout(500);
    expect({ progress: await progressOf(page), transform: await transformOf(artworkOf(page)) }).toEqual(frozen);

    await sliderOf(page).fill("30000");
    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    await expect.poll(() => opacityOf(page)).toBe(1);

    await toolOf(page, "Skip").click();
    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();
    expect(await progressOf(page)).toBeGreaterThanOrEqual(40000);

    await toolOf(page, "Close").click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
    await expectNoFramesFor(page, 500);

    expect(requests.length).toBeGreaterThan(2);
    expectOnlyOwnGets(requests, baseURL, []);
  });
});

// Spec 007 FR-029: the caption and the transcript are marked with the exhibition's language, the player's own
// controls are not.
test.describe("story player language", () => {
  const [narratedArtwork] = narratedSample.artworks;
  if (!narratedArtwork) throw new Error("the narrated sample has no artwork");
  const TRANSCRIPT = narratedArtwork.story.transcript;

  /** The language of the nearest element around `locator` that is marked with one inside the dialog; null if none. */
  const languageOf = (locator: Locator): Promise<string | null> =>
    locator.evaluate((element) => {
      const marked = element.closest("[lang]");
      const dialog = element.closest("dialog");
      return marked && dialog && marked !== dialog && dialog.contains(marked) ? marked.getAttribute("lang") : null;
    });

  type StoryLanguages = { caption: string | null; transcript: string | null; close: string | null };

  /** Shows the transcript and reads the language of the first caption, of the transcript's text and of Close. */
  async function languagesInStory(page: Page): Promise<StoryLanguages> {
    await showTranscript(page);
    return {
      caption: await languageOf(dialogOf(page).getByText(CAPTION_1, { exact: true })),
      transcript: await languageOf(transcriptOf(page).getByText(TRANSCRIPT, { exact: true })),
      close: await languageOf(toolOf(page, "Close")),
    };
  }

  test("should mark the caption and the transcript's text with lang en in the narrated sample, and not Close", async ({
    page,
  }) => {
    expect(narratedSample.exhibition.lang).toBe("en");
    await startStory(page, NARRATED_PAGE);

    expect(await languagesInStory(page)).toEqual({ caption: "en", transcript: "en", close: null });
  });

  test("should mark the caption and the transcript's text with lang vi for an exhibition whose lang is vi, and not Close", async ({
    page,
  }) => {
    await serveSnapshot(page, { ...narratedSample, exhibition: { ...narratedSample.exhibition, lang: "vi" } });
    await startStory(page, NARRATED_PAGE);

    expect(await languagesInStory(page)).toEqual({ caption: "vi", transcript: "vi", close: null });
  });
});
