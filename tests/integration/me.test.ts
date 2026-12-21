import { afterAll, afterEach, beforeAll, describe, expect, inject, test, vi } from "vitest";

import { createTokenVerifier } from "../../apps/api/src/auth/token.js";
import { authenticate } from "../../apps/api/src/creators/authenticate.js";
import { creatorStore } from "../../apps/api/src/creators/creators.js";
import { buildServer } from "../../apps/api/src/server.js";
import { storageEnvironmentOf } from "../../scripts/local-supabase.js";
import { exhibitionStoreWith, mediaWith } from "../api/support.js";
import { MAIN_TEST_LIMIT_MS, startMainServer } from "../support/processes.js";
import {
  claimsOf,
  codeToken,
  passwordToken,
  type SignedInUser,
  trackedEmails,
  trackedUserIds,
  uniqueEmail,
  withSignatureOf,
} from "./auth-support.js";
import { removeUser, useLocalDatabase, usersWithId } from "./support.js";

// Spec 009 T004: GET /me on the server in-process, with the real token check on the local sign-in service and the
// real creator store on the local database. Every request of SC-002 is refused with its status and code; an invited
// creator is answered and recorded once (SC-003); a removal holds from the next request, and adding the email again
// gives back the same creator (SC-004). Every address is new to the sign-in service; the invitations and creator
// records a test makes are removed after it. SQL goes through the server's database module.

const WEB_ORIGIN = "http://localhost:5173";
// Literals on purpose: the JSON on the wire is checked, so a changed enum value fails.
const NOT_SIGNED_IN_BODY = { error: "not-signed-in" };
const NOT_INVITED_BODY = { error: "not-invited" };
// One first request and five more (SC-003).
const CREATOR_REQUEST_COUNT = 6;

const connection = useLocalDatabase();
const { newEmail, takeUsedEmails } = trackedEmails();
const { keepUserId, takeUsedUserIds } = trackedUserIds();
let server: ReturnType<typeof buildServer> | undefined;

beforeAll(() => {
  server = buildServer({
    pingDatabase: () => Promise.resolve(),
    authenticate: authenticate({
      verifyToken: createTokenVerifier(inject("localSupabase").apiUrl),
      store: creatorStore(connection.database),
    }),
    webOrigin: WEB_ORIGIN,
    exhibitions: exhibitionStoreWith(),
    media: mediaWith(),
  });
});

afterAll(() => server?.close());

afterEach(async () => {
  vi.useRealTimers();
  const store = creatorStore(connection.database);
  const emails = takeUsedEmails();
  const userIds = takeUsedUserIds();
  await Promise.all([
    ...emails.map((email) => store.removeInvitation(email)),
    ...userIds.map((userId) => removeUser(connection.database, userId)),
  ]);
});

async function getMe(authorization?: string) {
  if (server === undefined) throw new Error("The server is built only inside a test");
  const response = await server.inject({
    method: "GET",
    url: "/me",
    headers: authorization === undefined ? {} : { authorization },
  });
  return { statusCode: response.statusCode, body: response.json<unknown>() };
}

const invite = (email: string) => creatorStore(connection.database).addInvitation(email);

const removeInvitation = (email: string) => creatorStore(connection.database).removeInvitation(email);

// A sign-in whose user's creator record, if any, is removed after the test.
async function tracked(signIn: Promise<SignedInUser>) {
  const user = await signIn;
  keepUserId(user.userId);
  return user;
}

describe("GET /me with a sign-in that is refused", () => {
  test("should answer 401 not-signed-in without a sign-in header", async () => {
    expect(await getMe()).toStrictEqual({ statusCode: 401, body: NOT_SIGNED_IN_BODY });
  });

  test("should answer 401 not-signed-in for `Bearer garbage`", async () => {
    expect(await getMe("Bearer garbage")).toStrictEqual({ statusCode: 401, body: NOT_SIGNED_IN_BODY });
  });

  test("should answer 401 not-signed-in, and record no creator, for an invited email's token with the signature of another email's token", async () => {
    const invitedEmail = newEmail("me-forged-invited");
    await invite(invitedEmail);
    const [invited, other] = await Promise.all([
      tracked(codeToken(invitedEmail)),
      tracked(codeToken(uniqueEmail("me-forged-other"))),
    ]);
    const answer = await getMe(`Bearer ${withSignatureOf(invited.accessToken, other.accessToken)}`);

    expect(answer).toStrictEqual({ statusCode: 401, body: NOT_SIGNED_IN_BODY });
    expect(await usersWithId(connection.database, invited.userId)).toEqual([]);
  });

  test("should answer 401 not-signed-in, and record no creator, for an invited email's code token once the clock is past its expiry", async () => {
    const email = newEmail("me-expired");
    await invite(email);
    const { accessToken, userId } = await tracked(codeToken(email));
    const { exp } = claimsOf(accessToken);
    if (typeof exp !== "number") throw new Error("The code token has no expiry");

    vi.setSystemTime((exp + 1) * 1000);
    const answer = await getMe(`Bearer ${accessToken}`);
    vi.useRealTimers();

    expect(answer).toStrictEqual({ statusCode: 401, body: NOT_SIGNED_IN_BODY });
    expect(await usersWithId(connection.database, userId)).toEqual([]);
  });

  test("should answer 401 not-signed-in, and record no creator, for the password token of an invited email", async () => {
    const email = newEmail("me-password");
    await invite(email);
    const { accessToken, userId } = await tracked(passwordToken(email));

    expect(await getMe(`Bearer ${accessToken}`)).toStrictEqual({ statusCode: 401, body: NOT_SIGNED_IN_BODY });
    expect(await usersWithId(connection.database, userId)).toEqual([]);
  });

  test("should answer 403 not-invited, and record no creator, for the code token of an email not on the list", async () => {
    const { accessToken, userId } = await tracked(codeToken(uniqueEmail("me-not-invited")));

    expect(await getMe(`Bearer ${accessToken}`)).toStrictEqual({ statusCode: 403, body: NOT_INVITED_BODY });
    expect(await usersWithId(connection.database, userId)).toEqual([]);
  });
});

describe("GET /me for an invited creator", () => {
  test("should answer 200 with the user id, the email and the creator role on each of 6 requests, and keep one creator record", async () => {
    const email = newEmail("me-invited");
    await invite(email);
    const { accessToken, userId } = await tracked(codeToken(email));

    const answers: Array<Awaited<ReturnType<typeof getMe>>> = [];
    for (let request = 0; request < CREATOR_REQUEST_COUNT; request += 1) {
      answers.push(await getMe(`Bearer ${accessToken}`));
    }

    expect(answers).toStrictEqual(
      Array(CREATOR_REQUEST_COUNT).fill({ statusCode: 200, body: { userId, email, role: "creator" } }),
    );
    expect(await usersWithId(connection.database, userId)).toEqual([{ id: userId, role: "creator" }]);
  });

  test("should answer 403 on the next request after the email is removed, and 200 with the same user id and still one record after it is added again", async () => {
    const email = newEmail("me-removed");
    await invite(email);
    const { accessToken, userId } = await tracked(codeToken(email));
    const before = await getMe(`Bearer ${accessToken}`);

    await removeInvitation(email);
    const removed = await getMe(`Bearer ${accessToken}`);
    await invite(email);
    const addedAgain = await getMe(`Bearer ${accessToken}`);

    expect(before).toStrictEqual({ statusCode: 200, body: { userId, email, role: "creator" } });
    expect(removed).toStrictEqual({ statusCode: 403, body: NOT_INVITED_BODY });
    expect(addedAgain).toStrictEqual({ statusCode: 200, body: { userId, email, role: "creator" } });
    expect(await usersWithId(connection.database, userId)).toEqual([{ id: userId, role: "creator" }]);
  });
});

// main.ts started for real wires the same chain: the token verifier on SUPABASE_URL, the creator store on DATABASE_URL,
// and CORS for WEB_ORIGIN. Its origin is not the settings' default, so a main.ts that does not pass it on is caught.
describe("the real main.ts", () => {
  const MAIN_WEB_ORIGIN = "https://studio.example.com";
  const OTHER_ORIGIN = "https://elsewhere.example.com";
  let started: Awaited<ReturnType<typeof startMainServer>> | undefined;

  beforeAll(async () => {
    const { databaseUrl, apiUrl, storage } = inject("localSupabase");
    started = await startMainServer({
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        SUPABASE_URL: apiUrl,
        WEB_ORIGIN: MAIN_WEB_ORIGIN,
        ...storageEnvironmentOf(storage),
      },
      healthStatus: 200,
    });
  }, MAIN_TEST_LIMIT_MS);

  afterAll(async () => {
    started?.main.stop();
    await started?.main.result;
  });

  const getMainMe = (headers: Record<string, string>) => {
    if (started === undefined) throw new Error("main.ts is started only inside a test");
    return fetch(`${started.baseUrl}/me`, { headers });
  };

  // The code token of a new invited email; the invitation and the creator record are removed after the test.
  async function invitedCreator(label: string) {
    const email = newEmail(label);
    await invite(email);
    return { ...(await tracked(codeToken(email))), email };
  }

  test("should answer GET /me without a sign-in header with 401 and exactly the not-signed-in body", async () => {
    const response = await getMainMe({});

    expect(response.status).toBe(401);
    expect(await response.json()).toStrictEqual(NOT_SIGNED_IN_BODY);
  });

  test("should answer GET /me with an invited email's code token with 200 and exactly the user id, the email and the creator role", async () => {
    const { accessToken, userId, email } = await invitedCreator("main-invited");

    const response = await getMainMe({ authorization: `Bearer ${accessToken}` });

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({ userId, email, role: "creator" });
  });

  test("should give WEB_ORIGIN as the allowed origin on the answer to GET /me from it", async () => {
    const { accessToken } = await invitedCreator("main-origin");

    const response = await getMainMe({ authorization: `Bearer ${accessToken}`, origin: MAIN_WEB_ORIGIN });

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(MAIN_WEB_ORIGIN);
  });

  test("should give no allowed origin on the answer to GET /me from another origin", async () => {
    const { accessToken } = await invitedCreator("main-other-origin");

    const response = await getMainMe({ authorization: `Bearer ${accessToken}`, origin: OTHER_ORIGIN });

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});
