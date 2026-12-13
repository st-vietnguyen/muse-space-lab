import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  busyChanges,
  controlOf,
  galleryOf,
  NEXT_ARTWORK,
  NOTHING_HAPPENS_MS,
  recordBusy,
  statusOf,
  viewingInSample,
  VISIT_ORDER,
  WHOLE_ROOM,
} from "./gallery-support.js";
import {
  collectRequests,
  enterControlOf,
  enterExhibition,
  expectFocusKeptInDialog,
  expectNoScriptRan,
  expectOnlyOwnGets,
  goToPage,
  introOf,
  languageOf,
  MARKUP,
  openPage,
  ROOM_HINT,
  ROOM_VIEW,
  sample,
  SAMPLE_STORY_SIZE_IMAGES,
  serveSnapshot,
  showGrid,
  SNAPSHOT_PATTERN,
  switchOf,
  type SystemSetting,
} from "./support.js";

// Spec 007 FR-020 to FR-022, FR-028, FR-031; OQ-19. When an exhibition has loaded, the page shows the intro over it: a
// modal dialog named by the exhibition's title, with the title, the description and a hint, and the control "Enter
// exhibition". The intro in the grid view (its hint, and the focus after it) is checked in `gallery-no-webgl.spec.ts`.

const [FIRST_ARTWORK] = VISIT_ORDER;

test.use({ viewport: { width: 1280, height: 720 } });

/** Goes to the sample and waits until the intro is shown over the room, which is shown behind it. */
async function openIntroOverRoom(page: Page): Promise<void> {
  await goToPage(page);
  await expect(introOf(page)).toBeVisible();
  await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
}

/**
 * Where the text of `description` scrolls: the middle of the nearest box around it, inside its dialog, that the Visitor
 * can scroll (its overflow is `auto` or `scroll` and its content is taller than it), or null if there is none; and
 * whether the text's last character is then shown, inside that box and inside the window.
 */
const descriptionScrollOf = (
  description: Locator,
): Promise<{ scrollerMiddle: { x: number; y: number } | null; isEndShown: boolean }> =>
  description.evaluate((element) => {
    const dialog = element.closest("dialog");
    let scroller: Element | null = element;
    while (scroller && scroller !== dialog?.parentElement) {
      const { overflowY } = getComputedStyle(scroller);
      if ((overflowY === "auto" || overflowY === "scroll") && scroller.scrollHeight > scroller.clientHeight + 1) break;
      scroller = scroller.parentElement;
    }
    if (!scroller || scroller === dialog?.parentElement) return { scrollerMiddle: null, isEndShown: false };
    const box = scroller.getBoundingClientRect();
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    while (texts.nextNode()) last = texts.currentNode as Text;
    if (last === null || last.length === 0) return { scrollerMiddle: null, isEndShown: false };
    const range = document.createRange();
    range.setStart(last, last.length - 1);
    range.setEnd(last, last.length);
    const end = range.getBoundingClientRect();
    const isEndShown =
      end.height > 0 &&
      end.top >= Math.max(box.top, 0) - 0.5 &&
      end.bottom <= Math.min(box.bottom, window.innerHeight) + 0.5;
    return { scrollerMiddle: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, isEndShown };
  });

/** The texts of the elements of `scope` that hold no other element, trimmed. */
const leafTextsOf = (scope: Locator): Promise<string[]> =>
  scope.evaluate((root) =>
    Array.from(root.querySelectorAll("*"))
      .filter((element) => element.children.length === 0)
      .map((element) => element.textContent.trim()),
  );

type MotionLog = { __motions: string[] };

/**
 * From the page's start on, records every motion the page runs: each CSS transition and CSS animation as it starts,
 * and each animation `document.getAnimations()` holds at an animation frame; read them with `motionsOf`.
 */
async function recordMotions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const motions: string[] = [];
    (window as unknown as MotionLog).__motions = motions;
    const note = (event: Event) => motions.push(event.type);
    document.addEventListener("transitionrun", note, { capture: true });
    document.addEventListener("animationstart", note, { capture: true });
    const look = () => {
      for (const animation of document.getAnimations()) motions.push(animation.constructor.name);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

/** What `recordMotions` has recorded until two more frames have passed, and the animations the page holds then. */
async function motionsOf(page: Page): Promise<{ recorded: string[]; running: number }> {
  return page.evaluate(async () => {
    for (const frame of [1, 2]) await new Promise((resolve) => requestAnimationFrame(() => resolve(frame)));
    return {
      recorded: (window as unknown as MotionLog).__motions,
      running: document.getAnimations().length,
    };
  });
}

/** The ways of leaving the intro (FR-021); the keyboard's act on "Enter exhibition", which has the focus. */
const LEAVING_WAYS: ReadonlyArray<{ name: string; leave: (page: Page) => Promise<void> }> = [
  { name: "a click on Enter exhibition", leave: (page) => enterControlOf(page).click() },
  { name: "Enter on Enter exhibition", leave: (page) => page.keyboard.press("Enter") },
  { name: "Space on Enter exhibition", leave: (page) => page.keyboard.press("Space") },
  { name: "Escape", leave: (page) => page.keyboard.press("Escape") },
  { name: "a click in a corner of the window, outside the panel", leave: (page) => page.mouse.click(4, 4) },
];

test.describe("the intro", () => {
  test("should show a dialog named by the exhibition's title with the title, the description and the room's hint, and the focus on Enter exhibition", async ({
    page,
  }) => {
    await goToPage(page);

    const intro = introOf(page);
    await expect(intro).toBeVisible();
    await expect(intro.getByText(sample.exhibition.title, { exact: true })).toBeVisible();
    await expect(intro.getByText(sample.exhibition.description, { exact: true })).toBeVisible();
    await expect(intro.getByText(ROOM_HINT, { exact: true })).toBeVisible();
    await expect(enterControlOf(page)).toBeVisible();
    await expect(enterControlOf(page)).toBeFocused();
  });

  test("should mark the title and the description with lang vi for an exhibition whose lang is vi, and not the hint or Enter exhibition", async ({
    page,
  }) => {
    const exhibition = { ...sample.exhibition, lang: "vi" };
    await serveSnapshot(page, { ...sample, exhibition });
    await goToPage(page);
    const intro = introOf(page);
    await expect(intro).toBeVisible();

    expect({
      title: await languageOf(intro.getByText(exhibition.title, { exact: true })),
      description: await languageOf(intro.getByText(exhibition.description, { exact: true })),
      hint: await languageOf(intro.getByText(ROOM_HINT, { exact: true })),
      enter: await languageOf(enterControlOf(page)),
    }).toEqual({ title: "vi", description: "vi", hint: null, enter: null });
  });

  test("should keep Tab and Shift+Tab inside the intro and ignore a click on a room control behind it", async ({
    page,
  }) => {
    await openIntroOverRoom(page);
    await recordBusy(page);

    await expectFocusKeptInDialog(page);
    // A real click at the control's place: the intro's backdrop or panel is there, so the control does not get it.
    await controlOf(page, NEXT_ARTWORK).click({ force: true });
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    expect(await busyChanges(page)).toEqual([]);
  });

  for (const { name, leave } of LEAVING_WAYS) {
    test(`should remove the intro after ${name}, leave the room as it was, put the focus on the 3D view and step to the first artwork with the Right arrow key`, async ({
      page,
    }) => {
      await openIntroOverRoom(page);
      await expect(enterControlOf(page)).toBeFocused();

      await leave(page);

      await expect(introOf(page)).toHaveCount(0);
      await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
      await expect(galleryOf(page)).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(statusOf(page)).toHaveText(viewingInSample(FIRST_ARTWORK));
    });
  }

  test("should keep the intro after a click on the description's text", async ({ page }) => {
    await openIntroOverRoom(page);

    await introOf(page).getByText(sample.exhibition.description, { exact: true }).click();
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expect(introOf(page)).toBeVisible();
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
  });

  test("should show the intro once per opening: not again after a switch of views, nothing stored, and again after a reload", async ({
    page,
  }) => {
    await openPage(page);
    await showGrid(page);
    await switchOf(page, ROOM_VIEW).click();
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    expect(await page.context().cookies()).toEqual([]);

    await page.reload();

    await expect(introOf(page)).toBeVisible();
    await expect(enterControlOf(page)).toBeFocused();
  });
});

test.describe("the intro's content", () => {
  test("should show the title and the hint and no empty element for an exhibition without a description", async ({
    page,
  }) => {
    const { title, lang } = sample.exhibition;
    await serveSnapshot(page, { ...sample, exhibition: { title, lang } });
    await goToPage(page);
    const intro = introOf(page);
    await expect(intro).toBeVisible();

    await expect(intro.getByText(title, { exact: true })).toBeVisible();
    await expect(intro.getByText(ROOM_HINT, { exact: true })).toBeVisible();
    expect(await leafTextsOf(intro)).not.toContain("");
  });

  test("should put the focus on Enter exhibition, scroll a description of 3 000 characters inside the intro to its end with the mouse wheel and keep Enter exhibition wholly inside a window of 1280 x 400", async ({
    page,
  }) => {
    const description = `${"Light falls ".repeat(250).trim()}.`;
    expect(description.length).toBe(3000);
    await page.setViewportSize({ width: 1280, height: 400 });
    await serveSnapshot(page, { ...sample, exhibition: { ...sample.exhibition, description } });
    await goToPage(page);
    await expect(introOf(page)).toBeVisible();
    const text = introOf(page).getByText(description, { exact: true });
    await expect(text).toBeAttached();
    // FR-021: the focus is on "Enter exhibition" also when the description is a box that scrolls, which the browser
    // could give the focus first.
    await expect(enterControlOf(page)).toBeFocused();

    await expect(enterControlOf(page)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
    const { scrollerMiddle, isEndShown } = await descriptionScrollOf(text);
    expect(isEndShown).toBe(false);
    if (scrollerMiddle === null) throw new Error("The description has no box the Visitor can scroll");
    await page.mouse.move(scrollerMiddle.x, scrollerMiddle.y);
    await page.mouse.wheel(0, 20_000);

    await expect.poll(async () => (await descriptionScrollOf(text)).isEndShown).toBe(true);
    await expect(enterControlOf(page)).toBeInViewport({ ratio: 1 });
    await expect(introOf(page)).toBeVisible();
  });

  test("should show markup in the title and the description as text and run no script", async ({ page }) => {
    const title = `Show ${MARKUP}`;
    const description = `About ${MARKUP}`;
    await serveSnapshot(page, { ...sample, exhibition: { ...sample.exhibition, title, description } });
    await goToPage(page);

    const intro = introOf(page, title);
    await expect(intro).toBeVisible();
    await expect(intro.getByText(title, { exact: true })).toBeVisible();
    await expect(intro.getByText(description, { exact: true })).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await expectNoScriptRan(page);
  });
});

test.describe("no intro for a link without an exhibition", () => {
  for (const { message, path, snapshotBody } of [
    { message: "Exhibition not found", path: "/e/no-such-exhibition", snapshotBody: null },
    { message: "Exhibition unavailable", path: "/e/sample-unpublished", snapshotBody: null },
    { message: "This exhibition cannot be shown", path: "/e/sample-exhibition", snapshotBody: "{ not json" },
  ]) {
    test(`should show no intro with ${message}`, async ({ page }) => {
      if (snapshotBody !== null) {
        await page.route(SNAPSHOT_PATTERN, (route) =>
          route.fulfill({ status: 200, contentType: "application/json", body: snapshotBody }),
        );
      }

      await page.goto(path);

      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(enterControlOf(page)).toHaveCount(0);
    });
  }
});

test.describe("the intro without motion", () => {
  for (const setting of ["no-preference", "reduce"] as const satisfies readonly SystemSetting[]) {
    test(`should show and remove the intro without any animation or transition with the system's Reduced Motion ${setting === "reduce" ? "on" : "off"}`, async ({
      page,
    }) => {
      await recordMotions(page);
      await page.emulateMedia({ reducedMotion: setting });
      await goToPage(page);
      await expect(introOf(page)).toBeVisible();

      expect(await motionsOf(page)).toEqual({ recorded: [], running: 0 });

      await page.keyboard.press("Enter");
      await expect(introOf(page)).toHaveCount(0);

      expect(await motionsOf(page)).toEqual({ recorded: [], running: 0 });
    });
  }
});

test.describe("the intro's requests", () => {
  test("should make only GET requests to the page's own site and none for a story-size image while the intro is shown and after it", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);

    await goToPage(page);
    await expect(introOf(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await enterExhibition(page);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(requests, baseURL, SAMPLE_STORY_SIZE_IMAGES);
  });
});
