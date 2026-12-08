import { expect, type Page, test } from "@playwright/test";

import { expectList, galleryOf } from "./gallery-support.js";
import {
  collectRequests,
  expectNoScriptRan,
  expectOnlyOwnGets,
  goToPage,
  holdBack,
  MARKUP,
  openPage,
  openStory,
  sample,
  SAMPLE_STORY_SIZE_IMAGES,
  serveSnapshot,
  SNAPSHOT_PATTERN,
  START,
} from "./support.js";

/** Every image of the sample, gallery and story size: a page that shows no exhibition requests none of them. */
const SAMPLE_IMAGES = sample.artworks.flatMap(({ image, galleryImage }) => [image.url, galleryImage.url]);

/** Checks the unavailable page: its text and nothing of an exhibition (spec 007 FR-026). */
async function expectUnavailable(page: Page): Promise<void> {
  await expect(page.getByText("Exhibition unavailable")).toBeVisible();
  await expect(page.getByRole("heading")).toHaveCount(0);
  await expect(galleryOf(page)).toHaveCount(0);
  await expect(page.getByRole("img")).toHaveCount(0);
  await expect(page.getByText("The Chair by the Window")).toHaveCount(0);
  await expect(page.getByRole("button", START)).toHaveCount(0);
}

async function expectImageLoaded(page: Page, name: string): Promise<void> {
  const image = page.getByRole("img", { name });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

test.describe("exhibition page", () => {
  test("should show the title, the artwork with its loaded image and the Start Story button", async ({ page }) => {
    await openPage(page);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
    await expect(page.getByText("The Chair by the Window")).toBeVisible();
    await expectImageLoaded(page, "The Chair by the Window");
    await expect(page.getByRole("button", START)).toBeVisible();
  });

  test("should make only GET requests to the page's own site when opening the link", async ({ page, baseURL }) => {
    const requests = collectRequests(page);

    await openPage(page);
    await expectImageLoaded(page, "The Chair by the Window");
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(requests, baseURL, []);
  });

  test("should show Exhibition not found and no artwork for an unknown slug", async ({ page }) => {
    await page.goto("/e/no-such-exhibition");

    await expect(page.getByText("Exhibition not found")).toBeVisible();
    await expect(page.getByText("The Chair by the Window")).toHaveCount(0);
    await expect(page.getByRole("button", START)).toHaveCount(0);
  });

  // Spec 007 FR-026, FR-027, FR-031: an unpublished exhibition, told apart from a missing one and a refused one.
  test("should show Exhibition unavailable and nothing of an exhibition at the unpublished sample", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);

    await page.goto("/e/sample-unpublished");

    await expectUnavailable(page);
    await page.waitForLoadState("networkidle");
    expectOnlyOwnGets(requests, baseURL, SAMPLE_IMAGES);
  });

  test("should show Exhibition unavailable for the unpublished notice served at another slug", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);
    await serveSnapshot(page, { status: "unpublished" });

    await page.goto("/e/sample-exhibition");

    await expectUnavailable(page);
    await page.waitForLoadState("networkidle");
    expectOnlyOwnGets(requests, baseURL, SAMPLE_IMAGES);
  });

  test("should show This exhibition cannot be shown for the unpublished notice with one more member", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);
    await serveSnapshot(page, { status: "unpublished", title: "Sample Exhibition" });

    await page.goto("/e/sample-exhibition");

    await expect(page.getByText("This exhibition cannot be shown")).toBeVisible();
    await expect(page.getByText("Exhibition unavailable")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expectOnlyOwnGets(requests, baseURL, SAMPLE_IMAGES);
  });

  test("should show Exhibition not found, not unavailable, for an unknown slug and request no image", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);

    await page.goto("/e/no-such-exhibition");

    await expect(page.getByText("Exhibition not found")).toBeVisible();
    await expect(page.getByText("Exhibition unavailable")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expectOnlyOwnGets(requests, baseURL, SAMPLE_IMAGES);
  });

  test("should show Exhibition not found for a snapshot answered with status 404", async ({ page }) => {
    await page.route(SNAPSHOT_PATTERN, (route) =>
      route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
    );

    await page.goto("/e/sample-exhibition");

    await expect(page.getByText("Exhibition not found")).toBeVisible();
  });

  test("should show Exhibition not found for a slug with an encoded path and request nothing else", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);

    await page.goto("/e/..%2Fsecret");

    await expect(page.getByText("Exhibition not found")).toBeVisible();
    expectOnlyOwnGets(requests, baseURL, []);
    for (const request of requests) expect(new URL(request.url()).pathname).not.toContain("/snapshots/exhibitions/");
    expect(requests.some((r) => r.url().includes("secret") && r.resourceType() !== "document")).toBe(false);
  });

  test("should show Page not found at the root", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByText("Page not found")).toBeVisible();
  });

  test("should show Page not found for a path with extra segments after the slug", async ({ page }) => {
    await page.goto("/e/sample-exhibition/extra");

    await expect(page.getByText("Page not found")).toBeVisible();
    await expect(page.getByRole("button", START)).toHaveCount(0);
  });

  test("should show This exhibition cannot be shown for a snapshot that is not valid JSON", async ({ page }) => {
    await page.route(SNAPSHOT_PATTERN, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "{ not json" }),
    );

    await page.goto("/e/sample-exhibition");

    await expect(page.getByText("This exhibition cannot be shown")).toBeVisible();
    await expect(page.getByRole("button", START)).toHaveCount(0);
  });

  test("should show This exhibition cannot be shown when the snapshot request fails", async ({ page }) => {
    await page.route(SNAPSHOT_PATTERN, (route) => route.abort("failed"));

    await page.goto("/e/sample-exhibition");

    await expect(page.getByText("This exhibition cannot be shown")).toBeVisible();
  });

  test("should reject a valid JSON snapshot with snapshotVersion 2", async ({ page }) => {
    await serveSnapshot(page, { ...sample, snapshotVersion: 2 });

    await page.goto("/e/sample-exhibition");

    await expect(page.getByText("This exhibition cannot be shown")).toBeVisible();
    await expect(page.getByRole("button", START)).toHaveCount(0);
  });

  test("should reject a snapshot whose image address is javascript:", async ({ page }) => {
    const first = sample.artworks[0]!;
    await serveSnapshot(page, {
      ...sample,
      artworks: [{ ...first, image: { ...first.image, url: "javascript:alert(1)" } }],
    });

    await page.goto("/e/sample-exhibition");

    await expect(page.getByText("This exhibition cannot be shown")).toBeVisible();
    await expect(page.getByRole("button", START)).toHaveCount(0);
    await expect(page.locator('img[src^="javascript:"]')).toHaveCount(0);
  });

  test("should show Loading… while the snapshot is held back, then the exhibition", async ({ page }) => {
    const release = await holdBack(page, SNAPSHOT_PATTERN);

    await goToPage(page);
    await expect(page.getByText("Loading…")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);

    release();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
    await expect(page.getByText("Loading…")).toHaveCount(0);
  });

  test("should show an artwork without a story with its title and without a Start Story button", async ({ page }) => {
    const first = sample.artworks[0]!;
    await serveSnapshot(page, {
      ...sample,
      artworks: [
        first,
        {
          id: "no-story",
          title: "Silent Piece",
          slotId: "left-1",
          image: first.image,
          galleryImage: first.galleryImage,
        },
      ],
    });

    await openPage(page);

    await expect(page.getByText("Silent Piece")).toBeVisible();
    await expect(page.getByText("The Chair by the Window")).toBeVisible();
    await expect(page.getByRole("button", START)).toHaveCount(1);
  });

  test("should show markup in titles as literal text and run no script", async ({ page }) => {
    const first = sample.artworks[0]!;
    await serveSnapshot(page, {
      ...sample,
      exhibition: { ...sample.exhibition, title: `Show ${MARKUP}` },
      artworks: [{ ...first, title: `Art ${MARKUP}` }],
    });

    await openPage(page);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Show ${MARKUP}`);
    await expect(page.getByText(`Art ${MARKUP}`)).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await expectNoScriptRan(page);
  });

  // Spec 006 FR-011, FR-014: the list shows the gallery images; a story-size image waits for the story.
  test("should show each artwork of the sample in the list with its loaded gallery image", async ({ page }) => {
    await openPage(page);

    await expectList(page);
    for (const { title, galleryImage } of sample.artworks) {
      await expectImageLoaded(page, title);
      const source = await page.getByRole("img", { name: title }).evaluate((el) => (el as HTMLImageElement).currentSrc);
      expect(new URL(source).pathname).toBe(galleryImage.url);
    }
  });

  test("should request no story-size image before Start Story and the first artwork's after it", async ({ page }) => {
    const requests = collectRequests(page);
    const requestedPaths = () => requests.map((request) => new URL(request.url()).pathname);

    await openPage(page);
    for (const { title } of sample.artworks) await expectImageLoaded(page, title);
    await page.waitForLoadState("networkidle");

    expect(requestedPaths().filter((path) => SAMPLE_STORY_SIZE_IMAGES.includes(path))).toEqual([]);

    await openStory(page);

    await expect.poll(requestedPaths).toContain(sample.artworks[0]?.image.url);
  });

  test("should show This exhibition cannot be shown and no list for a snapshot with two artworks in one slot", async ({
    page,
  }) => {
    const first = sample.artworks[0];
    await serveSnapshot(page, {
      ...sample,
      artworks: [first, { ...first, id: "same-slot", title: "In the Same Slot" }],
    });

    await page.goto("/e/sample-exhibition");

    await expect(page.getByText("This exhibition cannot be shown")).toBeVisible();
    await expect(page.getByRole("img")).toHaveCount(0);
    await expect(page.getByRole("button", START)).toHaveCount(0);
  });
});
