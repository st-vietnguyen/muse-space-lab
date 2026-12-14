import { z } from "zod";

import { type CreatorStore, creatorStore } from "./creators/creators.js";
import { emailSchema } from "./creators/email.js";
import { connectDatabase } from "./database/database.js";
import { InvitationAction, InvitationCommandFault, InvitationOutcome, SettingName } from "./enums/index.js";
import { readDatabaseUrl } from "./settings.js";

// The owner's command for the invitation list (FR-017): `add <email>`, `remove <email>` or `list`, against the database
// DATABASE_URL names. It connects, does one thing, closes, and exits 0; a refused argument or setting, or a failed
// database step, exits 1 with one line on stderr. The text is written here: the command is part of the API app, not a
// package.

const USAGE = "Usage: invitations add <email> | remove <email> | list";
// A failure of the database step names the setting and nothing else: a driver's error can hold part of the address,
// a password included, for example as the host it could not find (spec 008 FR-007).
const DATABASE_FAILURE = `Could not reach the database at ${SettingName.DatabaseUrl}.`;

const listArgumentsSchema = z.tuple([z.literal(InvitationAction.List)]);
const emailArgumentsSchema = z.tuple([z.enum([InvitationAction.Add, InvitationAction.Remove]), z.string()]);

type InvitationRequest =
  { action: InvitationAction.List } | { action: InvitationAction.Add | InvitationAction.Remove; email: string };

export type InvitationCommand = InvitationRequest | { fault: InvitationCommandFault };

/** Reads the command's arguments; an email is given back as stored, in lower case without surrounding spaces. */
export function parseInvitationCommand(args: readonly string[]): InvitationCommand {
  if (listArgumentsSchema.safeParse(args).success) return { action: InvitationAction.List };
  const emailArguments = emailArgumentsSchema.safeParse(args);
  if (!emailArguments.success) return { fault: InvitationCommandFault.Usage };
  const [action, address] = emailArguments.data;
  const email = emailSchema.safeParse(address);
  return email.success ? { action, email: email.data } : { fault: InvitationCommandFault.InvalidEmail };
}

const FAULT_MESSAGES = {
  [InvitationCommandFault.Usage]: () => USAGE,
  [InvitationCommandFault.InvalidEmail]: (address: string | undefined) => `${address} is not an email address.`,
} as const satisfies Record<InvitationCommandFault, (address: string | undefined) => string>;

const OUTCOME_MESSAGES = {
  [InvitationOutcome.Added]: "was added to the invitation list.",
  [InvitationOutcome.AlreadyInvited]: "was already invited.",
  [InvitationOutcome.Removed]: "was removed from the invitation list.",
  [InvitationOutcome.NotInvited]: "was not invited.",
} as const satisfies Record<InvitationOutcome, string>;

const INVITATION_CHANGES = {
  [InvitationAction.Add]: (store: CreatorStore, email: string) => store.addInvitation(email),
  [InvitationAction.Remove]: (store: CreatorStore, email: string) => store.removeInvitation(email),
} as const satisfies Record<
  InvitationAction.Add | InvitationAction.Remove,
  (store: CreatorStore, email: string) => unknown
>;

// The lines the request prints on stdout.
async function perform(store: CreatorStore, request: InvitationRequest) {
  if (request.action === InvitationAction.List) {
    return (await store.listInvitations()).map((email) => `${email}\n`).join("");
  }
  return `${request.email} ${OUTCOME_MESSAGES[await INVITATION_CHANGES[request.action](store, request.email)]}\n`;
}

// Runs the command and gives its exit code.
async function runInvitationCommand(args: readonly string[]) {
  const command = parseInvitationCommand(args);
  if ("fault" in command) {
    process.stderr.write(`${FAULT_MESSAGES[command.fault](args[1])}\n`);
    return 1;
  }
  const setting = readDatabaseUrl(process.env);
  if ("fault" in setting) {
    // The name of the setting and a code, never a value (spec 008 FR-007).
    process.stderr.write(`Setting ${setting.setting}: ${setting.fault}\n`);
    return 1;
  }
  const connection = connectDatabase(setting.databaseUrl);
  try {
    process.stdout.write(await perform(creatorStore(connection.database), command));
    return 0;
  } catch {
    process.stderr.write(`${DATABASE_FAILURE}\n`);
    return 1;
  } finally {
    await connection.close();
  }
}

if (import.meta.main) {
  process.exitCode = await runInvitationCommand(process.argv.slice(2));
}
