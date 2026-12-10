import { connect, createServer, type Server, type Socket } from "node:net";

import { afterAll, afterEach, describe, expect, inject, test } from "vitest";

import { connectDatabase } from "../../apps/api/src/database/database.js";
import { HealthState } from "../../apps/api/src/enums/index.js";
import { buildServer } from "../../apps/api/src/server.js";
import { holdPort, startTsx } from "../support/processes.js";

// Spec 008 T005: the health check against a real database (FR-002 to FR-005) and main.ts started for real (US1).

const OK_BODY = { status: HealthState.Ok, database: HealthState.Ok };
const UNAVAILABLE_BODY = { status: HealthState.Unavailable, database: HealthState.Unavailable };
const NOTHING_LISTENS_URL = "postgresql://postgres:postgres@127.0.0.1:1/postgres";
const HEALTH_LIMIT_MS = 3000;
const MAIN_FILE = "apps/api/src/main.ts";
const MAIN_START_LIMIT_MS = 10_000;
const MAIN_POLL_MS = 100;
const MAIN_TEST_LIMIT_MS = MAIN_START_LIMIT_MS * 2;

const closers: Array<() => Promise<unknown>> = [];

// A server over a pool, both closed after the test.
function serverFor(databaseUrl: string) {
  const connection = connectDatabase(databaseUrl);
  const server = buildServer({ pingDatabase: connection.ping });
  closers.push(
    () => server.close(),
    () => connection.close(),
  );
  return server;
}

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

describe("GET /health on the local database", () => {
  test("should answer 200 with both states ok", async () => {
    const server = serverFor(inject("localSupabase").databaseUrl);

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(OK_BODY);
  });
});

describe("GET /health with nothing listening on the database address", () => {
  test("should answer 503 unavailable within 3 s, and answer again on the same server", async () => {
    const server = serverFor(NOTHING_LISTENS_URL);

    const startedAt = Date.now();
    const first = await server.inject({ method: "GET", url: "/health" });
    const elapsedMs = Date.now() - startedAt;
    const second = await server.inject({ method: "GET", url: "/health" });

    expect(first.statusCode).toBe(503);
    expect(first.json()).toEqual(UNAVAILABLE_BODY);
    expect(elapsedMs).toBeLessThan(HEALTH_LIMIT_MS);
    expect(second.statusCode).toBe(503);
    expect(second.json()).toEqual(UNAVAILABLE_BODY);
  });
});

// A TCP proxy in front of the real database that can be closed and opened again on the same port.
function createProxy(target: { host: string; port: number }) {
  const sockets = new Set<Socket>();
  const track = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
  };
  let server: Server | undefined;
  return {
    open: (port: number) =>
      new Promise<number>((resolve, reject) => {
        const opened = createServer((client) => {
          const upstream = connect(target.port, target.host);
          track(client);
          track(upstream);
          client.pipe(upstream);
          upstream.pipe(client);
        });
        opened.once("error", reject);
        opened.listen(port, "127.0.0.1", () => {
          server = opened;
          const address = opened.address();
          resolve(typeof address === "object" && address !== null ? address.port : 0);
        });
      }),
    // Stops listening and ends every connection through it, as a database that went away does.
    close: () =>
      new Promise<void>((resolve) => {
        sockets.forEach((socket) => socket.destroy());
        if (server === undefined) return resolve();
        server.close(() => resolve());
        server = undefined;
      }),
  };
}

describe("GET /health when the database goes away and comes back", () => {
  test("should answer 200, then 503 while the proxy is closed, then 200 again on the same server and pool", async () => {
    const databaseUrl = new URL(inject("localSupabase").databaseUrl);
    const proxy = createProxy({ host: databaseUrl.hostname, port: Number(databaseUrl.port) });
    closers.push(proxy.close);
    const proxyPort = await proxy.open(0);
    const proxiedUrl = new URL(databaseUrl);
    proxiedUrl.hostname = "127.0.0.1";
    proxiedUrl.port = String(proxyPort);
    const server = serverFor(proxiedUrl.href);

    const before = await server.inject({ method: "GET", url: "/health" });
    await proxy.close();
    const during = await server.inject({ method: "GET", url: "/health" });
    await proxy.open(proxyPort);
    const after = await server.inject({ method: "GET", url: "/health" });

    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual(OK_BODY);
    expect(during.statusCode).toBe(503);
    expect(during.json()).toEqual(UNAVAILABLE_BODY);
    expect(after.statusCode).toBe(200);
    expect(after.json()).toEqual(OK_BODY);
  });
});

describe("main.ts started for real", () => {
  const started: Array<ReturnType<typeof startTsx>> = [];

  afterAll(async () => {
    started.forEach((main) => main.stop());
    await Promise.all(started.map((main) => main.result));
  });

  // Starts main.ts with the given database address on a free port and polls its /health until it answers `expected`.
  async function expectHealthAnswer(databaseUrl: string, expected: { status: number; body: unknown }) {
    const held = await holdPort();
    await held.close();
    started.push(
      startTsx({
        args: [MAIN_FILE],
        env: { ...process.env, DATABASE_URL: databaseUrl, PORT: String(held.port), HOST: "127.0.0.1" },
        timeLimitMs: MAIN_TEST_LIMIT_MS,
      }),
    );
    await expect
      .poll(
        async () => {
          const response = await fetch(`http://127.0.0.1:${held.port}/health`).catch(() => undefined);
          return response === undefined ? "not listening" : { status: response.status, body: await response.json() };
        },
        { timeout: MAIN_START_LIMIT_MS, interval: MAIN_POLL_MS },
      )
      .toEqual(expected);
  }

  test(
    "should answer GET /health with 200 ok on its port within 10 s with the local DATABASE_URL",
    { timeout: MAIN_TEST_LIMIT_MS },
    () => expectHealthAnswer(inject("localSupabase").databaseUrl, { status: 200, body: OK_BODY }),
  );

  test(
    "should keep running and answer GET /health with 503 unavailable within 10 s when nothing listens on its DATABASE_URL",
    { timeout: MAIN_TEST_LIMIT_MS },
    () => expectHealthAnswer(NOTHING_LISTENS_URL, { status: 503, body: UNAVAILABLE_BODY }),
  );
});
