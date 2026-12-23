import { randomUUID } from "node:crypto";

import { afterEach } from "vitest";

import { creatorStore } from "../../apps/api/src/creators/creators.js";
import type { Database } from "../../apps/api/src/database/database.js";
import { exhibitionStore } from "../../apps/api/src/exhibitions/exhibitions.js";
import type { buildServer } from "../../apps/api/src/server.js";
import {
  ContentLanguage,
  type ExhibitionStatus,
  type NewExhibition,
  RoomTemplate,
} from "../../packages/contracts/src/index.js";
import { codeToken, type SignedInUser, trackedEmails, trackedUserIds } from "./auth-support.js";
import { removeUser, type useLocalDatabase } from "./support.js";

// Spec 010: creators with exhibitions on the local database, what a test sets or reads by SQL, and the removal of a
// test's exhibitions and creator records after it. SQL goes through the server's database module (`tests/` may not
// import `postgres` or `drizzle-orm`: rule `db-only-api`).

export type DatabaseConnection = ReturnType<typeof useLocalDatabase>;

// Postgres' codes for a row that breaks a check constraint and for one that refers to a missing row.
export const CHECK_VIOLATION_CODE = "23514";
export const FOREIGN_KEY_VIOLATION_CODE = "23503";

/** The form of a row id the database makes (`gen_random_uuid()`). */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** "YYYY-MM-DDTHH:MM:SS.mmm": the part of a stored time that a JavaScript date keeps. */
export const ISO_TIME_TO_MILLISECONDS_LENGTH = 23;

/** An exhibition row as stored, read by SQL; the times in UTC with microseconds, so two of them compare as text. */
export type StoredExhibitionRow = {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  lang: string;
  template: string;
  status: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export const NEW_EXHIBITION = {
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: ContentLanguage.Vietnamese,
  template: RoomTemplate.Minimal,
} satisfies NewExhibition;

/** The SQL that reads a time column in UTC with microseconds, so two stored times compare as text. */
export const utcTime = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** A time an answer gives, from its stored form (`utcTime`): in ISO form, cut to the millisecond as a JavaScript date is. */
export const isoTimeOf = (storedTime: string) => `${storedTime.slice(0, ISO_TIME_TO_MILLISECONDS_LENGTH)}Z`;

// The creators of the tests of one file. `newCreator` records a creator for a new user id, as the first sign-in does
// (`recordCreator`); `keepCreatorId` tracks an id made otherwise. After each test, the exhibitions of every tracked id
// are removed, then its creator record (an exhibition's `owner_id` refers to it).
export function useCreators(connection: DatabaseConnection) {
  const { keepUserId, takeUsedUserIds } = trackedUserIds();
  afterEach(async () => {
    const creatorIds = takeUsedUserIds();
    try {
      await Promise.all(
        creatorIds.map((id) => connection.database.execute(`delete from exhibitions where owner_id = '${id}'`)),
      );
    } finally {
      await Promise.all(creatorIds.map((id) => removeUser(connection.database, id)));
    }
  });
  return {
    keepCreatorId: keepUserId,
    newCreator: async () => {
      const creatorId = keepUserId(randomUUID());
      await creatorStore(connection.database).recordCreator(creatorId);
      return creatorId;
    },
  };
}

/** An exhibition of the creator made through the store: `NEW_EXHIBITION` with the title given. */
export const createExhibition = (database: Database, creatorId: string, title = NEW_EXHIBITION.title) =>
  exhibitionStore(database).create(creatorId, { ...NEW_EXHIBITION, title });

/** Sets the status by SQL, as publishing (016) will: nothing in this feature sets it. */
export const setStatus = (database: Database, id: string, status: ExhibitionStatus) =>
  database.execute(`update exhibitions set status = '${status}' where id = '${id}'`);

/** Marks the exhibition deleted by SQL, without the store. */
export const markDeleted = (database: Database, id: string) =>
  database.execute(`update exhibitions set deleted_at = now() where id = '${id}'`);

/** The row with the id as stored, or `undefined`. */
export async function storedRowOf(database: Database, id: string): Promise<StoredExhibitionRow | undefined> {
  const rows = await database.execute(
    `select id::text as id, owner_id::text as owner_id, title, description, lang, template, status, revision,
       ${utcTime("created_at")} as created_at, ${utcTime("updated_at")} as updated_at,
       ${utcTime("deleted_at")} as deleted_at
     from exhibitions where id = '${id}'`,
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    title: String(row.title),
    description: String(row.description),
    lang: String(row.lang),
    template: String(row.template),
    status: String(row.status),
    revision: Number(row.revision),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at === null ? null : String(row.deleted_at),
  };
}

// Spec 010 T004: creators signed in through the local sign-in service, for the routes on the server in-process.
// `invitedEmail` puts a new address on the invitation list; `signedIn` keeps the user id of a sign-in, so its creator
// record and exhibitions, if any, are removed after the test; `invitedCreator` does both for a code sign-in, as the
// website signs in. The invitations a test made are removed after it.
export function useSignedInCreators(connection: DatabaseConnection) {
  const { keepCreatorId } = useCreators(connection);
  const { newEmail, takeUsedEmails } = trackedEmails();
  afterEach(async () => {
    const store = creatorStore(connection.database);
    await Promise.all(takeUsedEmails().map((email) => store.removeInvitation(email)));
  });

  const invitedEmail = async (label: string) => {
    const email = newEmail(label);
    await creatorStore(connection.database).addInvitation(email);
    return email;
  };
  const signedIn = async (signIn: Promise<SignedInUser>) => {
    const { accessToken, userId } = await signIn;
    keepCreatorId(userId);
    return { userId, authorization: `Bearer ${accessToken}` };
  };
  return {
    invitedEmail,
    signedIn,
    invitedCreator: async (label: string) => signedIn(codeToken(await invitedEmail(label))),
  };
}

/** The status and the JSON body of an answer of the server in-process; an empty body is `undefined`. */
export type RouteAnswer = { statusCode: number; body: unknown };

/** A request to the server in-process, with the sign-in header when given; a body is sent as JSON. */
export type RouteRequest = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  authorization?: string;
  body?: Record<string, unknown>;
};

/** Sends the request to the server built in `beforeAll`, and gives the answer's status and JSON body. */
export async function answerOf(
  server: ReturnType<typeof buildServer> | undefined,
  { method, url, authorization, body }: RouteRequest,
): Promise<RouteAnswer> {
  if (server === undefined) throw new Error("The server is built only inside a test");
  const response = await server.inject({
    method,
    url,
    headers: authorization === undefined ? {} : { authorization },
    ...(body === undefined ? {} : { payload: body }),
  });
  return { statusCode: response.statusCode, body: response.body === "" ? undefined : response.json<unknown>() };
}
