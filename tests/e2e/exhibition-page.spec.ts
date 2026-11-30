import { expect, test, type Page, type Request } from "@playwright/test";
import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };

const SNAPSHOT_PATTERN = "**/snapshots/exhibitions/*.json";
const sample = sampleJson as {
  exhibition: { title: string; lang: string };
  artworks: Array<{ id: string; title: string; image: { url: string }; story?: unknown }>;
  assets: unknown;
};
const START = { name: "Start Story" };

async function serveSnapshot(page: Page, snapshot: unknown): Promise<void> {
  await page.route(SNAPSHOT_PATTERN, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(snapshot) }),
  );
}

async function expectImageLoaded(page: Page, name: string): Promise<void> {
  const image = page.getByRole("img", { name });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

test.describe("exhibition page", () => {
  test("should show the title, the artwork with its loaded image and the Start Story button", async ({ page }) => {
    await page.goto("/e/sample-exhibition");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Exhibition");
    await expect(page.getByText("The Chair by the Window")).toBeVisible();
    await expectImageLoaded(page, "The Chair by the Window");
    await expect(page.getByRole("button", START)).toBeVisible();
  });

  test("should make only GET requests to the page's own site when opening the link", async ({ page, baseURL }) => {
    const requests: Request[] = [];
    page.on("request", (request) => requests.push(request));

    await page.goto("/e/sample-exhibition");
    await expect(page.getByRole("button", START)).toBeVisible();
    await expectImageLoaded(page, "The Chair by the Window");
    await page.waitForLoadState("networkidle");

    expect(requests.length).toBeGreaterThan(0);
    const origin = new URL(baseURL ?? "http://localhost:4173").origin;
    for (const request of requests) {
      expect(request.method()).toBe("GET");
      expect(new URL(request.url()).origin).toBe(origin);
    }
  });

  test("should show Exhibition not found and no artwork for an unknown slug", async ({ page }) => {
    await page.goto("/e/no-such-exhibition");

    await expect(page.getByText("Exhibition not found")).toBeVisible();
    await expect(page.getByText("The Chair by the Window")).toHaveCount(0);
    await expect(page.getByRole("button", START)).toHaveCount(0);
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
    const requests: Request[] = [];
    page.on("request", (request) => requests.push(request));

    await page.goto("/e/..%2Fsecret");

    await expect(page.getByText("Exhibition not found")).toBeVisible();
    const origin = new URL(baseURL ?? "http://localhost:4173").origin;
    for (const request of requests) {
      expect(new URL(request.url()).origin).toBe(origin);
      expect(new URL(request.url()).pathname).not.toContain("/snapshots/exhibitions/");
    }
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
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(SNAPSHOT_PATTERN, async (route) => {
      await gate;
      await route.continue();
    });

    await page.goto("/e/sample-exhibition", { waitUntil: "commit" });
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
      artworks: [first, { id: "no-story", title: "Silent Piece", image: first.image }],
    });

    await page.goto("/e/sample-exhibition");

    await expect(page.getByText("Silent Piece")).toBeVisible();
    await expect(page.getByText("The Chair by the Window")).toBeVisible();
    await expect(page.getByRole("button", START)).toHaveCount(1);
  });

  test("should show markup in titles as literal text and run no script", async ({ page }) => {
    const markup = '<img src=x onerror="window.__hit=1">';
    const first = sample.artworks[0]!;
    await serveSnapshot(page, {
      ...sample,
      exhibition: { ...sample.exhibition, title: `Show ${markup}` },
      artworks: [{ ...first, title: `Art ${markup}` }],
    });

    await page.goto("/e/sample-exhibition");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Show ${markup}`);
    await expect(page.getByText(`Art ${markup}`)).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
  });
});
