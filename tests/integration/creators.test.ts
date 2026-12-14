import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, test } from "vitest";

import { creatorStore } from "../../apps/api/src/creators/creators.js";
import { InvitationOutcome } from "../../apps/api/src/enums/index.js";
import { Role } from "../../packages/contracts/src/index.js";
import { uniqueEmail } from "./auth-support.js";
import { listApplicationTables, useLocalDatabase } from "./support.js";

// Spec 009 T002: the invitation list and the creator records on the local database. The list is compared without
// regard to letter case or surrounding spaces (FR-012, FR-017); a creator is recorded once, also by requests at once
// (FR-013); the database itself refuses another role and an email that is not in its one form; both tables are among
// the ones the lockdown tests check (FR-018). Every email and id is new to this run, and its rows are removed after
// the test. SQL goes through the server's database module (`tests/` may not import `postgres` or `drizzle-orm`).

// Postgres' code for a row that breaks a check constraint.
const CHECK_VIOLATION_CODE = "23514";
const CONCURRENT_CALLS = 5;

const connection = useLocalDatabase();
const usedEmails: string[] = [];
const usedIds: string[] = [];

function newEmail(label: string) {
  const email = uniqueEmail(label);
  usedEmails.push(email);
  return email;
}

function newUserId() {
  const id = randomUUID();
  usedIds.push(id);
  return id;
}

// The stored emails that are this address in any letter case or with spaces around it.
async function storedEmailsLike(email: string) {
  const rows = await connection.database.execute(
    `select email from invitations where lower(btrim(email)) = '${email}' order by email`,
  );
  return rows.map((row) => row.email);
}

async function usersWithId(id: string) {
  const rows = await connection.database.execute(`select id::text as id, role from users where id = '${id}'`);
  return rows.map((row) => ({ id: row.id, role: row.role }));
}

afterEach(async () => {
  const emails = usedEmails.splice(0);
  const ids = usedIds.splice(0);
  await Promise.all([
    ...emails.map((email) =>
      connection.database.execute(`delete from invitations where lower(btrim(email)) = '${email}'`),
    ),
    ...ids.map((id) => connection.database.execute(`delete from users where id = '${id}'`)),
  ]);
});

describe("addInvitation", () => {
  test("should add a new email, and keep one lower-case row when the same email comes again in other case with spaces", async () => {
    const store = creatorStore(connection.database);
    const email = newEmail("add");

    const first = await store.addInvitation(email);
    const second = await store.addInvitation(`  ${email.toUpperCase()}  `);

    expect(first).toBe(InvitationOutcome.Added);
    expect(second).toBe(InvitationOutcome.AlreadyInvited);
    expect(await storedEmailsLike(email)).toEqual([email]);
  });

  test("should store an email given in other case with spaces in lower case without spaces", async () => {
    const store = creatorStore(connection.database);
    const email = newEmail("add-mixed");

    expect(await store.addInvitation(` ${email.toUpperCase()} `)).toBe(InvitationOutcome.Added);
    expect(await storedEmailsLike(email)).toEqual([email]);
  });
});

describe("isInvited", () => {
  test("should be true for an invited email in any case and with spaces around it, false for another email", async () => {
    const store = creatorStore(connection.database);
    const email = newEmail("invited");
    const otherEmail = newEmail("not-invited");
    await store.addInvitation(email);

    expect(await store.isInvited(email)).toBe(true);
    expect(await store.isInvited(`  ${email.toUpperCase()}  `)).toBe(true);
    expect(await store.isInvited(otherEmail)).toBe(false);
  });

  test("should be false after the email is removed", async () => {
    const store = creatorStore(connection.database);
    const email = newEmail("removed");
    await store.addInvitation(email);

    await store.removeInvitation(email);

    expect(await store.isInvited(email)).toBe(false);
  });
});

describe("removeInvitation", () => {
  test("should remove an invited email given in other case with spaces, then say it is not invited", async () => {
    const store = creatorStore(connection.database);
    const email = newEmail("remove");
    await store.addInvitation(email);

    const first = await store.removeInvitation(` ${email.toUpperCase()} `);
    const second = await store.removeInvitation(email);

    expect(first).toBe(InvitationOutcome.Removed);
    expect(second).toBe(InvitationOutcome.NotInvited);
    expect(await storedEmailsLike(email)).toEqual([]);
  });
});

describe("listInvitations", () => {
  test("should hold the added emails ordered by email, without the removed one", async () => {
    const store = creatorStore(connection.database);
    // The letter after "list-" sets the order, whatever the database's collation does with the punctuation.
    const third = newEmail("list-c");
    const first = newEmail("list-a");
    const second = newEmail("list-b");
    await store.addInvitation(third);
    await store.addInvitation(first);
    await store.addInvitation(second);
    await store.removeInvitation(second);

    const listed = await store.listInvitations();

    expect(listed.filter((email: string) => [first, second, third].includes(email))).toEqual([first, third]);
  });
});

describe("recordCreator", () => {
  test("should make one row with the user id and the role creator, and return the role creator", async () => {
    const store = creatorStore(connection.database);
    const id = newUserId();

    expect(await store.recordCreator(id)).toBe(Role.Creator);
    expect(await usersWithId(id)).toEqual([{ id, role: Role.Creator }]);
  });

  test("should leave one row after a second call, and return the stored role", async () => {
    const store = creatorStore(connection.database);
    const id = newUserId();
    await store.recordCreator(id);

    expect(await store.recordCreator(id)).toBe(Role.Creator);
    expect(await usersWithId(id)).toEqual([{ id, role: Role.Creator }]);
  });

  test("should leave one row after five calls at once, each returning the stored role", async () => {
    const store = creatorStore(connection.database);
    const id = newUserId();

    const roles = await Promise.all(Array.from({ length: CONCURRENT_CALLS }, () => store.recordCreator(id)));

    expect(roles).toEqual(Array.from({ length: CONCURRENT_CALLS }, () => Role.Creator));
    expect(await usersWithId(id)).toEqual([{ id, role: Role.Creator }]);
  });
});

describe("the tables in the database", () => {
  test("should refuse a users row with the role admin", async () => {
    const id = newUserId();

    await expect(
      connection.database.execute(`insert into users (id, role) values ('${id}', 'admin')`),
    ).rejects.toMatchObject({ cause: { code: CHECK_VIOLATION_CODE } });
    expect(await usersWithId(id)).toEqual([]);
  });

  test.each([
    { name: "with capital letters", stored: (email: string) => email.toUpperCase() },
    { name: "with spaces around it", stored: (email: string) => ` ${email} ` },
  ])("should refuse an invitations row whose email is written $name", async ({ stored }) => {
    const email = newEmail("direct");

    await expect(
      connection.database.execute(`insert into invitations (email) values ('${stored(email)}')`),
    ).rejects.toMatchObject({ cause: { code: CHECK_VIOLATION_CODE } });
    expect(await storedEmailsLike(email)).toEqual([]);
  });

  test("should list users and invitations among the application tables that the lockdown tests check", async () => {
    const tables = await listApplicationTables(connection.database);

    expect(tables).toEqual(
      expect.arrayContaining([
        { schema: "public", name: "users" },
        { schema: "public", name: "invitations" },
      ]),
    );
  });
});
