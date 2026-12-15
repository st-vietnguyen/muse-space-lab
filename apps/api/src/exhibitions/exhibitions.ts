import type { Exhibition, ExhibitionChange, ExhibitionSummary, NewExhibition } from "@musespace/contracts";
import {
  decideChange,
  decideDeletion,
  decideRead,
  type ExhibitionDecision,
  type StoredExhibition,
} from "@musespace/domain";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";

import type { Database } from "../database/database.js";
import { exhibitions } from "../database/schema.js";

// What the store answers of an exhibition (FR-003); the rules need the owner and the deletion besides.
const EXHIBITION_COLUMNS = {
  id: exhibitions.id,
  title: exhibitions.title,
  description: exhibitions.description,
  lang: exhibitions.lang,
  template: exhibitions.template,
  status: exhibitions.status,
  revision: exhibitions.revision,
};
const STORED_COLUMNS = {
  exhibition: EXHIBITION_COLUMNS,
  ownerId: exhibitions.ownerId,
  deletedAt: exhibitions.deletedAt,
};

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const readStored = (executor: Pick<Database, "select">, id: string) =>
  executor.select(STORED_COLUMNS).from(exhibitions).where(eq(exhibitions.id, id));

type StoredRow = Awaited<ReturnType<typeof readStored>>[number];

const storedExhibitionOf = (row: StoredRow | undefined): StoredExhibition | undefined =>
  row === undefined
    ? undefined
    : {
        ownerId: row.ownerId,
        status: row.exhibition.status,
        revision: row.exhibition.revision,
        isDeleted: row.deletedAt !== null,
      };

// The row a rule allowed, or that an insert or an update of a locked row returned: it is always there.
function foundRow<Row>(row: Row | undefined) {
  if (row === undefined) throw new Error("No exhibition row where one was found");
  return row;
}

/**
 * The exhibitions of each creator (FR-001 to FR-008); every function takes the signed-in creator's id first. The
 * values come checked by the route schemas, the ids as UUIDs. A read, change or removal asks the domain rule with the
 * row found by id alone, so another creator's, a deleted and a missing exhibition get the same answer. A change and a
 * removal lock the row (`for update`) until they are written: of two changes at once with one revision, one is stored
 * and the others meet the new revision.
 */
export const exhibitionStore = (database: Database) => {
  // The row locked until `write` ends, and written only when `decide` allows it.
  const withLockedRow = <Result>(
    id: string,
    decide: (stored: StoredExhibition | undefined) => ExhibitionDecision,
    write: (transaction: Transaction) => Promise<Result>,
  ) =>
    database.transaction(async (transaction) => {
      const [row] = await readStored(transaction, id).for("update");
      const decision = decide(storedExhibitionOf(row));
      return "fault" in decision ? decision : write(transaction);
    });

  return {
    list: async (creatorId: string): Promise<ExhibitionSummary[]> => {
      const rows = await database
        .select({
          id: exhibitions.id,
          title: exhibitions.title,
          status: exhibitions.status,
          updatedAt: exhibitions.updatedAt,
        })
        .from(exhibitions)
        .where(and(eq(exhibitions.ownerId, creatorId), isNull(exhibitions.deletedAt)))
        .orderBy(desc(exhibitions.updatedAt), asc(exhibitions.id));
      return rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
    },

    create: async (creatorId: string, { title, description, lang, template }: NewExhibition): Promise<Exhibition> => {
      const [created] = await database
        .insert(exhibitions)
        .values({ ownerId: creatorId, title, description, lang, template })
        .returning(EXHIBITION_COLUMNS);
      return foundRow(created);
    },

    read: async (creatorId: string, id: string) => {
      const [row] = await readStored(database, id);
      const decision = decideRead({ stored: storedExhibitionOf(row), creatorId });
      return "fault" in decision ? decision : foundRow(row).exhibition;
    },

    change: (creatorId: string, id: string, { title, description, lang, revision }: ExhibitionChange) =>
      withLockedRow(
        id,
        (stored) => decideChange({ stored, creatorId, revision }),
        async (transaction) => {
          const [changed] = await transaction
            .update(exhibitions)
            .set({ title, description, lang, revision: sql`${exhibitions.revision} + 1`, updatedAt: sql`now()` })
            .where(eq(exhibitions.id, id))
            .returning(EXHIBITION_COLUMNS);
          return foundRow(changed);
        },
      ),

    remove: (creatorId: string, id: string) =>
      withLockedRow(
        id,
        (stored) => decideDeletion({ stored, creatorId }),
        async (transaction) => {
          await transaction
            .update(exhibitions)
            .set({ deletedAt: sql`now()` })
            .where(eq(exhibitions.id, id));
          return undefined;
        },
      ),
  };
};

export type ExhibitionStore = ReturnType<typeof exhibitionStore>;
