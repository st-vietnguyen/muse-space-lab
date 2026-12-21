// Postgres `text` cannot store U+0000 (SQLSTATE 22021): a text holding it is invalid, never a 500 (spec 010 FR-005,
// spec 011 FR-001).
const NULL_CHARACTER = "\u0000";

/** Whether a text a creator wrote can be stored. */
export const hasNoNullCharacter = (text: string) => !text.includes(NULL_CHARACTER);
