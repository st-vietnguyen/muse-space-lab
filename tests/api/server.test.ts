import { afterEach, describe, expect, test, vi } from "vitest";

import { HEALTH_TIMEOUT_MS } from "../../apps/api/src/health.js";
import { buildServer } from "../../apps/api/src/server.js";

// Spec 008 T002: GET /health through Fastify's inject.

const OK_BODY = { status: "ok", database: "ok" };
const UNAVAILABLE_BODY = { status: "unavailable", database: "unavailable" };

describe("buildServer", () => {
  test("should answer GET /health with 200, the ok body and a JSON content type when the ping resolves", async () => {
    const server = buildServer({ pingDatabase: () => Promise.resolve(), healthTimeoutMs: HEALTH_TIMEOUT_MS });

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
    });

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(UNAVAILABLE_BODY);
    expect(response.body).not.toContain("secret-host");
    expect(response.headers["content-type"]).toContain("application/json");
    await server.close();
  });

  test("should answer GET /health with 503 after the time limit when the ping never settles", async () => {
    const server = buildServer({ pingDatabase: () => new Promise<void>(() => {}), healthTimeoutMs: 50 });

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
      const server = buildServer({ pingDatabase: () => new Promise<void>(() => {}) });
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
    });

    expect((await server.inject({ method: "GET", url: "/health" })).statusCode).toBe(503);
    isDatabaseUp = true;
    expect((await server.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    await server.close();
  });

  test("should answer 404 for GET /unknown", async () => {
    const server = buildServer({ pingDatabase: () => Promise.resolve(), healthTimeoutMs: HEALTH_TIMEOUT_MS });

    expect((await server.inject({ method: "GET", url: "/unknown" })).statusCode).toBe(404);
    await server.close();
  });

  test.each(["POST", "PUT", "DELETE"] as const)("should not answer %s /health with 200", async (method) => {
    const server = buildServer({ pingDatabase: () => Promise.resolve(), healthTimeoutMs: HEALTH_TIMEOUT_MS });

    expect([404, 405]).toContain((await server.inject({ method, url: "/health" })).statusCode);
    await server.close();
  });

  test("should answer GET /health with 503 and the unavailable body, without the error text, when the ping throws synchronously", async () => {
    const server = buildServer({
      pingDatabase: () => {
        throw new Error("connection refused secret-host");
      },
      healthTimeoutMs: HEALTH_TIMEOUT_MS,
    });

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(UNAVAILABLE_BODY);
    expect(response.body).not.toContain("secret-host");
    await server.close();
  });
});
