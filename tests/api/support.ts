import { vi } from "vitest";

import type { ExhibitionStore } from "../../apps/api/src/exhibitions/exhibitions.js";
import type { Me, RefusalResult } from "../../packages/contracts/src/index.js";

// Spec 009: a token's claims for the unit tests of `apps/api`, given by a stub verifier, typed `unknown` like anything
// read from a token.

export const SIGNED_IN_USER_ID = "248905a2-ab74-4aae-84a4-f512482871a9";

// The claims of a sign-in by an email one-time code that the server accepts (FR-010, FR-011).
export const acceptedClaims = (email: string) => ({
  role: "authenticated",
  sub: SIGNED_IN_USER_ID,
  email,
  is_anonymous: false,
  amr: [{ method: "otp", timestamp: 1797219271 }],
});

// A stub verifier that gives these claims for any token.
export const verifierGiving = (claims: unknown) =>
  vi.fn<(token: string) => Promise<unknown>>(() => Promise.resolve(claims));

// A stub of the server's sign-in check that gives `result` for any header.
export const authenticateGiving = (result: Me | RefusalResult) =>
  vi.fn<(authorization: string | undefined) => Promise<Me | RefusalResult>>(() => Promise.resolve(result));

// Spec 010: a stub exhibition store whose functions record their calls. Each does what `functions` gives for it; one
// not given rejects, so `exhibitionStoreWith()` is the store of a server whose tests never reach the exhibitions.
export const exhibitionStoreWith = (functions: Partial<ExhibitionStore> = {}) => {
  const unexpected = (name: keyof ExhibitionStore) => () =>
    Promise.reject(new Error(`The exhibition store's ${name} was not expected to be called`));
  return {
    list: vi.fn<ExhibitionStore["list"]>(functions.list ?? unexpected("list")),
    create: vi.fn<ExhibitionStore["create"]>(functions.create ?? unexpected("create")),
    read: vi.fn<ExhibitionStore["read"]>(functions.read ?? unexpected("read")),
    change: vi.fn<ExhibitionStore["change"]>(functions.change ?? unexpected("change")),
    remove: vi.fn<ExhibitionStore["remove"]>(functions.remove ?? unexpected("remove")),
  };
};
