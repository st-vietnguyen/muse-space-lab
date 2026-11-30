import { expect, test, type Locator, type Page } from "@playwright/test";
import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };

const SNAPSHOT_PATTERN = "**/snapshots/exhibitions/*.json";
const ARTWORK_URL = "**/snapshots/media/the-chair-by-the-window.svg";
const ARCHIVAL_URL = "**/snapshots/media/her-reading-letters.svg";
const TITLE = "The Chair by the Window";
const CAPTION_1 = "Morning light on the chair by the window.";
const REGION = { x: 0.38, y: 0.42, width: 0.3, height: 0.4 };
const START = { name: "Start Story" };
const MARKUP = '<img src=x onerror="window.__hit=1">';

const sample = sampleJson as {
  exhibition: { title: string; lang: string };
  artworks: Array<{ id: string; title: string; image: unknown; story: { scenes: Array<Record<string, unknown>> } }>;
  assets: unknown;
};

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
async function serveSnapshot(page: Page, snapshot: unknown): Promise<void> {
  await page.route(SNAPSHOT_PATTERN, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(snapshot) }),
  );
}
/** Holds back answers of a URL until `release` is called. */
async function holdBack(page: Page, url: string): Promise<() => void> {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(url, async (route) => {
    await gate;
    await route.continue();
  });
  return release;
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
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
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

  test("should show the archival image of each Memory Reveal scene when two scenes use two assets", async ({
    page,
  }) => {
    const first = sample.artworks[0]!;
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
          ...first,
          story: { schemaVersion: 1, scenes: [reveal("one", "first-photo"), reveal("two", "second-photo")] },
        },
      ],
      assets: {
        "first-photo": { url: "/snapshots/media/her-reading-letters.svg" },
        "second-photo": { url: "/snapshots/media/the-chair-by-the-window.svg" },
      },
    });
    await openPage(page);
    await page.getByRole("button", START).click();
    await expect(dialogOf(page).getByText("one", { exact: true })).toBeVisible();
    const archival = dialogOf(page).locator("img.story-archival");

    await sliderOf(page).fill("7000");
    await expect(archival).toHaveAttribute("src", "/snapshots/media/her-reading-letters.svg");

    await sliderOf(page).fill("22000");
    await expect(dialogOf(page).getByText("two", { exact: true })).toBeVisible();
    await expect(archival).toHaveAttribute("src", "/snapshots/media/the-chair-by-the-window.svg");
  });
});
