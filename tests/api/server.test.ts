import { afterEach, describe, expect, test, vi } from "vitest";

import { HEALTH_TIMEOUT_MS } from "../../apps/api/src/health.js";
import { buildServer } from "../../apps/api/src/server.js";
import { ApiRefusal, type Me, type RefusalResult, Role } from "../../packages/contracts/src/index.js";
import { authenticateGiving, exhibitionStoreWith, mediaWith, SIGNED_IN_USER_ID } from "./support.js";

// Spec 008 T002: GET /health through Fastify's inject.
// Spec 009 T004: the sign-in hook on every route but /health, GET /me, and CORS for the website's origin only
// (FR-010, FR-012, FR-014 to FR-016). `authenticate` is a stub; the real one is in tests/integration/me.test.ts.
// Spec 010 T004: the preflight of the website's exhibition requests (FR-011); every server gets a stub exhibition
// store that no test here reaches.
// Spec 011 T006: the preflight of the website's image confirm, and stub media that no test here reaches.

const OK_BODY = { status: "ok", database: "ok" };
const UNAVAILABLE_BODY = { status: "unavailable", database: "unavailable" };

// Not the default origin of the settings, so a server that ignores the option is caught.
const WEB_ORIGIN = "https://studio.example.com";
const OTHER_ORIGIN = "https://elsewhere.example.com";
// Origins a loose comparison with the website's would let through: a longer host, a host that ends like it, the same
// host with another scheme or port, the opaque origin, and a host that matches it as a regular expression.
const LOOKALIKE_ORIGINS = [
  OTHER_ORIGIN,
  "https://studio.example.com.elsewhere.example.com",
  "https://notstudio.example.com",
  "http://studio.example.com",
  "https://studio.example.com:8443",
  "null",
  "https://studioxexample.com",
];
const AUTHORIZATION = "Bearer a-token-from-the-sign-in-service";
const ME: Me = { userId: SIGNED_IN_USER_ID, email: "ana@example.com", role: Role.Creator };
const NOT_SIGNED_IN: RefusalResult = { refusal: ApiRefusal.NotSignedIn };
const NOT_INVITED: RefusalResult = { refusal: ApiRefusal.NotInvited };
// Literals on purpose, as the bodies above: the JSON on the wire is checked, so a changed enum value fails.
const NOT_SIGNED_IN_BODY = { error: "not-signed-in" };
const NOT_INVITED_BODY = { error: "not-invited" };

// The sign-in options of a server: the stub check and the website's origin.
const signInGiving = (result: Me | RefusalResult) => ({
  authenticate: authenticateGiving(result),
  webOrigin: WEB_ORIGIN,
});

// A server whose health check always answers ok, with the given sign-in check.
const serverWith = (authenticate: (authorization: string | undefined) => Promise<Me | RefusalResult>) =>
  buildServer({
    pingDatabase: () => Promise.resolve(),
    authenticate,
    webOrigin: WEB_ORIGIN,
    exhibitions: exhibitionStoreWith(),
    media: mediaWith(),
  });

// The browser's preflight before a request from the origin; by default a GET of /me with the sign-in header.
const preflightFrom = (
  origin: string,
  { method = "GET", url = "/me", headers = "authorization" }: { method?: string; url?: string; headers?: string } = {},
) => ({
  method: "OPTIONS" as const,
  url,
  headers: { origin, "access-control-request-method": method, "access-control-request-headers": headers },
});

// The names a CORS header lists, in lower case.
const namesListedIn = (header: string | number | string[] | undefined) =>
  String(header)
    .toLowerCase()
    .split(",")
    .map((name) => name.trim());

const EXHIBITION_URL = "/exhibitions/3b241101-e2bb-4255-8caf-4136c566a962";
// The website's requests a browser asks about first: each exhibition request sends the sign-in and a JSON body's
// content type; the image confirm sends the sign-in alone (spec 011).
const CREATOR_PREFLIGHTS = [
  { route: "POST /exhibitions", method: "POST", url: "/exhibitions", headers: "authorization,content-type" },
  { route: "PUT /exhibitions/:id", method: "PUT", url: EXHIBITION_URL, headers: "authorization,content-type" },
  { route: "DELETE /exhibitions/:id", method: "DELETE", url: EXHIBITION_URL, headers: "authorization,content-type" },
  {
    route: "POST /media/images/:id/confirm",
    method: "POST",
    url: "/media/images/5f0c3a8e-2b1d-4c6e-9f7a-8b9c0d1e2f3a/confirm",
    headers: "authorization",
  },
];

describe("buildServer", () => {
  test("should answer GET /health with 200, the ok body and a JSON content type when the ping resolves", async () => {
    const server = buildServer({
      pingDatabase: () => Promise.resolve(),
      healthTimeoutMs: HEALTH_TIMEOUT_MS,
      ...signInGiving(NOT_SIGNED_IN),
      exhibitions: exhibitionStoreWith(),
      media: mediaWith(),
    });

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(OK_BODY);
    expect(response.headers["content-type"]).toContain("application/json");
    await server.close();
  });

  test("should answer GET /health with 503 and the unavailable body, without the error text, when the ping rejects", async () => {
    const server = buildServer({
      pingDatabase: () => Promise.reject(new Error("connection refused secret-host")),
      healthTimeoutMs: HEALTH_TIMEOUT_MS,
      ...signInGiving(NOT_SIGNED_IN),
      exhibitions: exhibitionStoreWith(),
      media: mediaWith(),
    });

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(UNAVAILABLE_BODY);
    expect(response.body).not.toContain("secret-host");
    expect(response.headers["content-type"]).toContain("application/json");
    await server.close();
  });

  test("should answer GET /health with 503 after the time limit when the ping never settles", async () => {
    const server = buildServer({
      pingDatabase: () => new Promise<void>(() => {}),
      healthTimeoutMs: 50,
      ...signInGiving(NOT_SIGNED_IN),
      exhibitions: exhibitionStoreWith(),
      media: mediaWith(),
    });

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(UNAVAILABLE_BODY);
    expect(response.headers["content-type"]).toContain("application/json");
    await server.close();
  });

  describe("without healthTimeoutMs", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    test("should give no answer at 2999 ms and the 503 unavailable body at 3000 ms when the ping never settles", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const server = buildServer({
        pingDatabase: () => new Promise<void>(() => {}),
        ...signInGiving(NOT_SIGNED_IN),
        exhibitions: exhibitionStoreWith(),
        media: mediaWith(),
      });
      let isAnswered = false;
      const pending = server.inject({ method: "GET", url: "/health" }).finally(() => {
        isAnswered = true;
      });

      await vi.advanceTimersByTimeAsync(2999);
      // Real setImmediate is not faked here; it lets an early answer arrive without moving the fake clock.
      await new Promise((resolve) => setImmediate(resolve));
      expect(isAnswered).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      // Awaiting the response does not move fake time: a default above 3000 ms leaves it pending and the test times out.
      const response = await pending;
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual(UNAVAILABLE_BODY);
      await server.close();
    });
  });

  test("should answer 200 on the next GET /health when the database comes back", async () => {
    let isDatabaseUp = false;
    const server = buildServer({
      pingDatabase: () => (isDatabaseUp ? Promise.resolve() : Promise.reject(new Error("down"))),
      healthTimeoutMs: HEALTH_TIMEOUT_MS,
      ...signInGiving(NOT_SIGNED_IN),
      exhibitions: exhibitionStoreWith(),
      media: mediaWith(),
    });

    expect((await server.inject({ method: "GET", url: "/health" })).statusCode).toBe(503);
    isDatabaseUp = true;
    expect((await server.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    await server.close();
  });

  // Signed in since spec 009: without a sign-in the hook answers 401 before the path is looked up (below).
  test("should answer 404 for GET /unknown", async () => {
    const server = buildServer({
      pingDatabase: () => Promise.resolve(),
      healthTimeoutMs: HEALTH_TIMEOUT_MS,
      ...signInGiving(ME),
      exhibitions: exhibitionStoreWith(),
      media: mediaWith(),
    });

    expect((await server.inject({ method: "GET", url: "/unknown" })).statusCode).toBe(404);
    await server.close();
  });

  // Signed in since spec 009, for the same reason.
  test.each(["POST", "PUT", "DELETE"] as const)("should not answer %s /health with 200", async (method) => {
    const server = buildServer({
      pingDatabase: () => Promise.resolve(),
      healthTimeoutMs: HEALTH_TIMEOUT_MS,
      ...signInGiving(ME),
      exhibitions: exhibitionStoreWith(),
      media: mediaWith(),
    });

    expect([404, 405]).toContain((await server.inject({ method, url: "/health" })).statusCode);
    await server.close();
  });

  test("should answer GET /health with 503 and the unavailable body, without the error text, when the ping throws synchronously", async () => {
    const server = buildServer({
      pingDatabase: () => {
        throw new Error("connection refused secret-host");
      },
      healthTimeoutMs: HEALTH_TIMEOUT_MS,
      ...signInGiving(NOT_SIGNED_IN),
      exhibitions: exhibitionStoreWith(),
      media: mediaWith(),
    });

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(UNAVAILABLE_BODY);
    expect(response.body).not.toContain("secret-host");
    await server.close();
  });
});

describe("the sign-in hook", () => {
  test("should answer GET /health without a sign-in header, and not call authenticate", async () => {
    const authenticate = authenticateGiving(NOT_SIGNED_IN);
    const server = serverWith(authenticate);

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(authenticate).not.toHaveBeenCalled();
    await server.close();
  });

  // Only the GET route of /health is open: an exemption by path alone would let these through to the 404.
  test.each(["POST", "PUT", "DELETE"] as const)(
    "should answer %s /health without a sign-in with 401 and the not-signed-in body, calling authenticate",
    async (method) => {
      const authenticate = authenticateGiving(NOT_SIGNED_IN);
      const server = serverWith(authenticate);

      const response = await server.inject({ method, url: "/health" });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toStrictEqual(NOT_SIGNED_IN_BODY);
      expect(authenticate).toHaveBeenCalledTimes(1);
      await server.close();
    },
  );

  test.each([
    { refusal: NOT_SIGNED_IN, statusCode: 401, body: NOT_SIGNED_IN_BODY },
    { refusal: NOT_INVITED, statusCode: 403, body: NOT_INVITED_BODY },
  ])("should answer GET /me with $statusCode and exactly $body for $refusal", async ({ refusal, statusCode, body }) => {
    const server = serverWith(authenticateGiving(refusal));

    const response = await server.inject({ method: "GET", url: "/me", headers: { authorization: AUTHORIZATION } });

    expect(response.statusCode).toBe(statusCode);
    expect(response.json()).toStrictEqual(body);
    expect(response.headers["content-type"]).toContain("application/json");
    await server.close();
  });

  test("should answer GET /me with 200 and exactly the creator, calling authenticate once", async () => {
    const authenticate = authenticateGiving(ME);
    const server = serverWith(authenticate);

    const response = await server.inject({ method: "GET", url: "/me", headers: { authorization: AUTHORIZATION } });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ userId: SIGNED_IN_USER_ID, email: "ana@example.com", role: "creator" });
    expect(authenticate).toHaveBeenCalledTimes(1);
    await server.close();
  });

  test("should give authenticate the header's whole value, unparsed", async () => {
    const authenticate = authenticateGiving(NOT_SIGNED_IN);
    const server = serverWith(authenticate);

    await server.inject({ method: "GET", url: "/me", headers: { authorization: "Bearer two words" } });

    expect(authenticate).toHaveBeenCalledWith("Bearer two words");
    await server.close();
  });

  test("should give authenticate undefined when the request has no sign-in header", async () => {
    const authenticate = authenticateGiving(NOT_SIGNED_IN);
    const server = serverWith(authenticate);

    await server.inject({ method: "GET", url: "/me" });

    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(authenticate).toHaveBeenCalledWith(undefined);
    await server.close();
  });

  // Paths with no route, some of them close to /health: an open route chosen by a prefix or a part of the URL would
  // let them through to the 404.
  test.each(["/unknown", "/healthz", "/health/x", "/health/../me", "/me?next=/health"])(
    "should answer GET %s without a sign-in with 401 and the not-signed-in body, not 404",
    async (url) => {
      const authenticate = authenticateGiving(NOT_SIGNED_IN);
      const server = serverWith(authenticate);

      const response = await server.inject({ method: "GET", url });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toStrictEqual(NOT_SIGNED_IN_BODY);
      expect(authenticate).toHaveBeenCalledTimes(1);
      await server.close();
    },
  );

  test("should answer HEAD /me without a sign-in with 401", async () => {
    const server = serverWith(authenticateGiving(NOT_SIGNED_IN));

    expect((await server.inject({ method: "HEAD", url: "/me" })).statusCode).toBe(401);
    await server.close();
  });

  test.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "should not answer %s /me with 200, also when signed in",
    async (method) => {
      const server = serverWith(authenticateGiving(ME));

      const response = await server.inject({ method, url: "/me", headers: { authorization: AUTHORIZATION } });

      expect([404, 405]).toContain(response.statusCode);
      await server.close();
    },
  );

  test.each([
    {
      failure: "rejects",
      authenticate: () => Promise.reject(new Error("connection refused secret-host")),
    },
    {
      failure: "throws synchronously",
      authenticate: () => {
        throw new Error("connection refused secret-host");
      },
    },
  ])(
    "should answer GET /me with 500 and a body without the error's text when authenticate $failure",
    async ({ authenticate }) => {
      const server = serverWith(authenticate);

      const response = await server.inject({ method: "GET", url: "/me", headers: { authorization: AUTHORIZATION } });

      expect(response.statusCode).toBe(500);
      expect(response.body).not.toContain("secret-host");
      expect(response.body).not.toContain("connection refused");
      await server.close();
    },
  );
});

describe("CORS", () => {
  test("should answer the website's preflight for GET /me with its origin and the sign-in header allowed, without calling authenticate", async () => {
    const authenticate = authenticateGiving(NOT_SIGNED_IN);
    const server = serverWith(authenticate);

    const response = await server.inject(preflightFrom(WEB_ORIGIN));

    expect([200, 204]).toContain(response.statusCode);
    expect(response.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
    expect(
      String(response.headers["access-control-allow-headers"])
        .toLowerCase()
        .split(",")
        .map((name) => name.trim()),
    ).toContain("authorization");
    expect(authenticate).not.toHaveBeenCalled();
    await server.close();
  });

  test.each(LOOKALIKE_ORIGINS)("should give no allowed origin to a preflight from %s", async (origin) => {
    const server = serverWith(authenticateGiving(NOT_SIGNED_IN));

    const response = await server.inject(preflightFrom(origin));

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    await server.close();
  });

  test.each([
    { result: ME, statusCode: 200 },
    { result: NOT_SIGNED_IN, statusCode: 401 },
    { result: NOT_INVITED, statusCode: 403 },
  ])(
    "should give the website's origin as the allowed origin on the $statusCode answer to GET /me from it",
    async ({ result, statusCode }) => {
      const server = serverWith(authenticateGiving(result));

      const response = await server.inject({
        method: "GET",
        url: "/me",
        headers: { origin: WEB_ORIGIN, authorization: AUTHORIZATION },
      });

      expect(response.statusCode).toBe(statusCode);
      expect(response.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
      await server.close();
    },
  );

  test.each([
    { result: NOT_SIGNED_IN, statusCode: 401 },
    { result: NOT_INVITED, statusCode: 403 },
  ])(
    "should give no allowed origin on the $statusCode answer to GET /me from another origin",
    async ({ result, statusCode }) => {
      const server = serverWith(authenticateGiving(result));

      const response = await server.inject({
        method: "GET",
        url: "/me",
        headers: { origin: OTHER_ORIGIN, authorization: AUTHORIZATION },
      });

      expect(response.statusCode).toBe(statusCode);
      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
      await server.close();
    },
  );

  test.each(LOOKALIKE_ORIGINS)("should give no allowed origin on the 200 answer to GET /me from %s", async (origin) => {
    const server = serverWith(authenticateGiving(ME));

    const response = await server.inject({
      method: "GET",
      url: "/me",
      headers: { origin, authorization: AUTHORIZATION },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    await server.close();
  });
});

describe("CORS for the exhibition and image requests", () => {
  test.each(CREATOR_PREFLIGHTS)(
    "should allow the website's preflight for $route with its origin, the method and both headers, without calling authenticate",
    async (preflight) => {
      const authenticate = authenticateGiving(NOT_SIGNED_IN);
      const server = serverWith(authenticate);

      const response = await server.inject(preflightFrom(WEB_ORIGIN, preflight));

      expect([200, 204]).toContain(response.statusCode);
      expect(response.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
      expect(namesListedIn(response.headers["access-control-allow-methods"])).toContain(preflight.method.toLowerCase());
      expect(namesListedIn(response.headers["access-control-allow-headers"])).toEqual(
        expect.arrayContaining(["authorization", "content-type"]),
      );
      expect(authenticate).not.toHaveBeenCalled();
      await server.close();
    },
  );

  // Only what the requests need (FR-011): @fastify/cors without its lists allows PATCH and echoes any header asked for.
  test("should list neither PATCH nor a header the website does not send in the website's preflight", async () => {
    const server = serverWith(authenticateGiving(NOT_SIGNED_IN));

    const response = await server.inject(
      preflightFrom(WEB_ORIGIN, { method: "PATCH", url: EXHIBITION_URL, headers: "authorization,x-creator-id" }),
    );

    expect(namesListedIn(response.headers["access-control-allow-methods"])).not.toContain("patch");
    expect(namesListedIn(response.headers["access-control-allow-headers"])).not.toContain("x-creator-id");
    await server.close();
  });
});
