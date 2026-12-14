import { describe, expect, test, vi } from "vitest";

import { authenticate } from "../../apps/api/src/creators/authenticate.js";
import { emailSchema } from "../../apps/api/src/creators/email.js";
import { ApiRefusal, Role } from "../../packages/contracts/src/index.js";
import { acceptedClaims, SIGNED_IN_USER_ID, verifierGiving } from "./support.js";

// Spec 009 T003: a request's sign-in, then the invitation list, then the creator record (FR-012, FR-013). A refused
// sign-in never reaches the list; an email not on the list is never recorded. The stub store reads the list like the
// real one: through `emailSchema`, which throws on an address it refuses.

const AUTHORIZATION = "Bearer a-token-from-the-sign-in-service";
const EMAIL = "ana@example.com";
// The sign-in service accepts this address; `z.email()` refuses its punycode top-level domain.
const EMAIL_THE_SCHEMA_REFUSES = "ana@example.xn--p1ai";

function storeInviting(invitedEmails: string[]) {
  return {
    isInvited: vi.fn((email: string) => Promise.resolve(invitedEmails.includes(emailSchema.parse(email)))),
    // `Role` has one value, so the stored role is always the creator's.
    recordCreator: vi.fn<(userId: string) => Promise<Role>>(() => Promise.resolve(Role.Creator)),
  };
}

describe("authenticate", () => {
  test("should give the not-invited refusal, and record no creator, for a signed-in email not on the list", async () => {
    const store = storeInviting(["someone-else@example.com"]);

    const result = await authenticate({ verifyToken: verifierGiving(acceptedClaims(EMAIL)), store })(AUTHORIZATION);

    expect(result).toStrictEqual({ refusal: ApiRefusal.NotInvited });
    expect(store.isInvited).toHaveBeenCalledWith(EMAIL);
    expect(store.recordCreator).not.toHaveBeenCalled();
  });

  test("should record the creator once by the user id and give exactly the user id, the email and the stored role, for an invited email", async () => {
    const store = storeInviting([EMAIL]);

    const result = await authenticate({ verifyToken: verifierGiving(acceptedClaims(EMAIL)), store })(AUTHORIZATION);

    expect(result).toStrictEqual({ userId: SIGNED_IN_USER_ID, email: EMAIL, role: Role.Creator });
    expect(store.recordCreator).toHaveBeenCalledTimes(1);
    expect(store.recordCreator).toHaveBeenCalledWith(SIGNED_IN_USER_ID);
  });

  test("should give the not-signed-in refusal, and neither read the list nor record a creator, for a refused token", async () => {
    const store = storeInviting([EMAIL]);

    const result = await authenticate({ verifyToken: verifierGiving(null), store })(AUTHORIZATION);

    expect(result).toStrictEqual({ refusal: ApiRefusal.NotSignedIn });
    expect(store.isInvited).not.toHaveBeenCalled();
    expect(store.recordCreator).not.toHaveBeenCalled();
  });

  test("should give the not-invited refusal, record no creator, and not reject, for a token email that emailSchema refuses", async () => {
    const store = storeInviting([EMAIL]);
    const check = authenticate({ verifyToken: verifierGiving(acceptedClaims(EMAIL_THE_SCHEMA_REFUSES)), store });

    await expect(check(AUTHORIZATION)).resolves.toStrictEqual({ refusal: ApiRefusal.NotInvited });
    expect(store.recordCreator).not.toHaveBeenCalled();
  });

  test("should reject with the store's error, never a refusal or a creator, when reading the list fails", async () => {
    const failure = new Error("connection refused");
    const store = {
      ...storeInviting([EMAIL]),
      isInvited: vi.fn<(email: string) => Promise<boolean>>(() => Promise.reject(failure)),
    };
    const check = authenticate({ verifyToken: verifierGiving(acceptedClaims(EMAIL)), store });

    await expect(check(AUTHORIZATION)).rejects.toBe(failure);
    expect(store.recordCreator).not.toHaveBeenCalled();
  });

  test("should reject with the store's error, never a creator, when recording the creator fails", async () => {
    const failure = new Error("connection refused");
    const store = {
      ...storeInviting([EMAIL]),
      recordCreator: vi.fn<(userId: string) => Promise<Role>>(() => Promise.reject(failure)),
    };
    const check = authenticate({ verifyToken: verifierGiving(acceptedClaims(EMAIL)), store });

    await expect(check(AUTHORIZATION)).rejects.toBe(failure);
    expect(store.recordCreator).toHaveBeenCalledWith(SIGNED_IN_USER_ID);
  });
});
