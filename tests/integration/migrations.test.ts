import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { runTsx } from "../support/processes.js";
import { openLocalDatabase } from "./support.js";

// Spec 008 T006: the change record holds each entry of the journal once, in order, and a second run of the change
// command applies nothing (FR-009, SC-002).

const DRIZZLE_FOLDER = `${import.meta.dirname}/../../apps/api/drizzle`;
const MIGRATE_ARGUMENTS = [
  "scripts/with-local-supabase.ts",
  "pnpm",
  "--dir",
  "apps/api",
  "exec",
  "drizzle-kit",
  "migrate",
];
const MIGRATE_LIMIT_MS = 60_000;
const RECORD_QUERY = "select id, hash, created_at::text as created_at from drizzle.__drizzle_migrations order by id";

type JournalEntry = { tag: string; when: number };

let connection: ReturnType<typeof openLocalDatabase>;

beforeAll(() => {
  connection = openLocalDatabase();
});

afterAll(() => connection.close());

describe("the change record drizzle.__drizzle_migrations", () => {
  test("should hold one row per journal entry, in the journal's order", async () => {
    const journal = JSON.parse(readFileSync(`${DRIZZLE_FOLDER}/meta/_journal.json`, "utf8")) as {
      entries: JournalEntry[];
    };
    const rows = await connection.database.execute(RECORD_QUERY);

    const expected = journal.entries.map((entry) => ({
      hash: createHash("sha256")
        .update(readFileSync(`${DRIZZLE_FOLDER}/${entry.tag}.sql`, "utf8"))
        .digest("hex"),
      created_at: String(entry.when),
    }));
    expect(journal.entries[0]?.tag).toBe("0000_lockdown");
    expect(rows.map((row) => ({ hash: row.hash, created_at: row.created_at }))).toEqual(expected);
  });

  test(
    "should stay as it was after the change command runs a second time",
    { timeout: MIGRATE_LIMIT_MS * 2 },
    async () => {
      const before = [...(await connection.database.execute(RECORD_QUERY))];

      const migrate = await runTsx({ args: MIGRATE_ARGUMENTS, env: process.env, timeLimitMs: MIGRATE_LIMIT_MS });
      const after = [...(await connection.database.execute(RECORD_QUERY))];

      expect(migrate.hasTimedOut).toBe(false);
      expect(migrate.exitCode).toBe(0);
      expect(before.length).toBeGreaterThan(0);
      expect(after).toEqual(before);
    },
  );
});
