import { expect, type Page, type Request } from "@playwright/test";

import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };

// Shared by the browser tests of the exhibition page and of the story player (spec 004).

export const SNAPSHOT_PATTERN = "**/snapshots/exhibitions/*.json";
export const START = { name: "Start Story" };
/** A title or caption that would run a script if it were read as markup. */
export const MARKUP = '<img src=x onerror="window.__hit=1">';

export const sample = sampleJson as {
  exhibition: { title: string; lang: string };
  template: { id: string; version: number };
  artworks: Array<{
    id: string;
    title: string;
    slotId: string;
    image: { url: string; width: number; height: number };
    galleryImage: { url: string; width: number; height: number };
    story: { scenes: Array<Record<string, unknown>> };
  }>;
  assets: unknown;
};

export async function serveSnapshot(page: Page, snapshot: unknown): Promise<void> {
  await page.route(SNAPSHOT_PATTERN, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(snapshot) }),
  );
}

/** Holds back answers of a URL until `release` is called. */
export async function holdBack(page: Page, url: string): Promise<() => void> {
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

/** Every request the page makes from now on. */
export function collectRequests(page: Page): Request[] {
  const requests: Request[] = [];
  page.on("request", (request) => requests.push(request));
  return requests;
}

export function originOf(baseURL: string | undefined): string {
  return new URL(baseURL ?? "http://localhost:4173").origin;
}

/** The addresses of the sample's story-size images, which the page asks for only when a story starts. */
export const SAMPLE_STORY_SIZE_IMAGES = sample.artworks.map(({ image }) => image.url);

/** Checks that the page made requests, each a GET to its own site and none for an address of `unwantedPaths`. */
export function expectOnlyOwnGets(
  requests: readonly Request[],
  baseURL: string | undefined,
  unwantedPaths: readonly string[],
): void {
  expect(requests.length).toBeGreaterThan(0);
  const origin = originOf(baseURL);
  for (const request of requests) {
    expect(request.method()).toBe("GET");
    expect(new URL(request.url()).origin).toBe(origin);
    expect(unwantedPaths).not.toContain(new URL(request.url()).pathname);
  }
}

type FrameCounter = { __rafCalls: number };

/** Counts every frame the page requests from now on; read the count with `frameCalls`. */
export async function countFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counter = window as unknown as FrameCounter;
    counter.__rafCalls = 0;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback: FrameRequestCallback) => {
      counter.__rafCalls += 1;
      return original(callback);
    };
  });
}

/** How many frames the page has requested since `countFrames`. */
export async function frameCalls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as FrameCounter).__rafCalls);
}

/** Waits a little, then checks that the markup of `MARKUP` ran no script. */
export async function expectNoScriptRan(page: Page): Promise<void> {
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
}
