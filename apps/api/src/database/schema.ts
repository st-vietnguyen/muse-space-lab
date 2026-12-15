import { ContentLanguage, ExhibitionStatus, Role, RoomTemplate } from "@musespace/contracts";
import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// The Drizzle schema. Each table is declared with `.enableRLS()` and no policy (spec 008). A named value is a text
// column with a check, not a Postgres enum type: a new type would carry PUBLIC's default `USAGE` grant (plan 009, "The
// creator store").

/** The values of a string enum as an SQL list, for a column's check: `'a', 'b'`. */
const sqlValuesOf = (values: Record<string, string>) =>
  sql.raw(
    Object.values(values)
      .map((value) => `'${value}'`)
      .join(", "),
  );

/** A person the server has recognised, keyed by the sign-in service's user id (no foreign key into `auth`, ADR-008). */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    role: text("role").$type<Role>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("users_role_check", sql`${table.role} in (${sqlValuesOf(Role)})`)],
).enableRLS();

/** An email the owner has invited, in its one form (`emailSchema`). */
export const invitations = pgTable(
  "invitations",
  {
    email: text("email").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("invitations_email_check", sql`${table.email} = lower(btrim(${table.email}))`)],
).enableRLS();

/**
 * A creator's exhibition (spec 010). A deleted one keeps its row, with the time of its deletion in `deleted_at`
 * (FR-006). No cascade from `users`: the app never deletes a user (HLD §8.4).
 */
export const exhibitions = pgTable(
  "exhibitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    title: text("title").notNull(),
    description: text("description").notNull(),
    lang: text("lang").$type<ContentLanguage>().notNull(),
    template: text("template").$type<RoomTemplate>().notNull(),
    status: text("status").$type<ExhibitionStatus>().notNull().default(ExhibitionStatus.Draft),
    revision: integer("revision").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    check("exhibitions_lang_check", sql`${table.lang} in (${sqlValuesOf(ContentLanguage)})`),
    check("exhibitions_template_check", sql`${table.template} in (${sqlValuesOf(RoomTemplate)})`),
    check("exhibitions_status_check", sql`${table.status} in (${sqlValuesOf(ExhibitionStatus)})`),
    check("exhibitions_revision_check", sql`${table.revision} >= 1`),
    index("exhibitions_owner_id_index").on(table.ownerId),
  ],
).enableRLS();
