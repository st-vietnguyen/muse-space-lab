import { afterEach, beforeEach, vi } from "vitest";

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
