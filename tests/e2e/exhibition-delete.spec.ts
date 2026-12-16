import { expect, type Page, type Request, test } from "@playwright/test";

import {
  API_ORIGIN,
  callsTo,
  failApi,
  NOT_INVITED_MESSAGE,
  RENEWAL_PATH,
  sessionOf,
  SIGN_OUT_PATH,
  STUDIO_URL,
} from "./auth-support.js";
import {
  BACK_TO_DASHBOARD,
  browserDialogsOf,
  exhibitionRequestPathOf,
  type ExhibitionStandIn,
  GONE,
  openEditor,
  requestsTo,
  SAVE_DELAY_MS,
  type StandInExhibition,
  standInExhibition,
  stopClock,
  titleFieldOf,
} from "./exhibition-support.js";
import { NOTHING_HAPPENS_MS } from "./gallery-support.js";
import { collectRequests, dialogOf, expectNoScriptRan, holdBack, MARKUP, switchOf } from "./support.js";

// Spec 010 T007: deleting an exhibition from its editor (US2, FR-019, FR-022), with stand-ins for the sign-in service
// and the server (`auth-support.ts`, `exhibition-support.ts`). How each answer of the delete request is read is tested
// in tests/web/exhibitions-api.test.ts; here, what the person sees and which requests the page makes.
// Page shape decided by the tests: the editor of a draft or unpublished exhibition has a button "Delete exhibition",
// which opens a dialog naming the exhibition's title, with the buttons "Delete" and "Cancel"; the editor of a published
// exhibition has no such button and the text below instead. A delete that cannot be done right now (the server cannot
// be reached, or the sign-in is renewed) keeps the dialog open with the line below, and its "Delete" tries again.

const DELETE_EXHIBITION = "Delete exhibition";
const DELETE = "Delete";
const CANCEL = "Cancel";
const UNPUBLISH_FIRST = "Unpublish this exhibition before deleting it.";
const CANNOT_DELETE = "This exhibition cannot be deleted right now.";
const SAVED = "All changes saved";

const DRAFT = standInExhibition({ title: "Spring light", status: "draft" });
const DRAFT_PATH = exhibitionRequestPathOf(DRAFT.id);
/** Another exhibition of the creator, which the dashboard still lists after a deletion. */
const OTHER = standInExhibition({ title: "Letters from Hue", status: "draft" });
const MY_TITLE = "Spring light at noon";

/** The deletes (`DELETE`) of `exhibition` the server stand-in got. */
const deletesOf = (exhibitions: ExhibitionStandIn, exhibition: StandInExhibition) =>
  callsTo(exhibitions, exhibitionRequestPathOf(exhibition.id), "DELETE");

/** The methods of the requests among `requests` to the path of `DRAFT`, also those the stand-in never got. */
const methodsToDraft = (requests: readonly Request[]) =>
  requestsTo(requests, DRAFT_PATH).map((request) => request.method());

/** The button "Delete" of the confirmation dialog. */
const confirmOf = (page: Page) => dialogOf(page).getByRole("button", { name: DELETE, exact: true });

/** Opens the confirmation with "Delete exhibition" and confirms it with "Delete". */
async function deleteThroughDialog(page: Page): Promise<void> {
  await switchOf(page, DELETE_EXHIBITION).click();
  await confirmOf(page).click();
}

/** Checks that the dashboard is open and lists `OTHER` but not `deleted` (FR-022). */
async function expectDashboardWithout(page: Page, deleted: StandInExhibition): Promise<void> {
  await expect(page).toHaveURL(STUDIO_URL);
  await expect(page.getByText(OTHER.title, { exact: true })).toBeVisible();
  await expect(page.getByText(deleted.title, { exact: true })).toHaveCount(0);
}

test.describe("deleting a draft or unpublished exhibition", () => {
  for (const status of ["draft", "unpublished"]) {
    test(`should name the ${status} exhibition in the confirmation, send one delete with Delete, and open the dashboard without it`, async ({
      page,
    }) => {
      const exhibition = standInExhibition({ title: "Spring light", status });
      const { exhibitions } = await openEditor(page, exhibition, [OTHER]);
      await expect(page.getByText(UNPUBLISH_FIRST, { exact: true })).toHaveCount(0);

      await switchOf(page, DELETE_EXHIBITION).click();

      await expect(dialogOf(page)).toBeVisible();
      await expect(dialogOf(page)).toContainText(exhibition.title);
      await confirmOf(page).click();
      await expectDashboardWithout(page, exhibition);
      expect(deletesOf(exhibitions, exhibition)).toHaveLength(1);
    });
  }

  test("should show a title holding markup as text in the confirmation and run no script", async ({ page }) => {
    const exhibition = standInExhibition({ title: MARKUP });
    await openEditor(page, exhibition);

    await switchOf(page, DELETE_EXHIBITION).click();

    await expect(dialogOf(page)).toContainText(MARKUP);
    await expectNoScriptRan(page);
  });

  // Added after the code (T007 code review round 1).
  test("should name the title last saved in the confirmation while the title field is empty", async ({ page }) => {
    await page.clock.install();
    await openEditor(page, DRAFT);
    await stopClock(page);
    await titleFieldOf(page).fill(MY_TITLE);
    await page.clock.runFor(SAVE_DELAY_MS);
    await page.clock.resume();
    await expect(page.getByRole("status")).toHaveText(SAVED);
    await titleFieldOf(page).fill("");

    await switchOf(page, DELETE_EXHIBITION).click();

    await expect(dialogOf(page)).toContainText(MY_TITLE);
  });

  // Added after the code (T007 code review round 1).
  test("should open the confirmation with the focus on Cancel", async ({ page }) => {
    await openEditor(page, DRAFT);

    await switchOf(page, DELETE_EXHIBITION).click();

    await expect(dialogOf(page).getByRole("button", { name: CANCEL, exact: true })).toBeFocused();
  });

  // Added after the code (T007 code review round 1).
  test("should send one delete when Delete is clicked twice while the delete is on its way", async ({ page }) => {
    await openEditor(page, DRAFT, [OTHER]);
    const requests = collectRequests(page);
    const releaseDelete = await holdBack(page, `${API_ORIGIN}${DRAFT_PATH}`, (route) => route.fallback());
    await switchOf(page, DELETE_EXHIBITION).click();

    await confirmOf(page).dblclick();

    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    expect(methodsToDraft(requests)).toEqual(["DELETE"]);
    releaseDelete();
    await expectDashboardWithout(page, DRAFT);
    expect(methodsToDraft(requests)).toEqual(["DELETE"]);
  });

  const dismissals = [
    {
      name: "Cancel",
      dismiss: (page: Page) => dialogOf(page).getByRole("button", { name: CANCEL, exact: true }).click(),
    },
    { name: "Escape", dismiss: (page: Page) => page.keyboard.press("Escape") },
  ];
  for (const { name, dismiss } of dismissals) {
    test(`should close the confirmation with ${name}, send no delete and keep the exhibition in the editor`, async ({
      page,
    }) => {
      const { exhibitions } = await openEditor(page, DRAFT);
      await switchOf(page, DELETE_EXHIBITION).click();
      await expect(dialogOf(page)).toBeVisible();

      await dismiss(page);

      await expect(dialogOf(page)).toHaveCount(0);
      await page.waitForTimeout(NOTHING_HAPPENS_MS);
      expect(deletesOf(exhibitions, DRAFT)).toHaveLength(0);
      await expect(titleFieldOf(page)).toHaveValue(DRAFT.title);
      await expect(switchOf(page, DELETE_EXHIBITION)).toBeVisible();
    });
  }
});

test.describe("deleting with changes not saved", () => {
  test("should open the dashboard without the browser's leaving confirmation, and send no save after the delete", async ({
    page,
  }) => {
    await page.clock.install();
    await openEditor(page, DRAFT, [OTHER]);
    const requests = collectRequests(page);
    const browserDialogs = browserDialogsOf(page);
    const releaseDelete = await holdBack(page, `${API_ORIGIN}${DRAFT_PATH}`, (route) => route.fallback());
    await stopClock(page);
    await titleFieldOf(page).fill(MY_TITLE);

    // Confirmed before the 2 s after the change have passed; they pass while the delete is on its way.
    await deleteThroughDialog(page);
    await page.clock.runFor(100);
    await expect.poll(() => methodsToDraft(requests)).toEqual(["DELETE"]);
    await page.clock.runFor(SAVE_DELAY_MS * 2);
    releaseDelete();
    await page.clock.resume();

    await expectDashboardWithout(page, DRAFT);
    expect(methodsToDraft(requests)).toEqual(["DELETE"]);
    expect(browserDialogs).toEqual([]);
  });

  // Added after the code (T007 code review round 1).
  test("should keep the delete on its way when Escape closes the confirmation: no Delete exhibition, no save, no leaving confirmation, then the dashboard without it", async ({
    page,
  }) => {
    await page.clock.install();
    await openEditor(page, DRAFT, [OTHER]);
    const requests = collectRequests(page);
    const browserDialogs = browserDialogsOf(page);
    const releaseDelete = await holdBack(page, `${API_ORIGIN}${DRAFT_PATH}`, (route) => route.fallback());
    await stopClock(page);
    await titleFieldOf(page).fill(MY_TITLE);
    await deleteThroughDialog(page);
    await page.clock.runFor(100);
    await expect.poll(() => methodsToDraft(requests)).toEqual(["DELETE"]);

    await page.keyboard.press("Escape");

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(switchOf(page, DELETE_EXHIBITION)).toBeDisabled();
    await page.clock.runFor(SAVE_DELAY_MS * 2);
    releaseDelete();
    await page.clock.resume();
    await expectDashboardWithout(page, DRAFT);
    expect(methodsToDraft(requests)).toEqual(["DELETE"]);
    expect(browserDialogs).toEqual([]);
  });
});

test.describe("deleting a published exhibition", () => {
  test("should offer no delete and say to unpublish the exhibition first", async ({ page }) => {
    const published = standInExhibition({ title: "Letters from Hue", status: "published" });

    await openEditor(page, published);

    await expect(page.getByText(UNPUBLISH_FIRST, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: DELETE_EXHIBITION })).toHaveCount(0);
  });

  test("should close the dialog, say to unpublish it first and keep the editor when the delete is refused as published", async ({
    page,
  }) => {
    const { exhibitions } = await openEditor(page, DRAFT);
    // Published in another tab after the editor showed the draft: the server refuses the delete (FR-007).
    exhibitions.stored = exhibitions.stored.map((stored) => ({ ...stored, status: "published" }));

    await deleteThroughDialog(page);

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByText(UNPUBLISH_FIRST, { exact: true })).toBeVisible();
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await expect(titleFieldOf(page)).toHaveValue(DRAFT.title);
    expect(deletesOf(exhibitions, DRAFT)).toHaveLength(1);
  });
});

test.describe("the delete's failures", () => {
  test("should close the dialog and say the exhibition no longer exists when the delete is answered not found", async ({
    page,
  }) => {
    const { exhibitions } = await openEditor(page, DRAFT);
    // Deleted in another tab after the editor showed it.
    exhibitions.stored = [];

    await deleteThroughDialog(page);

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByText(GONE, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: BACK_TO_DASHBOARD, exact: true })).toHaveAttribute("href", "/studio");
    expect(deletesOf(exhibitions, DRAFT)).toHaveLength(1);
  });

  test("should keep the dialog open saying the exhibition cannot be deleted right now when the delete cannot reach the server, and delete it with Delete once the server is back", async ({
    page,
  }) => {
    await openEditor(page, DRAFT, [OTHER]);
    const requests = collectRequests(page);
    const restore = await failApi(page, DRAFT_PATH, { isUnreachable: true });

    await deleteThroughDialog(page);

    await expect(dialogOf(page)).toBeVisible();
    await expect(dialogOf(page)).toContainText(CANNOT_DELETE);
    await expect(titleFieldOf(page)).toHaveValue(DRAFT.title);
    await expect(page.getByText(GONE, { exact: true })).toHaveCount(0);
    await restore();
    await confirmOf(page).click();
    await expectDashboardWithout(page, DRAFT);
    expect(methodsToDraft(requests)).toEqual(["DELETE", "DELETE"]);
  });

  // Added after the code (the owner's answer to the hand-over on #23, T007).
  test("should open the confirmation again saying the exhibition cannot be deleted right now when a delete left on its way by Escape cannot reach the server, and delete it with Delete once the server is back", async ({
    page,
  }) => {
    await openEditor(page, DRAFT, [OTHER]);
    const requests = collectRequests(page);
    const draftUrl = `${API_ORIGIN}${DRAFT_PATH}`;
    const releaseDelete = await holdBack(page, draftUrl, (route) => route.abort("connectionrefused"));
    await deleteThroughDialog(page);
    await expect.poll(() => methodsToDraft(requests)).toEqual(["DELETE"]);
    await page.keyboard.press("Escape");
    await expect(dialogOf(page)).toHaveCount(0);

    releaseDelete();

    await expect(dialogOf(page)).toBeVisible();
    await expect(dialogOf(page)).toContainText(CANNOT_DELETE);
    await page.unroute(draftUrl);
    await confirmOf(page).click();
    await expectDashboardWithout(page, DRAFT);
    expect(methodsToDraft(requests)).toEqual(["DELETE", "DELETE"]);
  });

  test("should renew a sign-in the server refuses at the delete, send the delete no second time by itself, and send it with the renewed sign-in with Delete", async ({
    page,
  }) => {
    const { auth, api, exhibitions } = await openEditor(page, DRAFT, [OTHER]);
    exhibitions.nextRequestEnds = "sign-in";

    await deleteThroughDialog(page);

    await expect.poll(() => callsTo(auth, RENEWAL_PATH).length).toBe(1);
    const renewed = `Bearer ${sessionOf(auth, 2).accessToken}`;
    await expect.poll(() => callsTo(api, "/me").at(-1)?.authorization).toBe(renewed);
    await expect(dialogOf(page)).toBeVisible();
    await expect(dialogOf(page)).toContainText(CANNOT_DELETE);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    expect(deletesOf(exhibitions, DRAFT)).toHaveLength(1);
    await confirmOf(page).click();
    await expectDashboardWithout(page, DRAFT);
    expect(deletesOf(exhibitions, DRAFT).map(({ authorization }) => authorization)).toEqual([
      `Bearer ${sessionOf(auth).accessToken}`,
      renewed,
    ]);
  });

  test("should show the refusal of 009, end the sign-in and send the delete once when the server refuses it as not invited", async ({
    page,
  }) => {
    const { auth, exhibitions } = await openEditor(page, DRAFT);
    exhibitions.nextRequestEnds = "invitation";

    await deleteThroughDialog(page);

    await expect(page.getByRole("alert").filter({ hasText: NOT_INVITED_MESSAGE })).toBeVisible();
    await expect.poll(() => callsTo(auth, SIGN_OUT_PATH).length).toBe(1);
    expect(deletesOf(exhibitions, DRAFT)).toHaveLength(1);
  });
});
