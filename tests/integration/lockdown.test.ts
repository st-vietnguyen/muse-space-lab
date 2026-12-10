import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";

import {
  canAnonCall,
  findDataApiFailures,
  findPublicGrants,
  findRolesOfPublicRoles,
  findTablesWithoutRowRule,
  listApplicationObjects,
  listApplicationTables,
  openLocalDatabase,
  waitForDataApi,
  withMembershipProbe,
  withOwnedFunctionProbe,
  withProbe,
} from "./support.js";

// Spec 008 T006: nothing in the application's data is open to `anon`, `authenticated` or PUBLIC (FR-014 to FR-018,
// SC-004). The checks of the whole catalog come first; the probe objects exist only inside the tests after them
// (Vitest runs the tests of a file in order), so a catalog check never meets a probe of its own run.

const RECORD_TABLE = "drizzle.__drizzle_migrations";
const RECORD_SEQUENCE = "drizzle.__drizzle_migrations_id_seq";

let connection: ReturnType<typeof openLocalDatabase>;

beforeAll(() => {
  connection = openLocalDatabase();
});

afterAll(() => connection.close());

describe("the application data in the catalog", () => {
  test("should find the change record and its sequence, so the checks below do not pass on an empty list", async () => {
    const objects = await listApplicationObjects(connection.database);

    expect(objects.length).toBeGreaterThan(0);
    expect(objects).toContain(RECORD_TABLE);
    expect(objects).toContain(RECORD_SEQUENCE);
  });

  test("should have no grant to anon, authenticated or PUBLIC on any object, column or function", async () => {
    expect(await findPublicGrants(connection.database)).toEqual([]);
  });

  test("should have neither anon nor authenticated as a member of another role", async () => {
    expect(await findRolesOfPublicRoles(connection.database)).toEqual([]);
  });

  test("should have row-level security on and no policy on every table, the change record included", async () => {
    const tables = await listApplicationTables(connection.database);

    expect(tables.map((table) => `${table.schema}.${table.name}`)).toContain(RECORD_TABLE);
    expect(await findTablesWithoutRowRule(connection.database)).toEqual([]);
  });

  test("should refuse a read and a write with the public key on every table, and leave its rows as they were", async () => {
    const { restUrl, anonKey } = inject("localSupabase");
    const tables = await listApplicationTables(connection.database);

    const failures = await findDataApiFailures({ database: connection.database, restUrl, anonKey, tables });

    expect(tables.length).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });
});

describe("a table and a function created after the lockdown", () => {
  test("should have no grant for anon, authenticated or PUBLIC, and refuse a read and a write with the public key", async () => {
    const { restUrl, anonKey } = inject("localSupabase");

    await withProbe(connection.database, async (probe) => {
      const table = probe.applicationTable;
      await waitForDataApi({ restUrl, anonKey, table });

      const grants = await findPublicGrants(connection.database);
      const failures = await findDataApiFailures({
        database: connection.database,
        restUrl,
        anonKey,
        tables: [table],
      });

      expect(grants.filter((name) => name.includes(probe.table))).toEqual([]);
      expect(await canAnonCall(connection.database, probe.qualifiedFunction)).toBe(false);
      expect(failures).toEqual([]);
    });
  });

  test("should drop the probe table and function, also when a check fails", async () => {
    const created: string[] = [];
    await expect(
      withProbe(connection.database, async (probe) => {
        created.push(probe.fullTable, probe.qualifiedFunction);
        expect(await listApplicationObjects(connection.database)).toEqual(expect.arrayContaining(created));
        throw new Error("a failing check");
      }),
    ).rejects.toThrow("a failing check");

    const left = await listApplicationObjects(connection.database);
    expect(created).toHaveLength(2);
    created.forEach((name) => expect(left).not.toContain(name));
  });
});

describe("the checks can fail", () => {
  test("should name a table that has no row-level security", async () => {
    await withProbe(connection.database, async (probe) => {
      expect(await findTablesWithoutRowRule(connection.database)).toEqual([probe.fullTable]);
    });
  });

  test("should name nothing for a table with row-level security on and no policy, and name it again with a policy", async () => {
    await withProbe(connection.database, async (probe) => {
      await connection.database.execute(`alter table ${probe.fullTable} enable row level security`);
      expect(await findTablesWithoutRowRule(connection.database)).toEqual([]);

      await connection.database.execute(`create policy lockdown_probe_policy on ${probe.fullTable} using (true)`);
      expect(await findTablesWithoutRowRule(connection.database)).toEqual([probe.fullTable]);
    });
  });

  const GRANT_VARIANTS = [
    {
      name: "a privilege on the table granted to anon",
      grant: (table: string) => `grant select on ${table} to anon`,
      revoke: (table: string) => `revoke select on ${table} from anon`,
      found: (probe: { fullTable: string }) => probe.fullTable,
    },
    {
      name: "a privilege on the table granted to authenticated",
      grant: (table: string) => `grant select on ${table} to authenticated`,
      revoke: (table: string) => `revoke select on ${table} from authenticated`,
      found: (probe: { fullTable: string }) => probe.fullTable,
    },
    {
      name: "a privilege on one column granted to anon",
      grant: (table: string) => `grant select (id) on ${table} to anon`,
      revoke: (table: string) => `revoke select (id) on ${table} from anon`,
      found: (probe: { fullTable: string }) => `${probe.fullTable}.id`,
    },
  ];

  test.each(GRANT_VARIANTS)("should name the table for $name, and no longer after the revoke", async (variant) => {
    await withProbe(connection.database, async (probe) => {
      const before = await findPublicGrants(connection.database);
      await connection.database.execute(variant.grant(probe.fullTable));
      const granted = await findPublicGrants(connection.database);
      await connection.database.execute(variant.revoke(probe.fullTable));
      const revoked = await findPublicGrants(connection.database);

      expect(before).not.toContain(variant.found(probe));
      expect(granted).toContain(variant.found(probe));
      expect(revoked).not.toContain(variant.found(probe));
    });
  });

  test("should name the function for the right to call it granted to PUBLIC, and no longer after the revoke", async () => {
    await withProbe(connection.database, async (probe) => {
      const before = await findPublicGrants(connection.database);
      await connection.database.execute(`grant execute on function ${probe.qualifiedFunction} to public`);
      const granted = await findPublicGrants(connection.database);
      await connection.database.execute(`revoke execute on function ${probe.qualifiedFunction} from public`);
      const revoked = await findPublicGrants(connection.database);

      expect(before).not.toContain(probe.qualifiedFunction);
      expect(granted).toContain(probe.qualifiedFunction);
      expect(revoked).not.toContain(probe.qualifiedFunction);
    });
  });

  test("should name a function that another role created in public, which has an empty access list", async () => {
    let removedFunction = "";
    await withOwnedFunctionProbe(connection.database, async (qualifiedFunction) => {
      removedFunction = qualifiedFunction;
      expect(await findPublicGrants(connection.database)).toEqual([qualifiedFunction]);
      expect(await canAnonCall(connection.database, qualifiedFunction)).toBe(true);
    });

    expect(removedFunction).toMatch(/^public\.lockdown_probe_owner_[0-9a-f]{8}_owned_fn\(\)$/);
    expect(await findPublicGrants(connection.database)).toEqual([]);
  });

  test("should name the role that anon is made a member of, and nothing after the role is dropped", async () => {
    let roleName = "";
    await withMembershipProbe(connection.database, async (role) => {
      roleName = role;
      await connection.database.execute(`grant ${role} to anon`);
      expect(await findRolesOfPublicRoles(connection.database)).toEqual([role]);
    });

    expect(roleName).toMatch(/^lockdown_probe_role_[0-9a-f]{8}$/);
    expect(await findRolesOfPublicRoles(connection.database)).toEqual([]);
  });
});
