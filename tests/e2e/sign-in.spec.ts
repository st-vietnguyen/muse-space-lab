import { expect, type Request, test } from "@playwright/test";

import {
  API_ORIGIN,
  AUTH_ORIGIN,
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
  SIGN_IN,
  SIGN_OUT_PATH,
  signInThroughPage,
  VERIFY_PATH,
  WRONG_CODE,
} from "./auth-support.js";
import { collectRequests, expectFocusOutline, holdBack, openPage, switchOf, tabTo } from "./support.js";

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
const SIGN_IN_URL = /\/sign-in$/;
const STUDIO_URL = /\/studio$/;
/** Addresses that are not an email, which the page must not send (spec, "Edge cases"). */
const NOT_EMAILS = ["", "not-an-email"];

const emailsOf = (calls: { body: Record<string, unknown> }[]) => calls.map(({ body }) => body.email);
const scriptsOf = (requests: readonly Request[]) =>
  requests.filter((request) => request.resourceType() === "script").map((request) => request.url());

test.describe("the sign-in page", () => {
  test("should sign an invited email in with its code and land on /studio showing the email", async ({ page }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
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
    const [session] = auth.sessions;
    expect(auth.sessions).toHaveLength(1);
    const meCalls = callsTo(api, "/me");
    expect(meCalls.length).toBeGreaterThan(0);
    for (const call of meCalls) expect(call.authorization).toBe(`Bearer ${session?.accessToken}`);
  });

  test("should show a message for a wrong code, keep the code step, and sign in with the right code entered again", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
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
    const [session] = auth.sessions;
    if (session === undefined) throw new Error("The sign-in stand-in gave no session");
    await expectNoSessionStored(page, session.accessToken);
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
    await fakeApi(page, { auth });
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
