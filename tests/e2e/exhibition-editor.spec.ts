import { expect, type Page, type Request, type Route, test } from "@playwright/test";

import {
  API_ORIGIN,
  AUTH_ORIGIN,
  callsTo,
  expectNoSessionStored,
  failApi,
  NOT_INVITED_MESSAGE,
  RENEWAL_PATH,
  sessionOf,
  SIGN_IN_URL,
  SIGN_OUT_PATH,
} from "./auth-support.js";
import {
  BACK_TO_DASHBOARD,
  browserDialogsOf,
  chosenOptionOf,
  DESCRIPTION_LIMIT,
  descriptionFieldOf,
  editorPathOf,
  exhibitionRequestPathOf,
  type ExhibitionStandIn,
  GONE,
  languageFieldOf,
  openEditor,
  requestsTo,
  roomFieldOf,
  SAVE_DELAY_MS,
  signInWithExhibitions,
  standInExhibition,
  stopClock,
  TITLE_LIMIT,
  titleFieldOf,
} from "./exhibition-support.js";
import { NOTHING_HAPPENS_MS } from "./gallery-support.js";
import { collectRequests, dialogOf, expectNoScriptRan, holdBack, MARKUP, switchOf } from "./support.js";

// Spec 010 T006: the exhibition's editor at /studio/exhibitions/<id> (US1 scenarios 4 and 5, FR-015 to FR-021, FR-023,
// SC-002, SC-004), with stand-ins for the sign-in service and the server (`auth-support.ts`, `exhibition-support.ts`).
// Which save state each event leads to is tested in tests/web/autosave.test.ts, how each answer of the exhibition
// requests is read in tests/web/exhibitions-api.test.ts; here, what the person sees and which requests the page makes.
// The 2 seconds run on the page's clock, installed before the page loads and stopped while a test counts them.
// Page shape decided by the tests: the editor has the fields of the creation form (a text box "Title", a text box
// "Description", a select "Language"), the select "Room" shown with "Minimal" chosen but disabled, and the status as a
// word; the save state is a status region with one of the texts below; a failed save offers a button "Try again". A
// conflict is an alert holding the text below and the buttons "Load the latest version" and "Overwrite with my
// changes"; an exhibition that no longer exists is the text below with a link "Back to your exhibitions" to /studio; an
// exhibition that cannot be loaded is an alert with the text below and a button "Try again".

const SAVED = "All changes saved";
const NOT_SAVED_YET = "Not saved yet";
const SAVING = "Saving…";
const NOT_SAVED = "Changes not saved.";
const TRY_AGAIN = "Try again";
const TITLE_REQUIRED = "A title is required.";
const CONFLICT = "This exhibition was changed in another tab.";
const LOAD_LATEST = "Load the latest version";
const OVERWRITE = "Overwrite with my changes";
const CANNOT_BE_LOADED = "This exhibition cannot be loaded.";
const LATEST_UNAVAILABLE = "The latest version cannot be loaded.";
const CREATOR_AREA_UNAVAILABLE = "The creator area cannot be loaded.";
const DELETE_EXHIBITION = "Delete exhibition";

/** The creator's draft in English, at a revision other than 1 so the revision sent is the one received. */
const EXHIBITION = standInExhibition({
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: "en",
  revision: 4,
});
const EXHIBITION_PATH = exhibitionRequestPathOf(EXHIBITION.id);
/** The fields the page sends unchanged with a new title. */
const UNCHANGED = { description: EXHIBITION.description, lang: EXHIBITION.lang };
const MY_TITLE = "Spring light at noon";
const OTHER_TAB_TITLE = "Spring light, from the other tab";
const THIRD_TAB_TITLE = "Spring light, from a third tab";

const saveStatusOf = (page: Page) => page.getByRole("status");
const alertOf = (page: Page) => page.getByRole("alert");
const conflictNoticeOf = (page: Page) => alertOf(page).filter({ hasText: CONFLICT });
const choiceOf = (page: Page, name: string) => conflictNoticeOf(page).getByRole("button", { name, exact: true });

/** The saves (`PUT`) of `EXHIBITION` the server stand-in got. */
const savesTo = (exhibitions: ExhibitionStandIn) => callsTo(exhibitions, EXHIBITION_PATH, "PUT");

/** The saves among the requests the page made, also those a test holds back before the stand-in sees them. */
const savesIn = (requests: readonly Request[]) => requests.filter((request) => request.method() === "PUT");

/** `EXHIBITION` as the server stand-in keeps it now. */
const storedOf = (exhibitions: ExhibitionStandIn) => exhibitions.stored.find(({ id }) => id === EXHIBITION.id);

/** Types `title` into the editor's title and lets the 2 seconds pass, then lets the clock run again. */
async function typeTitleAndWait(page: Page, title: string): Promise<void> {
  await stopClock(page);
  await titleFieldOf(page).fill(title);
  await page.clock.runFor(SAVE_DELAY_MS);
  await page.clock.resume();
}

/** Lets twice the 2 seconds pass and checks that the stand-in got `count` saves of `EXHIBITION`, no more. */
async function expectSavesStayAt(page: Page, exhibitions: ExhibitionStandIn, count: number): Promise<void> {
  await stopClock(page);
  await page.clock.runFor(SAVE_DELAY_MS * 2);
  await page.waitForTimeout(NOTHING_HAPPENS_MS);
  expect(savesTo(exhibitions)).toHaveLength(count);
  await page.clock.resume();
}

/** Opens the editor, has another tab save first, and types a title, whose save then meets the conflict. */
async function saveIntoConflict(page: Page): Promise<ExhibitionStandIn> {
  const { exhibitions } = await openEditor(page, EXHIBITION);
  exhibitions.nextSaveMeets = { title: OTHER_TAB_TITLE };
  await typeTitleAndWait(page, MY_TITLE);
  await expect(conflictNoticeOf(page)).toBeVisible();
  return exhibitions;
}

/**
 * From a conflict: chooses "Load the latest version" with its read held back, then "Overwrite with my changes", whose
 * read and save reach the server stand-in, and waits until the page says all is saved. Gives the function that lets the
 * held read go on, answered by `answerOfHeldRead`.
 */
async function overwriteWhileLoadLatestIsHeld(
  page: Page,
  answerOfHeldRead: (route: Route) => Promise<void>,
): Promise<() => void> {
  const requests = collectRequests(page);
  const exhibitionUrl = `${API_ORIGIN}${EXHIBITION_PATH}`;
  const releaseRead = await holdBack(page, exhibitionUrl, answerOfHeldRead);
  await choiceOf(page, LOAD_LATEST).click();
  await expect.poll(() => requestsTo(requests, EXHIBITION_PATH).length).toBe(1);
  await page.unroute(exhibitionUrl);
  await choiceOf(page, OVERWRITE).click();
  await expect(saveStatusOf(page)).toHaveText(SAVED);
  return releaseRead;
}

/** Holds back the renewal of the sign-in until `release`; `requests` records every request the page makes from now on. */
async function holdRenewal(page: Page): Promise<{ requests: Request[]; release: () => void }> {
  const release = await holdBack(page, `${AUTH_ORIGIN}${RENEWAL_PATH}**`, (route) => route.fallback());
  return { requests: collectRequests(page), release };
}

/** Closes the page as a person leaving it would, and gives the type of each dialog the browser asked, accepting it. */
async function dialogsOnLeaving(page: Page): Promise<string[]> {
  const dialogs = browserDialogsOf(page);
  const closed = page.waitForEvent("close");
  await page.close({ runBeforeUnload: true });
  await closed;
  return dialogs;
}

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test.describe("the exhibition editor", () => {
  test("should show the title, description, language, the room it cannot change, the status word, and that all is saved", async ({
    page,
  }) => {
    const published = standInExhibition({
      title: "Letters from Hue",
      description: "Letters kept for fifty years.",
      lang: "vi",
      status: "published",
    });

    await openEditor(page, published);

    await expect(descriptionFieldOf(page)).toHaveValue(published.description);
    await expect(languageFieldOf(page).getByRole("option")).toHaveText(["English", "Vietnamese"]);
    await expect(chosenOptionOf(languageFieldOf(page))).toHaveText("Vietnamese");
    await expect(chosenOptionOf(roomFieldOf(page))).toHaveText("Minimal");
    await expect(roomFieldOf(page)).toBeDisabled();
    await expect(page.getByText("Published", { exact: true })).toBeVisible();
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    for (const field of [titleFieldOf(page), descriptionFieldOf(page), languageFieldOf(page)]) {
      await expect(field).toBeEditable();
    }
  });

  test("should send nothing before 2 s after the last key, then one save with all fields and the revision, saying Not saved yet, Saving… and All changes saved", async ({
    page,
  }) => {
    const { exhibitions } = await openEditor(page, EXHIBITION);
    const release = await holdBack(page, `${API_ORIGIN}${EXHIBITION_PATH}`, (route) => route.fallback());
    const requests = collectRequests(page);
    await stopClock(page);

    await titleFieldOf(page).fill(MY_TITLE);

    await expect(saveStatusOf(page)).toHaveText(NOT_SAVED_YET);
    await page.clock.runFor(SAVE_DELAY_MS - 1);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    expect(savesIn(requests)).toHaveLength(0);
    await expect(saveStatusOf(page)).toHaveText(NOT_SAVED_YET);
    await page.clock.runFor(1);
    await expect(saveStatusOf(page)).toHaveText(SAVING);
    release();
    await page.clock.resume();
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    expect(savesTo(exhibitions).map(({ body }) => body)).toEqual([{ title: MY_TITLE, ...UNCHANGED, revision: 4 }]);
    expect(storedOf(exhibitions)).toMatchObject({ title: MY_TITLE, revision: 5 });
  });

  test("should save a changed description and language with the title as it is", async ({ page }) => {
    const { exhibitions } = await openEditor(page, EXHIBITION);
    await stopClock(page);

    await descriptionFieldOf(page).fill("The river at noon.");
    await languageFieldOf(page).selectOption({ label: "Vietnamese" });
    await page.clock.runFor(SAVE_DELAY_MS);
    await page.clock.resume();

    await expect(saveStatusOf(page)).toHaveText(SAVED);
    expect(savesTo(exhibitions).map(({ body }) => body)).toEqual([
      { title: EXHIBITION.title, description: "The river at noon.", lang: "vi", revision: 4 },
    ]);
  });

  test("should save once, with the last change, after three changes 1 s apart", async ({ page }) => {
    const { exhibitions } = await openEditor(page, EXHIBITION);
    await stopClock(page);

    for (const title of ["Spring", "Spring light at", MY_TITLE]) {
      await titleFieldOf(page).fill(title);
      await page.clock.runFor(1000);
    }
    await page.clock.runFor(SAVE_DELAY_MS - 1000);
    await page.clock.resume();

    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    expect(savesTo(exhibitions).map(({ body }) => body)).toEqual([{ title: MY_TITLE, ...UNCHANGED, revision: 4 }]);
  });

  test("should keep a change typed while the save is on its way, and save it after the answer with the new revision", async ({
    page,
  }) => {
    const { exhibitions } = await openEditor(page, EXHIBITION);
    const release = await holdBack(page, `${API_ORIGIN}${EXHIBITION_PATH}`, (route) => route.fallback());
    await stopClock(page);
    await titleFieldOf(page).fill("Spring light at");
    await page.clock.runFor(SAVE_DELAY_MS);
    await expect(saveStatusOf(page)).toHaveText(SAVING);

    await titleFieldOf(page).fill(MY_TITLE);
    await page.clock.runFor(SAVE_DELAY_MS);
    release();
    await page.clock.resume();

    await expect.poll(() => savesTo(exhibitions).length).toBe(2);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await expect(titleFieldOf(page)).toHaveValue(MY_TITLE);
    expect(savesTo(exhibitions).map(({ body }) => body)).toEqual([
      { title: "Spring light at", ...UNCHANGED, revision: 4 },
      { title: MY_TITLE, ...UNCHANGED, revision: 5 },
    ]);
    expect(storedOf(exhibitions)).toMatchObject({ title: MY_TITLE, revision: 6 });
  });

  test("should keep the title at 120 and the description at 2000 characters when more is typed", async ({ page }) => {
    await openEditor(page, EXHIBITION);

    await titleFieldOf(page).fill("t".repeat(TITLE_LIMIT));
    await titleFieldOf(page).press("x");
    await descriptionFieldOf(page).fill("d".repeat(DESCRIPTION_LIMIT));
    await descriptionFieldOf(page).press("x");

    await expect(titleFieldOf(page)).toHaveValue("t".repeat(TITLE_LIMIT));
    await expect(descriptionFieldOf(page)).toHaveValue("d".repeat(DESCRIPTION_LIMIT));
  });

  test("should show a title and a description holding markup as text and run no script", async ({ page }) => {
    await openEditor(page, standInExhibition({ title: MARKUP, description: MARKUP }));

    await expect(descriptionFieldOf(page)).toHaveValue(MARKUP);
    await expectNoScriptRan(page);
  });
});

test.describe("the editor's conflict", () => {
  test("should show the notice with its two choices, disable the fields, keep what was typed and save nothing more until a choice", async ({
    page,
  }) => {
    const exhibitions = await saveIntoConflict(page);

    await expect(choiceOf(page, LOAD_LATEST)).toBeVisible();
    await expect(choiceOf(page, OVERWRITE)).toBeVisible();
    for (const field of [titleFieldOf(page), descriptionFieldOf(page), languageFieldOf(page)]) {
      await expect(field).toBeDisabled();
    }
    await expect(titleFieldOf(page)).toHaveValue(MY_TITLE);
    await expectSavesStayAt(page, exhibitions, 1);
    expect(savesTo(exhibitions).map(({ body }) => body)).toEqual([{ title: MY_TITLE, ...UNCHANGED, revision: 4 }]);
    expect(storedOf(exhibitions)).toMatchObject({ title: OTHER_TAB_TITLE, revision: 5 });
  });

  test("should keep both choices on the page after Escape is pressed three times", async ({ page }) => {
    await saveIntoConflict(page);

    for (const key of ["Escape", "Escape", "Escape"]) await page.keyboard.press(key);

    await expect(choiceOf(page, LOAD_LATEST)).toBeVisible();
    await expect(choiceOf(page, OVERWRITE)).toBeVisible();
    await expect(titleFieldOf(page)).toBeDisabled();
  });

  test("should show the other tab's fields as saved with Load the latest version, and send no save", async ({
    page,
  }) => {
    const exhibitions = await saveIntoConflict(page);

    await choiceOf(page, LOAD_LATEST).click();

    await expect(titleFieldOf(page)).toHaveValue(OTHER_TAB_TITLE);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await expect(conflictNoticeOf(page)).toHaveCount(0);
    await expect(titleFieldOf(page)).toBeEditable();
    await expect(descriptionFieldOf(page)).toHaveValue(EXHIBITION.description);
    expect(savesTo(exhibitions)).toHaveLength(1);
  });

  test("should send one save of the fields on the page with the latest revision with Overwrite with my changes", async ({
    page,
  }) => {
    const exhibitions = await saveIntoConflict(page);

    await choiceOf(page, OVERWRITE).click();

    await expect.poll(() => savesTo(exhibitions).length).toBe(2);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await expect(conflictNoticeOf(page)).toHaveCount(0);
    await expect(titleFieldOf(page)).toBeEditable();
    expect(savesTo(exhibitions).at(-1)?.body).toEqual({ title: MY_TITLE, ...UNCHANGED, revision: 5 });
    expect(storedOf(exhibitions)).toMatchObject({ title: MY_TITLE, revision: 6 });
  });

  test("should show the notice again, and overwrite nothing, when another change is saved during the overwrite", async ({
    page,
  }) => {
    const exhibitions = await saveIntoConflict(page);
    exhibitions.nextSaveMeets = { title: THIRD_TAB_TITLE };

    await choiceOf(page, OVERWRITE).click();

    await expect.poll(() => savesTo(exhibitions).length).toBe(2);
    await expect(choiceOf(page, LOAD_LATEST)).toBeVisible();
    await expect(choiceOf(page, OVERWRITE)).toBeVisible();
    await expect(titleFieldOf(page)).toBeDisabled();
    await expectSavesStayAt(page, exhibitions, 2);
    expect(storedOf(exhibitions)).toMatchObject({ title: THIRD_TAB_TITLE, revision: 6 });
    // Overwritten only once the creator chooses again.
    await choiceOf(page, OVERWRITE).click();
    await expect.poll(() => savesTo(exhibitions).length).toBe(3);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    expect(savesTo(exhibitions).map(({ body }) => body.revision)).toEqual([4, 5, 6]);
    expect(storedOf(exhibitions)).toMatchObject({ title: MY_TITLE, revision: 7 });
  });

  test("should say the exhibition no longer exists when the latest version is answered not found", async ({ page }) => {
    const exhibitions = await saveIntoConflict(page);
    exhibitions.stored = [];

    await choiceOf(page, LOAD_LATEST).click();

    await expect(page.getByText(GONE, { exact: true })).toBeVisible();
    await expect(conflictNoticeOf(page)).toHaveCount(0);
    expect(savesTo(exhibitions)).toHaveLength(1);
  });

  test("should say the latest version cannot be loaded and keep both choices when its read fails, and load it when chosen again", async ({
    page,
  }) => {
    const exhibitions = await saveIntoConflict(page);
    const restore = await failApi(page, EXHIBITION_PATH);

    await choiceOf(page, LOAD_LATEST).click();

    await expect(conflictNoticeOf(page)).toContainText(LATEST_UNAVAILABLE);
    await expect(choiceOf(page, LOAD_LATEST)).toBeVisible();
    await expect(choiceOf(page, OVERWRITE)).toBeVisible();
    await expect(titleFieldOf(page)).toHaveValue(MY_TITLE);
    await restore();
    await choiceOf(page, LOAD_LATEST).click();
    await expect(titleFieldOf(page)).toHaveValue(OTHER_TAB_TITLE);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await expect(page.getByText(LATEST_UNAVAILABLE)).toHaveCount(0);
    expect(savesTo(exhibitions)).toHaveLength(1);
  });

  // Added after the code (the branch's review: a load latest read that answers once the conflict has ended).
  test("should not say the latest version cannot be loaded at a later conflict when a load latest read fails after an overwrite ended the conflict", async ({
    page,
  }) => {
    const exhibitions = await saveIntoConflict(page);
    const releaseRead = await overwriteWhileLoadLatestIsHeld(page, (route) => route.abort("connectionrefused"));
    const readFailed = page.waitForEvent("requestfailed");

    releaseRead();
    await readFailed;

    exhibitions.nextSaveMeets = { title: THIRD_TAB_TITLE };
    await typeTitleAndWait(page, "Spring light at dusk");
    await expect(conflictNoticeOf(page)).toBeVisible();
    await expect(page.getByText(LATEST_UNAVAILABLE)).toHaveCount(0);
    expect(storedOf(exhibitions)).toMatchObject({ title: THIRD_TAB_TITLE });
  });

  test("should name the overwritten title, not a late load latest read's, in the delete confirmation once the title is cleared", async ({
    page,
  }) => {
    const exhibitions = await saveIntoConflict(page);
    const releaseRead = await overwriteWhileLoadLatestIsHeld(page, (route) => route.fallback());
    // Another tab saves a third title before the held read reaches the server, so the read answers it.
    exhibitions.stored = exhibitions.stored.map((stored) =>
      stored.id === EXHIBITION.id ? { ...stored, title: THIRD_TAB_TITLE, revision: stored.revision + 1 } : stored,
    );
    const lateRead = page.waitForResponse(
      (response) => response.request().method() === "GET" && new URL(response.url()).pathname === EXHIBITION_PATH,
    );

    releaseRead();
    await lateRead;

    await titleFieldOf(page).fill("");
    await switchOf(page, DELETE_EXHIBITION).click();
    await expect(dialogOf(page)).toContainText(MY_TITLE);
    await expect(dialogOf(page)).not.toContainText(THIRD_TAB_TITLE);
    await expect(titleFieldOf(page)).toHaveValue("");
  });
});

test.describe("the editor's failures", () => {
  test("should say the changes are not saved and keep them when the save fails, and save them with Try again", async ({
    page,
  }) => {
    const { exhibitions } = await openEditor(page, EXHIBITION);
    const restore = await failApi(page, EXHIBITION_PATH);

    await typeTitleAndWait(page, MY_TITLE);

    await expect(saveStatusOf(page)).toHaveText(NOT_SAVED);
    await expect(titleFieldOf(page)).toHaveValue(MY_TITLE);
    expect(storedOf(exhibitions)).toMatchObject({ title: EXHIBITION.title, revision: 4 });
    await restore();
    await switchOf(page, TRY_AGAIN).click();
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    expect(savesTo(exhibitions).map(({ body }) => body)).toEqual([{ title: MY_TITLE, ...UNCHANGED, revision: 4 }]);
  });

  test("should say a title is required and send nothing while the title is empty", async ({ page }) => {
    const { exhibitions } = await openEditor(page, EXHIBITION);

    await titleFieldOf(page).fill("");

    await expect(page.getByText(TITLE_REQUIRED, { exact: true })).toBeVisible();
    await expectSavesStayAt(page, exhibitions, 0);
    await expect(saveStatusOf(page)).not.toHaveText(SAVED);
    // The title given afterwards: once its save is sent, a save of the empty title would have been recorded.
    await typeTitleAndWait(page, MY_TITLE);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await expect(page.getByText(TITLE_REQUIRED, { exact: true })).toHaveCount(0);
    expect(savesTo(exhibitions).map(({ body }) => body.title)).toEqual([MY_TITLE]);
  });

  test("should say the exhibition no longer exists, with a link to the dashboard, when the save is answered not found", async ({
    page,
  }) => {
    const { exhibitions } = await openEditor(page, EXHIBITION);
    exhibitions.stored = [];

    await typeTitleAndWait(page, MY_TITLE);

    await expect(page.getByText(GONE, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: BACK_TO_DASHBOARD, exact: true })).toHaveAttribute("href", "/studio");
    expect(savesTo(exhibitions)).toHaveLength(1);
  });

  test("should say the exhibition no longer exists, with a link to the dashboard, at the editor address of an unknown id", async ({
    page,
  }) => {
    const unknownId = crypto.randomUUID();
    const { exhibitions } = await signInWithExhibitions(page, [EXHIBITION]);

    await page.goto(editorPathOf(unknownId));

    await expect(page.getByText(GONE, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: BACK_TO_DASHBOARD, exact: true })).toHaveAttribute("href", "/studio");
    expect(callsTo(exhibitions, exhibitionRequestPathOf(unknownId), "GET").length).toBeGreaterThan(0);
  });

  test("should say the exhibition cannot be loaded when the server answers 500, and load it with Try again", async ({
    page,
  }) => {
    await signInWithExhibitions(page, [EXHIBITION]);
    const restore = await failApi(page, EXHIBITION_PATH);

    await page.goto(editorPathOf(EXHIBITION.id));

    await expect(alertOf(page)).toHaveText(CANNOT_BE_LOADED);
    await expect(titleFieldOf(page)).toHaveCount(0);
    await restore();
    await switchOf(page, TRY_AGAIN).click();
    await expect(titleFieldOf(page)).toHaveValue(EXHIBITION.title);
    await expect(alertOf(page)).toHaveCount(0);
  });

  test("should renew a sign-in the server refuses as not signed in at a save, keep what was typed, and save it with the renewed sign-in", async ({
    page,
  }) => {
    const { auth, exhibitions } = await openEditor(page, EXHIBITION);
    const first = sessionOf(auth);
    exhibitions.nextRequestEnds = "sign-in";
    const release = await holdBack(page, `${AUTH_ORIGIN}${RENEWAL_PATH}**`, (route) => route.fallback());
    const requests = collectRequests(page);

    await typeTitleAndWait(page, MY_TITLE);

    // While the renewal is on its way, the page says the changes are not saved and still shows them.
    await expect.poll(() => requests.some((request) => new URL(request.url()).pathname === RENEWAL_PATH)).toBe(true);
    await expect(saveStatusOf(page)).toHaveText(NOT_SAVED);
    await expect(titleFieldOf(page)).toHaveValue(MY_TITLE);
    release();
    await expect.poll(() => callsTo(auth, RENEWAL_PATH).length).toBe(1);
    await expect.poll(() => savesTo(exhibitions).length).toBe(2);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await expect(titleFieldOf(page)).toHaveValue(MY_TITLE);
    const saves = savesTo(exhibitions);
    expect(saves.map(({ authorization }) => authorization)).toEqual([
      `Bearer ${first.accessToken}`,
      `Bearer ${sessionOf(auth, 2).accessToken}`,
    ]);
    expect(saves.at(-1)?.body).toEqual({ title: MY_TITLE, ...UNCHANGED, revision: 4 });
    expect(storedOf(exhibitions)).toMatchObject({ title: MY_TITLE, revision: 5 });
  });

  test("should show the refusal of 009, end the sign-in and store nothing when the server refuses a save as not invited", async ({
    page,
  }) => {
    const { auth, exhibitions } = await openEditor(page, EXHIBITION);
    exhibitions.nextRequestEnds = "invitation";

    await typeTitleAndWait(page, MY_TITLE);

    await expect(alertOf(page).filter({ hasText: NOT_INVITED_MESSAGE })).toBeVisible();
    await expect.poll(() => callsTo(auth, SIGN_OUT_PATH).length).toBe(1);
    await expect(page.getByText(SAVED, { exact: true })).toHaveCount(0);
    expect(savesTo(exhibitions)).toHaveLength(1);
    expect(storedOf(exhibitions)).toMatchObject({ title: EXHIBITION.title, revision: 4 });
  });
});

test.describe("the editor and a renewal of the sign-in", () => {
  test("should send no exhibition request with the first sign-in when the first /me at the editor's address is refused as not signed in", async ({
    page,
  }) => {
    const { auth, api, exhibitions } = await signInWithExhibitions(page, [EXHIBITION]);
    api.refusedTokens.push(sessionOf(auth).accessToken);

    await page.goto(editorPathOf(EXHIBITION.id));

    await expect(titleFieldOf(page)).toHaveValue(EXHIBITION.title);
    expect(callsTo(auth, RENEWAL_PATH)).toHaveLength(1);
    expect(callsTo(exhibitions, EXHIBITION_PATH).map(({ authorization }) => authorization)).toEqual([
      `Bearer ${sessionOf(auth, 2).accessToken}`,
    ]);
  });

  test("should show no editor and send no exhibition request while the first /me at the editor's address is unavailable, and load the editor once with Try again", async ({
    page,
  }) => {
    const { exhibitions } = await signInWithExhibitions(page, [EXHIBITION]);
    const restoreMe = await failApi(page, "/me");

    await page.goto(editorPathOf(EXHIBITION.id));

    await expect(alertOf(page).filter({ hasText: CREATOR_AREA_UNAVAILABLE })).toBeVisible();
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    expect(callsTo(exhibitions, EXHIBITION_PATH)).toHaveLength(0);
    await expect(titleFieldOf(page)).toHaveCount(0);
    await restoreMe();
    await switchOf(page, TRY_AGAIN).click();
    await expect(titleFieldOf(page)).toHaveValue(EXHIBITION.title);
    expect(callsTo(exhibitions, EXHIBITION_PATH).map(({ method }) => method)).toEqual(["GET"]);
  });

  test("should keep the editor and what was typed while the creator area cannot reach the server after a renewal, and save it after Try again", async ({
    page,
  }) => {
    const { auth, exhibitions } = await openEditor(page, EXHIBITION);
    exhibitions.nextRequestEnds = "sign-in";
    const { requests, release } = await holdRenewal(page);
    await typeTitleAndWait(page, MY_TITLE);
    await expect.poll(() => requestsTo(requests, RENEWAL_PATH).length).toBe(1);
    const restoreMe = await failApi(page, "/me");

    release();

    await expect(alertOf(page).filter({ hasText: CREATOR_AREA_UNAVAILABLE })).toBeVisible();
    await expect(titleFieldOf(page)).toHaveValue(MY_TITLE);
    await restoreMe();
    await switchOf(page, TRY_AGAIN).click();
    await expect.poll(() => savesTo(exhibitions).length).toBe(2);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await expect(conflictNoticeOf(page)).toHaveCount(0);
    expect(savesTo(exhibitions).at(-1)).toMatchObject({
      authorization: `Bearer ${sessionOf(auth, 2).accessToken}`,
      body: { title: MY_TITLE, ...UNCHANGED, revision: 4 },
    });
  });

  test("should not end the sign-in when a save refused as not signed in lands while the renewed sign-in is checked, and save with the renewed one", async ({
    page,
  }) => {
    const { auth, exhibitions } = await openEditor(page, EXHIBITION);
    exhibitions.nextRequestEnds = "sign-in";
    const { requests, release } = await holdRenewal(page);
    await typeTitleAndWait(page, "Spring light at");
    await expect.poll(() => requestsTo(requests, RENEWAL_PATH).length).toBe(1);
    const releaseMe = await holdBack(page, `${API_ORIGIN}/me`, (route) => route.fallback());
    const meChecksBefore = requestsTo(requests, "/me").length;
    release();
    await expect.poll(() => requestsTo(requests, "/me").length).toBeGreaterThan(meChecksBefore);
    // A save refused as not signed in lands while that /me is on its way, as a late answer to the first sign-in would.
    const restoreSaves = await failApi(page, EXHIBITION_PATH, { status: 401, body: { error: "not-signed-in" } });
    const savesBefore = savesIn(requests).length;

    await typeTitleAndWait(page, MY_TITLE);
    await expect.poll(() => savesIn(requests).length).toBe(savesBefore + 1);
    await expect(saveStatusOf(page)).toHaveText(NOT_SAVED);
    await restoreSaves();
    releaseMe();

    await expect.poll(() => savesTo(exhibitions).length).toBe(2);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    expect(callsTo(auth, SIGN_OUT_PATH)).toHaveLength(0);
    // The refused save joined the renewal's /me instead of sending one more.
    expect(requestsTo(requests, "/me")).toHaveLength(meChecksBefore + 1);
    expect(savesTo(exhibitions).at(-1)).toMatchObject({
      authorization: `Bearer ${sessionOf(auth, 2).accessToken}`,
      body: { title: MY_TITLE, ...UNCHANGED, revision: 4 },
    });
  });

  // Added after the code (the owner's answer to the hand-over on #23: "renew once" is once per refusal).
  test("should renew again, keep the sign-in and save with the newest sign-in when a later save is refused as not signed in after a renewal ended", async ({
    page,
  }) => {
    const { auth, exhibitions } = await openEditor(page, EXHIBITION);
    exhibitions.nextRequestEnds = "sign-in";
    await typeTitleAndWait(page, "Spring light at");
    await expect.poll(() => savesTo(exhibitions).length).toBe(2);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    expect(callsTo(auth, RENEWAL_PATH)).toHaveLength(1);
    exhibitions.nextRequestEnds = "sign-in";

    await typeTitleAndWait(page, MY_TITLE);

    await expect.poll(() => callsTo(auth, RENEWAL_PATH).length).toBe(2);
    await expect.poll(() => savesTo(exhibitions).length).toBe(4);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    await expect(titleFieldOf(page)).toHaveValue(MY_TITLE);
    expect(callsTo(auth, SIGN_OUT_PATH)).toHaveLength(0);
    expect(callsTo(auth, RENEWAL_PATH).map(({ body }) => body.refresh_token)).toEqual([
      sessionOf(auth).refreshToken,
      sessionOf(auth, 2).refreshToken,
    ]);
    expect(savesTo(exhibitions).at(-1)).toMatchObject({
      authorization: `Bearer ${sessionOf(auth, 3).accessToken}`,
      body: { title: MY_TITLE, ...UNCHANGED, revision: 5 },
    });
    expect(storedOf(exhibitions)).toMatchObject({ title: MY_TITLE, revision: 6 });
  });

  // Added after the code (the branch's review: the way around the once-per-refusal renewal).
  test("should end on the sign-in page after one more renewal, with no session stored, when the server refuses every sign-in after a renewal ended", async ({
    page,
  }) => {
    const { auth, api, exhibitions } = await openEditor(page, EXHIBITION);
    exhibitions.nextRequestEnds = "sign-in";
    await typeTitleAndWait(page, "Spring light at");
    await expect.poll(() => savesTo(exhibitions).length).toBe(2);
    await expect(saveStatusOf(page)).toHaveText(SAVED);
    exhibitions.nextRequestEnds = "sign-in";
    api.isEveryTokenRefused = true;

    await typeTitleAndWait(page, MY_TITLE);

    await expect(page).toHaveURL(SIGN_IN_URL);
    expect(callsTo(auth, RENEWAL_PATH)).toHaveLength(2);
    for (const { accessToken } of auth.sessions) await expectNoSessionStored(page, accessToken);
    expect(auth.sessions).toHaveLength(3);
  });
});

test.describe("leaving the editor", () => {
  test("should ask the browser's confirmation when the changes are not saved", async ({ page }) => {
    await openEditor(page, EXHIBITION);
    await stopClock(page);
    await titleFieldOf(page).click();
    await titleFieldOf(page).press("End");
    await titleFieldOf(page).pressSequentially(" at noon");
    await expect(saveStatusOf(page)).toHaveText(NOT_SAVED_YET);

    expect(await dialogsOnLeaving(page)).toEqual(["beforeunload"]);
  });

  test("should not ask the browser's confirmation when all changes are saved", async ({ page }) => {
    await openEditor(page, EXHIBITION);
    await stopClock(page);
    await titleFieldOf(page).click();
    await titleFieldOf(page).press("End");
    await titleFieldOf(page).pressSequentially(" at noon");
    await page.clock.runFor(SAVE_DELAY_MS);
    await page.clock.resume();
    await expect(saveStatusOf(page)).toHaveText(SAVED);

    expect(await dialogsOnLeaving(page)).toEqual([]);
  });
});
