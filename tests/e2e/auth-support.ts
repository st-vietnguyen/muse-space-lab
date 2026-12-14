import { expect, type Locator, type Page, type Route } from "@playwright/test";

import { switchOf } from "./support.js";

// Spec 009: stand-ins for the sign-in service (Supabase Auth) and the server in the browser tests, made with
// `page.route`, because the CI job `e2e` starts no local Supabase (notes.md, "Decisions taken while drafting"). The
// real chain is covered by the integration tests. `playwright.config.ts` builds the website with these addresses.

/** The addresses the website is built with in the browser tests; `.invalid` never resolves, so nothing leaves. */
export const AUTH_ORIGIN = "http://sign-in.invalid";
export const API_ORIGIN = "http://api.invalid";
/** The sign-in service's public key the website is built with; the stand-in does not check it. */
export const PUBLIC_KEY = "public-key-of-the-sign-in-stand-in";

/** The sign-in service's paths the website calls (the SDK's `url` is `<AUTH_ORIGIN>/auth/v1`). */
export const CODE_REQUEST_PATH = "/auth/v1/otp";
export const VERIFY_PATH = "/auth/v1/verify";
export const SIGN_OUT_PATH = "/auth/v1/logout";

export const INVITED_EMAIL = "ana@example.com";
export const NOT_INVITED_EMAIL = "bao@example.com";
export const RIGHT_CODE = "123456";
export const WRONG_CODE = "123457";
const CREATOR_ID = "6f1c2a3b-0d4e-4f5a-8b6c-7d8e9f0a1b2c";
const TOKEN_LIFETIME_SECONDS = 3600;

/** The sign-in page's fields and buttons, and its refusal of an email that has no invitation (FR-001, FR-004). */
export const EMAIL_LABEL = "Email";
export const CODE_LABEL = "Code";
export const SEND_CODE = "Send code";
export const SIGN_IN = "Sign in";
export const NOT_INVITED_MESSAGE = "This email has no invitation.";

/** A request a stand-in was sent: its path, query, JSON body and `Authorization` header. */
export type StandInCall = {
  path: string;
  search: string;
  body: Record<string, unknown>;
  authorization: string | undefined;
};
/** A session the sign-in stand-in gave for a right code. */
export type IssuedSession = { email: string; accessToken: string };
export type AuthStandIn = { calls: StandInCall[]; sessions: IssuedSession[] };
export type ApiStandIn = { calls: StandInCall[] };

// Fulfilled answers to the website's origin must pass the browser's CORS check; Playwright answers the preflights.
const CORS_HEADERS = { "access-control-allow-origin": "*" };

const encodePart = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/**
 * An access token shaped like the sign-in service's, built at run time (a literal would trip the secret scan): a header,
 * claims with a future `exp` and an unchecked signature. The website never checks a signature.
 */
function fakeAccessToken(email: string, sessionNumber: number) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const claims = {
    sub: CREATOR_ID,
    email,
    role: "authenticated",
    aud: "authenticated",
    amr: [{ method: "otp", timestamp: issuedAt }],
    is_anonymous: false,
    session_id: `stand-in-session-${sessionNumber}`,
    iat: issuedAt,
    exp: issuedAt + TOKEN_LIFETIME_SECONDS,
  };
  return [encodePart({ alg: "ES256", typ: "JWT", kid: "stand-in" }), encodePart(claims), encodePart("unsigned")].join(
    ".",
  );
}

async function callOf(route: Route): Promise<StandInCall> {
  const request = route.request();
  const url = new URL(request.url());
  const parsed: unknown = request.postDataJSON();
  const body = typeof parsed === "object" && parsed !== null ? Object.fromEntries(Object.entries(parsed)) : {};
  const authorization = (await request.headerValue("authorization")) ?? undefined;
  return { path: url.pathname, search: url.search, body, authorization };
}

function answer(route: Route, status: number, body: unknown = {}) {
  return route.fulfill({ status, headers: CORS_HEADERS, contentType: "application/json", body: JSON.stringify(body) });
}

function sessionAnswer({ email, accessToken }: IssuedSession, sessionNumber: number) {
  const now = Math.floor(Date.now() / 1000);
  const createdAt = new Date(now * 1000).toISOString();
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: TOKEN_LIFETIME_SECONDS,
    expires_at: now + TOKEN_LIFETIME_SECONDS,
    refresh_token: `stand-in-refresh-${sessionNumber}`,
    user: {
      id: CREATOR_ID,
      aud: "authenticated",
      role: "authenticated",
      email,
      email_confirmed_at: createdAt,
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: {},
      identities: [],
      created_at: createdAt,
      updated_at: createdAt,
      is_anonymous: false,
    },
  };
}

/**
 * The sign-in service: a code request is accepted for any email (or refused as over the rate limit with
 * `isCodeRequestRefused`), `rightCode` verifies and gives a new session, any other code is refused as wrong or expired,
 * and a sign-out is accepted. Records every request it gets and every session it gives.
 */
export async function fakeAuth(
  page: Page,
  { rightCode = RIGHT_CODE, isCodeRequestRefused = false }: { rightCode?: string; isCodeRequestRefused?: boolean } = {},
): Promise<AuthStandIn> {
  const standIn: AuthStandIn = { calls: [], sessions: [] };
  await page.route(`${AUTH_ORIGIN}/**`, async (route) => {
    const call = await callOf(route);
    standIn.calls.push(call);
    if (call.path === CODE_REQUEST_PATH) {
      return isCodeRequestRefused
        ? answer(route, 429, { code: 429, error_code: "over_email_send_rate_limit", msg: "Email rate limit exceeded" })
        : answer(route, 200);
    }
    if (call.path === VERIFY_PATH) {
      if (call.body.token !== rightCode || typeof call.body.email !== "string") {
        return answer(route, 403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" });
      }
      const sessionNumber = standIn.sessions.length + 1;
      const session = { email: call.body.email, accessToken: fakeAccessToken(call.body.email, sessionNumber) };
      standIn.sessions.push(session);
      return answer(route, 200, sessionAnswer(session, sessionNumber));
    }
    if (call.path === SIGN_OUT_PATH) return route.fulfill({ status: 204, headers: CORS_HEADERS });
    return answer(route, 404, { code: 404, error_code: "not_found", msg: "Not found" });
  });
  return standIn;
}

/**
 * The server's `/me`: a session the sign-in stand-in gave, sent as `Bearer <token>`, is the creator when its email is in
 * `invitedEmails` and `not-invited` otherwise; anything else is `not-signed-in`. Records every request it gets.
 */
export async function fakeApi(
  page: Page,
  { auth, invitedEmails = [INVITED_EMAIL] }: { auth: AuthStandIn; invitedEmails?: readonly string[] },
): Promise<ApiStandIn> {
  const standIn: ApiStandIn = { calls: [] };
  await page.route(`${API_ORIGIN}/**`, async (route) => {
    const call = await callOf(route);
    standIn.calls.push(call);
    if (call.path !== "/me") return answer(route, 404);
    const session = auth.sessions.find(({ accessToken }) => call.authorization === `Bearer ${accessToken}`);
    if (session === undefined) return answer(route, 401, { error: "not-signed-in" });
    if (!invitedEmails.includes(session.email)) return answer(route, 403, { error: "not-invited" });
    return answer(route, 200, { userId: CREATOR_ID, email: session.email, role: "creator" });
  });
  return standIn;
}

/** The calls a stand-in got on `path`. */
export function callsTo(standIn: AuthStandIn | ApiStandIn, path: string): StandInCall[] {
  return standIn.calls.filter((call) => call.path === path);
}

export function emailFieldOf(page: Page): Locator {
  return page.getByRole("textbox", { name: EMAIL_LABEL, exact: true });
}

export function codeFieldOf(page: Page): Locator {
  return page.getByRole("textbox", { name: CODE_LABEL, exact: true });
}

/** On the sign-in page: asks for a code for `email` and waits for the code step. */
export async function requestCode(page: Page, email: string): Promise<void> {
  await emailFieldOf(page).fill(email);
  await switchOf(page, SEND_CODE).click();
  await expect(codeFieldOf(page)).toBeVisible();
}

/** On the code step: enters `code` and signs in with it. */
export async function enterCode(page: Page, code: string): Promise<void> {
  await codeFieldOf(page).fill(code);
  await switchOf(page, SIGN_IN).click();
}

/** Signs `email` in through the sign-in page (stand-ins in place) and waits for the creator area. */
export async function signInThroughPage(page: Page, email = INVITED_EMAIL): Promise<void> {
  await page.goto("/sign-in");
  await requestCode(page, email);
  await enterCode(page, RIGHT_CODE);
  await expect(page).toHaveURL(/\/studio$/);
}

/** Checks, until it holds, that nothing in the page's `localStorage` holds `accessToken`: no session is left. */
export async function expectNoSessionStored(page: Page, accessToken: string): Promise<void> {
  await expect
    .poll(async () => {
      const values = await page.evaluate(() => Object.values(localStorage));
      return values.some((value) => value.includes(accessToken));
    })
    .toBe(false);
}
