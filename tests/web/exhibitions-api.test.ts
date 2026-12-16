import { describe, expect, test } from "vitest";

import type { Session } from "../../apps/web/src/auth/session.js";
import {
  createExhibition,
  deleteExhibition,
  listExhibitions,
  readExhibition,
  saveExhibition,
} from "../../apps/web/src/creator-studio/exhibitions-api.js";
import {
  ApiRefusal,
  ContentLanguage,
  ExhibitionFault,
  ExhibitionStatus,
  RoomTemplate,
} from "../../packages/contracts/src/index.js";
import { jsonAnswer, sentRequestOf, sessionWith, stubFetch } from "./support.js";

// Spec 010 T005, FR-001 to FR-008 and FR-020 (plan, "The website"): the website's five exhibition requests. Each sends
// the kept access token as Bearer (without one: not signed in, nothing sent) and gives the data the server answered; a
// fault only with its own status (`EXHIBITION_FAULT_STATUS_CODES`); a refusal as `fetchMe` reads one; anything else,
// an answer of the wrong shape, another status or no answer at all, is unavailable. An exhibition's id must be a UUID,
// as the editor's address takes only one. Shape decided by the tests: `listExhibitions(session)`,
// `createExhibition(session, newExhibition)`, `readExhibition(session, id)`, `saveExhibition(session, id, change)`,
// `deleteExhibition(session, id)`; the result is the data (`{ isDeleted: true }` for a deletion), `{ fault }`,
// `{ refusal }` or `{ isUnavailable: true }`. `fetch` is stubbed.

const API_URL = "http://api.example";
const TOKEN = "a-token-from-the-sign-in-service";
const EXHIBITION_ID = "3b241101-e2bb-4255-8caf-4136c566a962";
const UNAVAILABLE = { isUnavailable: true };
const NOT_SIGNED_IN = { refusal: ApiRefusal.NotSignedIn };

const NEW_EXHIBITION = {
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: ContentLanguage.Vietnamese,
  template: RoomTemplate.Minimal,
};
const EXHIBITION = { ...NEW_EXHIBITION, id: EXHIBITION_ID, status: ExhibitionStatus.Draft, revision: 1 };
const CHANGE = {
  title: "Autumn harbour",
  description: "Boats at rest, ink on paper.",
  lang: ContentLanguage.English,
  revision: 3,
};
const CHANGED = {
  ...EXHIBITION,
  title: CHANGE.title,
  description: CHANGE.description,
  lang: CHANGE.lang,
  revision: 4,
};
const SUMMARIES = [
  { id: EXHIBITION_ID, title: "Spring light", status: ExhibitionStatus.Draft, updatedAt: "2026-12-03T09:00:00.000Z" },
  {
    id: "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70",
    title: "Letters from Hue",
    status: ExhibitionStatus.Published,
    updatedAt: "2026-12-01T09:00:00.000Z",
  },
];

const session = sessionWith({ apiUrl: API_URL, token: TOKEN });

/** One request: how to send it, what goes over the wire, and the answer that gives its data. */
type ExhibitionRequest = {
  name: string;
  send: (session: Session) => Promise<unknown>;
  method: string;
  path: string;
  body: unknown;
  success: () => Response;
  data: unknown;
};

const LIST: ExhibitionRequest = {
  name: "listExhibitions",
  send: (session) => listExhibitions(session),
  method: "GET",
  path: "/exhibitions",
  body: undefined,
  success: () => jsonAnswer(SUMMARIES),
  data: SUMMARIES,
};
const CREATE: ExhibitionRequest = {
  name: "createExhibition",
  send: (session) => createExhibition(session, NEW_EXHIBITION),
  method: "POST",
  path: "/exhibitions",
  body: NEW_EXHIBITION,
  success: () => jsonAnswer(EXHIBITION, 201),
  data: EXHIBITION,
};
const READ: ExhibitionRequest = {
  name: "readExhibition",
  send: (session) => readExhibition(session, EXHIBITION_ID),
  method: "GET",
  path: `/exhibitions/${EXHIBITION_ID}`,
  body: undefined,
  success: () => jsonAnswer(EXHIBITION),
  data: EXHIBITION,
};
const SAVE: ExhibitionRequest = {
  name: "saveExhibition",
  send: (session) => saveExhibition(session, EXHIBITION_ID, CHANGE),
  method: "PUT",
  path: `/exhibitions/${EXHIBITION_ID}`,
  body: CHANGE,
  success: () => jsonAnswer(CHANGED),
  data: CHANGED,
};
const DELETE: ExhibitionRequest = {
  name: "deleteExhibition",
  send: (session) => deleteExhibition(session, EXHIBITION_ID),
  method: "DELETE",
  path: `/exhibitions/${EXHIBITION_ID}`,
  body: undefined,
  success: () => new Response(null, { status: 204 }),
  data: { isDeleted: true },
};

const REQUESTS = [LIST, CREATE, READ, SAVE, DELETE];
const WITH_BODY = [CREATE, SAVE];
const WITHOUT_BODY = [LIST, READ, DELETE];
/** The requests whose answer carries an exhibition. */
const WITH_EXHIBITION = [CREATE, READ, SAVE];

/** Each request's own faults, with the status that comes with each (spec 010 FR-004 to FR-008). */
const OWN_FAULTS = [
  { request: CREATE, fault: ExhibitionFault.Invalid, status: 400 },
  { request: READ, fault: ExhibitionFault.NotFound, status: 404 },
  { request: SAVE, fault: ExhibitionFault.NotFound, status: 404 },
  { request: SAVE, fault: ExhibitionFault.RevisionChanged, status: 409 },
  { request: SAVE, fault: ExhibitionFault.Invalid, status: 400 },
  { request: DELETE, fault: ExhibitionFault.NotFound, status: 404 },
  { request: DELETE, fault: ExhibitionFault.Published, status: 409 },
].map((ownFault) => ({ ...ownFault, name: ownFault.request.name }));

/** A fault's code with a status that is not its own. */
const FAULTS_WITH_ANOTHER_STATUS = [
  { request: CREATE, fault: ExhibitionFault.Invalid, status: 404 },
  { request: READ, fault: ExhibitionFault.NotFound, status: 409 },
  { request: SAVE, fault: ExhibitionFault.RevisionChanged, status: 404 },
  { request: DELETE, fault: ExhibitionFault.Published, status: 400 },
  { request: DELETE, fault: ExhibitionFault.NotFound, status: 500 },
].map((wrongFault) => ({ ...wrongFault, name: wrongFault.request.name }));

/** Answers that are no exhibition: each would let a wrong value into the page or the editor's address. */
const NOT_AN_EXHIBITION = [
  ["no revision", { ...EXHIBITION, revision: undefined }],
  ["a revision that is a string", { ...EXHIBITION, revision: "1" }],
  ["a language not on the list", { ...EXHIBITION, lang: "fr" }],
  ["a room that is not ours", { ...EXHIBITION, template: "dark@1" }],
  ["a status that is not ours", { ...EXHIBITION, status: "archived" }],
  ["no title", { ...EXHIBITION, title: undefined }],
  ["an id that is not a UUID", { ...EXHIBITION, id: "../../e/sample-exhibition" }],
  ["a fault's body", { error: ExhibitionFault.NotFound }],
  ["null", null],
] as const;

/** Answers that are no list of exhibitions. */
const NOT_A_LIST = [
  ["one exhibition, not a list", SUMMARIES[0]],
  ["a line without a status", [{ ...SUMMARIES[0], status: undefined }]],
  ["a line with a status that is not ours", [{ ...SUMMARIES[0], status: "archived" }]],
  ["a line without its time of change", [{ ...SUMMARIES[0], updatedAt: undefined }]],
  ["a line whose id is not a UUID", [{ ...SUMMARIES[0], id: "1" }]],
  ["a refusal's body", { error: ApiRefusal.NotSignedIn }],
] as const;

const fetchStub = stubFetch();

describe.each(REQUESTS)("$name", (request) => {
  test("should send one request with its method, to its address, with the kept token as Bearer", async () => {
    fetchStub.mockResolvedValue(request.success());

    await request.send(session);

    const sent = sentRequestOf(fetchStub);
    expect(sent.method).toBe(request.method);
    expect(sent.url).toBe(`${API_URL}${request.path}`);
    expect(sent.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test("should give the data the server answered", async () => {
    fetchStub.mockResolvedValue(request.success());

    expect(await request.send(session)).toStrictEqual(request.data);
  });

  test("should give not signed in without asking the server when no session is kept", async () => {
    expect(await request.send(sessionWith({ apiUrl: API_URL, token: undefined }))).toStrictEqual(NOT_SIGNED_IN);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  test("should give the not-signed-in refusal for a 401 not-signed-in", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: ApiRefusal.NotSignedIn }, 401));

    expect(await request.send(session)).toStrictEqual(NOT_SIGNED_IN);
  });

  test("should give the not-invited refusal for a 403 not-invited", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: ApiRefusal.NotInvited }, 403));

    expect(await request.send(session)).toStrictEqual({ refusal: ApiRefusal.NotInvited });
  });

  test.each([
    ["a 403 not-signed-in", { error: ApiRefusal.NotSignedIn }, 403],
    ["a 401 not-invited", { error: ApiRefusal.NotInvited }, 401],
    ["a 401 not-found", { error: ExhibitionFault.NotFound }, 401],
    ["a 500 not-signed-in", { error: ApiRefusal.NotSignedIn }, 500],
    ["a 404 with the framework's own body", { message: "Route not found", error: "Not Found", statusCode: 404 }, 404],
    ["a 404 with a code that is not ours", { error: "gone" }, 404],
    ["a 502 with no code", {}, 502],
  ])("should give unavailable for %s", async (_name, body, status) => {
    fetchStub.mockResolvedValue(jsonAnswer(body, status));

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a 500 whose body is not JSON", async () => {
    fetchStub.mockResolvedValue(
      new Response("Bad gateway", { status: 500, headers: { "content-type": "text/plain" } }),
    );

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable when the request fails", async () => {
    fetchStub.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe.each(WITH_BODY)("$name's body", (request) => {
  test("should be the given fields exactly, as JSON", async () => {
    fetchStub.mockResolvedValue(request.success());

    await request.send(session);

    const sent = sentRequestOf(fetchStub);
    expect(sent.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await sent.json()).toStrictEqual(request.body);
  });
});

// The server refuses a JSON content type with an empty body as invalid (plan, "The routes"): a deletion so sent would
// never delete.
describe.each(WITHOUT_BODY)("$name without a body", (request) => {
  test("should send no body and no JSON content type", async () => {
    fetchStub.mockResolvedValue(request.success());

    await request.send(session);

    const sent = sentRequestOf(fetchStub);
    expect(sent.headers.get("content-type")).toBeNull();
    expect(await sent.text()).toBe("");
  });
});

// A success comes with its own status only: 201 for a creation, 204 for a deletion.
describe("the exhibition requests' success statuses", () => {
  test.each([
    { name: CREATE.name, request: CREATE, answer: () => jsonAnswer(EXHIBITION, 200), status: 200 },
    { name: DELETE.name, request: DELETE, answer: () => new Response(null, { status: 200 }), status: 200 },
    { name: DELETE.name, request: DELETE, answer: () => jsonAnswer({}, 200), status: "200 with a body" },
  ])("should give unavailable for $name answered $status", async ({ request, answer }) => {
    fetchStub.mockResolvedValue(answer());

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe("the exhibition requests' faults", () => {
  test.each(OWN_FAULTS)("should give $fault for $name answered $status $fault", async ({ request, fault, status }) => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: fault }, status));

    expect(await request.send(session)).toStrictEqual({ fault });
  });

  test.each(FAULTS_WITH_ANOTHER_STATUS)(
    "should give unavailable for $name answered $status $fault",
    async ({ request, fault, status }) => {
      fetchStub.mockResolvedValue(jsonAnswer({ error: fault }, status));

      expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
    },
  );
});

describe.each(WITH_EXHIBITION)("$name's answer", (request) => {
  test.each(NOT_AN_EXHIBITION)("should give unavailable for a success whose body has %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body, request.success().status));

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a success whose body is not JSON", async () => {
    fetchStub.mockResolvedValue(
      new Response("<html></html>", { status: request.success().status, headers: { "content-type": "text/html" } }),
    );

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe("listExhibitions's answer", () => {
  test("should give an empty list for a creator with no exhibition", async () => {
    fetchStub.mockResolvedValue(jsonAnswer([]));

    expect(await listExhibitions(session)).toStrictEqual([]);
  });

  test.each(NOT_A_LIST)("should give unavailable for a 200 whose body is %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body));

    expect(await listExhibitions(session)).toStrictEqual(UNAVAILABLE);
  });
});
