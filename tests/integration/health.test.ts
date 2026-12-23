import { connect, createServer, type Server } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

import { afterAll, afterEach, describe, expect, inject, test } from "vitest";

import { connectDatabase } from "../../apps/api/src/database/database.js";
import { HEALTH_TIMEOUT_MS } from "../../apps/api/src/health.js";
import { buildServer } from "../../apps/api/src/server.js";
import { ApiRefusal } from "../../packages/contracts/src/index.js";
import { storageEnvironmentOf } from "../../scripts/local-supabase.js";
import { exhibitionStoreWith, mediaWith } from "../api/support.js";
import {
  holdPort,
  MAIN_TEST_LIMIT_MS,
  portOf,
  startMainServer,
  type startTsx,
  trackSockets,
} from "../support/processes.js";

// Spec 008 T005: the health check against a real database (FR-002 to FR-005) and main.ts started for real (US1).

// Literals on purpose, as in tests/api/server.test.ts: the JSON on the wire is checked, so a changed enum value fails.
const OK_BODY = { status: "ok", database: "ok" };
const UNAVAILABLE_BODY = { status: "unavailable", database: "unavailable" };
const WEB_ORIGIN = "http://localhost:5173";
const NOTHING_LISTENS_URL = "postgresql://postgres:postgres@127.0.0.1:1/postgres";
// An outage of the database that lasts through many failed connection attempts, checked at this interval.
const OUTAGE_CHECK_INTERVAL_MS = 300;
const OUTAGE_CHECK_COUNT = 17;
// The test's limit: every check of the loop may take the health limit, plus the pause, plus the checks before and after.
const OUTAGE_TEST_LIMIT_MS =
  OUTAGE_CHECK_COUNT * (HEALTH_TIMEOUT_MS + OUTAGE_CHECK_INTERVAL_MS) + 2 * HEALTH_TIMEOUT_MS;
// One check may retry, but not in a tight loop: with no backoff postgres.js opened tens of thousands of connections
// in the 2 s of connect_timeout (a trial: 42933); with 0.1 s it opens about 20, with its default 6. The bound is
// above the 20 and far below the loop.
const MAX_CONNECTIONS_FOR_ONE_CHECK = 50;

const closers: Array<() => Promise<unknown>> = [];

// A server over a pool, both closed after the test.
function serverFor(databaseUrl: string) {
  const connection = connectDatabase(databaseUrl);
  // Spec 009: every server has a sign-in check; /health is open, so one that refuses changes nothing here.
  const server = buildServer({
    pingDatabase: connection.ping,
    authenticate: () => Promise.resolve({ refusal: ApiRefusal.NotSignedIn }),
    webOrigin: WEB_ORIGIN,
    exhibitions: exhibitionStoreWith(),
    media: mediaWith(),
  });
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
    expect(elapsedMs).toBeLessThan(HEALTH_TIMEOUT_MS);
    expect(second.statusCode).toBe(503);
    expect(second.json()).toEqual(UNAVAILABLE_BODY);
  });
});

describe("GET /health with a database address that accepts the connection and never answers", () => {
  // Passes when written: `connect_timeout: 2` in apps/api/src/database/database.ts ends the connection attempt before
  // the 3000 ms timer. Without it the timer answers at 3000 ms or later and the time check fails.
  test("should answer 503 unavailable within 3 s", async () => {
    const silent = await holdPort();
    closers.push(silent.close);
    const server = serverFor(`postgresql://postgres:postgres@127.0.0.1:${silent.port}/postgres`);

    const startedAt = Date.now();
    const response = await server.inject({ method: "GET", url: "/health" });
    const elapsedMs = Date.now() - startedAt;

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(UNAVAILABLE_BODY);
    expect(elapsedMs).toBeLessThan(HEALTH_TIMEOUT_MS);
  });
});

describe("GET /health with a database address that closes every connection at once", () => {
  test("should answer 503 unavailable and see fewer than 50 connections for one check", async () => {
    let connectionCount = 0;
    const closing = await holdPort((socket) => {
      connectionCount += 1;
      socket.destroy();
    });
    closers.push(closing.close);
    const server = serverFor(`postgresql://postgres:postgres@127.0.0.1:${closing.port}/postgres`);

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(UNAVAILABLE_BODY);
    expect(connectionCount).toBeLessThan(MAX_CONNECTIONS_FOR_ONE_CHECK);
  });
});

// A TCP proxy in front of the real database that can be closed and opened again on the same port.
function createProxy(target: { host: string; port: number }) {
  const sockets = trackSockets();
  let server: Server | undefined;
  return {
    open: (port: number) =>
      new Promise<number>((resolve, reject) => {
        const opened = createServer((client) => {
          const upstream = connect(target.port, target.host);
          sockets.track(client);
          sockets.track(upstream);
          client.pipe(upstream);
          upstream.pipe(client);
        });
        opened.once("error", reject);
        opened.listen(port, "127.0.0.1", () => {
          server = opened;
          resolve(portOf(opened));
        });
      }),
    // Stops listening and ends every connection through it, as a database that went away does.
    close: () =>
      new Promise<void>((resolve) => {
        sockets.destroyAll();
        if (server === undefined) return resolve();
        server.close(() => resolve());
        server = undefined;
      }),
  };
}

describe("GET /health when the database goes away and comes back", () => {
  // The pool (postgres.js) fails fast after more than one failed connection attempt, for a backoff that by default
  // grows to 20 s, so the outage here lasts through many attempts. Fails on the code without the short fixed backoff
  // (`backoff: RECONNECT_BACKOFF_SECONDS`, 0.1 s, in apps/api/src/database/database.ts): the check right after the
  // reopen answers 503.
  test(
    "should answer 200, then 503 on every check of a long outage, then 200 on the very next check after the database is back, on the same server and pool",
    { timeout: OUTAGE_TEST_LIMIT_MS },
    async () => {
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
      const during: Array<{ statusCode: number; body: unknown }> = [];
      for (let check = 0; check < OUTAGE_CHECK_COUNT; check += 1) {
        const response = await server.inject({ method: "GET", url: "/health" });
        during.push({ statusCode: response.statusCode, body: response.json() });
        await sleep(OUTAGE_CHECK_INTERVAL_MS);
      }
      await proxy.open(proxyPort);
      const after = await server.inject({ method: "GET", url: "/health" });

      expect(before.statusCode).toBe(200);
      expect(before.json()).toEqual(OK_BODY);
      expect(during).toEqual(Array(OUTAGE_CHECK_COUNT).fill({ statusCode: 503, body: UNAVAILABLE_BODY }));
      expect(after.statusCode).toBe(200);
      expect(after.json()).toEqual(OK_BODY);
    },
  );
});

describe("main.ts started for real", () => {
  const started: Array<ReturnType<typeof startTsx>> = [];

  afterAll(async () => {
    started.forEach((main) => main.stop());
    await Promise.all(started.map((main) => main.result));
  });

  // Starts main.ts with the given database address on a free port and waits until its /health answers `expected`.
  async function expectHealthAnswer(databaseUrl: string, expected: { status: number; body: unknown }) {
    const { apiUrl, storage } = inject("localSupabase");
    const { main, healthBody } = await startMainServer({
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        SUPABASE_URL: apiUrl,
        // Spec 011 T004: the storage's settings, required by main.ts.
        ...storageEnvironmentOf(storage),
      },
      healthStatus: expected.status,
    });
    started.push(main);
    expect(healthBody).toEqual(expected.body);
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
