import { describe, expect, test } from "vitest";

import { InvitationAction, InvitationCommandFault } from "../../apps/api/src/enums/index.js";
import { parseInvitationCommand } from "../../apps/api/src/invitations-command.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 009 T005: the arguments of the owner's command for the invitation list (FR-017): `add <email>`,
// `remove <email>` and `list`, anything else the usage fault, and an address that is not an email its own fault. The
// arguments are frozen, so a parser that changes them fails. Importing the command runs nothing.

const EMAIL = "x@example.com";

describe("parseInvitationCommand", () => {
  test("should give the action add and the email for add with an email", () => {
    expect(parseInvitationCommand(deepFreeze(["add", EMAIL]))).toStrictEqual({
      action: InvitationAction.Add,
      email: EMAIL,
    });
  });

  test("should give the action remove and the email for remove with an email", () => {
    expect(parseInvitationCommand(deepFreeze(["remove", EMAIL]))).toStrictEqual({
      action: InvitationAction.Remove,
      email: EMAIL,
    });
  });

  test("should give the action list and no email for list alone", () => {
    expect(parseInvitationCommand(deepFreeze(["list"]))).toStrictEqual({ action: InvitationAction.List });
  });

  test.each([
    { case: "no arguments", args: [] },
    { case: "add without an email", args: ["add"] },
    { case: "remove without an email", args: ["remove"] },
    { case: "list with an email", args: ["list", EMAIL] },
    { case: "an unknown action", args: ["delete", EMAIL] },
    { case: "add with a second email", args: ["add", EMAIL, "y@example.com"] },
  ])("should give the usage fault for $case", ({ args }) => {
    expect(parseInvitationCommand(deepFreeze(args))).toStrictEqual({ fault: InvitationCommandFault.Usage });
  });

  test("should give the email as stored, in lower case without the spaces around it, for add", () => {
    expect(parseInvitationCommand(deepFreeze(["add", " X@Example.COM "]))).toStrictEqual({
      action: InvitationAction.Add,
      email: EMAIL,
    });
  });

  test.each([
    { case: "add with an address that is not an email", args: ["add", "not-an-email"] },
    { case: "remove with an address that is not an email", args: ["remove", "not-an-email"] },
    { case: "add with an empty address", args: ["add", ""] },
    { case: "add with an address of spaces only", args: ["add", "   "] },
  ])("should give the invalid-email fault for $case", ({ args }) => {
    expect(parseInvitationCommand(deepFreeze(args))).toStrictEqual({ fault: InvitationCommandFault.InvalidEmail });
  });
});
