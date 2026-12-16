import { expect, type Locator, type Page, type Route } from "@playwright/test";

import { encodePart } from "../support/token-parts.js";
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
/** The renewal of a session: `POST <AUTH_ORIGIN>/auth/v1/token?grant_type=refresh_token` with the refresh token. */
export const RENEWAL_PATH = "/auth/v1/token";
const RENEWAL_SEARCH = "?grant_type=refresh_token";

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

/** The addresses of the sign-in page and the creator area (spec 009, "Assumptions"). */
export const SIGN_IN_URL = /\/sign-in$/;
export const STUDIO_URL = /\/studio$/;

/** A request a stand-in was sent: its method, path, query, JSON body and `Authorization` header. */
export type StandInCall = {
  method: string;
  path: string;
  search: string;
  body: Record<string, unknown>;
  authorization: string | undefined;
};
/** A session the sign-in stand-in gave for a right code or a renewal. */
export type IssuedSession = { email: string; accessToken: string; refreshToken: string };
export type AuthStandIn = { calls: StandInCall[]; sessions: IssuedSession[] };
/** The server stand-in; a test may change its fields while the page is open, and the next `/me` follows them. */
export type ApiStandIn = {
  calls: StandInCall[];
  /** The emails it invites (FR-012). */
  invitedEmails: string[];
  /** Access tokens it refuses as not signed in, as the server refuses an expired sign-in (FR-007). */
  refusedTokens: string[];
  /** Whether it refuses every access token as not signed in, a renewed one included (FR-007). */
  isEveryTokenRefused: boolean;
};

// Fulfilled answers to the website's origin must pass the browser's CORS check; Playwright answers the preflights.
const CORS_HEADERS = { "access-control-allow-origin": "*" };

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

/** The request a stand-in got through `route`, as it records it. */
export async function callOf(route: Route): Promise<StandInCall> {
  const request = route.request();
  const url = new URL(request.url());
  const parsed: unknown = request.postDataJSON();
  const body = typeof parsed === "object" && parsed !== null ? Object.fromEntries(Object.entries(parsed)) : {};
  const authorization = (await request.headerValue("authorization")) ?? undefined;
  return { method: request.method(), path: url.pathname, search: url.search, body, authorization };
}

/** A stand-in's JSON answer, which the website's origin may read. */
export function answer(route: Route, status: number, body: unknown = {}) {
  return route.fulfill({ status, headers: CORS_HEADERS, contentType: "application/json", body: JSON.stringify(body) });
}

/** A stand-in's answer `204 No Content`, which the website's origin may read. */
export function answerNoContent(route: Route) {
  return route.fulfill({ status: 204, headers: CORS_HEADERS });
}

/** Gives `email` a new session and records it. */
function issueSession(standIn: AuthStandIn, email: string): IssuedSession {
  const sessionNumber = standIn.sessions.length + 1;
  const session = {
    email,
    accessToken: fakeAccessToken(email, sessionNumber),
    refreshToken: `stand-in-refresh-${sessionNumber}`,
  };
  standIn.sessions.push(session);
  return session;
}

function sessionAnswer({ email, accessToken, refreshToken }: IssuedSession) {
  const now = Math.floor(Date.now() / 1000);
  const createdAt = new Date(now * 1000).toISOString();
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: TOKEN_LIFETIME_SECONDS,
    expires_at: now + TOKEN_LIFETIME_SECONDS,
    refresh_token: refreshToken,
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
 * a renewal with the refresh token of a session it gave gives a new session for the same email (or is refused with
 * `isRenewalRefused`), and a sign-out is accepted. Records every request it gets and every session it gives.
 */
export async function fakeAuth(
  page: Page,
  {
    rightCode = RIGHT_CODE,
    isCodeRequestRefused = false,
    isRenewalRefused = false,
  }: { rightCode?: string; isCodeRequestRefused?: boolean; isRenewalRefused?: boolean } = {},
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
      return answer(route, 200, sessionAnswer(issueSession(standIn, call.body.email)));
    }
    if (call.path === RENEWAL_PATH && call.search === RENEWAL_SEARCH) {
      const renewed = standIn.sessions.find(({ refreshToken }) => refreshToken === call.body.refresh_token);
      if (isRenewalRefused || renewed === undefined) {
        return answer(route, 400, {
          code: 400,
          error_code: "refresh_token_not_found",
          msg: "Invalid Refresh Token: Refresh Token Not Found",
        });
      }
      return answer(route, 200, sessionAnswer(issueSession(standIn, renewed.email)));
    }
    if (call.path === SIGN_OUT_PATH) return answerNoContent(route);
    return answer(route, 404, { code: 404, error_code: "not_found", msg: "Not found" });
  });
  return standIn;
}

/** What the server makes of a request's `Authorization`: the session of an invited email, or the refusal it answers. */
export type SignInCheck = { session: IssuedSession } | { status: number; refused: { error: string } };

/**
 * The server's sign-in check, the same for `/me` and every exhibition request (spec 009 FR-010 to FR-012): a session the
 * sign-in stand-in gave, sent as `Bearer <token>`, passes when its email is in the server stand-in's `invitedEmails` and
 * is `not-invited` (403) otherwise; anything else, or a token the server stand-in's fields refuse, is `not-signed-in`
 * (401).
 */
export function signInCheckOf({
  auth,
  api,
  authorization,
}: {
  auth: AuthStandIn;
  api: ApiStandIn;
  authorization: string | undefined;
}): SignInCheck {
  const session = auth.sessions.find(({ accessToken }) => authorization === `Bearer ${accessToken}`);
  if (session === undefined || api.isEveryTokenRefused || api.refusedTokens.includes(session.accessToken)) {
    return { status: 401, refused: { error: "not-signed-in" } };
  }
  if (!api.invitedEmails.includes(session.email)) return { status: 403, refused: { error: "not-invited" } };
  return { session };
}

/**
 * The server's `/me`: the creator of a request that passes the sign-in check (`signInCheckOf`), or the check's refusal.
 * Any other path is answered 404; the exhibition routes are `fakeExhibitions`'s (`exhibition-support.ts`), registered
 * after this one. Records every request it gets.
 */
export async function fakeApi(
  page: Page,
  { auth, invitedEmails = [INVITED_EMAIL] }: { auth: AuthStandIn; invitedEmails?: readonly string[] },
): Promise<ApiStandIn> {
  const standIn: ApiStandIn = {
    calls: [],
    invitedEmails: [...invitedEmails],
    refusedTokens: [],
    isEveryTokenRefused: false,
  };
  await page.route(`${API_ORIGIN}/**`, async (route) => {
    const call = await callOf(route);
    standIn.calls.push(call);
    if (call.path !== "/me") return answer(route, 404);
    const check = signInCheckOf({ auth, api: standIn, authorization: call.authorization });
    if ("refused" in check) return answer(route, check.status, check.refused);
    return answer(route, 200, { userId: CREATOR_ID, email: check.session.email, role: "creator" });
  });
  return standIn;
}

/**
 * Makes the server's `path` (`/me`, `/exhibitions`) fail for every method, before the server's stand-ins see it, until
 * the returned function is called: a 500 by default, `status` with `body`, or with `isUnreachable` no answer at all
 * (spec 009 FR-008, spec 010 FR-020).
 */
export async function failApi(
  page: Page,
  path: string,
  { isUnreachable = false, status = 500, body = {} }: { isUnreachable?: boolean; status?: number; body?: unknown } = {},
): Promise<() => Promise<void>> {
  const url = `${API_ORIGIN}${path}`;
  const fail = (route: Route) => (isUnreachable ? route.abort("connectionrefused") : answer(route, status, body));
  await page.route(url, fail);
  return () => page.unroute(url, fail);
}

/** The session the sign-in stand-in gave `number`-th (from 1); fails when it gave no such session. */
export function sessionOf(auth: AuthStandIn, number = 1): IssuedSession {
  const session = auth.sessions[number - 1];
  if (session === undefined) throw new Error(`The sign-in stand-in gave no session number ${number}`);
  return session;
}

/** The calls a stand-in got on `path`, with `method` only when one is given. */
export function callsTo(standIn: { calls: StandInCall[] }, path: string, method?: string): StandInCall[] {
  return standIn.calls.filter((call) => call.path === path && (method === undefined || call.method === method));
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
  await expect(page).toHaveURL(STUDIO_URL);
}

/** Whether anything in the page's `localStorage` holds `accessToken`: the session is kept in this browser. */
export async function isSessionStored(page: Page, accessToken: string): Promise<boolean> {
  const values = await page.evaluate(() => Object.values(localStorage));
  return values.some((value) => value.includes(accessToken));
}

/** Checks, until it holds, that nothing in the page's `localStorage` holds `accessToken`: no session is left. */
export async function expectNoSessionStored(page: Page, accessToken: string): Promise<void> {
  await expect.poll(() => isSessionStored(page, accessToken)).toBe(false);
}
