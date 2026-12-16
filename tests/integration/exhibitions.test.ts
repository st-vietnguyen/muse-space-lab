import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";

import { createTokenVerifier } from "../../apps/api/src/auth/token.js";
import { authenticate } from "../../apps/api/src/creators/authenticate.js";
import { creatorStore } from "../../apps/api/src/creators/creators.js";
import { exhibitionStore } from "../../apps/api/src/exhibitions/exhibitions.js";
import { buildServer } from "../../apps/api/src/server.js";
import { ExhibitionStatus } from "../../packages/contracts/src/index.js";
import { storageEnvironmentOf } from "../../scripts/local-supabase.js";
import { MAIN_TEST_LIMIT_MS, startMainServer } from "../support/processes.js";
import { codeToken, passwordToken, uniqueEmail } from "./auth-support.js";
import { setStatus, storedRowOf, useSignedInCreators } from "./exhibition-support.js";
import { useLocalDatabase } from "./support.js";

// Spec 010 T004: the exhibition routes on the server in-process, with the real token check on the local sign-in
// service and the real creator and exhibition stores on the local database (FR-001 to FR-009, US3 1–3). The owner's
// requests are answered as the routes say; every request of a second invited creator for the first's exhibition is
// answered exactly as one for an unknown id and changes nothing (SC-003), and their list holds none of the first's; a
// request without a valid sign-in, or from an email not on the list, is refused as in spec 009 and reads nothing.
// Every address is new to the sign-in service; the invitations, creator records and exhibitions a test makes are
// removed after it.

const WEB_ORIGIN = "http://localhost:5173";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const EXHIBITION_REQUEST_COUNT = 5;

// The bodies the website sends, and the answers, as JSON on the wire: literals on purpose, so a changed enum value fails.
const NEW_EXHIBITION_BODY = {
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: "vi",
  template: "minimal@1",
};
const CHANGED_FIELDS = {
  title: "Autumn harbour",
  description: "Boats at rest, ink on paper.",
  lang: "en",
};
const NOT_FOUND = { statusCode: 404, body: { error: "not-found" } };
const NOT_SIGNED_IN = { statusCode: 401, body: { error: "not-signed-in" } };
const NOT_INVITED = { statusCode: 403, body: { error: "not-invited" } };

type Answer = { statusCode: number; body: unknown };
type ExhibitionRequest = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  authorization?: string;
  body?: Record<string, unknown>;
};

const connection = useLocalDatabase();
const { invitedCreator, invitedEmail, signedIn } = useSignedInCreators(connection);
let server: ReturnType<typeof buildServer> | undefined;

beforeAll(() => {
  server = buildServer({
    pingDatabase: () => Promise.resolve(),
    authenticate: authenticate({
      verifyToken: createTokenVerifier(inject("localSupabase").apiUrl),
      store: creatorStore(connection.database),
    }),
    webOrigin: WEB_ORIGIN,
    exhibitions: exhibitionStore(connection.database),
  });
});

afterAll(() => server?.close());

// The status and the JSON body of the answer; an empty body is `undefined`.
async function send({ method, url, authorization, body }: ExhibitionRequest): Promise<Answer> {
  if (server === undefined) throw new Error("The server is built only inside a test");
  const response = await server.inject({
    method,
    url,
    headers: authorization === undefined ? {} : { authorization },
    ...(body === undefined ? {} : { payload: body }),
  });
  return { statusCode: response.statusCode, body: response.body === "" ? undefined : response.json<unknown>() };
}

// The id in the answer to a creation, which must be a 201.
function createdIdOf({ statusCode, body }: Answer) {
  if (statusCode !== 201 || typeof body !== "object" || body === null || !("id" in body)) {
    throw new Error(`The creation answered ${statusCode}`);
  }
  return String(body.id);
}

// The id of a new exhibition of the signed-in creator, made through the route.
const createdBy = async (authorization: string, title = NEW_EXHIBITION_BODY.title) =>
  createdIdOf(
    await send({ method: "POST", url: "/exhibitions", authorization, body: { ...NEW_EXHIBITION_BODY, title } }),
  );

const exhibitionUrl = (id: string) => `/exhibitions/${id}`;

// The five requests about one exhibition and the list, with the right revision of a new exhibition.
const everyRequestFor = (id: string): ExhibitionRequest[] => [
  { method: "GET", url: "/exhibitions" },
  { method: "POST", url: "/exhibitions", body: NEW_EXHIBITION_BODY },
  { method: "GET", url: exhibitionUrl(id) },
  { method: "PUT", url: exhibitionUrl(id), body: { ...CHANGED_FIELDS, revision: 1 } },
  { method: "DELETE", url: exhibitionUrl(id) },
];

describe("the exhibition requests of their owner", () => {
  test("should answer POST /exhibitions with 201 and a draft of revision 1 with every field, stored as the creator's", async () => {
    const { userId, authorization } = await invitedCreator("exhibitions-create");

    const answer = await send({ method: "POST", url: "/exhibitions", authorization, body: NEW_EXHIBITION_BODY });

    expect(answer).toStrictEqual({
      statusCode: 201,
      body: {
        id: expect.stringMatching(UUID_PATTERN),
        title: "Spring light",
        description: "Paintings of the river at dawn.",
        lang: "vi",
        template: "minimal@1",
        status: "draft",
        revision: 1,
      },
    });
    expect((await storedRowOf(connection.database, createdIdOf(answer)))?.ownerId).toBe(userId);
  });

  test("should answer GET /exhibitions with 200 and exactly the creator's exhibitions, the latest first", async () => {
    const { authorization } = await invitedCreator("exhibitions-list");
    const firstId = await createdBy(authorization, "First");
    const secondId = await createdBy(authorization, "Second");

    expect(await send({ method: "GET", url: "/exhibitions", authorization })).toStrictEqual({
      statusCode: 200,
      body: [
        { id: secondId, title: "Second", status: "draft", updatedAt: expect.stringMatching(ISO_TIME_PATTERN) },
        { id: firstId, title: "First", status: "draft", updatedAt: expect.stringMatching(ISO_TIME_PATTERN) },
      ],
    });
  });

  test("should answer GET /exhibitions/:id with 200 and exactly the exhibition the creation answered", async () => {
    const { authorization } = await invitedCreator("exhibitions-read");
    const created = await send({ method: "POST", url: "/exhibitions", authorization, body: NEW_EXHIBITION_BODY });

    expect(await send({ method: "GET", url: exhibitionUrl(createdIdOf(created)), authorization })).toStrictEqual({
      statusCode: 200,
      body: created.body,
    });
  });

  test("should answer PUT /exhibitions/:id with its revision with 200 and the changed exhibition at the next revision, which a read then gives", async () => {
    const { authorization } = await invitedCreator("exhibitions-change");
    const id = await createdBy(authorization);
    const changed = {
      id,
      title: "Autumn harbour",
      description: "Boats at rest, ink on paper.",
      lang: "en",
      template: "minimal@1",
      status: "draft",
      revision: 2,
    };

    const answer = await send({
      method: "PUT",
      url: exhibitionUrl(id),
      authorization,
      body: { ...CHANGED_FIELDS, revision: 1 },
    });

    expect(answer).toStrictEqual({ statusCode: 200, body: changed });
    expect(await send({ method: "GET", url: exhibitionUrl(id), authorization })).toStrictEqual({
      statusCode: 200,
      body: changed,
    });
  });

  test("should answer PUT /exhibitions/:id with a stale revision with 409 revision-changed, and change nothing", async () => {
    const { authorization } = await invitedCreator("exhibitions-stale");
    const id = await createdBy(authorization);
    await send({ method: "PUT", url: exhibitionUrl(id), authorization, body: { ...CHANGED_FIELDS, revision: 1 } });
    const before = await storedRowOf(connection.database, id);

    const answer = await send({
      method: "PUT",
      url: exhibitionUrl(id),
      authorization,
      body: { title: "Winter field", description: "", lang: "vi", revision: 1 },
    });

    expect(answer).toStrictEqual({ statusCode: 409, body: { error: "revision-changed" } });
    expect(await storedRowOf(connection.database, id)).toStrictEqual(before);
  });

  test("should answer DELETE /exhibitions/:id of a draft with 204 and no body, keep the row marked deleted, and answer not found for it from then on", async () => {
    const { authorization } = await invitedCreator("exhibitions-delete");
    const id = await createdBy(authorization);

    const answer = await send({ method: "DELETE", url: exhibitionUrl(id), authorization });

    expect(answer).toStrictEqual({ statusCode: 204, body: undefined });
    expect((await storedRowOf(connection.database, id))?.deletedAt).not.toBeNull();
    expect(await send({ method: "GET", url: "/exhibitions", authorization })).toStrictEqual({
      statusCode: 200,
      body: [],
    });
    expect([
      await send({ method: "GET", url: exhibitionUrl(id), authorization }),
      await send({ method: "PUT", url: exhibitionUrl(id), authorization, body: { ...CHANGED_FIELDS, revision: 1 } }),
      await send({ method: "DELETE", url: exhibitionUrl(id), authorization }),
    ]).toStrictEqual([NOT_FOUND, NOT_FOUND, NOT_FOUND]);
  });

  test("should answer DELETE /exhibitions/:id of a published exhibition with 409 published, and change nothing", async () => {
    const { authorization } = await invitedCreator("exhibitions-published");
    const id = await createdBy(authorization);
    await setStatus(connection.database, id, ExhibitionStatus.Published);
    const before = await storedRowOf(connection.database, id);

    const answer = await send({ method: "DELETE", url: exhibitionUrl(id), authorization });

    expect(answer).toStrictEqual({ statusCode: 409, body: { error: "published" } });
    expect(await storedRowOf(connection.database, id)).toStrictEqual(before);
  });

  // Postgres `text` cannot store U+0000 (SQLSTATE 22021): such a field is invalid, never a 500 (FR-005).
  test("should answer POST /exhibitions with U+0000 in the title with 400 invalid, and store nothing", async () => {
    const { authorization } = await invitedCreator("exhibitions-nul-title");

    const answer = await send({
      method: "POST",
      url: "/exhibitions",
      authorization,
      body: { ...NEW_EXHIBITION_BODY, title: "A\u0000" },
    });

    expect(answer).toStrictEqual({ statusCode: 400, body: { error: "invalid" } });
    expect(await send({ method: "GET", url: "/exhibitions", authorization })).toStrictEqual({
      statusCode: 200,
      body: [],
    });
  });

  test("should answer PUT /exhibitions/:id with U+0000 in the description with 400 invalid, and change nothing", async () => {
    const { authorization } = await invitedCreator("exhibitions-nul-description");
    const id = await createdBy(authorization);
    const before = await storedRowOf(connection.database, id);

    const answer = await send({
      method: "PUT",
      url: exhibitionUrl(id),
      authorization,
      body: { ...CHANGED_FIELDS, description: "x\u0000", revision: 1 },
    });

    expect(answer).toStrictEqual({ statusCode: 400, body: { error: "invalid" } });
    expect(await storedRowOf(connection.database, id)).toStrictEqual(before);
  });
});

describe("another creator's exhibition", () => {
  // A wrong revision and a published exhibition must not turn not found into revision-changed or published either.
  test.each([
    { case: "GET", request: { method: "GET" as const } },
    {
      case: "PUT with the right revision",
      request: { method: "PUT" as const, body: { ...CHANGED_FIELDS, revision: 1 } },
    },
    {
      case: "PUT with a wrong revision",
      request: { method: "PUT" as const, body: { ...CHANGED_FIELDS, revision: 2 } },
    },
    { case: "DELETE of a draft", request: { method: "DELETE" as const } },
    {
      case: "DELETE of a published exhibition",
      request: { method: "DELETE" as const },
      status: ExhibitionStatus.Published,
    },
  ])("should answer $case exactly as for an unknown id, and change nothing", async ({ request, status }) => {
    const owner = await invitedCreator("exhibitions-owner");
    const { authorization } = await invitedCreator("exhibitions-other");
    const id = await createdBy(owner.authorization);
    if (status !== undefined) await setStatus(connection.database, id, status);
    const before = await storedRowOf(connection.database, id);

    const answer = await send({ ...request, url: exhibitionUrl(id), authorization });
    const unknownIdAnswer = await send({ ...request, url: exhibitionUrl(randomUUID()), authorization });

    expect(answer).toStrictEqual(unknownIdAnswer);
    expect(answer).toStrictEqual(NOT_FOUND);
    expect(await storedRowOf(connection.database, id)).toStrictEqual(before);
  });

  test("should list none of the first creator's exhibitions to the second", async () => {
    const owner = await invitedCreator("exhibitions-list-owner");
    const other = await invitedCreator("exhibitions-list-other");
    await createdBy(owner.authorization, "First's one");
    await createdBy(owner.authorization, "First's two");
    const otherId = await createdBy(other.authorization, "Second's");

    expect(await send({ method: "GET", url: "/exhibitions", authorization: other.authorization })).toStrictEqual({
      statusCode: 200,
      body: [{ id: otherId, title: "Second's", status: "draft", updatedAt: expect.stringMatching(ISO_TIME_PATTERN) }],
    });
  });
});

describe("a request whose sign-in is refused", () => {
  test.each([
    { case: "without a sign-in", refusal: NOT_SIGNED_IN, authorizationOf: () => Promise.resolve(undefined) },
    {
      case: "with the password sign-in of an invited email",
      refusal: NOT_SIGNED_IN,
      authorizationOf: async () =>
        (await signedIn(passwordToken(await invitedEmail("exhibitions-password")))).authorization,
    },
    {
      case: "with the code sign-in of an email not on the list",
      refusal: NOT_INVITED,
      authorizationOf: async () => (await signedIn(codeToken(uniqueEmail("exhibitions-not-invited")))).authorization,
    },
  ])(
    "should answer each exhibition request $case with exactly $refusal.statusCode and its code, and read or change nothing",
    async ({ refusal, authorizationOf }) => {
      const owner = await invitedCreator("exhibitions-refused-owner");
      const id = await createdBy(owner.authorization);
      const before = await storedRowOf(connection.database, id);
      const authorization = await authorizationOf();

      const answers: Answer[] = [];
      for (const request of everyRequestFor(id)) {
        answers.push(await send({ ...request, authorization }));
      }

      expect(answers).toStrictEqual(Array(EXHIBITION_REQUEST_COUNT).fill(refusal));
      expect(await storedRowOf(connection.database, id)).toStrictEqual(before);
      expect(await send({ method: "GET", url: "/exhibitions", authorization: owner.authorization })).toStrictEqual({
        statusCode: 200,
        body: [expect.objectContaining({ id })],
      });
    },
  );
});

// main.ts started for real passes the exhibition store on DATABASE_URL to the server.
describe("the real main.ts", () => {
  let started: Awaited<ReturnType<typeof startMainServer>> | undefined;

  beforeAll(async () => {
    const { databaseUrl, apiUrl, storage } = inject("localSupabase");
    started = await startMainServer({
      env: { ...process.env, DATABASE_URL: databaseUrl, SUPABASE_URL: apiUrl, ...storageEnvironmentOf(storage) },
      healthStatus: 200,
    });
  }, MAIN_TEST_LIMIT_MS);

  afterAll(async () => {
    started?.main.stop();
    await started?.main.result;
  });

  test("should answer an invited creator's POST /exhibitions with 201, and the GET of its id with the same exhibition", async () => {
    if (started === undefined) throw new Error("main.ts is started only inside a test");
    const { authorization } = await invitedCreator("exhibitions-main");

    const created = await fetch(`${started.baseUrl}/exhibitions`, {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify(NEW_EXHIBITION_BODY),
    });
    const createdBody: unknown = await created.json();
    const id = createdIdOf({ statusCode: created.status, body: createdBody });
    const read = await fetch(`${started.baseUrl}${exhibitionUrl(id)}`, { headers: { authorization } });

    expect(read.status).toBe(200);
    expect(await read.json()).toStrictEqual(createdBody);
  });
});
