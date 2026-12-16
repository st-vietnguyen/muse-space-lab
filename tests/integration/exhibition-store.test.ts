import { randomUUID } from "node:crypto";

import { describe, expect, test } from "vitest";

import { exhibitionStore } from "../../apps/api/src/exhibitions/exhibitions.js";
import {
  ContentLanguage,
  ExhibitionFault,
  ExhibitionStatus,
  RoomTemplate,
} from "../../packages/contracts/src/index.js";
import {
  CHECK_VIOLATION_CODE,
  createExhibition,
  FOREIGN_KEY_VIOLATION_CODE,
  markDeleted,
  NEW_EXHIBITION,
  setStatus,
  storedRowOf,
  useCreators,
} from "./exhibition-support.js";
import { listApplicationTables, useLocalDatabase } from "./support.js";

// Spec 010 T003: the exhibition store on the local database (FR-001 to FR-008, FR-012). A creator's list holds their
// own exhibitions only, not deleted, the most recently changed first; a change needs the stored revision, and of
// changes at once with one revision exactly one is stored; a deletion keeps the row and marks it, and only a draft or
// unpublished exhibition is deleted; another creator's, a deleted or an unknown exhibition is answered not found and
// left as it was. The table itself refuses values outside the lists and a row without a creator record. Every creator
// is new to this run; their exhibitions and records are removed after each test.

const CONCURRENT_CHANGES = 5;
// "YYYY-MM-DDTHH:MM:SS.mmm": the part of a stored time that a JavaScript date keeps.
const ISO_TIME_TO_MILLISECONDS_LENGTH = 23;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOT_FOUND = { fault: ExhibitionFault.NotFound };
const REVISION_CHANGED = { fault: ExhibitionFault.RevisionChanged };

// A new exhibition's revision is 1: a wrong one must not turn not found into revision-changed.
const STORED_AND_WRONG_REVISIONS = [
  { name: "the stored revision", revision: 1 },
  { name: "a wrong revision", revision: 2 },
];

const CHANGED_FIELDS = {
  title: "Autumn harbour",
  description: "Boats at rest, ink on paper.",
  lang: ContentLanguage.English,
};

const connection = useLocalDatabase();
const { keepCreatorId, newCreator } = useCreators(connection);

const store = () => exhibitionStore(connection.database);

// The list's time of a row: its stored `updated_at` in ISO form, cut to the millisecond as a JavaScript date is.
const isoTimeOf = (storedTime: string) => `${storedTime.slice(0, ISO_TIME_TO_MILLISECONDS_LENGTH)}Z`;

async function storedRow(id: string) {
  const row = await storedRowOf(connection.database, id);
  if (row === undefined) throw new Error(`No exhibition row ${id}`);
  return row;
}

async function summaryOf(id: string) {
  const row = await storedRow(id);
  return { id, title: row.title, status: row.status, updatedAt: isoTimeOf(row.updatedAt) };
}

describe("create", () => {
  test("should store a draft of revision 1 owned by the creator with the fields given, and answer every field", async () => {
    const creatorId = await newCreator();

    const created = await store().create(creatorId, NEW_EXHIBITION);

    expect(created).toStrictEqual({
      id: expect.stringMatching(UUID_PATTERN),
      title: "Spring light",
      description: "Paintings of the river at dawn.",
      lang: ContentLanguage.Vietnamese,
      template: RoomTemplate.Minimal,
      status: ExhibitionStatus.Draft,
      revision: 1,
    });
    expect(await storedRow(created.id)).toEqual({
      id: created.id,
      ownerId: creatorId,
      title: "Spring light",
      description: "Paintings of the river at dawn.",
      lang: "vi",
      template: "minimal@1",
      status: "draft",
      revision: 1,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      deletedAt: null,
    });
  });

  test("should give two exhibitions with the same title their own ids", async () => {
    const creatorId = await newCreator();

    const first = await createExhibition(connection.database, creatorId);
    const second = await createExhibition(connection.database, creatorId);

    expect(second.id).not.toBe(first.id);
    expect((await storedRow(second.id)).title).toBe((await storedRow(first.id)).title);
  });
});

describe("list", () => {
  test("should hold the creator's exhibitions as id, title, status and ISO time, the most recently changed first", async () => {
    const creatorId = await newCreator();
    const first = await createExhibition(connection.database, creatorId, "First");
    const second = await createExhibition(connection.database, creatorId, "Second");
    const third = await createExhibition(connection.database, creatorId, "Third");

    const listed = await store().list(creatorId);

    expect(listed).toStrictEqual([await summaryOf(third.id), await summaryOf(second.id), await summaryOf(first.id)]);
  });

  test("should move an exhibition to the top when it is changed", async () => {
    const creatorId = await newCreator();
    const first = await createExhibition(connection.database, creatorId, "First");
    const second = await createExhibition(connection.database, creatorId, "Second");
    await store().change(creatorId, first.id, { ...CHANGED_FIELDS, revision: 1 });

    const listed = await store().list(creatorId);

    expect(listed.map((summary) => summary.id)).toEqual([first.id, second.id]);
    expect(listed[0]).toStrictEqual(await summaryOf(first.id));
  });

  test("should hold neither a deleted exhibition nor another creator's", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    const kept = await createExhibition(connection.database, creatorId, "Kept");
    const deleted = await createExhibition(connection.database, creatorId, "Deleted");
    const others = await createExhibition(connection.database, otherCreatorId, "Another creator's");
    await markDeleted(connection.database, deleted.id);

    expect(await store().list(creatorId)).toStrictEqual([await summaryOf(kept.id)]);
    expect(await store().list(otherCreatorId)).toStrictEqual([await summaryOf(others.id)]);
  });
});

describe("read", () => {
  test("should answer the owner's exhibition with every field as stored, its status included", async () => {
    const creatorId = await newCreator();
    const created = await createExhibition(connection.database, creatorId);
    await setStatus(connection.database, created.id, ExhibitionStatus.Published);

    expect(await store().read(creatorId, created.id)).toStrictEqual({
      ...created,
      status: ExhibitionStatus.Published,
    });
  });

  test.each([
    {
      name: "another creator's exhibition",
      idOf: async (creatorId: string) => (await createExhibition(connection.database, creatorId)).id,
      readerOf: () => newCreator(),
    },
    {
      name: "the owner's deleted exhibition",
      idOf: async (creatorId: string) => {
        const { id } = await createExhibition(connection.database, creatorId);
        await markDeleted(connection.database, id);
        return id;
      },
      readerOf: (creatorId: string) => Promise.resolve(creatorId),
    },
    {
      name: "an id no exhibition has",
      idOf: () => Promise.resolve(randomUUID()),
      readerOf: (creatorId: string) => Promise.resolve(creatorId),
    },
  ])("should answer not found for $name", async ({ idOf, readerOf }) => {
    const ownerId = await newCreator();
    const id = await idOf(ownerId);
    const readerId = await readerOf(ownerId);

    expect(await store().read(readerId, id)).toStrictEqual(NOT_FOUND);
  });
});

describe("change", () => {
  test("should store the three fields with the stored revision, add 1 to the revision and set a later updated_at", async () => {
    const creatorId = await newCreator();
    const created = await createExhibition(connection.database, creatorId);
    const before = await storedRow(created.id);

    const changed = await store().change(creatorId, created.id, { ...CHANGED_FIELDS, revision: 1 });
    const after = await storedRow(created.id);

    expect(changed).toStrictEqual({
      id: created.id,
      title: "Autumn harbour",
      description: "Boats at rest, ink on paper.",
      lang: ContentLanguage.English,
      template: RoomTemplate.Minimal,
      status: ExhibitionStatus.Draft,
      revision: 2,
    });
    expect(after).toEqual({
      ...before,
      title: "Autumn harbour",
      description: "Boats at rest, ink on paper.",
      lang: "en",
      revision: 2,
      updatedAt: expect.any(String),
    });
    expect(after.updatedAt > before.updatedAt).toBe(true);
  });

  test("should take the revision a change answered for the next change, and answer revision 3", async () => {
    const creatorId = await newCreator();
    const created = await createExhibition(connection.database, creatorId);
    await store().change(creatorId, created.id, { ...CHANGED_FIELDS, revision: 1 });

    const changed = await store().change(creatorId, created.id, { ...NEW_EXHIBITION, revision: 2 });

    expect(changed).toMatchObject({ title: "Spring light", lang: ContentLanguage.Vietnamese, revision: 3 });
    expect((await storedRow(created.id)).revision).toBe(3);
  });

  test.each([
    { name: "an earlier revision", revision: 1 },
    { name: "a later revision", revision: 3 },
  ])("should answer revision-changed for $name and change nothing", async ({ revision }) => {
    const creatorId = await newCreator();
    const created = await createExhibition(connection.database, creatorId);
    await store().change(creatorId, created.id, { ...CHANGED_FIELDS, revision: 1 });
    const before = await storedRow(created.id);

    const answer = await store().change(creatorId, created.id, { ...NEW_EXHIBITION, revision });

    expect(answer).toStrictEqual(REVISION_CHANGED);
    expect(await storedRow(created.id)).toStrictEqual(before);
  });

  test("should store a change of the owner's published exhibition and keep its status published", async () => {
    const creatorId = await newCreator();
    const created = await createExhibition(connection.database, creatorId);
    await setStatus(connection.database, created.id, ExhibitionStatus.Published);

    const changed = await store().change(creatorId, created.id, { ...CHANGED_FIELDS, revision: 1 });

    expect(changed).toStrictEqual({
      ...created,
      ...CHANGED_FIELDS,
      status: ExhibitionStatus.Published,
      revision: 2,
    });
    expect(await storedRow(created.id)).toMatchObject({ title: "Autumn harbour", status: "published", revision: 2 });
  });

  test.each(STORED_AND_WRONG_REVISIONS)(
    "should answer not found for another creator's exhibition with $name, and change nothing",
    async ({ revision }) => {
      const ownerId = await newCreator();
      const otherCreatorId = await newCreator();
      const created = await createExhibition(connection.database, ownerId);
      const before = await storedRow(created.id);

      const answer = await store().change(otherCreatorId, created.id, { ...CHANGED_FIELDS, revision });

      expect(answer).toStrictEqual(NOT_FOUND);
      expect(await storedRow(created.id)).toStrictEqual(before);
    },
  );

  test.each(STORED_AND_WRONG_REVISIONS)(
    "should answer not found for the owner's deleted exhibition with $name, and change nothing",
    async ({ revision }) => {
      const creatorId = await newCreator();
      const created = await createExhibition(connection.database, creatorId);
      await markDeleted(connection.database, created.id);
      const before = await storedRow(created.id);

      const answer = await store().change(creatorId, created.id, { ...CHANGED_FIELDS, revision });

      expect(answer).toStrictEqual(NOT_FOUND);
      expect(await storedRow(created.id)).toStrictEqual(before);
    },
  );

  test("should answer not found for an id no exhibition has", async () => {
    const creatorId = await newCreator();

    expect(await store().change(creatorId, randomUUID(), { ...CHANGED_FIELDS, revision: 1 })).toStrictEqual(NOT_FOUND);
  });

  test("should store exactly one of five changes made at once with the same revision, and add 1 to the revision once", async () => {
    const creatorId = await newCreator();
    const created = await createExhibition(connection.database, creatorId);

    const answers = await Promise.all(
      Array.from({ length: CONCURRENT_CHANGES }, (_, index) =>
        store().change(creatorId, created.id, { ...CHANGED_FIELDS, title: `Change ${index}`, revision: 1 }),
      ),
    );
    const stored = answers.filter((answer) => !("fault" in answer));
    const refused = answers.filter((answer) => "fault" in answer);
    const after = await storedRow(created.id);

    expect(stored).toStrictEqual([{ ...created, ...CHANGED_FIELDS, title: after.title, revision: 2 }]);
    expect(refused).toStrictEqual(Array.from({ length: CONCURRENT_CHANGES - 1 }, () => REVISION_CHANGED));
    expect(after.title).toMatch(/^Change \d$/);
    expect(after.revision).toBe(2);
  });
});

describe("remove", () => {
  test.each([ExhibitionStatus.Draft, ExhibitionStatus.Unpublished])(
    "should mark the owner's %s exhibition deleted and keep its row as it was otherwise",
    async (status) => {
      const creatorId = await newCreator();
      const created = await createExhibition(connection.database, creatorId);
      await setStatus(connection.database, created.id, status);
      const before = await storedRow(created.id);

      const answer = await store().remove(creatorId, created.id);
      const after = await storedRow(created.id);

      expect(answer).toBeUndefined();
      expect(after).toStrictEqual({ ...before, deletedAt: expect.any(String) });
      expect(before.deletedAt).toBeNull();
      expect(after.deletedAt !== null && after.deletedAt >= before.updatedAt).toBe(true);
    },
  );

  test("should answer not found to a second removal and keep the time of the first", async () => {
    const creatorId = await newCreator();
    const created = await createExhibition(connection.database, creatorId);
    await store().remove(creatorId, created.id);
    const before = await storedRow(created.id);

    const answer = await store().remove(creatorId, created.id);

    expect(answer).toStrictEqual(NOT_FOUND);
    expect(await storedRow(created.id)).toStrictEqual(before);
  });

  test("should answer published for the owner's published exhibition and change nothing", async () => {
    const creatorId = await newCreator();
    const created = await createExhibition(connection.database, creatorId);
    await setStatus(connection.database, created.id, ExhibitionStatus.Published);
    const before = await storedRow(created.id);

    const answer = await store().remove(creatorId, created.id);

    expect(answer).toStrictEqual({ fault: ExhibitionFault.Published });
    expect(await storedRow(created.id)).toStrictEqual(before);
  });

  test.each([ExhibitionStatus.Draft, ExhibitionStatus.Published])(
    "should answer not found for another creator's %s exhibition and change nothing",
    async (status) => {
      const ownerId = await newCreator();
      const otherCreatorId = await newCreator();
      const created = await createExhibition(connection.database, ownerId);
      await setStatus(connection.database, created.id, status);
      const before = await storedRow(created.id);

      const answer = await store().remove(otherCreatorId, created.id);

      expect(answer).toStrictEqual(NOT_FOUND);
      expect(await storedRow(created.id)).toStrictEqual(before);
    },
  );

  test("should answer not found for an id no exhibition has", async () => {
    const creatorId = await newCreator();

    expect(await store().remove(creatorId, randomUUID())).toStrictEqual(NOT_FOUND);
  });
});

describe("the exhibitions table", () => {
  // The statement that writes one row by SQL, all columns valid, and the row's id; each test below changes one value.
  const insertStatementOf = ({
    ownerId,
    id = randomUUID(),
    lang = "en",
    template = "minimal@1",
    status = "draft",
    revision = 1,
  }: {
    ownerId: string;
    id?: string;
    lang?: string;
    template?: string;
    status?: string;
    revision?: number;
  }) => ({
    id,
    statement: `insert into exhibitions (id, owner_id, title, description, lang, template, status, revision)
      values ('${id}', '${ownerId}', 'By SQL', '', '${lang}', '${template}', '${status}', ${revision})`,
  });

  test("should accept a row with values from the lists written by SQL", async () => {
    const ownerId = await newCreator();
    const { id, statement } = insertStatementOf({ ownerId });

    await connection.database.execute(statement);

    expect(await storedRowOf(connection.database, id)).toMatchObject({ ownerId, lang: "en", revision: 1 });
  });

  test.each([
    { name: "the language fr", values: { lang: "fr" } },
    { name: "the language EN", values: { lang: "EN" } },
    { name: "the template dark@1", values: { template: "dark@1" } },
    { name: "the status archived", values: { status: "archived" } },
    { name: "the revision 0", values: { revision: 0 } },
  ])("should refuse a row with $name written by SQL", async ({ values }) => {
    const ownerId = await newCreator();
    const { id, statement } = insertStatementOf({ ownerId, ...values });

    await expect(connection.database.execute(statement)).rejects.toMatchObject({
      cause: { code: CHECK_VIOLATION_CODE },
    });
    expect(await storedRowOf(connection.database, id)).toBeUndefined();
  });

  test("should refuse a row whose owner has no creator record", async () => {
    // Tracked, so a row stored by mistake is removed after the test.
    const ownerId = keepCreatorId(randomUUID());
    const { id, statement } = insertStatementOf({ ownerId });

    await expect(connection.database.execute(statement)).rejects.toMatchObject({
      cause: { code: FOREIGN_KEY_VIOLATION_CODE },
    });
    expect(await storedRowOf(connection.database, id)).toBeUndefined();
  });

  test("should be among the application tables that the lockdown tests check", async () => {
    expect(await listApplicationTables(connection.database)).toContainEqual({ schema: "public", name: "exhibitions" });
  });
});
