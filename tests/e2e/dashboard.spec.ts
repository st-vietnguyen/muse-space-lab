import { expect, type Page, test } from "@playwright/test";

import {
  callsTo,
  failApi,
  INVITED_EMAIL,
  NOT_INVITED_MESSAGE,
  RENEWAL_PATH,
  sessionOf,
  SIGN_OUT_PATH,
  STUDIO_URL,
} from "./auth-support.js";
import {
  chosenOptionOf,
  DESCRIPTION_LIMIT,
  descriptionFieldOf,
  EXHIBITIONS_PATH,
  languageFieldOf,
  OTHER_CREATOR_EMAIL,
  roomFieldOf,
  signInWithExhibitions,
  standInExhibition,
  TITLE_LIMIT,
  titleFieldOf,
} from "./exhibition-support.js";
import { NOTHING_HAPPENS_MS } from "./gallery-support.js";
import { expectNoScriptRan, holdBack, MARKUP, switchOf } from "./support.js";

// Spec 010 T005: the dashboard at /studio and the creation form at /studio/new (US1 scenarios 1 to 3, US3 scenario 4,
// FR-005, FR-013, FR-014, FR-020, FR-023, SC-001), with stand-ins for the sign-in service and the server
// (`auth-support.ts`, `exhibition-support.ts`). How each answer of the exhibition requests is read is tested in
// tests/web/exhibitions-api.test.ts, which addresses are the creator pages in tests/web/page.test.ts and
// tests/web/studio-view.test.ts; here, what the person sees and which requests the page makes.
// Page shape decided by the tests: the dashboard lists the creator's exhibitions as list items, each with a link to its
// editor holding its title, and its status as a word; with none, the text below; in both, a link "New exhibition" to
// /studio/new. A list that cannot be loaded is an alert with the text below and a button "Try again". The creation
// form has a text box "Title", a text box "Description", a select "Language" with nothing chosen, a select "Room" with
// "Minimal" alone and chosen, and a button "Create"; a field missing is named by the page's own text below (not only
// the browser's), and a creation that fails is an alert with one of the texts below.

const NEW_EXHIBITION = "New exhibition";
const NO_EXHIBITIONS = "You have no exhibitions yet.";
const LIST_CANNOT_BE_LOADED = "Your exhibitions cannot be loaded.";
const TRY_AGAIN = "Try again";
const CREATE = "Create";
const TITLE_REQUIRED = "A title is required.";
const LANGUAGE_REQUIRED = "A language is required.";
const CREATION_FAILED = "The exhibition could not be created. Try again.";
const CREATION_REFUSED = "The exhibition could not be created. Check the title, description and language.";
const NEW_EXHIBITION_URL = /\/studio\/new$/;
const EDITOR_URL = /\/studio\/exhibitions\/[0-9a-f-]{36}$/;
/** The editor pages, as the website serves them (not the server's exhibition paths). */
const EDITOR_PAGES = "**/studio/exhibitions/*";

const TITLE = "Spring light";
const DESCRIPTION = "Paintings of the river at dawn.";

/** The signed-in creator's exhibitions in each status, most recently changed first, and another creator's. */
const DRAFT = standInExhibition({ title: "Harbour at dusk", status: "draft", updatedAt: "2026-12-03T09:00:00.000Z" });
const UNPUBLISHED = standInExhibition({
  title: "Letters from Hue",
  status: "unpublished",
  updatedAt: "2026-12-02T09:00:00.000Z",
});
const PUBLISHED = standInExhibition({
  title: "The chair by the window",
  status: "published",
  updatedAt: "2026-12-01T09:00:00.000Z",
});
const OTHER_CREATORS = standInExhibition({ title: "Someone else's garden", ownerEmail: OTHER_CREATOR_EMAIL });

/** The status words, each with the ones its list item must not show (FR-013). */
const LISTED = [
  { exhibition: DRAFT, word: "Draft", otherWords: ["Published", "Unpublished"] },
  { exhibition: UNPUBLISHED, word: "Unpublished", otherWords: ["Draft", "Published"] },
  { exhibition: PUBLISHED, word: "Published", otherWords: ["Draft", "Unpublished"] },
];

/** Forms the page must not send, and the text that names what is missing (FR-014, "Edge cases"). */
const INCOMPLETE_FORMS = [
  {
    situation: "without a title",
    title: "",
    language: "Vietnamese",
    message: TITLE_REQUIRED,
    notShown: LANGUAGE_REQUIRED,
  },
  {
    situation: "with a title of spaces",
    title: "   ",
    language: "Vietnamese",
    message: TITLE_REQUIRED,
    notShown: LANGUAGE_REQUIRED,
  },
  {
    situation: "without a language",
    title: TITLE,
    language: null,
    message: LANGUAGE_REQUIRED,
    notShown: TITLE_REQUIRED,
  },
];

/** The two ways a creation fails that the form must survive (FR-020). */
const CREATION_FAILURES = [
  { situation: "the server answers 500", failure: { status: 500 }, message: CREATION_FAILED },
  {
    situation: "the server answers invalid",
    failure: { status: 400, body: { error: "invalid" } },
    message: CREATION_REFUSED,
  },
];

const listItemsOf = (page: Page) => page.getByRole("listitem");
const newExhibitionLinkOf = (page: Page) => page.getByRole("link", { name: NEW_EXHIBITION, exact: true });

/** From the dashboard: opens the creation form with "New exhibition" and waits for it. */
async function openNewExhibitionForm(page: Page): Promise<void> {
  await newExhibitionLinkOf(page).click();
  await expect(page).toHaveURL(NEW_EXHIBITION_URL);
  await expect(titleFieldOf(page)).toBeEditable();
}

/**
 * On the creation form: types the title and the description, and chooses `language`: "Vietnamese" when it is not given,
 * none with `null`.
 */
async function fillForm(
  page: Page,
  {
    title = TITLE,
    description = DESCRIPTION,
    language = "Vietnamese",
  }: { title?: string; description?: string; language?: string | null } = {},
): Promise<void> {
  await titleFieldOf(page).fill(title);
  await descriptionFieldOf(page).fill(description);
  if (language !== null) await languageFieldOf(page).selectOption({ label: language });
}

test.describe("the dashboard", () => {
  test("should list the creator's exhibitions only, most recently changed first, each with its title and status word", async ({
    page,
  }) => {
    await signInWithExhibitions(page, [PUBLISHED, OTHER_CREATORS, DRAFT, UNPUBLISHED]);

    await expect(listItemsOf(page)).toHaveCount(LISTED.length);
    for (const [index, { exhibition, word, otherWords }] of LISTED.entries()) {
      const item = listItemsOf(page).nth(index);
      await expect(item).toContainText(exhibition.title);
      await expect(item).toContainText(word);
      for (const otherWord of otherWords) await expect(item).not.toContainText(otherWord);
    }
    await expect(page.getByText(OTHER_CREATORS.title)).toHaveCount(0);
    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
    await expect(newExhibitionLinkOf(page)).toHaveAttribute("href", "/studio/new");
  });

  test("should say the creator has no exhibitions yet and offer New exhibition when only another creator has one", async ({
    page,
  }) => {
    await signInWithExhibitions(page, [OTHER_CREATORS]);

    await expect(page.getByText(NO_EXHIBITIONS, { exact: true })).toBeVisible();
    await expect(newExhibitionLinkOf(page)).toHaveAttribute("href", "/studio/new");
    await expect(listItemsOf(page)).toHaveCount(0);
  });

  test("should open an exhibition's editor address with the link of its list item", async ({ page }) => {
    await signInWithExhibitions(page, [DRAFT, PUBLISHED]);

    await listItemsOf(page).getByRole("link", { name: PUBLISHED.title }).click();

    await expect(page).toHaveURL(new RegExp(`/studio/exhibitions/${PUBLISHED.id}$`));
  });

  test("should show a title holding markup as text and run no script", async ({ page }) => {
    await signInWithExhibitions(page, [standInExhibition({ title: MARKUP })]);

    await expect(listItemsOf(page)).toContainText(MARKUP);
    await expectNoScriptRan(page);
  });

  test("should say the exhibitions cannot be loaded when the server answers 500, and load them with Try again", async ({
    page,
  }) => {
    const { exhibitions } = await signInWithExhibitions(page, [DRAFT]);
    await expect(listItemsOf(page)).toHaveCount(1);
    const restore = await failApi(page, "/exhibitions");

    await page.reload();

    await expect(page.getByRole("alert")).toHaveText(LIST_CANNOT_BE_LOADED);
    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
    const listCallsBefore = callsTo(exhibitions, EXHIBITIONS_PATH, "GET").length;
    await restore();
    await switchOf(page, TRY_AGAIN).click();
    await expect(listItemsOf(page)).toContainText(DRAFT.title);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "GET").length).toBeGreaterThan(listCallsBefore);
  });

  test("should renew a sign-in the server refuses as not signed in at the list, and then list the exhibitions", async ({
    page,
  }) => {
    const { auth, api, exhibitions } = await signInWithExhibitions(page, [DRAFT]);
    await expect(listItemsOf(page)).toHaveCount(1);
    const first = sessionOf(auth);
    exhibitions.nextRequestEnds = "sign-in";

    await page.reload();

    await expect.poll(() => callsTo(auth, RENEWAL_PATH).length).toBe(1);
    await expect(listItemsOf(page)).toContainText(DRAFT.title);
    await expect(page).toHaveURL(STUDIO_URL);
    expect(callsTo(auth, RENEWAL_PATH).map(({ body }) => body)).toEqual([
      expect.objectContaining({ refresh_token: first.refreshToken }),
    ]);
    const renewed = `Bearer ${sessionOf(auth, 2).accessToken}`;
    expect(callsTo(api, "/me").at(-1)?.authorization).toBe(renewed);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "GET").at(-1)?.authorization).toBe(renewed);
  });

  test("should show the refusal of 009 and end the sign-in when the server refuses the list as not invited", async ({
    page,
  }) => {
    const { auth, exhibitions } = await signInWithExhibitions(page, [DRAFT]);
    await expect(listItemsOf(page)).toHaveCount(1);
    exhibitions.nextRequestEnds = "invitation";

    await page.reload();

    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await expect.poll(() => callsTo(auth, SIGN_OUT_PATH).length).toBe(1);
    await expect(page.getByText(DRAFT.title)).toHaveCount(0);
  });
});

test.describe("the creation form", () => {
  test("should create a draft from the title, description, Vietnamese and the minimal room, open its editor, and list it as Draft", async ({
    page,
  }) => {
    const { auth, exhibitions } = await signInWithExhibitions(page);
    await openNewExhibitionForm(page);
    await expect(languageFieldOf(page)).toHaveValue("");
    await expect(roomFieldOf(page).getByRole("option")).toHaveCount(1);
    await expect(chosenOptionOf(roomFieldOf(page))).toHaveText("Minimal");

    await fillForm(page);
    await switchOf(page, CREATE).click();

    await expect(page).toHaveURL(EDITOR_URL);
    const posts = callsTo(exhibitions, EXHIBITIONS_PATH, "POST");
    expect(posts.map(({ body }) => body)).toEqual([
      { title: TITLE, description: DESCRIPTION, lang: "vi", template: "minimal@1" },
    ]);
    expect(posts[0]?.authorization).toBe(`Bearer ${sessionOf(auth).accessToken}`);
    const [created] = exhibitions.stored;
    expect(new URL(page.url()).pathname).toBe(`/studio/exhibitions/${created?.id}`);
    await page.goto("/studio");
    await expect(listItemsOf(page)).toHaveCount(1);
    await expect(listItemsOf(page)).toContainText(TITLE);
    await expect(listItemsOf(page)).toContainText("Draft");
  });

  for (const { situation, title, language, message, notShown } of INCOMPLETE_FORMS) {
    test(`should name what is missing and send nothing ${situation}`, async ({ page }) => {
      const { exhibitions } = await signInWithExhibitions(page);
      await openNewExhibitionForm(page);

      await fillForm(page, { title, language });
      await switchOf(page, CREATE).click();

      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect(page.getByText(notShown, { exact: true })).toHaveCount(0);
      await expect(page).toHaveURL(NEW_EXHIBITION_URL);
      // The form completed afterwards: once its creation is sent, a request for the incomplete one would be recorded.
      await fillForm(page);
      await switchOf(page, CREATE).click();
      await expect(page).toHaveURL(EDITOR_URL);
      expect(callsTo(exhibitions, EXHIBITIONS_PATH, "POST").map(({ body }) => body.title)).toEqual([TITLE]);
    });
  }

  for (const { situation, failure, message } of CREATION_FAILURES) {
    test(`should say the exhibition could not be created, keep what was typed and open no editor when ${situation}`, async ({
      page,
    }) => {
      await signInWithExhibitions(page);
      await openNewExhibitionForm(page);
      await fillForm(page);
      await failApi(page, "/exhibitions", failure);

      await switchOf(page, CREATE).click();

      await expect(page.getByRole("alert")).toHaveText(message);
      await expect(page).toHaveURL(NEW_EXHIBITION_URL);
      await expect(titleFieldOf(page)).toHaveValue(TITLE);
      await expect(descriptionFieldOf(page)).toHaveValue(DESCRIPTION);
      await expect(chosenOptionOf(languageFieldOf(page))).toHaveText("Vietnamese");
    });
  }

  test("should create an exhibition with an empty description", async ({ page }) => {
    const { exhibitions } = await signInWithExhibitions(page);
    await openNewExhibitionForm(page);

    await fillForm(page, { description: "" });
    await switchOf(page, CREATE).click();

    await expect(page).toHaveURL(EDITOR_URL);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "POST").map(({ body }) => body)).toEqual([
      { title: TITLE, description: "", lang: "vi", template: "minimal@1" },
    ]);
  });

  test("should renew a sign-in the server refuses as not signed in at the creation, open no editor, and create with the renewed sign-in", async ({
    page,
  }) => {
    const { auth, api, exhibitions } = await signInWithExhibitions(page);
    await openNewExhibitionForm(page);
    const first = sessionOf(auth);
    await fillForm(page);
    exhibitions.nextRequestEnds = "sign-in";

    await switchOf(page, CREATE).click();

    await expect.poll(() => callsTo(auth, RENEWAL_PATH).length).toBe(1);
    expect(callsTo(auth, RENEWAL_PATH).map(({ body }) => body)).toEqual([
      expect.objectContaining({ refresh_token: first.refreshToken }),
    ]);
    const renewed = `Bearer ${sessionOf(auth, 2).accessToken}`;
    await expect.poll(() => callsTo(api, "/me").at(-1)?.authorization).toBe(renewed);
    await expect(titleFieldOf(page)).toBeEditable();
    await expect(page).toHaveURL(NEW_EXHIBITION_URL);
    expect(exhibitions.stored).toEqual([]);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "POST").map(({ authorization }) => authorization)).toEqual([
      `Bearer ${first.accessToken}`,
    ]);
    // Created with the renewed sign-in once the creator submits again.
    await fillForm(page);
    await switchOf(page, CREATE).click();
    await expect(page).toHaveURL(EDITOR_URL);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "POST").at(-1)?.authorization).toBe(renewed);
    expect(exhibitions.stored).toHaveLength(1);
  });

  test("should show the refusal of 009, end the sign-in and open no editor when the server refuses the creation as not invited", async ({
    page,
  }) => {
    const { auth, exhibitions } = await signInWithExhibitions(page);
    await openNewExhibitionForm(page);
    await fillForm(page);
    exhibitions.nextRequestEnds = "invitation";

    await switchOf(page, CREATE).click();

    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await expect.poll(() => callsTo(auth, SIGN_OUT_PATH).length).toBe(1);
    await expect(page).toHaveURL(NEW_EXHIBITION_URL);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "POST")).toHaveLength(1);
    expect(exhibitions.stored).toEqual([]);
  });

  test("should create the exhibition with Create again once the server is back after a failed creation", async ({
    page,
  }) => {
    const { exhibitions } = await signInWithExhibitions(page);
    await openNewExhibitionForm(page);
    await fillForm(page);
    const restore = await failApi(page, "/exhibitions", { isUnreachable: true });
    await switchOf(page, CREATE).click();
    await expect(page.getByRole("alert")).toHaveText(CREATION_FAILED);

    await restore();
    await switchOf(page, CREATE).click();

    await expect(page).toHaveURL(EDITOR_URL);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "POST").map(({ body }) => body.title)).toEqual([TITLE]);
  });

  // Added after the code (branch self-review before the PR).
  test("should send one creation when Create is clicked again after the creation is answered, while the editor loads", async ({
    page,
  }) => {
    const { exhibitions } = await signInWithExhibitions(page);
    await openNewExhibitionForm(page);
    await fillForm(page);
    // Where "Create" is: while the editor page is held back, the locators and page.evaluate wait for it to load; a person
    // sees the old page and clicks it.
    const createBox = await switchOf(page, CREATE).boundingBox();
    if (createBox === null) throw new Error("Create is not shown");
    const releaseEditor = await holdBack(page, EDITOR_PAGES);
    const editorRequest = page.waitForRequest(EDITOR_PAGES);

    await switchOf(page, CREATE).click();
    await editorRequest;
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    await page.mouse.click(createBox.x + createBox.width / 2, createBox.y + createBox.height / 2);

    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "POST")).toHaveLength(1);
    releaseEditor();
    await expect(page).toHaveURL(EDITOR_URL);
    await expect(titleFieldOf(page)).toHaveValue(TITLE);
    expect(callsTo(exhibitions, EXHIBITIONS_PATH, "POST")).toHaveLength(1);
    expect(exhibitions.stored).toHaveLength(1);
  });

  test("should keep the title at 120 and the description at 2000 characters when more is typed", async ({ page }) => {
    await signInWithExhibitions(page);
    await openNewExhibitionForm(page);

    await titleFieldOf(page).fill("t".repeat(TITLE_LIMIT));
    await titleFieldOf(page).press("x");
    await descriptionFieldOf(page).fill("d".repeat(DESCRIPTION_LIMIT));
    await descriptionFieldOf(page).press("x");

    await expect(titleFieldOf(page)).toHaveValue("t".repeat(TITLE_LIMIT));
    await expect(descriptionFieldOf(page)).toHaveValue("d".repeat(DESCRIPTION_LIMIT));
  });
});
