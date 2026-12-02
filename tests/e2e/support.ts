import { expect, type Locator, type Page, type Request } from "@playwright/test";

import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };

// Shared by the browser tests of the exhibition page and of the story player (specs 004 and 005).

export const SNAPSHOT_PATTERN = "**/snapshots/exhibitions/*.json";
export const START = { name: "Start Story" };
/** A title or caption that would run a script if it were read as markup. */
export const MARKUP = '<img src=x onerror="window.__hit=1">';

export const sample = sampleJson as {
  exhibition: { title: string; lang: string };
  artworks: Array<{
    id: string;
    title: string;
    image: { url: string; width: number; height: number };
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

/** The sample exhibition of 004, without narration. */
const SAMPLE_PAGE = "/e/sample-exhibition";
/** The title of the samples' one artwork, and its first caption. */
export const TITLE = "The Chair by the Window";
export const CAPTION_1 = "Morning light on the chair by the window.";

export function dialogOf(page: Page): Locator {
  return page.getByRole("dialog");
}

/** The story player's progress bar. */
export function sliderOf(page: Page): Locator {
  return dialogOf(page).getByRole("slider", { name: "Progress" });
}

/** A button of the story player, by its exact name. */
export function toolOf(page: Page, name: string): Locator {
  return dialogOf(page).getByRole("button", { name, exact: true });
}

/** The artwork image inside the story player. */
export function artworkOf(page: Page): Locator {
  return dialogOf(page).getByRole("img", { name: TITLE, exact: true });
}

export async function transformOf(locator: Locator): Promise<string> {
  return locator.evaluate((element) => getComputedStyle(element).transform);
}

/** Opens an exhibition page and waits for its Start Story button. */
export async function openPage(page: Page, path = SAMPLE_PAGE): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole("button", START)).toBeVisible();
}

/** Opens an exhibition page, starts the story and waits until it plays its first caption. */
export async function startStory(page: Page, path = SAMPLE_PAGE): Promise<void> {
  await openPage(page, path);
  await page.getByRole("button", START).click();
  await expect(dialogOf(page)).toBeVisible();
  await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
}

/** Waits a little, then checks that the markup of `MARKUP` ran no script. */
export async function expectNoScriptRan(page: Page): Promise<void> {
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
}
