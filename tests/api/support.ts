import { vi } from "vitest";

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
