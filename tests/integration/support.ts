import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, inject, vi } from "vitest";

import { connectDatabase } from "../../apps/api/src/database/database.js";

// Spec 008 T006: the lockdown checks, as functions that return the names they find at fault, so a test can assert on
// the list and a second test can show the check fails (FR-017 d). All SQL goes through the server's database module
// (`tests/` may not import `postgres` or `drizzle-orm`: rule `db-only-api`).

type Database = ReturnType<typeof connectDatabase>["database"];

const PUBLIC_SCHEMA = "public";
const SYSTEM_SCHEMAS = "'pg_catalog', 'information_schema', 'pg_toast'";
const PUBLIC_ROLES = "'anon', 'authenticated'";
const DATA_API_WAIT_MS = 5000;
const DATA_API_POLL_MS = 100;
// PostgREST's answer for a table its schema cache does not hold (yet).
const TABLE_NOT_FOUND_CODE = "PGRST205";
const PERMISSION_DENIED_CODE = "42501";
const SCHEMA_NOT_EXPOSED_CODE = "PGRST106";

// Application data (plan, "The lockdown tests"): in `public`, or owned by `postgres` in any schema but the system's own.
const APPLICATION_RELATIONS = `
  select c.oid, n.nspname as schema_name, c.relname as name, c.relkind as kind, c.relrowsecurity as has_row_security,
    coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner)) as acl
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
    and (n.nspname = '${PUBLIC_SCHEMA}' or (c.relowner = 'postgres'::regrole and n.nspname not in (${SYSTEM_SCHEMAS})))`;

const APPLICATION_FUNCTIONS = `
  select p.oid, n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name,
    coalesce(p.proacl, acldefault('f', p.proowner)) as acl
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = '${PUBLIC_SCHEMA}' or (p.proowner = 'postgres'::regrole and n.nspname not in (${SYSTEM_SCHEMAS}))`;

// An access-list entry for PUBLIC (grantee 0), `anon` or `authenticated`.
const IS_PUBLIC_GRANTEE = `(entry.grantee = 0 or entry.grantee in (select oid from pg_roles where rolname in (${PUBLIC_ROLES})))`;

// Opens the local database before the tests of the file and closes it after them. `database` is read in a test.
export function useLocalDatabase() {
  let connection: ReturnType<typeof connectDatabase> | undefined;
  beforeAll(() => {
    connection = connectDatabase(inject("localSupabase").databaseUrl);
  });
  afterAll(() => connection?.close());
  return {
    get database() {
      if (connection === undefined) throw new Error("The local database is open only inside a test");
      return connection.database;
    },
  };
}

// Spec 009: the creator records of a user id, as `{ id, role }`, and their removal after a test.
export async function usersWithId(database: Database, id: string) {
  const rows = await database.execute(`select id::text as id, role from users where id = '${id}'`);
  return rows.map((row) => ({ id: row.id, role: row.role }));
}

export const removeUser = (database: Database, id: string) => database.execute(`delete from users where id = '${id}'`);

function uniqueName(prefix: string) {
  return `${prefix}_${randomBytes(4).toString("hex")}`;
}

function quoteIdentifier(identifier: string) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

async function queryColumn(database: Database, text: string) {
  const rows = await database.execute(text);
  return rows.map((row) => String(Object.values(row)[0]));
}

type ApplicationTable = { schema: string; name: string };

// Every application object (relation or function), by name.
export function listApplicationObjects(database: Database) {
  return queryColumn(
    database,
    `select schema_name || '.' || name from (${APPLICATION_RELATIONS}) relations
     union all select name from (${APPLICATION_FUNCTIONS}) functions order by 1`,
  );
}

export async function listApplicationTables(database: Database): Promise<ApplicationTable[]> {
  const rows = await database.execute(
    `select schema_name, name from (${APPLICATION_RELATIONS}) relations where kind in ('r', 'p') order by 1, 2`,
  );
  return rows.map((row) => ({ schema: String(row.schema_name), name: String(row.name) }));
}

// Names of the objects that have a grant to `anon`, `authenticated` or PUBLIC: on the object, on one of its columns,
// or on a function; an empty access list counts as the defaults (`acldefault`).
export function findPublicGrants(database: Database) {
  return queryColumn(
    database,
    `select schema_name || '.' || name from (${APPLICATION_RELATIONS}) relations
       where exists (select 1 from aclexplode(acl) entry where ${IS_PUBLIC_GRANTEE})
     union all
     select relations.schema_name || '.' || relations.name || '.' || attribute.attname
       from (${APPLICATION_RELATIONS}) relations join pg_attribute attribute on attribute.attrelid = relations.oid
       where attribute.attnum > 0 and not attribute.attisdropped and attribute.attacl is not null
         and exists (select 1 from aclexplode(attribute.attacl) entry where ${IS_PUBLIC_GRANTEE})
     union all
     select name from (${APPLICATION_FUNCTIONS}) functions
       where exists (select 1 from aclexplode(acl) entry where ${IS_PUBLIC_GRANTEE})
     order by 1`,
  );
}

// Names of the roles that `anon` or `authenticated` belong to (a grant to such a role reaches them).
export function findRolesOfPublicRoles(database: Database) {
  return queryColumn(
    database,
    `select granted.rolname from pg_auth_members membership
       join pg_roles granted on granted.oid = membership.roleid
       join pg_roles member on member.oid = membership.member
       where member.rolname in (${PUBLIC_ROLES}) order by 1`,
  );
}

// Names of the tables that row-level security does not lock: it is off, or a policy exists.
export function findTablesNotLockedByRowSecurity(database: Database) {
  return queryColumn(
    database,
    `select schema_name || '.' || name from (${APPLICATION_RELATIONS}) relations
       where kind in ('r', 'p') and (not has_row_security
         or exists (select 1 from pg_policies where schemaname = schema_name and tablename = name))
       order by 1`,
  );
}

async function countRows(database: Database, table: ApplicationTable) {
  const rows = await database.execute(
    `select count(*)::int as total from ${quoteIdentifier(table.schema)}.${quoteIdentifier(table.name)}`,
  );
  return Number(rows[0]?.total);
}

type DataApiRequest = {
  restUrl: string;
  anonKey: string;
  table: ApplicationTable;
  method: "GET" | "POST";
};

// One request to the Data API with the public key. `code` is the error code of the answer's body, if it has one.
async function callDataApi({ restUrl, anonKey, table, method }: DataApiRequest) {
  const profileHeader = method === "GET" ? "Accept-Profile" : "Content-Profile";
  const response = await fetch(`${restUrl}/${encodeURIComponent(table.name)}`, {
    method,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      [profileHeader]: table.schema,
      "Content-Type": "application/json",
    },
    body: method === "POST" ? "{}" : undefined,
  });
  const body: unknown = await response.json().catch(() => undefined);
  const code = typeof body === "object" && body !== null && "code" in body ? String(body.code) : undefined;
  return { status: response.status, code };
}

// Supabase reloads the Data API's schema cache on every DDL; waits until it holds the table.
export function waitForDataApi(request: Omit<DataApiRequest, "method">) {
  return vi.waitFor(
    async () => {
      const { code } = await callDataApi({ ...request, method: "GET" });
      if (code === TABLE_NOT_FOUND_CODE) throw new Error(`The Data API does not know ${request.table.name} yet`);
    },
    { timeout: DATA_API_WAIT_MS, interval: DATA_API_POLL_MS },
  );
}

type DataApiCheck = {
  database: Database;
  restUrl: string;
  anonKey: string;
  tables: ApplicationTable[];
};

// For each table: a read and a write with the public key must be refused (42501, or PGRST106 for a schema the Data API
// does not serve), and the row count must be the same after the write. Returns what went wrong, naming the table.
export async function findDataApiFailures({ database, restUrl, anonKey, tables }: DataApiCheck) {
  const failures: string[] = [];
  for (const table of tables) {
    const fullName = `${table.schema}.${table.name}`;
    const expectedCode = table.schema === PUBLIC_SCHEMA ? PERMISSION_DENIED_CODE : SCHEMA_NOT_EXPOSED_CODE;
    if (table.schema === PUBLIC_SCHEMA) await waitForDataApi({ restUrl, anonKey, table });
    const rowsBefore = await countRows(database, table);
    const read = await callDataApi({ restUrl, anonKey, table, method: "GET" });
    const write = await callDataApi({ restUrl, anonKey, table, method: "POST" });
    const rowsAfter = await countRows(database, table);
    if (read.code !== expectedCode) failures.push(`${fullName}: read answered ${read.status} ${read.code}`);
    if (write.code !== expectedCode) failures.push(`${fullName}: write answered ${write.status} ${write.code}`);
    if (rowsAfter !== rowsBefore) failures.push(`${fullName}: ${rowsBefore} rows before the write, ${rowsAfter} after`);
  }
  return failures;
}

export type Probe = { table: string; fullTable: string; applicationTable: ApplicationTable; qualifiedFunction: string };

// A table and a function created as `postgres` in `public`, as a change file would, dropped again also when `run`
// throws.
export async function withProbe(database: Database, run: (probe: Probe) => Promise<void>) {
  const base = uniqueName("lockdown_probe");
  const probe: Probe = {
    table: base,
    fullTable: `${PUBLIC_SCHEMA}.${base}`,
    applicationTable: { schema: PUBLIC_SCHEMA, name: base },
    qualifiedFunction: `${PUBLIC_SCHEMA}.${base}_fn()`,
  };
  try {
    await database.execute(`create table ${probe.fullTable} (id integer generated always as identity)`);
    await database.execute(`create function ${probe.qualifiedFunction} returns integer language sql as 'select 1'`);
    await run(probe);
  } finally {
    await database.execute(`drop function if exists ${probe.qualifiedFunction}`);
    await database.execute(`drop table if exists ${probe.fullTable}`);
  }
}

// A role that `anon` is made a member of, dropped again also when `run` throws.
export async function withMembershipProbe(database: Database, run: (role: string) => Promise<void>) {
  const role = uniqueName("lockdown_probe_role");
  try {
    await database.execute(`create role ${role}`);
    await run(role);
  } finally {
    await database.execute(`drop role if exists ${role}`);
  }
}

// A function created in `public` by another role has an empty access list. `postgres` creates the role, lets it
// create in `public`, takes it on `WITH SET TRUE`, and creates the function as that role, in one transaction: the
// database module is a pool, so a `SET ROLE` and the `CREATE` in two statements could use two connections.
// Clean-up in this order: the function, the role's `CREATE` on `public`, the role.
export async function withOwnedFunctionProbe(database: Database, run: (qualifiedFunction: string) => Promise<void>) {
  const role = uniqueName("lockdown_probe_owner");
  const qualifiedFunction = `${PUBLIC_SCHEMA}.${role}_owned_fn()`;
  try {
    await database.transaction(async (transaction) => {
      await transaction.execute(`create role ${role}`);
      await transaction.execute(`grant create on schema ${PUBLIC_SCHEMA} to ${role}`);
      await transaction.execute(`grant ${role} to postgres with set true`);
      await transaction.execute(`set local role ${role}`);
      await transaction.execute(`create function ${qualifiedFunction} returns integer language sql as 'select 1'`);
    });
    await run(qualifiedFunction);
  } finally {
    await database.execute(`drop function if exists ${qualifiedFunction}`);
    const existing = await queryColumn(database, `select rolname from pg_roles where rolname = '${role}'`);
    if (existing.length > 0) {
      await database.execute(`revoke create on schema ${PUBLIC_SCHEMA} from ${role}`);
      await database.execute(`drop role ${role}`);
    }
  }
}

export async function canAnonCall(database: Database, qualifiedFunction: string) {
  const rows = await database.execute(
    `select has_function_privilege('anon', '${qualifiedFunction}', 'EXECUTE') as allowed`,
  );
  return rows[0]?.allowed === true;
}
