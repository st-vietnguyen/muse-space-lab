import { Role } from "@musespace/contracts";
import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// The Drizzle schema. Each table is declared with `.enableRLS()` and no policy (spec 008). A role is a text column with
// a check, not a Postgres enum type: a new type would carry PUBLIC's default `USAGE` grant (plan 009, "The creator
// store").

const ROLE_VALUES = sql.raw(
  Object.values(Role)
    .map((role) => `'${role}'`)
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
  (table) => [check("users_role_check", sql`${table.role} in (${ROLE_VALUES})`)],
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
