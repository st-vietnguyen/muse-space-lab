import {
  type APIRequestContext,
  expect,
  type JSHandle,
  type Locator,
  type Page,
  type Request,
  type Route,
} from "@playwright/test";

import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };
import type { ScreenBox, ScreenPoint } from "../gallery-layout/projection.js";

export type { ScreenBox, ScreenPoint } from "../gallery-layout/projection.js";

// Shared by the browser tests of the exhibition page and of the story player (specs 004 and 005).

export const SNAPSHOT_PATTERN = "**/snapshots/exhibitions/*.json";
export const START = { name: "Start Story" };
/** A title or caption that would run a script if it were read as markup. */
export const MARKUP = '<img src=x onerror="window.__hit=1">';

export const sample = sampleJson as {
  exhibition: { title: string; lang: string; description: string };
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

/**
 * The archival images of the story `serveTwoPhotos` serves, as the browser shows their addresses; the first is also
 * the samples' own archival image.
 */
export const FIRST_PHOTO = "/snapshots/media/her-reading-letters.svg";
export const SECOND_PHOTO = "/snapshots/media/the-chair-by-the-window.svg?as=second";

/** Serves the sample with a story of two Memory Reveal scenes of 15 000 ms ("one", "two") on two assets, beside. */
export async function serveTwoPhotos(page: Page): Promise<void> {
  const [artwork] = sample.artworks;
  if (!artwork) throw new Error("the sample has no artwork");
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
        ...artwork,
        story: { schemaVersion: 1, scenes: [reveal("one", "first-photo"), reveal("two", "second-photo")] },
      },
    ],
    assets: { "first-photo": { url: FIRST_PHOTO }, "second-photo": { url: SECOND_PHOTO } },
  });
}

/** Holds back answers of a URL until `release` is called; then answers them with `answer` (the network's by default). */
export async function holdBack(
  page: Page,
  url: string,
  answer: (route: Route) => Promise<void> = (route) => route.continue(),
): Promise<() => void> {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(url, async (route) => {
    await gate;
    await answer(route);
  });
  return release;
}

/** Waits until the page has drawn two more animation frames, so it has acted on what came before. */
export async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const frame of [1, 2]) await new Promise((resolve) => requestAnimationFrame(() => resolve(frame)));
  });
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

/** Checks that the page requests no frame in the next `milliseconds` (after `countFrames`). */
export async function expectNoFramesFor(page: Page, milliseconds: number): Promise<void> {
  const calls = await frameCalls(page);
  await page.waitForTimeout(milliseconds);
  expect(await frameCalls(page)).toBe(calls);
}

/** The count `countDrawCalls` keeps in the page, for an init script of a test that reads it there. */
export type DrawCounter = { __drawCalls: number };

/** The drawing functions of WebGL 2, each of which draws once per call. */
const DRAW_FUNCTIONS = [
  "drawArrays",
  "drawElements",
  "drawArraysInstanced",
  "drawElementsInstanced",
  "drawRangeElements",
] as const;

/** Counts every WebGL draw call the page makes from now on; read the count with `drawCalls`. */
export async function countDrawCalls(page: Page): Promise<void> {
  await page.addInitScript((names) => {
    const counter = window as unknown as DrawCounter;
    counter.__drawCalls = 0;
    const prototype = WebGL2RenderingContext.prototype as unknown as Record<string, (...values: unknown[]) => unknown>;
    for (const name of names) {
      const original = prototype[name];
      if (original === undefined) throw new Error(`WebGL 2 has no ${name}`);
      prototype[name] = function (this: WebGL2RenderingContext, ...values: unknown[]) {
        counter.__drawCalls += 1;
        return original.apply(this, values);
      };
    }
  }, DRAW_FUNCTIONS);
}

/** How many WebGL draw calls the page has made since `countDrawCalls`. */
export async function drawCalls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as DrawCounter).__drawCalls);
}

/**
 * The bytes of the bodies of the responses to every request the page started before `time` on its clock
 * (`performance.now()`), whether or not it had finished by then: the page itself and every file it loaded, its code
 * included, as the browser's resource timing counts them (`decodedBodySize`, the body as it is after any compression is
 * undone). Read it once those responses have ended. A file the page makes itself (a data or blob address) is not a
 * response, so what it holds counts once, in the file it came from (spec 007b FR-014).
 */
export async function bytesBefore(page: Page, time: number): Promise<number> {
  return page.evaluate((time) => {
    const entries = [
      ...performance.getEntriesByType("navigation"),
      ...performance.getEntriesByType("resource"),
    ] as PerformanceResourceTiming[];
    return entries
      .filter(({ startTime }) => startTime < time)
      .reduce((bytes, { decodedBodySize }) => bytes + decodedBodySize, 0);
  }, time);
}

type FrameSlowing = { __slowFrames: { delayMs: number; isOn: boolean } };

/**
 * Runs each `requestAnimationFrame` callback `frameMs` after its frame, so the page draws fewer frames per second: from
 * the page's start, or with `isWaiting` only once `startSlowFrames` is called. The frame's id stays the browser's, so a
 * frame cancelled before it comes is still cancelled.
 */
export async function slowFrames(page: Page, frameMs: number, { isWaiting = false } = {}): Promise<void> {
  await page.addInitScript(
    ({ delayMs, isOn }) => {
      const slowing: FrameSlowing["__slowFrames"] = { delayMs, isOn };
      (window as unknown as FrameSlowing).__slowFrames = slowing;
      const original = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (callback: FrameRequestCallback) =>
        original((time) => {
          if (!slowing.isOn) {
            callback(time);
            return;
          }
          setTimeout(() => callback(performance.now()), slowing.delayMs);
        });
    },
    { delayMs: frameMs, isOn: !isWaiting },
  );
}

/** Starts the slowing of `slowFrames` with `isWaiting`, from the next frame on. */
export async function startSlowFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as FrameSlowing).__slowFrames.isOn = true;
  });
}

type AnimationLog = { __animationsMade: number };

/**
 * From the page's start on, holds every animation the page makes with `Element.animate`: it is paused at its start, so
 * a test can look at it at any time (`seekAnimations`) and then let it end (`finishAnimations`); counts them too
 * (`animationsMade`).
 */
export async function holdAnimations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log = window as unknown as AnimationLog;
    log.__animationsMade = 0;
    const original = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, ...values: Parameters<Element["animate"]>) {
      const animation = original.apply(this, values);
      animation.pause();
      log.__animationsMade += 1;
      return animation;
    };
  });
}

/** How many animations the page has made with `Element.animate` since `holdAnimations`. */
export async function animationsMade(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as AnimationLog).__animationsMade);
}

/** The duration of each animation the page has now, in milliseconds. */
export async function animationDurationsOf(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    document.getAnimations().map((animation) => Number(animation.effect?.getComputedTiming().duration)),
  );
}

/**
 * Checks that the page has no animation now and has made none since `holdAnimations`, or none beyond the `madeBefore`
 * it had made then.
 */
export async function expectNoAnimation(page: Page, madeBefore = 0): Promise<void> {
  expect(await animationDurationsOf(page)).toEqual([]);
  expect(await animationsMade(page)).toBe(madeBefore);
}

/**
 * Waits until the page has made an animation after the first `madeBefore` (`animationsMade`, none by default), and
 * gives the duration of each animation it has then (`animationDurationsOf`), of which there is at least one.
 */
export async function heldAnimationsOf(page: Page, madeBefore = 0): Promise<number[]> {
  await expect.poll(() => animationsMade(page)).toBeGreaterThan(madeBefore);
  const durations = await animationDurationsOf(page);
  expect(durations).not.toEqual([]);
  return durations;
}

/** Sets every animation of the page to `share` of its duration (0 its start, 1 its end); a held one stays paused. */
export async function seekAnimations(page: Page, share: number): Promise<void> {
  await page.evaluate((share) => {
    for (const animation of document.getAnimations()) {
      animation.currentTime = share * Number(animation.effect?.getComputedTiming().duration);
    }
  }, share);
}

/** Lets every animation of the page end at once, as if it had run to its end. */
export async function finishAnimations(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) animation.finish();
  });
}

/** The sample exhibition of 004, without narration. */
const SAMPLE_PAGE = "/e/sample-exhibition";
/** The title of the samples' one artwork, and its first caption. */
export const TITLE = "The Chair by the Window";
export const CAPTION_1 = "Morning light on the chair by the window.";
/** The samples' story's second caption and its last, the third. */
export const CAPTION_2 = "She read her letters here every morning.";
export const LAST_CAPTION = "The whole room, and the empty chair.";
/**
 * A time in the samples' story's second scene, where the picture is zoomed in on the chair and the archival image is
 * shown beside it (wholly, after its fade of 1 500 ms from 15 000 ms on).
 */
export const SECOND_SCENE_MS = 20_000;
/** Spec 007 FR-004, FR-009: the opening and the closing move of the story's picture each last 600 ms. */
export const PICTURE_MOVE_MS = 600;
/**
 * A story started from time 0 is less than this far in when its first caption is read: the time from its start to the
 * reading, with room for a slow machine.
 */
export const STARTED_NEAR_ZERO_MS = 1500;
/**
 * The player's black (`--player-background`). Once the story plays, a window corner the picture leaves free shows it
 * exactly: the room dimmed behind a player that stayed see-through would show the page there, about (6, 6, 6).
 */
export const PLAYER_BLACK = { red: 0, green: 0, blue: 0 };
/** A point at a corner of the window, which the player's picture leaves free at its first place. */
export const WINDOW_CORNER: ScreenPoint = { x: 1, y: 1 };

export function dialogOf(page: Page): Locator {
  return page.getByRole("dialog");
}

/**
 * The language of the nearest element around `locator` that is marked with one inside its dialog, the dialog itself
 * not counted; null if none (spec 007 FR-020, FR-029: exhibition content is marked, the app's own text is not).
 */
export function languageOf(locator: Locator): Promise<string | null> {
  return locator.evaluate((element) => {
    const marked = element.closest("[lang]");
    const dialog = element.closest("dialog");
    return marked && dialog && marked !== dialog && dialog.contains(marked) ? marked.getAttribute("lang") : null;
  });
}

/** Presses Tab and Shift+Tab and checks after each press that the focus stays in the dialog (spec 004 FR-024). */
export async function expectFocusKeptInDialog(page: Page): Promise<void> {
  for (const key of ["Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    // Inside the dialog, or on no element of the page (the browser's own controls).
    expect(
      await dialogOf(page).evaluate(
        (dialog) => dialog.contains(document.activeElement) || document.activeElement === document.body,
      ),
    ).toBe(true);
  }
}

/** The story player's progress bar. */
export function sliderOf(page: Page): Locator {
  return dialogOf(page).getByRole("slider", { name: "Progress" });
}

/** The story player's status (spec 005 FR-007, FR-009): "Loading story…", "Loading…" or empty. */
export function playerStatusOf(page: Page): Locator {
  return dialogOf(page).getByRole("status");
}

/** The player's status now; `isStill()` tells whether the status then is still the same element (FR-007). */
export async function holdPlayerStatus(page: Page): Promise<{ isStill: () => Promise<boolean> }> {
  const held = await playerStatusOf(page).elementHandle();
  return { isStill: () => playerStatusOf(page).evaluate((element, status) => element === status, held) };
}

/** A button of the story player, by its exact name. */
export function toolOf(page: Page, name: string): Locator {
  return dialogOf(page).getByRole("button", { name, exact: true });
}

/** Closes the story with a click on the player's Close. */
export function closeWithButton(page: Page): Promise<void> {
  return toolOf(page, "Close").click();
}

/**
 * Closes the playing story with `close` and waits for the closing move's animations, held at their start (after
 * `holdAnimations`); gives the duration of each animation the page has then (spec 007 FR-009).
 */
export async function closeIntoMove(page: Page, close: (page: Page) => Promise<void>): Promise<number[]> {
  const madeBefore = await animationsMade(page);
  await close(page);
  return heldAnimationsOf(page, madeBefore);
}

/** The artwork image inside the story player. */
export function artworkOf(page: Page): Locator {
  return dialogOf(page).getByRole("img", { name: TITLE, exact: true });
}

/** The player's "Transcript" button and the region it shows (spec 005 FR-015–FR-017). */
export function transcriptButtonOf(page: Page): Locator {
  return toolOf(page, "Transcript");
}
export function transcriptOf(page: Page): Locator {
  return dialogOf(page).getByRole("region", { name: "Transcript", exact: true });
}

/** Shows the transcript with a click on its button, once the button is there. */
export async function showTranscript(page: Page): Promise<void> {
  await expect(transcriptButtonOf(page)).toBeVisible();
  await transcriptButtonOf(page).click();
  await expect(transcriptOf(page)).toBeVisible();
}

/** The box of `locator` in the viewport, as `boundingBox()` gives it; fails when it has none. */
export async function boxOf(locator: Locator): Promise<ScreenBox> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("the element has no box");
  return box;
}

export async function transformOf(locator: Locator): Promise<string> {
  return locator.evaluate((element) => getComputedStyle(element).transform);
}

/** Whether `locator` has the focus; false while it is not in the page. */
export function isFocused(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => element === document.activeElement).catch(() => false);
}

/** Presses Tab until `control` has the focus, at most `presses` times; fails if it never does. */
export async function tabTo(page: Page, control: Locator, presses = 10): Promise<void> {
  await expect(control).toBeVisible();
  for (let press = 0; press < presses && !(await isFocused(control)); press += 1) await page.keyboard.press("Tab");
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

/** Checks that the image named `name` in `scope` is shown and has loaded; with `isExact` its whole name must match. */
export async function expectImageLoaded(scope: Page | Locator, name: string, isExact = false): Promise<void> {
  const image = scope.getByRole("img", { name, exact: isExact });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

/** The control "Reduced motion" in `scope`: the page, or a part of it such as a view's region. */
export function reducedMotionOf(scope: Page | Locator): Locator {
  return scope.getByRole("button", { name: "Reduced motion", exact: true });
}

/** The system's motion setting, as `page.emulateMedia({ reducedMotion })` takes it. */
export type SystemSetting = "reduce" | "no-preference";

/** Checks that a toggle button, whose `aria-pressed` says whether it is on, says `isOn`. */
export async function expectPressed(control: Locator, isOn: boolean): Promise<void> {
  await expect(control).toHaveAttribute("aria-pressed", String(isOn));
}

/** Uses a toggle button with the mouse and waits until it says `isOn`. */
export async function switchPressed(control: Locator, isOn: boolean): Promise<void> {
  await control.click({ timeout: 5000 });
  await expectPressed(control, isOn);
}

/** The controls that switch between the room view and the grid view (spec 007 FR-014). */
export const GRID_VIEW = "Grid view";
export const ROOM_VIEW = "3D room";

/** The grid view: a region named "Artworks" (spec 007 FR-016). */
export function gridOf(page: Page): Locator {
  return page.getByRole("region", { name: "Artworks" });
}

/** The control that switches to a view, by its exact name (`GRID_VIEW` or `ROOM_VIEW`). */
export function switchOf(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

/** Shows the grid view, with "Grid view" unless the page shows it already, and waits for it. */
export async function showGrid(page: Page): Promise<void> {
  if (!(await gridOf(page).isVisible())) await switchOf(page, GRID_VIEW).click();
  await expect(gridOf(page)).toBeVisible();
}

/** The intro (spec 007 FR-020): a dialog named by the exhibition's title, the sample's by default. */
export function introOf(page: Page, title = sample.exhibition.title): Locator {
  return page.getByRole("dialog", { name: title, exact: true });
}

/** The intro's hint in each view (spec 007 FR-020). */
export const ROOM_HINT = "Click an artwork to look at it, then start its story.";
export const GRID_HINT = "Choose Start Story to watch an artwork's story.";

/** The intro's control "Enter exhibition" (spec 007 FR-021). */
export function enterControlOf(page: Page): Locator {
  return page.getByRole("button", { name: "Enter exhibition", exact: true });
}

/** Waits for the intro, leaves it with a click on "Enter exhibition" and waits until it is gone (spec 007 FR-021). */
export async function enterExhibition(page: Page): Promise<void> {
  await enterControlOf(page).click();
  await expect(enterControlOf(page)).toHaveCount(0);
}

/** The desktop notice's text (spec 007 FR-025). */
export const NOTICE = "This exhibition is best viewed in a desktop browser.";
/** The narrowest window in which a device with a mouse gets no desktop notice (spec 007 FR-024). */
const DESKTOP_WIDTH = 1024;

/** The desktop notice's control "Continue anyway" (spec 007 FR-025). */
export function continueControlOf(page: Page): Locator {
  return page.getByRole("button", { name: "Continue anyway", exact: true });
}

/** The desktop notice's text on the page (spec 007 FR-025). */
export function noticeOf(page: Page): Locator {
  return page.getByText(NOTICE, { exact: true });
}

/** Leaves the desktop notice with a click on "Continue anyway" and waits until the notice is gone (spec 007 FR-025). */
export async function continueAnyway(page: Page): Promise<void> {
  await continueControlOf(page).click();
  await expect(noticeOf(page)).toHaveCount(0);
}

/**
 * Opens an exhibition page, passes the desktop notice when the window is narrower than `DESKTOP_WIDTH` (the browser
 * tests' default context has a mouse), passes its intro and waits until it shows the exhibition in one of its two
 * views (spec 007 FR-012, FR-021, FR-025).
 */
export async function openPage(page: Page, path = SAMPLE_PAGE): Promise<void> {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error("The page has no viewport");
  await page.goto(path);
  if (viewport.width < DESKTOP_WIDTH) await continueAnyway(page);
  await enterExhibition(page);
  await expect(switchOf(page, GRID_VIEW).or(gridOf(page))).toBeVisible();
}

/**
 * Goes to an exhibition page's address and returns as soon as the browser has it, before the exhibition has loaded
 * and before its intro: for a test that holds back what the page loads, whose exhibition has no Start Story button, or
 * that looks at the intro itself. A test that goes on to use the exhibition passes the intro with `enterExhibition`.
 */
export async function goToPage(page: Page, path = SAMPLE_PAGE): Promise<void> {
  await page.goto(path, { waitUntil: "commit" });
}

/** Starts the story of the grid view on the open page, switching to that view first, and waits for the player's dialog. */
export async function openStory(page: Page): Promise<void> {
  await showGrid(page);
  await gridOf(page).getByRole("button", START).click();
  await expect(dialogOf(page)).toBeVisible();
}

/** Opens an exhibition page, starts the story and waits until it plays its first caption. */
export async function startStory(page: Page, path = SAMPLE_PAGE): Promise<void> {
  await openPage(page, path);
  await openStory(page);
  await expect(dialogOf(page).getByText(CAPTION_1)).toBeVisible();
}

/** The story time the progress bar shows. */
export async function progressOf(page: Page): Promise<number> {
  return Number(await sliderOf(page).inputValue());
}

/** Seeks with the progress bar and waits until it shows `timeMs`; the story is expected to be paused. */
export async function seekTo(page: Page, timeMs: number): Promise<void> {
  await sliderOf(page).fill(String(timeMs));
  await expect.poll(() => progressOf(page)).toBe(timeMs);
}

/** Pauses the playing story and seeks it to `timeMs`. */
export async function pauseAt(page: Page, timeMs: number): Promise<void> {
  await toolOf(page, "Pause").click();
  await expect(toolOf(page, "Play")).toBeVisible();
  await seekTo(page, timeMs);
}

/** The narrated sample's page, its narration's start `S` and the widest gap the browser tests allow (spec 005). */
export const NARRATED_PAGE = "/e/sample-narrated";
export const NARRATION_START_MS = 5000;
export const GAP_LIMIT_MS = 250;

export type SoundReading = { progressMs: number; positionMs: number; isPaused: boolean };

/** The progress bar and the dialog's sound element read together, in one turn of the page. */
export async function readSound(page: Page): Promise<SoundReading> {
  return dialogOf(page).evaluate((dialog) => {
    const audio = dialog.querySelector("audio");
    const slider = dialog.querySelector<HTMLInputElement>('input[type="range"]');
    if (!audio || !slider) throw new Error("the dialog has no sound element or no progress bar");
    return { progressMs: Number(slider.value), positionMs: audio.currentTime * 1000, isPaused: audio.paused };
  });
}

/** The highest story time the progress bar was given, and how many times a sound element began to play. */
export type PlaybackRecord = { highestProgressMs: number; narrationPlays: number };
type PlaybackLog = { __playback: PlaybackRecord };

/**
 * From the page's start on, records the highest value the player's progress bar ("Progress") is given and every start
 * of a sound element's playing, also of a bar or an element no longer on the page; read them with `playbackRecordOf`.
 */
export async function recordPlayback(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const record: PlaybackRecord = { highestProgressMs: 0, narrationPlays: 0 };
    (window as unknown as PlaybackLog).__playback = record;
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    const { get, set } = value ?? {};
    if (get === undefined || set === undefined) throw new Error("An input element has no value property");
    Object.defineProperty(HTMLInputElement.prototype, "value", {
      ...value,
      set(this: HTMLInputElement, next: string) {
        if (this.getAttribute("aria-label") === "Progress") {
          record.highestProgressMs = Math.max(record.highestProgressMs, Number(next));
        }
        set.call(this, next);
      },
    });
    // `play` does not bubble; a listener of the capture phase on the document hears it from every element.
    document.addEventListener(
      "play",
      () => {
        record.narrationPlays += 1;
      },
      { capture: true },
    );
  });
}

/** What `recordPlayback` has recorded so far. */
export async function playbackRecordOf(page: Page): Promise<PlaybackRecord> {
  return page.evaluate(() => (window as unknown as PlaybackLog).__playback);
}

/** |progress − (S + the narration's position)|. */
export function gapOf(reading: SoundReading): number {
  return Math.abs(reading.progressMs - (NARRATION_START_MS + reading.positionMs));
}

/** Reads until `isWanted` holds, and returns that reading; fails after `timeoutMs`. */
export async function firstReadingWhere(
  page: Page,
  isWanted: (reading: SoundReading) => boolean,
  timeoutMs = 2000,
): Promise<SoundReading> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const reading = await readSound(page);
    if (isWanted(reading)) return reading;
  }
  throw new Error("no reading matched in time");
}

/** Seeks while playing and waits until the sound element plays. */
export async function playFrom(page: Page, timeMs: number): Promise<SoundReading> {
  await sliderOf(page).fill(String(timeMs));
  return firstReadingWhere(page, (reading) => !reading.isPaused);
}

/**
 * Plays the narrated sample from 11 000 ms until the narration runs out of the first part `serveNarrationInParts`
 * gives and the player shows that it waits.
 */
export async function playIntoTheStall(page: Page): Promise<void> {
  await startStory(page, NARRATED_PAGE);
  await playOnIntoTheStall(page);
}

/** `playIntoTheStall` for the narrated sample's story once it plays. */
export async function playOnIntoTheStall(page: Page): Promise<void> {
  await playFrom(page, 11000);
  // Past the seek target (6 s), so the short wait of the seek itself is not taken for the stall.
  await firstReadingWhere(page, (reading) => reading.positionMs > 6500);
  await expect(playerStatusOf(page)).toHaveText("Loading…", { timeout: 6000 });
}

/** The narrated sample's sound file (spec 005 FR-028). */
export const NARRATION_PATH = "/snapshots/media/the-chair-by-the-window-narration.mp3";
export const NARRATION_URL = `**${NARRATION_PATH}`;
/** The first answer of a sound file served in two parts: about 8.1 s of the narration (plan, "Stall in the browser tests"). */
const FIRST_PART_BYTES = 65_536;

export function isNarrationRequest(url: string): boolean {
  return new URL(url).pathname === NARRATION_PATH;
}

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

// The stills of Reduced Motion in the player (spec 005 FR-018–FR-021), at 1920 × 1080. A "picture" is an image of the
// dialog the Visitor can see: shown, with an opacity above 0, where its opacity is its own times its ancestors' (a
// layer may carry it); the upper one is the first in the browser's stacking order at a point both cover.

export type Picture = { source: string; opacity: number; transform: string; box: ScreenBox; isAtPoint: boolean };
export type Placement = { scale: number; left: number; top: number };

/** The address of the samples' story-size image, as the browser shows it. */
export const ARTWORK_SOURCE = "/snapshots/media/the-chair-by-the-window.svg";
/** Inside the artwork's stage in both stills of a fade (the left 60% of the window beside an archival image). */
export const ARTWORK_POINT = { x: 576, y: 540 };

/**
 * Scene 1 of the sample's story (artwork 1600 × 1000; region x 0.38, y 0.42, width 0.3, height 0.4) ends on its region,
 * in a window of 1920 × 1080 (004 FR-010, FR-013: the view fills 90% of its stage in the deciding direction, centred,
 * kept inside a 5% margin): scale = min(0.9·1920 / (0.3·1600), 0.9·1080 / (0.4·1000)) = min(3.6, 2.43) = 2.43;
 * artwork 3888 × 2430; left = 960 − (0.38·3888 + 0.3·3888 / 2) = −1100.64; top = 540 − (0.42·2430 + 0.4·2430 / 2) =
 * −966.6 (the margin's bound too).
 */
export const REGION_IN_WINDOW: Placement = { scale: 2.43, left: -1100.64, top: -966.6 };

type SourcedImage = { image: HTMLImageElement; source: string };

/**
 * Calls `use` with every image of the dialog whose address is one of `sources`, shown or not, with that address: path
 * and query, as the browser shows it; the handle is disposed of after. The one way the tests find an image by its
 * address.
 */
export async function withImagesOf<Result>(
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
export async function shownPicturesOf(page: Page, sources: readonly string[], point: ScreenPoint): Promise<Picture[]> {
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

/**
 * The middle of the window, which the chair's frame and the story's first place both cover in the windows of
 * `visit-story.spec.ts`.
 */
export function windowMiddleOf(page: Page): ScreenPoint {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error("The page has no viewport");
  return { x: viewport.width / 2, y: viewport.height / 2 };
}

/**
 * The box of the player's picture: checks that the story-size picture of the chair is the one picture of the story
 * shown, wholly opaque and seen at `point` (the middle of the window unless given), and gives its box.
 */
export async function pictureBoxOf(page: Page, point: ScreenPoint = windowMiddleOf(page)): Promise<ScreenBox> {
  const pictures = await shownPicturesOf(page, [ARTWORK_SOURCE, FIRST_PHOTO], point);
  expect(pictures.map(({ source, opacity, isAtPoint }) => ({ source, opacity, isAtPoint }))).toEqual([
    { source: ARTWORK_SOURCE, opacity: 1, isAtPoint: true },
  ]);
  const [picture] = pictures;
  if (picture === undefined) throw new Error("No picture is shown");
  return picture.box;
}

export function placementOf(transform: string): Placement {
  const values = /^matrix\((.+)\)$/.exec(transform)?.[1]?.split(",").map(Number);
  if (values?.length !== 6) throw new Error(`not a 2D matrix: ${transform}`);
  const [scale = Number.NaN, , , , left = Number.NaN, top = Number.NaN] = values;
  return { scale, left, top };
}

/** The transform places the artwork as `expected`, to a thousandth of the scale and a twentieth of a pixel. */
export function expectPlacement(transform: string | undefined, expected: Placement): void {
  const placement = placementOf(transform ?? "");
  expect(placement.scale).toBeCloseTo(expected.scale, 3);
  expect(placement.left).toBeCloseTo(expected.left, 1);
  expect(placement.top).toBeCloseTo(expected.top, 1);
}

/** At `timeMs` (paused) the one picture shown is scene 1's still: the region, fully shown, no archival image. */
export async function expectFirstStillAt(page: Page, timeMs: number): Promise<void> {
  await seekTo(page, timeMs);
  const pictures = await shownPicturesOf(page, [ARTWORK_SOURCE, FIRST_PHOTO], ARTWORK_POINT);
  expect(pictures).toHaveLength(1);
  expect(pictures[0]?.source).toBe(ARTWORK_SOURCE);
  expect(pictures[0]?.opacity).toBe(1);
  expectPlacement(pictures[0]?.transform, REGION_IN_WINDOW);
}
