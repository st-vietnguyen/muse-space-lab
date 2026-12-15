import { Role } from "@musespace/contracts";
import { asc, eq } from "drizzle-orm";

import type { Database } from "../database/database.js";
import { invitations, users } from "../database/schema.js";
import { InvitationOutcome } from "../enums/index.js";
import { emailSchema } from "./email.js";

/**
 * The invitation list and the creator records (FR-012, FR-013, FR-017). Every email goes through `emailSchema` first,
 * and the list is read on every call, never cached, so a change holds from the next request on.
 */
export const creatorStore = (database: Database) => ({
  isInvited: async (email: string) => {
    const rows = await database
      .select({ email: invitations.email })
      .from(invitations)
      .where(eq(invitations.email, emailSchema.parse(email)));
    return rows.length > 0;
  },

  /**
   * Makes the record on the first call and never a second one, also for calls at once; returns the stored role. It
   * reads first, so a known creator's request costs one query; the insert runs only when no record is found.
   */
  recordCreator: async (userId: string) => {
    const storedRole = async () =>
      (await database.select({ role: users.role }).from(users).where(eq(users.id, userId)))[0]?.role;
    const knownRole = await storedRole();
    if (knownRole !== undefined) return knownRole;
    await database.insert(users).values({ id: userId, role: Role.Creator }).onConflictDoNothing({ target: users.id });
    const role = await storedRole();
    if (role === undefined) throw new Error(`No user record for ${userId} after recording it`);
    return role;
  },

  addInvitation: async (email: string) => {
    const added = await database
      .insert(invitations)
      .values({ email: emailSchema.parse(email) })
      .onConflictDoNothing({ target: invitations.email })
      .returning({ email: invitations.email });
    return added.length > 0 ? InvitationOutcome.Added : InvitationOutcome.AlreadyInvited;
  },

  removeInvitation: async (email: string) => {
    const removed = await database
      .delete(invitations)
      .where(eq(invitations.email, emailSchema.parse(email)))
      .returning({ email: invitations.email });
    return removed.length > 0 ? InvitationOutcome.Removed : InvitationOutcome.NotInvited;
  },

  listInvitations: async () => {
    const rows = await database.select({ email: invitations.email }).from(invitations).orderBy(asc(invitations.email));
    return rows.map((row) => row.email);
  },
});

export type CreatorStore = ReturnType<typeof creatorStore>;
