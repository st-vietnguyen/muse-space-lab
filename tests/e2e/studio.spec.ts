import { expect, test } from "@playwright/test";

import {
  callsTo,
  CODE_REQUEST_PATH,
  emailFieldOf,
  expectNoSessionStored,
  failApi,
  fakeApi,
  fakeAuth,
  INVITED_EMAIL,
  isSessionStored,
  NOT_INVITED_MESSAGE,
  RENEWAL_PATH,
  sessionOf,
  SIGN_IN_URL,
  SIGN_OUT_PATH,
  signInThroughPage,
  STUDIO_URL,
  VERIFY_PATH,
} from "./auth-support.js";
import { fakeExhibitions } from "./exhibition-support.js";
import { expectFocusOutline, switchOf, tabTo } from "./support.js";

// Spec 009 FR-004 to FR-008 (US1 scenarios 2 and 3, "Edge cases"): the creator area at /studio, with stand-ins for the
// sign-in service and the server (`auth-support.ts`). Which step each answer of `/me` leads to is tested in
// tests/web/creator-step.test.ts; here, what the person sees and which requests the page makes. Page shape decided by
// the tests: the creator area shows the signed-in email and a button "Sign out"; a refusal as not invited is an alert
// with the sign-in page's refusal text and a link "Back to sign-in" to /sign-in (plan, "The website"); a server that
// cannot be reached, or answers an error, is an alert with the text below and a button "Try again".

const SIGN_OUT = "Sign out";
const TRY_AGAIN = "Try again";
const CANNOT_BE_LOADED = "The creator area cannot be loaded.";
const BACK_TO_SIGN_IN = "Back to sign-in";

/** The two ways a sign-in that cannot be renewed ends (FR-007). */
const UNRENEWABLE_SIGN_INS = [
  { situation: "the server refuses the renewed sign-in too", isRenewalRefused: false, isEveryTokenRefused: true },
  { situation: "the renewal fails", isRenewalRefused: true, isEveryTokenRefused: false },
];

/** The two ways the server is unavailable (FR-008). */
const SERVER_FAILURES = [
  { situation: "answers 500", isUnreachable: false },
  { situation: "cannot be reached", isUnreachable: true },
];

test.describe("the creator area", () => {
  test("should send a visitor without a sign-in from /studio to /sign-in", async ({ page }) => {
    const auth = await fakeAuth(page);
    await fakeApi(page, { auth });

    await page.goto("/studio");

    await expect(page).toHaveURL(SIGN_IN_URL);
    await expect(emailFieldOf(page)).toBeVisible();
  });

  test("should still show the signed-in email after a reload, without a new code", async ({ page }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await signInThroughPage(page);

    await page.reload();

    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
    await expect(page).toHaveURL(STUDIO_URL);
    expect(callsTo(auth, CODE_REQUEST_PATH)).toHaveLength(1);
    expect(callsTo(auth, VERIFY_PATH)).toHaveLength(1);
    expect(callsTo(api, "/me").at(-1)?.authorization).toBe(`Bearer ${sessionOf(auth).accessToken}`);
  });

  test("should end the sign-in with Sign out, show the sign-in page, and send /studio there after a reload", async ({
    page,
  }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await signInThroughPage(page);
    const { accessToken } = sessionOf(auth);

    await switchOf(page, SIGN_OUT).click();

    await expect(page).toHaveURL(SIGN_IN_URL);
    await expect(emailFieldOf(page)).toBeVisible();
    await expect
      .poll(() => callsTo(auth, SIGN_OUT_PATH).map(({ authorization }) => authorization))
      .toEqual([`Bearer ${accessToken}`]);
    await expectNoSessionStored(page, accessToken);
    await page.goto("/studio");
    await expect(page).toHaveURL(SIGN_IN_URL);
    await expect(emailFieldOf(page)).toBeVisible();
  });

  test("should renew a sign-in the server refuses as not signed in once, and show the email", async ({ page }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await signInThroughPage(page);
    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
    const first = sessionOf(auth);
    api.refusedTokens.push(first.accessToken);

    await page.reload();

    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
    await expect(page).toHaveURL(STUDIO_URL);
    expect(callsTo(auth, RENEWAL_PATH).map(({ body }) => body)).toEqual([
      expect.objectContaining({ refresh_token: first.refreshToken }),
    ]);
    expect(callsTo(api, "/me").at(-1)?.authorization).toBe(`Bearer ${sessionOf(auth, 2).accessToken}`);
  });

  for (const { situation, isRenewalRefused, isEveryTokenRefused } of UNRENEWABLE_SIGN_INS) {
    test(`should renew once, then leave no session and show the sign-in page when ${situation}`, async ({ page }) => {
      const auth = await fakeAuth(page, { isRenewalRefused });
      const api = await fakeApi(page, { auth });
      await fakeExhibitions(page, { auth, api });
      await signInThroughPage(page);
      await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
      api.refusedTokens.push(sessionOf(auth).accessToken);
      api.isEveryTokenRefused = isEveryTokenRefused;

      await page.reload();

      await expect(page).toHaveURL(SIGN_IN_URL);
      await expect(emailFieldOf(page)).toBeVisible();
      expect(callsTo(auth, RENEWAL_PATH)).toHaveLength(1);
      for (const { accessToken } of auth.sessions) await expectNoSessionStored(page, accessToken);
    });
  }

  test("should show the refusal and leave no session when the server stops inviting the email", async ({ page }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await signInThroughPage(page);
    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
    const { accessToken } = sessionOf(auth);
    api.invitedEmails = [];

    await page.reload();

    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await expect.poll(() => callsTo(auth, SIGN_OUT_PATH).length).toBe(1);
    await expectNoSessionStored(page, accessToken);
    await expect(page.getByText(INVITED_EMAIL)).toHaveCount(0);
    await expect(page.getByRole("link", { name: BACK_TO_SIGN_IN, exact: true })).toHaveAttribute("href", "/sign-in");
  });

  for (const { situation, isUnreachable } of SERVER_FAILURES) {
    test(`should say the creator area cannot be loaded and keep the session when the server ${situation}, and load it with Try again`, async ({
      page,
    }) => {
      const auth = await fakeAuth(page);
      const api = await fakeApi(page, { auth });
      await fakeExhibitions(page, { auth, api });
      await signInThroughPage(page);
      await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
      const { accessToken } = sessionOf(auth);
      const restore = await failApi(page, "/me", { isUnreachable });

      await page.reload();

      await expect(page.getByRole("alert")).toHaveText(CANNOT_BE_LOADED);
      await expect(page).toHaveURL(STUDIO_URL);
      expect(await isSessionStored(page, accessToken)).toBe(true);
      expect(callsTo(auth, SIGN_OUT_PATH)).toHaveLength(0);
      expect(callsTo(auth, RENEWAL_PATH)).toHaveLength(0);
      await restore();
      await switchOf(page, TRY_AGAIN).click();
      await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
      expect(callsTo(api, "/me").at(-1)?.authorization).toBe(`Bearer ${accessToken}`);
    });
  }

  test("should let Sign out and Try again be reached with Tab and show the focus outline", async ({ page }) => {
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await signInThroughPage(page);
    const signOut = switchOf(page, SIGN_OUT);
    await tabTo(page, signOut);
    await expectFocusOutline(signOut);

    await failApi(page, "/me");
    await page.reload();

    const tryAgain = switchOf(page, TRY_AGAIN);
    await tabTo(page, tryAgain);
    await expectFocusOutline(tryAgain);
  });

  test("should keep the refusal on /studio when the window gets the focus again or the network comes back", async ({
    page,
  }) => {
    // How long a refetch of `/me` would take to end on the sign-in page; without a session it makes no request to wait for.
    const refetchWindowMs = 1000;
    const auth = await fakeAuth(page);
    const api = await fakeApi(page, { auth });
    await fakeExhibitions(page, { auth, api });
    await signInThroughPage(page);
    await expect(page.getByText(INVITED_EMAIL)).toBeVisible();
    const { accessToken } = sessionOf(auth);
    api.invitedEmails = [];
    await page.reload();
    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    await expectNoSessionStored(page, accessToken);

    // The browser's event when the tab is shown again, on which TanStack Query refetches by default.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    await page.waitForTimeout(refetchWindowMs);

    await expect(page).toHaveURL(STUDIO_URL);
    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    // TanStack Query's online state reacts only to a change.
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await page.waitForTimeout(refetchWindowMs);

    await expect(page).toHaveURL(STUDIO_URL);
    await expect(page.getByRole("alert")).toHaveText(NOT_INVITED_MESSAGE);
    expect(callsTo(auth, RENEWAL_PATH)).toHaveLength(0);
  });
});
