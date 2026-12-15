import { expect, type Page, type Request, type Route, test } from "@playwright/test";

import {
  API_ORIGIN,
  AUTH_ORIGIN,
  type AuthStandIn,
  callsTo,
  CODE_LABEL,
  CODE_REQUEST_PATH,
  codeFieldOf,
  EMAIL_LABEL,
  emailFieldOf,
  enterCode,
  expectNoSessionStored,
  fakeApi,
  fakeAuth,
  INVITED_EMAIL,
  NOT_INVITED_EMAIL,
  NOT_INVITED_MESSAGE,
  PUBLIC_KEY,
  requestCode,
  RIGHT_CODE,
  SEND_CODE,
  sessionOf,
  SIGN_IN,
  SIGN_IN_URL,
  SIGN_OUT_PATH,
  signInThroughPage,
  STUDIO_URL,
  VERIFY_PATH,
  WRONG_CODE,
} from "./auth-support.js";
import { fakeExhibitions } from "./exhibition-support.js";
import { collectRequests, expectFocusOutline, holdBack, nextFrames, openPage, switchOf, tabTo } from "./support.js";

// Spec 009 FR-001 to FR-005, FR-009 (US1 scenarios 1 and 4, US2 scenarios 1 and 2), with stand-ins for the sign-in
// service and the server (`auth-support.ts`). How `/me`'s answer becomes a creator, a refusal or unavailable is tested in
// tests/web/api.test.ts, which addresses are the sign-in page and the creator area in tests/web/page.test.ts.
// Page shape decided by the tests: the sign-in page at /sign-in has a text box "Email" and a button "Send code"; then a
// text box "Code" with the buttons "Sign in", "Send a new code" and "Use another email". The answer to a code request is
// announced as a status, a wrong code, a code that could not be sent and a refused email as an alert, each with the
// texts below. The creator area at /studio shows the signed-in email.

const CODE_SENT = "If this email can sign in, a code is on its way.";
const WRONG_CODE_MESSAGE = "This code is wrong or has expired. Enter it again or send a new code.";
const CODE_NOT_SENT = "The code could not be sent. Try again.";
const SEND_NEW_CODE = "Send a new code";
const USE_ANOTHER_EMAIL = "Use another email";
/** A constant of `@supabase/auth-js` (`dist/module/lib/constants.js`), in every bundle that holds the SDK. */
const SIGN_IN_SDK_HEADER = "X-Supabase-Api-Version";
/** Addresses that are not an email, which the page must not send (spec, "Edge cases"). */
const NOT_EMAILS = ["", "not-an-email"];

const emailsOf = (calls: { body: Record<string, unknown> }[]) => calls.map(({ body }) => body.email);
/** The email in the JSON body of each held request. */
const requestedEmailsOf = (routes: readonly Route[]) =>
  routes.map((route) => {
    const body: unknown = route.request().postDataJSON();
    return typeof body === "object" && body !== null && "email" in body ? body.email : undefined;
  });
const scriptsOf = (requests: readonly Request[]) =>
  requests.filter((request) => request.resourceType() === "script").map((request) => request.url());

test.describe("the sign-in page", () => {
  test("should sign an invited email in with its code and land on /studio showing the email", async ({ page }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await page.goto("/sign-in");

    await requestCode(page, INVITED_EMAIL);
    expect(callsTo(auth, CODE_REQUEST_PATH).map(({ body }) => body)).toEqual([
      expect.objectContaining({ email: INVITED_EMAIL, create_user: true }),
    ]);
    await enterCode(page, RIGHT_CODE);

    await expect(page).toHaveURL(STUDIO_URL);
    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
    expect(callsTo(auth, VERIFY_PATH).map(({ body }) => body)).toEqual([
      expect.objectContaining({ email: INVITED_EMAIL, token: RIGHT_CODE, type: "email" }),
    ]);
    const session = sessionOf(auth);
    expect(auth.sessions).toHaveLength(1);
    const meCalls = callsTo(api, "/me");
    expect(meCalls.length).toBeGreaterThan(0);
    for (const call of meCalls) expect(call.authorization).toBe(`Bearer ${session.accessToken}`);
  });

  test("should show a message for a wrong code, keep the code step, and sign in with the right code entered again", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await page.goto("/sign-in");
    await requestCode(page, INVITED_EMAIL);

    await enterCode(page, WRONG_CODE);

    await expect(page.getByRole("alert")).toHaveText(WRONG_CODE_MESSAGE);
    await expect(codeFieldOf(page)).toBeEditable();
    await expect(page).toHaveURL(SIGN_IN_URL);
    expect(api.calls).toHaveLength(0);
    await enterCode(page, RIGHT_CODE);
    await expect(page).toHaveURL(STUDIO_URL);
    expect(callsTo(auth, VERIFY_PATH).map(({ body }) => body.token)).toEqual([WRONG_CODE, RIGHT_CODE]);
  });

  test("should ask for a second code with Send a new code, and go back to the email step with Use another email", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    await page.goto("/sign-in");
    await requestCode(page, INVITED_EMAIL);

    await switchOf(page, SEND_NEW_CODE).click();
    await expect.poll(() => callsTo(auth, CODE_REQUEST_PATH).length).toBe(2);
    await switchOf(page, USE_ANOTHER_EMAIL).click();

    await expect(emailFieldOf(page)).toBeEditable();
    await expect(codeFieldOf(page)).toHaveCount(0);
    await requestCode(page, NOT_INVITED_EMAIL);
    expect(emailsOf(callsTo(auth, CODE_REQUEST_PATH))).toEqual([INVITED_EMAIL, INVITED_EMAIL, NOT_INVITED_EMAIL]);
  });

  test("should refuse an email the server does not invite: the message, a sign-out, no session left, no creator area", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await page.goto("/sign-in");
    await requestCode(page, NOT_INVITED_EMAIL);

    await enterCode(page, RIGHT_CODE);

    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    expect(callsTo(api, "/me").length).toBeGreaterThan(0);
    await expect.poll(() => callsTo(auth, SIGN_OUT_PATH).length).toBe(1);
    await expectNoSessionStored(page, sessionOf(auth).accessToken);
    await expect(page).toHaveURL(SIGN_IN_URL);
  });

  test("should answer a code request with the same text whether the server invites the email or not", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });

    for (const email of [INVITED_EMAIL, NOT_INVITED_EMAIL]) {
      await page.goto("/sign-in");
      await requestCode(page, email);
      await expect(page.getByRole("status")).toHaveText(CODE_SENT);
    }

    expect(emailsOf(callsTo(auth, CODE_REQUEST_PATH))).toEqual([INVITED_EMAIL, NOT_INVITED_EMAIL]);
    expect(api.calls).toHaveLength(0);
  });

  for (const notEmail of NOT_EMAILS) {
    test(`should send no code request for ${JSON.stringify(notEmail)}, which is not an email`, async ({ page }) => {
      const auth = await fakeAuth(page);
      await page.goto("/sign-in");

      await emailFieldOf(page).fill(notEmail);
      await switchOf(page, SEND_CODE).click();
      // A valid email afterwards: once its code step is shown, a request for the first one would have been recorded.
      await requestCode(page, INVITED_EMAIL);

      expect(emailsOf(callsTo(auth, CODE_REQUEST_PATH))).toEqual([INVITED_EMAIL]);
    });
  }

  test("should say the code could not be sent when the sign-in service refuses to send it, and stay on the email step", async ({
    page,
  }) => {
    await fakeAuth(page, { isCodeRequestRefused: true });
    await page.goto("/sign-in");

    await emailFieldOf(page).fill(INVITED_EMAIL);
    await switchOf(page, SEND_CODE).click();

    await expect(page.getByRole("alert")).toHaveText(CODE_NOT_SENT);
    await expect(codeFieldOf(page)).toHaveCount(0);
    await expect(emailFieldOf(page)).toBeEditable();
  });

  test("should check a code submitted twice only once, and keep the refusal of an email the server does not invite", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    await fakeApi(page, { auth });
    await page.goto("/sign-in");
    await requestCode(page, NOT_INVITED_EMAIL);
    // The check of the code answers only once both submits are made; then the sign-in stand-in answers it.
    const release = await holdBack(page, `${AUTH_ORIGIN}${VERIFY_PATH}**`, (route) => route.fallback());

    await codeFieldOf(page).fill(RIGHT_CODE);
    await codeFieldOf(page).press("Enter");
    await codeFieldOf(page).press("Enter");
    release();

    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await expect.poll(() => callsTo(auth, SIGN_OUT_PATH).length).toBe(1);
    expect(callsTo(auth, VERIFY_PATH)).toHaveLength(1);
  });

  test("should send a signed-in creator from /sign-in to /studio", async ({ page }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await signInThroughPage(page);

    await page.goto("/sign-in");

    await expect(page).toHaveURL(STUDIO_URL);
    expect(callsTo(auth, CODE_REQUEST_PATH)).toHaveLength(1);
  });

  test("should label the email and code fields, and let each button be reached with Tab and show the focus outline", async ({
    page,
  }) => {
    await fakeAuth(page);
    await page.goto("/sign-in");
    // A label, not only a placeholder, which `getByRole`'s name would also take.
    await expect(page.getByLabel(EMAIL_LABEL, { exact: true })).toBeVisible();
    const sendCode = switchOf(page, SEND_CODE);
    await tabTo(page, sendCode);
    await expectFocusOutline(sendCode);
    await requestCode(page, INVITED_EMAIL);
    await expect(page.getByLabel(CODE_LABEL, { exact: true })).toBeVisible();

    for (const name of [SIGN_IN, SEND_NEW_CODE, USE_ANOTHER_EMAIL]) {
      const button = switchOf(page, name);
      await tabTo(page, button);
      await expectFocusOutline(button);
    }
  });
});

test.describe("the visitor pages", () => {
  test("should make no request to the sign-in service or the server, and load no script of the creator pages", async ({
    page,
    browser,
    baseURL,
  }) => {
    const visitorRequests = collectRequests(page);
    await openPage(page);

    const origins = visitorRequests.map((request) => new URL(request.url()).origin);
    expect(origins).not.toContain(AUTH_ORIGIN);
    expect(origins).not.toContain(API_ORIGIN);
    // No script of the visitor page holds a sign-in setting or the sign-in SDK: Vite writes a `VITE_*` value only into
    // the modules that read it, and the SDK sends this header with each of its requests.
    const visitorScriptTexts = await Promise.all(
      visitorRequests
        .filter((request) => request.resourceType() === "script")
        .map(async (request) => {
          const response = await request.response();
          return { url: request.url(), text: response === null ? "" : await response.text() };
        }),
    );
    expect(visitorScriptTexts.length).toBeGreaterThan(0);
    for (const marker of [PUBLIC_KEY, AUTH_ORIGIN, API_ORIGIN, SIGN_IN_SDK_HEADER]) {
      const holding = visitorScriptTexts.filter(({ text }) => text.includes(marker)).map(({ url }) => url);
      expect(holding, `scripts of the visitor page that hold ${marker}`).toEqual([]);
    }
    // The sign-in page, in a context of its own (no cache), loads a script the visitor page did not.
    const signInContext = await browser.newContext();
    const signInPage = await signInContext.newPage();
    const signInRequests = collectRequests(signInPage);
    await signInPage.goto(new URL("/sign-in", baseURL).href);
    await expect(emailFieldOf(signInPage)).toBeVisible();
    const visitorScripts = new Set(scriptsOf(visitorRequests));
    expect(scriptsOf(signInRequests).filter((url) => !visitorScripts.has(url))).not.toEqual([]);
    await signInContext.close();
  });
});

/** Every request to the sign-in stand-in on `path` from now on waits in the returned list until the test answers it. */
async function holdRequests(page: Page, path: string): Promise<Route[]> {
  const heldRequests: Route[] = [];
  await page.route(`${AUTH_ORIGIN}${path}**`, (route) => {
    heldRequests.push(route);
  });
  return heldRequests;
}

/** The held request number `index` (from 0), once it has come. */
async function heldRequestAt(heldRequests: Route[], index: number): Promise<Route> {
  await expect.poll(() => heldRequests.length).toBeGreaterThan(index);
  const route = heldRequests[index];
  if (route === undefined) throw new Error(`No held request number ${index}`);
  return route;
}

/**
 * Lets a held request through to the stand-ins, or with `isFailed` fails it as a refused connection, and waits until
 * the page has acted on the answer: the browser's report of the request, then two animation frames.
 */
async function answerHeld(page: Page, route: Route, { isFailed = false } = {}): Promise<void> {
  const request = route.request();
  const isThisRequest = (reportedRequest: Request) => reportedRequest === request;
  const reported = isFailed
    ? page.waitForEvent("requestfailed", isThisRequest)
    : page.waitForEvent("requestfinished", isThisRequest);
  await (isFailed ? route.abort("connectionrefused") : route.fallback());
  await reported;
  await nextFrames(page);
}

/**
 * After a second email's code request was sent while the first email's ran: answers the second, then fails the first
 * late, and checks that the page is the second email's code step with the second answer's text.
 */
async function expectSecondEmailKept({
  page,
  auth,
  heldCodeRequests,
  firstEmailRequest,
}: {
  page: Page;
  auth: AuthStandIn;
  heldCodeRequests: Route[];
  firstEmailRequest: Route;
}): Promise<void> {
  await answerHeld(page, await heldRequestAt(heldCodeRequests, 1));
  await expect(codeFieldOf(page)).toBeVisible();
  // The first email's request fails only now: its answer must not replace the second's.
  await answerHeld(page, firstEmailRequest, { isFailed: true });

  await expect(page.getByRole("status")).toHaveText(CODE_SENT);
  await expect(page.getByRole("alert")).toHaveText("");
  expect(requestedEmailsOf(heldCodeRequests)).toEqual([INVITED_EMAIL, NOT_INVITED_EMAIL]);
  // The code step is the second email's: its code is checked for that email.
  await enterCode(page, WRONG_CODE);
  await expect.poll(() => emailsOf(callsTo(auth, VERIFY_PATH))).toEqual([NOT_INVITED_EMAIL]);
}

test.describe("the sign-in page while a request runs and when its step changes", () => {
  test("should send one code request for an email submitted twice while the first runs, and keep its answer on the code step", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    const heldCodeRequests = await holdRequests(page, CODE_REQUEST_PATH);
    await page.goto("/sign-in");

    await emailFieldOf(page).fill(INVITED_EMAIL);
    await emailFieldOf(page).press("Enter");
    await emailFieldOf(page).press("Enter");
    // The first request gets the stand-in's answer. A second one, sent while the first ran, fails after it, as the
    // service's refusal of a code asked too soon would: its answer would replace the first's.
    await answerHeld(page, await heldRequestAt(heldCodeRequests, 0));
    await expect(codeFieldOf(page)).toBeVisible();
    for (const laterRequest of heldCodeRequests.slice(1)) await answerHeld(page, laterRequest, { isFailed: true });

    await expect(page.getByRole("status")).toHaveText(CODE_SENT);
    await expect(page.getByRole("alert")).toHaveText("");
    expect(heldCodeRequests).toHaveLength(1);
    expect(emailsOf(callsTo(auth, CODE_REQUEST_PATH))).toEqual([INVITED_EMAIL]);
  });

  test("should send the code request of a second email asked while the first email's request runs, and keep the code step for the second email when the first answer comes late", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    await page.goto("/sign-in");
    await requestCode(page, INVITED_EMAIL);
    const heldCodeRequests = await holdRequests(page, CODE_REQUEST_PATH);

    await switchOf(page, SEND_NEW_CODE).click();
    const firstEmailRequest = await heldRequestAt(heldCodeRequests, 0);
    await switchOf(page, USE_ANOTHER_EMAIL).click();
    await emailFieldOf(page).fill(NOT_INVITED_EMAIL);
    await switchOf(page, SEND_CODE).click();

    await expectSecondEmailKept({ page, auth, heldCodeRequests, firstEmailRequest });
  });

  test("should send the code request of an email edited while its first request runs, and keep the code step for the edited email when the first answer comes late", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    const heldCodeRequests = await holdRequests(page, CODE_REQUEST_PATH);
    await page.goto("/sign-in");

    await emailFieldOf(page).fill(INVITED_EMAIL);
    await switchOf(page, SEND_CODE).click();
    const firstEmailRequest = await heldRequestAt(heldCodeRequests, 0);
    await emailFieldOf(page).fill(NOT_INVITED_EMAIL);
    await switchOf(page, SEND_CODE).click();

    await expectSecondEmailKept({ page, auth, heldCodeRequests, firstEmailRequest });
  });

  test("should keep the refusal and the email step when a new code asked during the check of a refused email is answered after the refusal", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    await fakeApi(page, { auth });
    await page.goto("/sign-in");
    await requestCode(page, NOT_INVITED_EMAIL);
    const heldChecks = await holdRequests(page, VERIFY_PATH);
    const heldCodeRequests = await holdRequests(page, CODE_REQUEST_PATH);

    await enterCode(page, RIGHT_CODE);
    const check = await heldRequestAt(heldChecks, 0);
    await switchOf(page, SEND_NEW_CODE).click();
    const newCodeRequest = await heldRequestAt(heldCodeRequests, 0);
    await answerHeld(page, check);
    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await answerHeld(page, newCodeRequest);

    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await expect(page.getByRole("status")).toHaveText("");
    await expect(codeFieldOf(page)).toHaveCount(0);
    await expect(emailFieldOf(page)).toBeEditable();
  });

  test("should show the refusal and the email step when a new code asked during the check of a refused email is answered before the check", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    await fakeApi(page, { auth });
    await page.goto("/sign-in");
    await requestCode(page, NOT_INVITED_EMAIL);
    const heldChecks = await holdRequests(page, VERIFY_PATH);
    const heldCodeRequests = await holdRequests(page, CODE_REQUEST_PATH);

    await enterCode(page, RIGHT_CODE);
    const check = await heldRequestAt(heldChecks, 0);
    await switchOf(page, SEND_NEW_CODE).click();
    await answerHeld(page, await heldRequestAt(heldCodeRequests, 0));
    await expect(page.getByRole("status")).toHaveText(CODE_SENT);
    await answerHeld(page, check);

    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await expect(codeFieldOf(page)).toHaveCount(0);
    await expect(emailFieldOf(page)).toBeEditable();
    await expect.poll(() => callsTo(auth, SIGN_OUT_PATH).length).toBe(1);
  });

  test("should show no wrong-code message on the email step when a wrong code's check ends after Use another email", async ({
    page,
  }) => {
    await fakeAuth(page);
    await page.goto("/sign-in");
    await requestCode(page, INVITED_EMAIL);
    const heldChecks = await holdRequests(page, VERIFY_PATH);

    await enterCode(page, WRONG_CODE);
    const check = await heldRequestAt(heldChecks, 0);
    await switchOf(page, USE_ANOTHER_EMAIL).click();
    await expect(emailFieldOf(page)).toBeEditable();
    await answerHeld(page, check);

    await expect(page.getByRole("alert")).toHaveText("");
    await expect(emailFieldOf(page)).toBeEditable();
    await expect(codeFieldOf(page)).toHaveCount(0);
  });

  test("should end the sign-in but show no refusal on the email step when a refused email's check ends after Use another email", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    await fakeApi(page, { auth });
    await page.goto("/sign-in");
    await requestCode(page, NOT_INVITED_EMAIL);
    const heldChecks = await holdRequests(page, VERIFY_PATH);
    const heldSignOuts = await holdRequests(page, SIGN_OUT_PATH);

    await enterCode(page, RIGHT_CODE);
    const check = await heldRequestAt(heldChecks, 0);
    await switchOf(page, USE_ANOTHER_EMAIL).click();
    await expect(emailFieldOf(page)).toBeEditable();
    await answerHeld(page, check);
    // The refusal signs out; the page acts on its answer once the sign-out has been answered.
    await answerHeld(page, await heldRequestAt(heldSignOuts, 0));

    await expect(page.getByRole("alert")).toHaveText("");
    await expect(emailFieldOf(page)).toBeEditable();
    await expect(codeFieldOf(page)).toHaveCount(0);
    expect(callsTo(auth, SIGN_OUT_PATH)).toHaveLength(1);
    await expectNoSessionStored(page, sessionOf(auth).accessToken);
  });

  test("should open the creator area for the first email when its right code's check ends after Use another email", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await page.goto("/sign-in");
    await requestCode(page, INVITED_EMAIL);
    const heldChecks = await holdRequests(page, VERIFY_PATH);

    await enterCode(page, RIGHT_CODE);
    const check = await heldRequestAt(heldChecks, 0);
    await switchOf(page, USE_ANOTHER_EMAIL).click();
    await expect(emailFieldOf(page)).toBeEditable();
    await check.fallback();

    await expect(page).toHaveURL(STUDIO_URL);
    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
  });

  test("should check no second code while a first email's check runs, and end the first sign-in without a message on the second email's code step", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    await fakeApi(page, { auth });
    await page.goto("/sign-in");
    await requestCode(page, NOT_INVITED_EMAIL);
    const heldChecks = await holdRequests(page, VERIFY_PATH);
    const heldSignOuts = await holdRequests(page, SIGN_OUT_PATH);

    await enterCode(page, RIGHT_CODE);
    const firstCheck = await heldRequestAt(heldChecks, 0);
    await switchOf(page, USE_ANOTHER_EMAIL).click();
    await requestCode(page, INVITED_EMAIL);
    await enterCode(page, RIGHT_CODE);
    await answerHeld(page, firstCheck);
    // The first email's refusal signs out; the page acts on its answer once the sign-out has been answered.
    await answerHeld(page, await heldRequestAt(heldSignOuts, 0));

    expect(requestedEmailsOf(heldChecks)).toEqual([NOT_INVITED_EMAIL]);
    await expect(page.getByRole("alert")).toHaveText("");
    await expect(codeFieldOf(page)).toBeVisible();
    expect(callsTo(auth, SIGN_OUT_PATH)).toHaveLength(1);
    await expectNoSessionStored(page, sessionOf(auth).accessToken);
  });

  test("should leave the email field without the focus on the first load", async ({ page }) => {
    await fakeAuth(page);
    await page.goto("/sign-in");
    await expect(emailFieldOf(page)).toBeVisible();

    await nextFrames(page);

    await expect(emailFieldOf(page)).not.toBeFocused();
  });

  test("should focus the code field after Send code, and the email field after Use another email", async ({ page }) => {
    await fakeAuth(page);
    await page.goto("/sign-in");

    await requestCode(page, INVITED_EMAIL);
    await expect(codeFieldOf(page)).toBeFocused();
    await switchOf(page, USE_ANOTHER_EMAIL).click();

    await expect(emailFieldOf(page)).toBeFocused();
  });

  test("should focus the email field after the refusal of an email the server does not invite", async ({ page }) => {
    const auth = await fakeAuth(page);
    await fakeApi(page, { auth });
    await page.goto("/sign-in");
    await requestCode(page, NOT_INVITED_EMAIL);

    await enterCode(page, RIGHT_CODE);

    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await expect(emailFieldOf(page)).toBeFocused();
  });
});
