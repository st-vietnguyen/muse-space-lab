import { expect, type Locator, type Page, type Request, test } from "@playwright/test";

import { galleryOf, NOTHING_HAPPENS_MS, statusOf, WHOLE_ROOM } from "./gallery-support.js";
import {
  collectRequests,
  continueAnyway,
  continueControlOf,
  enterControlOf,
  enterExhibition,
  expectOnlyOwnGets,
  goToPage,
  gridOf,
  holdBack,
  introOf,
  NOTICE,
  sample,
  SAMPLE_STORY_SIZE_IMAGES,
  SNAPSHOT_PATTERN,
} from "./support.js";

// Spec 007 FR-024, FR-025, FR-028, FR-031. On an exhibition's address the page first shows the desktop notice, with
// "Continue anyway", when the device has no fine pointing device or the window is narrower than 1024 px; it is decided
// once, when the page opens, and never on an address that is not an exhibition's. The rule itself is unit-tested in
// `tests/web/visit.test.ts`.

const WIDE_WINDOW = { width: 1280, height: 720 };
const NARROW_WINDOW = { width: 1000, height: 700 };

test.use({ viewport: WIDE_WINDOW });

function noticeOf(page: Page): Locator {
  return page.getByText(NOTICE, { exact: true });
}

/** The requests for an exhibition's snapshot file among `requests`. */
const snapshotRequestsOf = (requests: readonly Request[]): Request[] =>
  requests.filter((request) => new URL(request.url()).pathname.startsWith("/snapshots/exhibitions/"));

/**
 * Checks that the page shows the desktop notice with the focus on "Continue anyway", and nothing of the exhibition
 * once the page has nothing more to load: no heading, no intro, no room, no grid (FR-025).
 */
async function expectNoticeAlone(page: Page): Promise<void> {
  await expect(noticeOf(page)).toBeVisible();
  await expect(continueControlOf(page)).toBeFocused();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(galleryOf(page)).toHaveCount(0);
  await expect(gridOf(page)).toHaveCount(0);
  await expect(noticeOf(page)).toBeVisible();
}

/** Checks that the page shows the intro over the sample with the focus on "Enter exhibition", and no notice. */
async function expectIntroWithoutNotice(page: Page): Promise<void> {
  await expect(introOf(page)).toBeVisible();
  await expect(enterControlOf(page)).toBeFocused();
  await expect(noticeOf(page)).toHaveCount(0);
  await expect(continueControlOf(page)).toHaveCount(0);
}

/** The ways of leaving the notice; the keyboard's acts on "Continue anyway", which has the focus. */
const CONTINUING_WAYS: ReadonlyArray<{ name: string; leave: (page: Page) => Promise<void> }> = [
  { name: "a click on Continue anyway", leave: (page) => continueControlOf(page).click() },
  { name: "Enter on Continue anyway", leave: (page) => page.keyboard.press("Enter") },
];

test.describe("the desktop notice on a touch-only device", () => {
  test.use({ hasTouch: true });

  test("should show the notice with the focus on Continue anyway and no heading, intro, room, grid or Loading…", async ({
    page,
  }) => {
    const release = await holdBack(page, SNAPSHOT_PATTERN);
    await goToPage(page);
    await expect(noticeOf(page)).toBeVisible();
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0);

    release();

    await expectNoticeAlone(page);
  });

  for (const { name, leave } of CONTINUING_WAYS) {
    test(`should show the intro and then the exhibition after ${name}`, async ({ page }) => {
      await goToPage(page);
      await expect(continueControlOf(page)).toBeFocused();

      await leave(page);

      await expectIntroWithoutNotice(page);
      await enterExhibition(page);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(sample.exhibition.title);
      await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
      await expect(noticeOf(page)).toHaveCount(0);
    });
  }

  test("should make only GET requests to the page's own site and none for a story-size image with the notice and after it", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);

    await goToPage(page);
    await expect(noticeOf(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await continueAnyway(page);
    await expect(introOf(page)).toBeVisible();
    await enterExhibition(page);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(requests, baseURL, SAMPLE_STORY_SIZE_IMAGES);
  });
});

test.describe("the desktop notice with a mouse", () => {
  test("should show the notice with the focus on Continue anyway and nothing of the exhibition in a window of 1023 x 800", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1023, height: 800 });

    await goToPage(page);

    await expectNoticeAlone(page);
  });

  test("should show no notice and the intro in a window of 1024 x 800", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });

    await goToPage(page);

    await expectIntroWithoutNotice(page);
  });
});

test.describe("the desktop notice, decided once", () => {
  test("should show no notice when the window opened at 1280 x 720 becomes 900 x 700, and load the exhibition once", async ({
    page,
  }) => {
    const requests = collectRequests(page);
    await goToPage(page);
    await expectIntroWithoutNotice(page);
    await enterExhibition(page);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await page.setViewportSize({ width: 900, height: 700 });
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expect(noticeOf(page)).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    expect(snapshotRequestsOf(requests)).toHaveLength(1);
  });

  test("should keep the notice and the focus on Continue anyway when the window opened at 1000 x 700 becomes 1280 x 720", async ({
    page,
  }) => {
    await page.setViewportSize(NARROW_WINDOW);
    await goToPage(page);
    await expect(continueControlOf(page)).toBeFocused();

    await page.setViewportSize(WIDE_WINDOW);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expect(noticeOf(page)).toBeVisible();
    await expect(continueControlOf(page)).toBeFocused();
    await expect(page.getByRole("heading")).toHaveCount(0);
  });

  test("should change nothing when the window opened at 1000 x 700 becomes 1280 x 720 after Continue anyway: no notice, no intro again, the exhibition loaded once", async ({
    page,
  }) => {
    const requests = collectRequests(page);
    await page.setViewportSize(NARROW_WINDOW);
    await goToPage(page);
    await continueAnyway(page);
    await enterExhibition(page);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);

    await page.setViewportSize(WIDE_WINDOW);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    await expect(noticeOf(page)).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    expect(snapshotRequestsOf(requests)).toHaveLength(1);
  });
});

test.describe("the desktop notice and addresses that are not an exhibition's", () => {
  for (const { address, message } of [
    { address: "/", message: "Page not found" },
    { address: "/e/Not-A-Slug", message: "Exhibition not found" },
  ]) {
    test(`should show ${message} at ${address} in a window of 1000 x 700 without the notice`, async ({ page }) => {
      await page.setViewportSize(NARROW_WINDOW);

      await page.goto(address);

      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect(noticeOf(page)).toHaveCount(0);
      await expect(continueControlOf(page)).toHaveCount(0);
    });
  }

  test("should show the notice for an unknown slug that can exist in a window of 1000 x 700, and Exhibition not found only after Continue anyway", async ({
    page,
  }) => {
    await page.setViewportSize(NARROW_WINDOW);
    await goToPage(page, "/e/no-such-exhibition");
    await expect(noticeOf(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Exhibition not found", { exact: true })).toHaveCount(0);

    await continueAnyway(page);

    await expect(page.getByText("Exhibition not found", { exact: true })).toBeVisible();
  });
});
