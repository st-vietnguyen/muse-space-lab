import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema.js";

const CONNECT_TIMEOUT_SECONDS = 2;
const RECONNECT_BACKOFF_SECONDS = 0.1;
const MAX_CONNECTIONS = 10;

/**
 * The pool of the server. postgres.js 4.1.1 fails fast after more than one failed connection attempt until the backoff
 * has passed (pool.js failingFast). No backoff (0) would retry in a tight loop when the database closes connections
 * (a transient error); the default grows to 20 s and keeps failing fast after an outage. 0.1 s keeps both short: a
 * check more than 0.1 s after the last failed attempt tries a real connection (FR-005), one within 0.1 s still answers
 * 503 without trying, and a check makes at most about
 * connect_timeout / 0.1 attempts.
 */
export const connectDatabase = (databaseUrl: string) => {
  const client = postgres(databaseUrl, {
    backoff: RECONNECT_BACKOFF_SECONDS,
    connect_timeout: CONNECT_TIMEOUT_SECONDS,
    max: MAX_CONNECTIONS,
  });
  const database = drizzle(client, { schema });
  return {
    database,
    ping: () => database.execute(sql`select 1`),
    close: () => client.end(),
  };
};

export type Database = ReturnType<typeof connectDatabase>["database"];
