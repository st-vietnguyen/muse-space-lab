import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema.js";

const CONNECT_TIMEOUT_SECONDS = 2;
const MAX_CONNECTIONS = 10;

/**
 * The pool of the server. postgres.js connects on the first query and again after a lost connection, so a database
 * that comes back needs no code of ours (FR-005).
 */
export const connectDatabase = (databaseUrl: string) => {
  const client = postgres(databaseUrl, {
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
