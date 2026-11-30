import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  collectRequests,
  expectNoScriptRan,
  holdBack,
  MARKUP,
  originOf,
  sample,
  serveSnapshot,
  START,
} from "./support.js";

const ARTWORK_URL = "**/snapshots/media/the-chair-by-the-window.svg";
const ARCHIVAL_URL = "**/snapshots/media/her-reading-letters.svg";
const TITLE = "The Chair by the Window";
const CAPTION_1 = "Morning light on the chair by the window.";
const REGION = { x: 0.38, y: 0.42, width: 0.3, height: 0.4 };

test.use({ viewport: { width: 1920, height: 1080 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __rafCalls: number };
    w.__rafCalls = 0;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback: FrameRequestCallback) => {
      w.__rafCalls += 1;
      return original(callback);
    };
  });
});

function dialogOf(page: Page): Locator {
  return page.getByRole("dialog");
}
function sliderOf(page: Page): Locator {
  return dialogOf(page).getByRole("slider", { name: "Progress" });
}
function artworkOf(page: Page): Locator {
  return dialogOf(page).getByRole("img", { name: TITLE, exact: true });
}
function archivalOf(page: Page): Locator {
  return dialogOf(page).locator('img[src$="her-reading-letters.svg"]');
}
async function progress(page: Page): Promise<number> {
  return Number(await sliderOf(page).inputValue());
}
async function transformOf(locator: Locator): Promise<string> {
  return locator.evaluate((el) => getComputedStyle(el).transform);
}
async function rafCalls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __rafCalls: number }).__rafCalls);
}
async function openPage(page: Page): Promise<void> {
  await page.goto("/e/sample-exhibition");
  await expect(page.getByRole("button", START)).toBeVisible();
}
async function startStory(page: Page): Promise<void> {
  await openPage(page);
  await page.getByRole("button", START).click();
  await expect(dialogOf(page)).toBeVisible();
  await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
}
async function pauseAt(page: Page, ms: number): Promise<void> {
  await dialogOf(page).getByRole("button", { name: "Pause" }).click();
  await expect(dialogOf(page).getByRole("button", { name: "Play" })).toBeVisible();
  await sliderOf(page).fill(String(ms));
  await expect.poll(() => progress(page)).toBe(ms);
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

    await expect.poll(() => progress(page), { timeout: 2000 }).toBeGreaterThan(0);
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
    await expect.poll(() => progress(page)).toBeGreaterThan(300);
    await dialogOf(page).getByRole("button", { name: "Pause" }).click();
    await expect(dialogOf(page).getByRole("button", { name: "Play" })).toBeVisible();
    await expect(dialogOf(page).getByRole("button", { name: "Pause" })).toHaveCount(0);

    const read = async () => ({
      progress: await progress(page),
      transform: await transformOf(artworkOf(page)),
      caption: await dialogOf(page).getByText(CAPTION_1).count(),
    });
    const before = await read();
    await page.waitForTimeout(1500);
    const after = await read();
    expect(after).toEqual(before);

    await dialogOf(page).getByRole("button", { name: "Play" }).click();
    await expect(dialogOf(page).getByRole("button", { name: "Pause" })).toBeVisible();
    const firstAfterResume = await progress(page);
    expect(firstAfterResume).toBeLessThan(before.progress + 500);
    await expect.poll(() => progress(page)).toBeGreaterThan(before.progress);
  });

  test("should freeze the archival image opacity and progress while paused in the middle of its fade-in", async ({
    page,
  }) => {
    await startStory(page);
    await pauseAt(page, 15750);
    const opacityOf = async () => Number(await archivalOf(page).evaluate((el) => getComputedStyle(el).opacity));

    await expect.poll(opacityOf).toBeGreaterThan(0);
    const first = { opacity: await opacityOf(), progress: await progress(page) };
    expect(first.opacity).toBeLessThan(1);
    await page.waitForTimeout(500);

    expect({ opacity: await opacityOf(), progress: await progress(page) }).toEqual(first);
  });

  for (const key of ["Space", "Enter"]) {
    test(`should pause and resume with the keyboard alone using ${key}`, async ({ page }) => {
      await startStory(page);
      await pauseWithKeyboard(page, key);
    });
  }

  async function pauseWithKeyboard(page: Page, key: string): Promise<void> {
    const isFocused = (name: string) =>
      dialogOf(page)
        .getByRole("button", { name, exact: true })
        .evaluate((el) => el === document.activeElement)
        .catch(() => false);
    for (let i = 0; i < 8 && !(await isFocused("Pause")); i += 1) await page.keyboard.press("Tab");
    await expect(dialogOf(page).getByRole("button", { name: "Pause", exact: true })).toBeFocused();

    await page.keyboard.press(key);
    await expect(dialogOf(page).getByRole("button", { name: "Play", exact: true })).toBeFocused();
    const frozen = await progress(page);
    await page.waitForTimeout(300);
    expect(await progress(page)).toBe(frozen);

    await page.keyboard.press(key);
    await expect(dialogOf(page).getByRole("button", { name: "Pause", exact: true })).toBeFocused();
    await expect.poll(() => progress(page)).toBeGreaterThan(frozen);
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
    expect(await progress(page)).toBe(14990);
    await expect(dialogOf(page).getByRole("button", { name: "Play" })).toBeVisible();
  });

  for (const how of ["the Close button", "Escape"] as const) {
    test(`should close with ${how}, return focus to Start Story, request no frame after and restart near 0`, async ({
      page,
    }) => {
      await startStory(page);
      const framesBefore = await rafCalls(page);
      await expect.poll(() => rafCalls(page)).toBeGreaterThan(framesBefore);
      await sliderOf(page).fill("30000");
      await expect.poll(() => progress(page)).toBeGreaterThanOrEqual(30000);

      if (how === "Escape") await page.keyboard.press("Escape");
      else await dialogOf(page).getByRole("button", { name: "Close" }).click();

      await expect(dialogOf(page)).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
      await expect(page.getByRole("button", START)).toBeFocused();
      const calls = await rafCalls(page);
      await page.waitForTimeout(500);
      expect(await rafCalls(page)).toBe(calls);

      await page.getByRole("button", START).click();
      await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
      expect(await progress(page)).toBeLessThan(1500);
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
    await page.getByRole("button", START).click();

    await expect(page.getByText("This story cannot be played")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(sliderOf(page)).toHaveValue("0");

    await dialogOf(page).getByRole("button", { name: "Close" }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByRole("button", START)).toBeFocused();
  });

  test("should show This story cannot be played when the artwork image fails inside the player", async ({ page }) => {
    // Aborted from the start: the browser reuses an image the page has already loaded.
    await page.route(ARTWORK_URL, (route) => route.abort("failed"));
    await openPage(page);

    await page.getByRole("button", START).click();

    await expect(page.getByText("This story cannot be played")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(sliderOf(page)).toHaveValue("0");
    await dialogOf(page).getByRole("button", { name: "Close" }).click();
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test("should show Loading story… with progress 0 while an image is held back, and close then", async ({ page }) => {
    await openPage(page);
    await holdBack(page, ARCHIVAL_URL);

    await page.getByRole("button", START).click();

    await expect(page.getByText("Loading story…")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(sliderOf(page)).toHaveValue("0");
    await dialogOf(page).getByRole("button", { name: "Close" }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
    await expect(page.getByRole("button", START)).toBeFocused();
  });

  test("should start near 0 when the held back image is let through", async ({ page }) => {
    await openPage(page);
    const release = await holdBack(page, ARCHIVAL_URL);
    await page.getByRole("button", START).click();
    await expect(page.getByText("Loading story…")).toBeVisible();
    await page.waitForTimeout(2000);

    release();

    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect(page.getByText("Loading story…")).toHaveCount(0);
    expect(await progress(page)).toBeLessThan(1000);
    await expect.poll(() => progress(page)).toBeGreaterThan(0);
  });

  test("should open one dialog and one artwork image and play at normal speed after a double click", async ({
    page,
  }) => {
    await openPage(page);

    await page.getByRole("button", START).dblclick();

    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect(dialogOf(page)).toHaveCount(1);
    await expect(artworkOf(page)).toHaveCount(1);
    await page.waitForTimeout(1000);
    const value = await progress(page);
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
      let focused = false;
      for (let i = 0; i < 10 && !focused; i += 1) {
        focused = await control.evaluate((el) => el === document.activeElement);
        if (!focused) await page.keyboard.press("Tab");
      }
      await expect(control).toBeFocused();
      const outline = await control.evaluate((el) => {
        const style = getComputedStyle(el);
        return { width: parseFloat(style.outlineWidth), style: style.outlineStyle };
      });
      expect(outline.style).not.toBe("none");
      expect(outline.width).toBeGreaterThan(0);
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
    await page.getByRole("button", START).click();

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
    await page.getByRole("button", START).click();

    await expect(dialogOf(page).getByText("Focus caption.")).toBeVisible();
    await expect.poll(() => progress(page)).toBeGreaterThan(0);
    await expect(dialogOf(page).getByRole("img")).toHaveCount(1);
    await expect(dialogOf(page).locator("img")).toHaveCount(1);

    await sliderOf(page).fill("20000");

    await expect(dialogOf(page).getByText("Focus caption.")).toHaveCount(0);
    await expect(dialogOf(page).locator(".story-caption")).toHaveCount(0);
  });

  const FIRST_PHOTO = "/snapshots/media/her-reading-letters.svg";
  const SECOND_PHOTO = "/snapshots/media/the-chair-by-the-window.svg?as=second";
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
  async function serveTwoPhotos(page: Page): Promise<void> {
    const reveal = (id: string, assetId: string) => ({
      id,
      durationMs: 15000,
      caption: id,
      effect: { type: "memory-reveal", params: { assetId, placement: "beside" } },
    });
    await serveSnapshot(page, {
      ...sample,
      artworks: [
        {
          ...sample.artworks[0]!,
          story: { schemaVersion: 1, scenes: [reveal("one", "first-photo"), reveal("two", "second-photo")] },
        },
      ],
      assets: { "first-photo": { url: FIRST_PHOTO }, "second-photo": { url: SECOND_PHOTO } },
    });
  }

  test("should show only the archival image of each Memory Reveal scene when two scenes use two assets", async ({
    page,
  }) => {
    await serveTwoPhotos(page);
    await openPage(page);
    await page.getByRole("button", START).click();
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
    await page.getByRole("button", START).click();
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
  const toolOf = (page: Page, name: string) => dialogOf(page).getByRole("button", { name, exact: true });
  async function tabTo(page: Page, control: Locator): Promise<void> {
    for (let i = 0; i < 10 && !(await control.evaluate((el) => el === document.activeElement)); i += 1) {
      await page.keyboard.press("Tab");
    }
    await expect(control).toBeFocused();
  }
  async function expectFrozenAt(page: Page, value: number): Promise<void> {
    await expect.poll(() => progress(page)).toBe(value);
    await page.waitForTimeout(500);
    expect(await progress(page)).toBe(value);
  }

  test("should seek to the middle on a mouse click, show scene 2 with the archival image beside, and keep playing", async ({
    page,
  }) => {
    await startStory(page);
    const box = await sliderOf(page).boundingBox();
    if (!box) throw new Error("slider has no box");

    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    const first = await progress(page);
    expect(first).toBeGreaterThan(30500);
    expect(first).toBeLessThan(35000);
    await expect.poll(() => progress(page)).toBeGreaterThan(first);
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
    await page.getByRole("button", START).click();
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
    const middle = await progress(page);
    expect(middle).toBeGreaterThan(0.5 * LENGTH - 500);
    expect(middle).toBeLessThan(0.5 * LENGTH + 1500);
    await page.mouse.move(at(0.75), y, { steps: 10 });
    await page.mouse.up();

    // Tolerance: a few hundred ms for the pixel rounding of the thumb, up to 1.5 s of playing since the release.
    const released = await progress(page);
    expect(released).toBeGreaterThan(0.75 * LENGTH - 500);
    expect(released).toBeLessThan(0.75 * LENGTH + 1500);
    await expect(toolOf(page, "Pause")).toBeVisible();
    await expect.poll(() => progress(page)).toBeGreaterThan(released);
  });

  test("should keep the page behind at its scroll position for the wheel and the scrolling keys while open, and scroll again after Close", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 300 });
    await openPage(page);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(300);
    await page.getByRole("button", START).click();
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
    await page.getByRole("button", START).click();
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
    await expect.poll(() => progress(page)).toBe(14000);
    const forward = await read();

    await sliderOf(page).fill("30000");
    await expect.poll(() => transformOf(artworkOf(page))).not.toBe(forward.transform);
    await sliderOf(page).fill("14000");
    await expect.poll(() => progress(page)).toBe(14000);
    await expect.poll(async () => (await read()).transform).toBe(forward.transform);
    const back = await read();

    expect(back).toEqual(forward);
    expect(forward.caption).toBe(1);
    expect(forward.transform).not.toBe("none");
  });

  test("should seek 5 s with the arrow keys, to 0 with Home, to the end with End, within the range", async ({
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
    await expectFrozenAt(page, LENGTH);
    await expect(toolOf(page, "Replay")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expectFrozenAt(page, LENGTH);
  });

  test("should keep playing after one ArrowRight on the focused progress bar while playing", async ({ page }) => {
    await startStory(page);
    await sliderOf(page).focus();
    const before = await progress(page);

    await page.keyboard.press("ArrowRight");

    await expect(toolOf(page, "Pause")).toBeVisible();
    const after = await progress(page);
    expect(after).toBeGreaterThan(before + 4000);
    expect(after).toBeLessThan(before + 7000);
    await expect.poll(() => progress(page)).toBeGreaterThan(after);
  });

  test("should reach the end by itself, then show Replay, the last caption and a still picture", async ({ page }) => {
    await startStory(page);

    await sliderOf(page).fill("63500");

    await expect(toolOf(page, "Replay")).toBeVisible({ timeout: 3500 });
    await expect(toolOf(page, "Pause")).toHaveCount(0);
    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();
    const first = await transformOf(artworkOf(page));
    await expectFrozenAt(page, LENGTH);
    expect(first).not.toBe("none");
    expect(await transformOf(artworkOf(page))).toBe(first);
  });

  test("should skip to the start of the next scene, and to the end in the last scene", async ({ page }) => {
    await startStory(page);

    await toolOf(page, "Skip").click();
    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    const second = await progress(page);
    expect(second).toBeGreaterThanOrEqual(15000);
    expect(second).toBeLessThan(16500);

    await toolOf(page, "Skip").click();
    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();
    const third = await progress(page);
    expect(third).toBeGreaterThanOrEqual(40000);
    expect(third).toBeLessThan(41500);

    await toolOf(page, "Skip").click();
    await expect(toolOf(page, "Replay")).toBeVisible();
    await expectFrozenAt(page, LENGTH);
  });

  test("should skip with Enter after Tab to Skip, and close with Enter after Tab to Close", async ({ page }) => {
    await startStory(page);

    await tabTo(page, toolOf(page, "Skip"));
    await page.keyboard.press("Enter");
    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    expect(await progress(page)).toBeGreaterThanOrEqual(15000);
    expect(await progress(page)).toBeLessThan(16500);

    await tabTo(page, toolOf(page, "Close"));
    await page.keyboard.press("Enter");
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test("should end on the last picture with Replay, not move, replay from 0 and stay paused after a seek back", async ({
    page,
  }) => {
    await startStory(page);

    await sliderOf(page).fill(String(LENGTH));

    await expect(toolOf(page, "Replay")).toBeVisible();
    await expect(toolOf(page, "Pause")).toHaveCount(0);
    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();
    const endTransform = await transformOf(artworkOf(page));
    await expectFrozenAt(page, LENGTH);
    expect(await transformOf(artworkOf(page))).toBe(endTransform);
    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();

    await toolOf(page, "Replay").click();
    await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
    await expect(toolOf(page, "Pause")).toBeVisible();
    expect(await progress(page)).toBeLessThan(1500);
    await expect.poll(() => progress(page)).toBeGreaterThan(0);

    await sliderOf(page).fill(String(LENGTH));
    await expect(toolOf(page, "Replay")).toBeVisible();
    await sliderOf(page).fill("30000");
    await expect(toolOf(page, "Play")).toBeVisible();
    await expect(toolOf(page, "Replay")).toHaveCount(0);
    await expectFrozenAt(page, 30000);
    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
  });

  test("should run the whole scenario with static reads only and no frame after close", async ({ page, baseURL }) => {
    const requests = collectRequests(page);

    await startStory(page);
    const first = await progress(page);
    await expect.poll(() => progress(page)).toBeGreaterThan(first);
    const moving = await transformOf(artworkOf(page));
    await expect.poll(() => transformOf(artworkOf(page))).not.toBe(moving);

    await toolOf(page, "Pause").click();
    await expect(toolOf(page, "Play")).toBeVisible();
    const frozen = { progress: await progress(page), transform: await transformOf(artworkOf(page)) };
    await page.waitForTimeout(500);
    expect({ progress: await progress(page), transform: await transformOf(artworkOf(page)) }).toEqual(frozen);

    await sliderOf(page).fill("30000");
    await expect(dialogOf(page).getByText(CAPTION_2)).toBeVisible();
    await expect.poll(() => opacityOf(page)).toBe(1);

    await toolOf(page, "Skip").click();
    await expect(dialogOf(page).getByText(CAPTION_3)).toBeVisible();
    expect(await progress(page)).toBeGreaterThanOrEqual(40000);

    await toolOf(page, "Close").click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
    const calls = await rafCalls(page);
    await page.waitForTimeout(500);
    expect(await rafCalls(page)).toBe(calls);

    const origin = originOf(baseURL);
    expect(requests.length).toBeGreaterThan(2);
    expect(requests.filter((r) => r.method() !== "GET" || new URL(r.url()).origin !== origin)).toEqual([]);
  });
});
