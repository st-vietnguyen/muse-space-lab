import type { Database } from "./database.js";

// What the stores share about the rows they read and write.

/** The pool or a transaction, for a read. */
export type Executor = Pick<Database, "select">;

/** The row a rule allowed, or that an insert or an update of a locked row returned: it is always there. */
export function foundRow<Row>(row: Row | undefined) {
  if (row === undefined) throw new Error("No row where one was found");
  return row;
}
