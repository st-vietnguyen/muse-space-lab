import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import narratedJson from "../../apps/web/public/snapshots/exhibitions/sample-narrated.json" with { type: "json" };
import { LoadKind } from "../../apps/web/src/enums/index.js";
import { loadSnapshot } from "../../apps/web/src/visitor-experience/load-snapshot.js";

// Spec 004 FR-003 to FR-005, spec 005 FR-023: the one loader of an exhibition's static snapshot, used by the exhibition
// page and by the timing check. `fetch` and the page's address are stubbed; nothing goes over the network.

const PAGE_URL = "https://muse.example/e/sample-narrated";

const jsonAnswer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let fetchStub: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchStub = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchStub);
  vi.stubGlobal("location", { href: PAGE_URL });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadSnapshot", () => {
  test("should ask for the exhibition's snapshot file with the signal it is given", async () => {
    fetchStub.mockResolvedValue(jsonAnswer(narratedJson));
    const { signal } = new AbortController();

    await loadSnapshot("sample-narrated", signal);

    expect(fetchStub).toHaveBeenCalledWith("/snapshots/exhibitions/sample-narrated.json", { signal });
  });

  test("should give the checked snapshot when the file is a snapshot the check accepts", async () => {
    fetchStub.mockResolvedValue(jsonAnswer(narratedJson));

    const load = await loadSnapshot("sample-narrated", new AbortController().signal);

    expect(load.kind).toBe(LoadKind.Ready);
    expect(load.kind === LoadKind.Ready && load.snapshot.exhibition.title).toBe(narratedJson.exhibition.title);
  });

  test("should give not found for an answer that is not JSON, as a static host's page for a missing file", async () => {
    fetchStub.mockResolvedValue(
      new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }),
    );

    expect(await loadSnapshot("missing", new AbortController().signal)).toEqual({ kind: LoadKind.NotFound });
  });

  test("should give not found for a 404 answer, also one declared as JSON", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({}, 404));

    expect(await loadSnapshot("missing", new AbortController().signal)).toEqual({ kind: LoadKind.NotFound });
  });

  test("should give an error for a snapshot the check refuses", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ ...narratedJson, snapshotVersion: 2 }));

    expect(await loadSnapshot("sample-narrated", new AbortController().signal)).toEqual({ kind: LoadKind.Error });
  });

  // Spec 007 FR-026, FR-027: the notice of an unpublished exhibition, and only it, is told apart before the check.
  test("should give unavailable for a JSON answer holding the unpublished notice", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ status: "unpublished" }));

    expect(await loadSnapshot("sample-unpublished", new AbortController().signal)).toEqual({
      kind: LoadKind.Unavailable,
    });
  });

  test("should give an error for the unpublished notice with one more member", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ status: "unpublished", title: "Sample Exhibition" }));

    expect(await loadSnapshot("sample-unpublished", new AbortController().signal)).toEqual({ kind: LoadKind.Error });
  });

  test("should give not found for a 404 answer whose body is the unpublished notice", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ status: "unpublished" }, 404));

    expect(await loadSnapshot("missing", new AbortController().signal)).toEqual({ kind: LoadKind.NotFound });
  });

  test("should give an error when the request fails", async () => {
    fetchStub.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await loadSnapshot("sample-narrated", new AbortController().signal)).toEqual({ kind: LoadKind.Error });
  });

  test("should give an error for a JSON answer whose body is not JSON", async () => {
    fetchStub.mockResolvedValue(new Response("{", { status: 200, headers: { "content-type": "application/json" } }));

    expect(await loadSnapshot("sample-narrated", new AbortController().signal)).toEqual({ kind: LoadKind.Error });
  });
});
