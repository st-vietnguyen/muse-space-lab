import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { Session } from "../../apps/web/src/auth/session.js";
import { fetchMe, meOf } from "../../apps/web/src/creator-studio/api.js";
import { ApiRefusal, Role } from "../../packages/contracts/src/index.js";

// Spec 009 FR-002, FR-004, FR-007, FR-008 (plan, "The website"): the website asks the server who is signed in. A creator
// is the `Me` the server answered; a refusal is its code; anything else, an answer of the wrong shape or no answer at
// all, is unavailable, so the creator area offers to try again and keeps the sign-in. Result shape decided by the
// tests: the `Me`, `{ refusal: ApiRefusal }`, or `{ isUnavailable: true }`. `fetch` is stubbed.

const API_URL = "http://api.example";
const TOKEN = "a-token-from-the-sign-in-service";
const ME = { userId: "6f1c2a3b-0d4e-4f5a-8b6c-7d8e9f0a1b2c", email: "ana@example.com", role: Role.Creator };
const UNAVAILABLE = { isUnavailable: true };

const jsonAnswer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let fetchStub: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchStub = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// The one request `fetchMe` made, whichever way it handed it to `fetch`.
function sentRequest() {
  expect(fetchStub).toHaveBeenCalledTimes(1);
  const [input, init] = fetchStub.mock.calls[0] ?? [];
  if (input === undefined) throw new Error("fetch was called without an address");
  return new Request(input, init);
}

describe("fetchMe", () => {
  test("should send one GET to the server's /me with the token as Bearer", async () => {
    fetchStub.mockResolvedValue(jsonAnswer(ME));

    await fetchMe(API_URL, TOKEN);

    const request = sentRequest();
    expect(request.method).toBe("GET");
    expect(request.url).toBe(`${API_URL}/me`);
    expect(request.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test("should give the creator the server answered", async () => {
    fetchStub.mockResolvedValue(jsonAnswer(ME));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual(ME);
  });

  test.each([
    ["no user id", { email: ME.email, role: ME.role }],
    ["a user id that is not a string", { ...ME, userId: 7 }],
    ["no email", { userId: ME.userId, role: ME.role }],
    ["an email that is not a string", { ...ME, email: ["ana@example.com"] }],
    ["no role", { userId: ME.userId, email: ME.email }],
    ["a role that is not one of ours", { ...ME, role: "admin" }],
    ["a refusal's body", { error: ApiRefusal.NotInvited }],
    ["null", null],
    ["a list", [ME]],
  ])("should give unavailable for a 200 whose body has %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a 200 whose body is not JSON", async () => {
    fetchStub.mockResolvedValue(
      new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }),
    );

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a 500", async () => {
    fetchStub.mockResolvedValue(new Response(null, { status: 500 }));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a 500 whose body is a refusal's", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: ApiRefusal.NotSignedIn }, 500));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable when the request fails", async () => {
    fetchStub.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual(UNAVAILABLE);
  });

  test("should give the not-signed-in refusal for a 401 not-signed-in", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: ApiRefusal.NotSignedIn }, 401));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual({ refusal: ApiRefusal.NotSignedIn });
  });

  test("should give the not-invited refusal for a 403 not-invited", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: ApiRefusal.NotInvited }, 403));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual({ refusal: ApiRefusal.NotInvited });
  });

  test.each([
    ["another code", { error: "forbidden" }],
    ["the not-signed-in code", { error: ApiRefusal.NotSignedIn }],
    ["no code", {}],
  ])("should give unavailable for a 403 whose body has %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body, 403));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a 403 whose body is not JSON", async () => {
    fetchStub.mockResolvedValue(new Response("Forbidden", { status: 403, headers: { "content-type": "text/plain" } }));

    expect(await fetchMe(API_URL, TOKEN)).toStrictEqual(UNAVAILABLE);
  });
});

// The function of the `/me` query (`meQueryOf`), which the sign-in page and the creator area share. TanStack Query is
// the website's package, so the test calls the function itself.
describe("meOf", () => {
  // A session whose kept access token is `token`; the query uses only that and the server's address.
  const sessionWith = (token: string | undefined): Session => ({
    apiUrl: API_URL,
    accessToken: async () => token,
    sendCode: vi.fn<Session["sendCode"]>(),
    verifyCode: vi.fn<Session["verifyCode"]>(),
    signOut: vi.fn<Session["signOut"]>(),
    renew: vi.fn<Session["renew"]>(),
  });

  test("should give the not-signed-in refusal without asking the server when no session is kept", async () => {
    expect(await meOf(sessionWith(undefined))).toStrictEqual({
      refusal: ApiRefusal.NotSignedIn,
    });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  test("should ask the server's /me once with the kept token as Bearer and give its answer", async () => {
    fetchStub.mockResolvedValue(jsonAnswer(ME));

    expect(await meOf(sessionWith(TOKEN))).toStrictEqual(ME);
    const request = sentRequest();
    expect(request.method).toBe("GET");
    expect(request.url).toBe(`${API_URL}/me`);
    expect(request.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  });
});
