import { type APIRequestContext, expect, type Locator, type Page, type Request } from "@playwright/test";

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

/** Presses Tab until `control` has the focus, at most `presses` times; fails if it never does. */
export async function tabTo(page: Page, control: Locator, presses = 10): Promise<void> {
  await expect(control).toBeVisible();
  const isFocused = () => control.evaluate((element) => element === document.activeElement).catch(() => false);
  for (let press = 0; press < presses && !(await isFocused()); press += 1) await page.keyboard.press("Tab");
  await expect(control).toBeFocused();
}

/** Checks that the focused `control` shows a focus outline. */
export async function expectFocusOutline(control: Locator): Promise<void> {
  const outline = await control.evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: Number.parseFloat(style.outlineWidth), style: style.outlineStyle };
  });
  expect(outline.style).not.toBe("none");
  expect(outline.width).toBeGreaterThan(0);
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

/** The narrated sample's sound file (spec 005 FR-028). */
export const NARRATION_PATH = "/snapshots/media/the-chair-by-the-window-narration.mp3";
export const NARRATION_URL = `**${NARRATION_PATH}`;
/** The first answer of a sound file served in two parts: about 8.1 s of the narration (plan, "Stall in the browser tests"). */
const FIRST_PART_BYTES = 65_536;

export const isNarrationRequest = (url: string) => new URL(url).pathname === NARRATION_PATH;

type PartedAnswer = { release: () => void; failRest: () => void };

/**
 * Answers the sound file in two parts: the first request gets the first `FIRST_PART_BYTES`, every request for the
 * rest is held until the test releases it (then answered) or fails it (then answered with a server error).
 * `url` picks the requests answered so (the sound file's address by default).
 */
export async function serveNarrationInParts(
  page: Page,
  request: APIRequestContext,
  url: Parameters<Page["route"]>[0] = NARRATION_URL,
): Promise<PartedAnswer> {
  const answer = await request.get(NARRATION_PATH);
  expect(answer.headers()["content-type"]).toBe("audio/mpeg");
  const file = await answer.body();
  let isReleased = false;
  let decide: (isReleasing: boolean) => void = () => {};
  const decision = new Promise<boolean>((resolve) => {
    decide = resolve;
  });
  const partOf = (start: number, end: number) => ({
    status: 206,
    headers: {
      "content-type": "audio/mpeg",
      "accept-ranges": "bytes",
      "content-range": `bytes ${start}-${end - 1}/${file.length}`,
    },
    body: file.subarray(start, end),
  });
  await page.route(url, async (route) => {
    const start = Number(/bytes=(\d+)-/.exec(route.request().headers().range ?? "")?.[1] ?? 0);
    if (start === 0 && !isReleased) {
      await route.fulfill(partOf(0, FIRST_PART_BYTES));
      return;
    }
    if (await decision) await route.fulfill(partOf(start, file.length));
    else await route.fulfill({ status: 500, body: "" });
  });
  return {
    release: () => {
      isReleased = true;
      decide(true);
    },
    failRest: () => decide(false),
  };
}

/** Waits a little, then checks that the markup of `MARKUP` ran no script. */
export async function expectNoScriptRan(page: Page): Promise<void> {
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
}
