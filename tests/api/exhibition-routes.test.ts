import { afterEach, describe, expect, test } from "vitest";

import { buildServer } from "../../apps/api/src/server.js";
import {
  ApiRefusal,
  ContentLanguage,
  type Exhibition,
  ExhibitionFault,
  ExhibitionStatus,
  type ExhibitionSummary,
  type Me,
  type RefusalResult,
  Role,
  RoomTemplate,
} from "../../packages/contracts/src/index.js";
import { authenticateGiving, exhibitionStoreWith, SIGNED_IN_USER_ID } from "./support.js";

// Spec 010 T004: the five exhibition routes through Fastify's inject, with a stub sign-in check and a stub store that
// records its calls (FR-001 to FR-009). Each route answers the store's result with its status; a fault is its code and
// nothing more. The store always gets the signed-in creator's id, never one from the request. An id that is not a UUID
// is answered like an unknown one, and a body the server cannot read or the schemas refuse is answered invalid, both
// without asking the store; a refused sign-in never reaches it; a store that fails is a 500 without detail.

const WEB_ORIGIN = "https://studio.example.com";
const AUTHORIZATION = "Bearer a-token-from-the-sign-in-service";
const ME: Me = { userId: SIGNED_IN_USER_ID, email: "ana@example.com", role: Role.Creator };
const OTHER_CREATOR_ID = "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70";
const EXHIBITION_ID = "3b241101-e2bb-4255-8caf-4136c566a962";
const SECOND_EXHIBITION_ID = "9c4e2f10-7d3b-4a8e-b1c2-5f6a7b8c9d0e";
const EXHIBITION_URL = `/exhibitions/${EXHIBITION_ID}`;
const JSON_TYPE = "application/json";
// Over Fastify's default body limit (1 MiB), and over any limit up to 2 MiB.
const OVERSIZED_LENGTH = 2 * 1024 * 1024;
const STORE_ERROR_TEXT = "connection refused secret-host";

// The bodies the website sends, as JSON on the wire.
const NEW_EXHIBITION_BODY = {
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: "vi",
  template: "minimal@1",
};
const CHANGE_BODY = {
  title: "Autumn harbour",
  description: "Boats at rest, ink on paper.",
  lang: "en",
  revision: 3,
};

// What the stub store answers, typed by the contracts.
const EXHIBITION: Exhibition = {
  id: EXHIBITION_ID,
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: ContentLanguage.Vietnamese,
  template: RoomTemplate.Minimal,
  status: ExhibitionStatus.Draft,
  revision: 1,
};
const CHANGED_EXHIBITION: Exhibition = {
  ...EXHIBITION,
  title: "Autumn harbour",
  description: "Boats at rest, ink on paper.",
  lang: ContentLanguage.English,
  revision: 4,
};
const SUMMARIES: ExhibitionSummary[] = [
  { id: EXHIBITION_ID, title: "Spring light", status: ExhibitionStatus.Draft, updatedAt: "2026-12-15T09:30:00.000Z" },
  {
    id: SECOND_EXHIBITION_ID,
    title: "Night market",
    status: ExhibitionStatus.Published,
    updatedAt: "2026-12-14T18:05:12.345Z",
  },
];

// The same on the wire. Literals on purpose, as in server.test.ts: a changed enum value fails.
const EXHIBITION_BODY = {
  id: EXHIBITION_ID,
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: "vi",
  template: "minimal@1",
  status: "draft",
  revision: 1,
};
const CHANGED_EXHIBITION_BODY = {
  id: EXHIBITION_ID,
  title: "Autumn harbour",
  description: "Boats at rest, ink on paper.",
  lang: "en",
  template: "minimal@1",
  status: "draft",
  revision: 4,
};
const SUMMARIES_BODY = [
  { id: EXHIBITION_ID, title: "Spring light", status: "draft", updatedAt: "2026-12-15T09:30:00.000Z" },
  { id: SECOND_EXHIBITION_ID, title: "Night market", status: "published", updatedAt: "2026-12-14T18:05:12.345Z" },
];
const INVALID_BODY = { error: "invalid" };
const NOT_FOUND_BODY = { error: "not-found" };
const NOT_SIGNED_IN_BODY = { error: "not-signed-in" };
const NOT_INVITED_BODY = { error: "not-invited" };

type ExhibitionStoreStub = ReturnType<typeof exhibitionStoreWith>;
type RouteRequest = { method: "GET" | "POST" | "PUT" | "DELETE"; url: string; body?: Record<string, unknown> };

// The five routes, each with a valid body where it reads one, and the store function it asks.
const ROUTES = [
  { route: "GET /exhibitions", method: "GET", url: "/exhibitions", storeFunction: "list" },
  {
    route: "POST /exhibitions",
    method: "POST",
    url: "/exhibitions",
    body: NEW_EXHIBITION_BODY,
    storeFunction: "create",
  },
  { route: "GET /exhibitions/:id", method: "GET", url: EXHIBITION_URL, storeFunction: "read" },
  { route: "PUT /exhibitions/:id", method: "PUT", url: EXHIBITION_URL, body: CHANGE_BODY, storeFunction: "change" },
  { route: "DELETE /exhibitions/:id", method: "DELETE", url: EXHIBITION_URL, storeFunction: "remove" },
] satisfies Array<RouteRequest & { route: string; storeFunction: keyof ExhibitionStoreStub }>;

const servers: Array<ReturnType<typeof buildServer>> = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

// A server with the stub store, whose sign-in check gives the signed-in creator or the refusal given.
function serverWith(store: ExhibitionStoreStub, signIn: Me | RefusalResult = ME) {
  const server = buildServer({
    pingDatabase: () => Promise.resolve(),
    authenticate: authenticateGiving(signIn),
    webOrigin: WEB_ORIGIN,
    exhibitions: store,
  });
  servers.push(server);
  return server;
}

// The request with the sign-in header; a body is sent as JSON.
const send = (server: ReturnType<typeof buildServer>, { method, url, body }: RouteRequest) =>
  server.inject({
    method,
    url,
    headers: { authorization: AUTHORIZATION },
    ...(body === undefined ? {} : { payload: body }),
  });

// The request with the sign-in header and a body sent as it is, with its content type.
const sendRaw = (
  server: ReturnType<typeof buildServer>,
  { method, url, payload, contentType }: { method: "POST" | "PUT"; url: string; payload: string; contentType: string },
) => server.inject({ method, url, headers: { authorization: AUTHORIZATION, "content-type": contentType }, payload });

// The calls the store got, all its functions together.
const callCountOf = (store: ExhibitionStoreStub) =>
  Object.values(store).reduce((count, storeFunction) => count + storeFunction.mock.calls.length, 0);

const resolvingFault = (fault: ExhibitionFault) => () => Promise.resolve({ fault });

// Bodies the server cannot read as one JSON object, made from a valid body of the route.
const unreadableBodiesOf = (body: Record<string, unknown>) => [
  { case: "a body that is not JSON", payload: '{"title": "Spring', contentType: JSON_TYPE },
  { case: "an empty body with a JSON content type", payload: "", contentType: JSON_TYPE },
  { case: "JSON null", payload: "null", contentType: JSON_TYPE },
  { case: "a JSON array", payload: JSON.stringify([body]), contentType: JSON_TYPE },
  {
    case: "a body with a __proto__ field",
    payload: `{"__proto__":{"status":"published"},${JSON.stringify(body).slice(1)}`,
    contentType: JSON_TYPE,
  },
  {
    case: "a body in a content type the server does not read",
    payload: JSON.stringify(body),
    contentType: "application/xml",
  },
  { case: "a JSON body sent as plain text", payload: JSON.stringify(body), contentType: "text/plain" },
  {
    case: "a body over the size limit",
    payload: JSON.stringify({ ...body, description: "d".repeat(OVERSIZED_LENGTH) }),
    contentType: JSON_TYPE,
  },
];

// Bodies the schemas refuse: one example of a field's rule, a missing and an unknown field, and each field a creator
// must not set, alone.
const refusedBodiesOf = (body: Record<string, unknown>, forbidden: Record<string, unknown>) => [
  { case: "a title of spaces", payload: { ...body, title: "   " } },
  {
    case: "a body without its title",
    payload: Object.fromEntries(Object.entries(body).filter(([field]) => field !== "title")),
  },
  { case: "a field the server does not know", payload: { ...body, color: "red" } },
  ...Object.entries(forbidden).map(([field, value]) => ({
    case: `a body that sets ${field} to ${String(value)}`,
    payload: { ...body, [field]: value },
  })),
];

const INVALID_REQUESTS = [
  {
    method: "POST" as const,
    url: "/exhibitions",
    body: NEW_EXHIBITION_BODY,
    forbidden: { status: "published", revision: 5, ownerId: OTHER_CREATOR_ID, id: SECOND_EXHIBITION_ID },
  },
  {
    method: "PUT" as const,
    url: EXHIBITION_URL,
    body: CHANGE_BODY,
    forbidden: { status: "draft", template: "minimal@1", ownerId: OTHER_CREATOR_ID },
  },
].flatMap(({ method, url, body, forbidden }) => [
  ...unreadableBodiesOf(body).map((invalid) => ({ method, url, ...invalid })),
  ...refusedBodiesOf(body, forbidden).map(({ case: name, payload }) => ({
    method,
    url,
    case: name,
    payload: JSON.stringify(payload),
    contentType: JSON_TYPE,
  })),
]);

// Ids that are not UUIDs, on each route that takes one.
const MALFORMED_ID_REQUESTS = ["1", `${EXHIBITION_ID}0`, "not-a-uuid", encodeURIComponent("' or '1'='1")].flatMap(
  (id) => [
    { method: "GET" as const, id },
    { method: "PUT" as const, id, body: CHANGE_BODY },
    { method: "DELETE" as const, id },
  ],
);

describe("GET /exhibitions", () => {
  test("should answer 200 with exactly the store's list, asked once for the signed-in creator", async () => {
    const store = exhibitionStoreWith({ list: () => Promise.resolve(SUMMARIES) });

    const response = await send(serverWith(store), { method: "GET", url: "/exhibitions" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(SUMMARIES_BODY);
    expect(response.headers["content-type"]).toContain(JSON_TYPE);
    expect(store.list.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID]]);
  });

  test("should ask the store for the signed-in creator's list when the query names another creator", async () => {
    const store = exhibitionStoreWith({ list: () => Promise.resolve([]) });

    const response = await send(serverWith(store), {
      method: "GET",
      url: `/exhibitions?ownerId=${OTHER_CREATOR_ID}&creatorId=${OTHER_CREATOR_ID}`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual([]);
    expect(store.list.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID]]);
  });
});

describe("POST /exhibitions", () => {
  test("should answer 201 with exactly the created exhibition, and give the store the signed-in creator's id and the four fields", async () => {
    const store = exhibitionStoreWith({ create: () => Promise.resolve(EXHIBITION) });

    const response = await send(serverWith(store), { method: "POST", url: "/exhibitions", body: NEW_EXHIBITION_BODY });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toStrictEqual(EXHIBITION_BODY);
    expect(response.headers["content-type"]).toContain(JSON_TYPE);
    expect(store.create.mock.calls).toStrictEqual([
      [
        SIGNED_IN_USER_ID,
        {
          title: "Spring light",
          description: "Paintings of the river at dawn.",
          lang: ContentLanguage.Vietnamese,
          template: RoomTemplate.Minimal,
        },
      ],
    ]);
  });
});

describe("GET /exhibitions/:id", () => {
  test("should answer 200 with exactly the store's exhibition, asked once with the signed-in creator's id and the id", async () => {
    const store = exhibitionStoreWith({ read: () => Promise.resolve(EXHIBITION) });

    const response = await send(serverWith(store), { method: "GET", url: EXHIBITION_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(EXHIBITION_BODY);
    expect(store.read.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, EXHIBITION_ID]]);
  });
});

describe("PUT /exhibitions/:id", () => {
  test("should answer 200 with exactly the changed exhibition, and give the store the creator's id, the id, the three fields and the revision", async () => {
    const store = exhibitionStoreWith({ change: () => Promise.resolve(CHANGED_EXHIBITION) });

    const response = await send(serverWith(store), { method: "PUT", url: EXHIBITION_URL, body: CHANGE_BODY });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(CHANGED_EXHIBITION_BODY);
    expect(store.change.mock.calls).toStrictEqual([
      [
        SIGNED_IN_USER_ID,
        EXHIBITION_ID,
        {
          title: "Autumn harbour",
          description: "Boats at rest, ink on paper.",
          lang: ContentLanguage.English,
          revision: 3,
        },
      ],
    ]);
  });
});

describe("DELETE /exhibitions/:id", () => {
  test("should answer 204 with an empty body, and ask the store once with the signed-in creator's id and the id", async () => {
    const store = exhibitionStoreWith({ remove: () => Promise.resolve(undefined) });

    const response = await send(serverWith(store), { method: "DELETE", url: EXHIBITION_URL });

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    expect(store.remove.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, EXHIBITION_ID]]);
  });
});

describe("the title given to the store", () => {
  test.each([
    { method: "POST" as const, url: "/exhibitions", body: NEW_EXHIBITION_BODY, storeFunction: "create" as const },
    { method: "PUT" as const, url: EXHIBITION_URL, body: CHANGE_BODY, storeFunction: "change" as const },
  ])("should be the title of $method without the spaces around it", async ({ method, url, body, storeFunction }) => {
    const store = exhibitionStoreWith({
      create: () => Promise.resolve(EXHIBITION),
      change: () => Promise.resolve(CHANGED_EXHIBITION),
    });

    await send(serverWith(store), { method, url, body: { ...body, title: "  Spring light  " } });

    expect(store[storeFunction].mock.calls.map((call) => call.at(-1))).toMatchObject([{ title: "Spring light" }]);
  });
});

describe("a fault of the store", () => {
  test.each([
    {
      request: { method: "GET" as const, url: EXHIBITION_URL },
      store: () => exhibitionStoreWith({ read: resolvingFault(ExhibitionFault.NotFound) }),
      statusCode: 404,
      body: NOT_FOUND_BODY,
    },
    {
      request: { method: "PUT" as const, url: EXHIBITION_URL, body: CHANGE_BODY },
      store: () => exhibitionStoreWith({ change: resolvingFault(ExhibitionFault.NotFound) }),
      statusCode: 404,
      body: NOT_FOUND_BODY,
    },
    {
      request: { method: "PUT" as const, url: EXHIBITION_URL, body: CHANGE_BODY },
      store: () => exhibitionStoreWith({ change: resolvingFault(ExhibitionFault.RevisionChanged) }),
      statusCode: 409,
      body: { error: "revision-changed" },
    },
    {
      request: { method: "DELETE" as const, url: EXHIBITION_URL },
      store: () => exhibitionStoreWith({ remove: resolvingFault(ExhibitionFault.NotFound) }),
      statusCode: 404,
      body: NOT_FOUND_BODY,
    },
    {
      request: { method: "DELETE" as const, url: EXHIBITION_URL },
      store: () => exhibitionStoreWith({ remove: resolvingFault(ExhibitionFault.Published) }),
      statusCode: 409,
      body: { error: "published" },
    },
  ])(
    "should answer $request.method with $statusCode and exactly $body",
    async ({ request, store, statusCode, body }) => {
      const response = await send(serverWith(store()), request);

      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toStrictEqual(body);
      expect(response.headers["content-type"]).toContain(JSON_TYPE);
    },
  );
});

describe("an id that is not a UUID", () => {
  test.each(MALFORMED_ID_REQUESTS)(
    "should answer $method /exhibitions/$id with 404 and exactly the not-found body, without calling the store",
    async ({ method, id, body }) => {
      const store = exhibitionStoreWith();

      const response = await send(serverWith(store), { method, url: `/exhibitions/${id}`, body });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toStrictEqual(NOT_FOUND_BODY);
      expect(callCountOf(store)).toBe(0);
    },
  );
});

// Paths Fastify's router refuses itself, before any route or hook: an id that is not URL-decodable (400
// FST_ERR_BAD_URL), and one longer than its parameter limit of 100 characters (414 FST_ERR_MAX_PARAM_LENGTH).
const ROUTER_REFUSED_ID_REQUESTS = ["%zz", "a".repeat(101)].flatMap((id) => [
  { method: "GET" as const, id, shownId: id.slice(0, 8) },
  { method: "PUT" as const, id, shownId: id.slice(0, 8), body: CHANGE_BODY },
  { method: "DELETE" as const, id, shownId: id.slice(0, 8) },
]);

describe("an id the router refuses", () => {
  test.each(ROUTER_REFUSED_ID_REQUESTS)(
    "should answer $method /exhibitions/$shownId… with a sign-in with 404 and exactly the not-found body, without calling the store",
    async ({ method, id, body }) => {
      const store = exhibitionStoreWith();

      const response = await send(serverWith(store), { method, url: `/exhibitions/${id}`, body });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toStrictEqual(NOT_FOUND_BODY);
      expect(callCountOf(store)).toBe(0);
    },
  );

  // The sign-in comes first here too (FR-009).
  describe.each([
    { refusal: { refusal: ApiRefusal.NotSignedIn }, statusCode: 401, body: NOT_SIGNED_IN_BODY },
    { refusal: { refusal: ApiRefusal.NotInvited }, statusCode: 403, body: NOT_INVITED_BODY },
  ])("with a sign-in refused with $statusCode", ({ refusal, statusCode, body: refusalBody }) => {
    test.each(ROUTER_REFUSED_ID_REQUESTS)(
      "should answer $method /exhibitions/$shownId… with exactly the refusal, without calling the store",
      async ({ method, id, body }) => {
        const store = exhibitionStoreWith();

        const response = await send(serverWith(store, refusal), { method, url: `/exhibitions/${id}`, body });

        expect(response.statusCode).toBe(statusCode);
        expect(response.json()).toStrictEqual(refusalBody);
        expect(callCountOf(store)).toBe(0);
      },
    );
  });
});

describe("an invalid body", () => {
  test.each(INVALID_REQUESTS)(
    "should answer $method with 400 and exactly the invalid body, without calling the store, for $case",
    async ({ method, url, payload, contentType }) => {
      const store = exhibitionStoreWith();

      const response = await sendRaw(serverWith(store), { method, url, payload, contentType });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toStrictEqual(INVALID_BODY);
      expect(callCountOf(store)).toBe(0);
    },
  );
});

describe.each([
  { refusal: { refusal: ApiRefusal.NotSignedIn }, statusCode: 401, body: NOT_SIGNED_IN_BODY },
  { refusal: { refusal: ApiRefusal.NotInvited }, statusCode: 403, body: NOT_INVITED_BODY },
])("a sign-in refused with $statusCode", ({ refusal, statusCode, body }) => {
  test.each(ROUTES)(
    "should answer $route with exactly the refusal, without calling the store",
    async ({ method, url, body: requestBody }) => {
      const store = exhibitionStoreWith();

      const response = await send(serverWith(store, refusal), { method, url, body: requestBody });

      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toStrictEqual(body);
      expect(callCountOf(store)).toBe(0);
    },
  );

  // The sign-in comes first (FR-009): a body the server cannot read does not turn the refusal into an invalid.
  test.each([
    { case: "a body that is not JSON", payload: '{"title": "Spring' },
    { case: "a body over the size limit", payload: JSON.stringify({ description: "d".repeat(OVERSIZED_LENGTH) }) },
  ])("should answer POST /exhibitions with exactly the refusal for $case", async ({ payload }) => {
    const store = exhibitionStoreWith();

    const response = await sendRaw(serverWith(store, refusal), {
      method: "POST",
      url: "/exhibitions",
      payload,
      contentType: JSON_TYPE,
    });

    expect(response.statusCode).toBe(statusCode);
    expect(response.json()).toStrictEqual(body);
    expect(callCountOf(store)).toBe(0);
  });
});

describe("a store that fails", () => {
  test.each(ROUTES)(
    "should answer $route with 500 and a body without the error's text",
    async ({ method, url, body, storeFunction }) => {
      const failing = () => Promise.reject(new Error(STORE_ERROR_TEXT));
      const store = exhibitionStoreWith({
        list: failing,
        create: failing,
        read: failing,
        change: failing,
        remove: failing,
      });

      const response = await send(serverWith(store), { method, url, body });

      expect(response.statusCode).toBe(500);
      expect(response.body).not.toContain("secret-host");
      expect(response.body).not.toContain("connection refused");
      expect(store[storeFunction]).toHaveBeenCalledTimes(1);
    },
  );
});
