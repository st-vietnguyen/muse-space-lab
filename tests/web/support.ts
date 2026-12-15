import { afterEach, beforeEach, expect, type Mock, vi } from "vitest";

import type { Session } from "../../apps/web/src/auth/session.js";

/** A JSON answer as `fetch` gives it. */
export const jsonAnswer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * Puts a stub in place of `fetch` before each test of the file and takes every stubbed global away after it. The stub
 * starts each test with no answer and no recorded call.
 */
export function stubFetch() {
  const fetchStub = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchStub.mockReset();
    vi.stubGlobal("fetch", fetchStub);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  return fetchStub;
}

/** The one request the code under test handed `fetchStub`, whichever way it handed it to `fetch`. */
export function sentRequestOf(fetchStub: Mock<typeof fetch>): Request {
  expect(fetchStub).toHaveBeenCalledTimes(1);
  const [input, init] = fetchStub.mock.calls[0] ?? [];
  if (input === undefined) throw new Error("fetch was called without an address");
  return new Request(input, init);
}

/** A session with the server at `apiUrl` and the kept access token `token` (none: `undefined`); the rest are stubs. */
export const sessionWith = ({ apiUrl, token }: { apiUrl: string; token: string | undefined }): Session => ({
  apiUrl,
  accessToken: async () => token,
  sendCode: vi.fn<Session["sendCode"]>(),
  verifyCode: vi.fn<Session["verifyCode"]>(),
  signOut: vi.fn<Session["signOut"]>(),
  renew: vi.fn<Session["renew"]>(),
});
