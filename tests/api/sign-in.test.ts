import { describe, expect, test, vi } from "vitest";

import { checkSignIn } from "../../apps/api/src/auth/sign-in.js";
import { ApiRefusal } from "../../packages/contracts/src/index.js";
import { acceptedClaims, SIGNED_IN_USER_ID, verifierGiving } from "./support.js";

// Spec 009 T003: the sign-in a request carries. The header must be exactly `Bearer <token>`, and the token's claims
// must be a signed-in user's from an email one-time code, with an email (FR-010, FR-011). Every refusal is the one
// code and nothing more, never the token, its content or which check failed (FR-015). The claims come from a stub
// verifier.

const TOKEN = "a-token-from-the-sign-in-service";
const EMAIL = "ana@example.com";
const ACCEPTED_CLAIMS = acceptedClaims(EMAIL);
const NOT_SIGNED_IN = { refusal: ApiRefusal.NotSignedIn };

function claimsWithout(name: keyof typeof ACCEPTED_CLAIMS) {
  return Object.fromEntries(Object.entries(ACCEPTED_CLAIMS).filter(([key]) => key !== name));
}

describe("checkSignIn with a well-formed header", () => {
  test("should give exactly the user id and the email of accepted claims", async () => {
    const result = await checkSignIn({
      authorization: `Bearer ${TOKEN}`,
      verifyToken: verifierGiving(ACCEPTED_CLAIMS),
    });

    expect(result).toStrictEqual({ userId: SIGNED_IN_USER_ID, email: EMAIL });
  });

  test("should give the verifier exactly the token after `Bearer `, once", async () => {
    const verifyToken = verifierGiving(ACCEPTED_CLAIMS);

    await checkSignIn({ authorization: `Bearer ${TOKEN}`, verifyToken });

    expect(verifyToken).toHaveBeenCalledTimes(1);
    expect(verifyToken).toHaveBeenCalledWith(TOKEN);
  });
});

describe("checkSignIn with a header that is not exactly `Bearer <token>`", () => {
  // The verifier accepts any token, so only the header's form can refuse.
  test.each([
    { header: "no header", authorization: undefined },
    { header: "an empty header", authorization: "" },
    { header: "`bearer` in lower case", authorization: "bearer x" },
    { header: "`BEARER` in upper case", authorization: "BEARER x" },
    { header: "`Bearer` alone", authorization: "Bearer" },
    { header: "`Bearer` and a space", authorization: "Bearer " },
    { header: "two spaces before the token", authorization: "Bearer  x" },
    { header: "a tab instead of the space", authorization: "Bearer\tx" },
    { header: "a space before `Bearer`", authorization: " Bearer x" },
    { header: "a space after the token", authorization: "Bearer x " },
    { header: "two tokens", authorization: "Bearer x y" },
    { header: "another scheme", authorization: "Basic x" },
  ])("should give exactly the not-signed-in refusal for $header", async ({ authorization }) => {
    const result = await checkSignIn({ authorization, verifyToken: verifierGiving(ACCEPTED_CLAIMS) });

    expect(result).toStrictEqual(NOT_SIGNED_IN);
  });
});

describe("checkSignIn with a verifier that does not give claims", () => {
  test("should give exactly the not-signed-in refusal when the verifier gives null", async () => {
    const result = await checkSignIn({ authorization: `Bearer ${TOKEN}`, verifyToken: verifierGiving(null) });

    expect(result).toStrictEqual(NOT_SIGNED_IN);
  });

  test("should give exactly the not-signed-in refusal, and not reject, when the verifier rejects", async () => {
    const verifyToken = vi.fn<(token: string) => Promise<unknown>>(() =>
      Promise.reject(new Error(`invalid signature of ${TOKEN}`)),
    );

    await expect(checkSignIn({ authorization: `Bearer ${TOKEN}`, verifyToken })).resolves.toStrictEqual(NOT_SIGNED_IN);
  });

  test("should give exactly the not-signed-in refusal, and not reject, when the verifier throws before it returns", async () => {
    const verifyToken = vi.fn<(token: string) => Promise<unknown>>(() => {
      throw new Error(`invalid signature of ${TOKEN}`);
    });

    await expect(checkSignIn({ authorization: `Bearer ${TOKEN}`, verifyToken })).resolves.toStrictEqual(NOT_SIGNED_IN);
  });
});

describe("checkSignIn with claims that are not a signed-in user's from an email code", () => {
  test.each([
    { claims: "`amr` missing", value: claimsWithout("amr") },
    { claims: "`amr` empty", value: { ...ACCEPTED_CLAIMS, amr: [] } },
    { claims: "`amr` of a password", value: { ...ACCEPTED_CLAIMS, amr: [{ method: "password", timestamp: 1 }] } },
    { claims: "`amr` of OAuth", value: { ...ACCEPTED_CLAIMS, amr: [{ method: "oauth", timestamp: 1 }] } },
    { claims: "`otp` as a string instead of an entry", value: { ...ACCEPTED_CLAIMS, amr: ["otp"] } },
    { claims: "`otp` in another field of the entry", value: { ...ACCEPTED_CLAIMS, amr: [{ provider: "otp" }] } },
    { claims: "`amr` an entry instead of a list", value: { ...ACCEPTED_CLAIMS, amr: { method: "otp" } } },
    { claims: "an anonymous sign-in", value: { ...ACCEPTED_CLAIMS, is_anonymous: true } },
    { claims: "`is_anonymous` a string, not a boolean", value: { ...ACCEPTED_CLAIMS, is_anonymous: "false" } },
    {
      claims: "`amr` with an entry that is not an object beside an `otp` entry",
      value: { ...ACCEPTED_CLAIMS, amr: ["otp", { method: "otp" }] },
    },
    { claims: "`role` missing", value: claimsWithout("role") },
    { claims: "`role` `anon`", value: { ...ACCEPTED_CLAIMS, role: "anon" } },
    { claims: "`role` `service_role`", value: { ...ACCEPTED_CLAIMS, role: "service_role" } },
    { claims: "`email` missing", value: claimsWithout("email") },
    { claims: "`email` empty", value: { ...ACCEPTED_CLAIMS, email: "" } },
    { claims: "`email` not a string", value: { ...ACCEPTED_CLAIMS, email: ["ana@example.com"] } },
    { claims: "`sub` missing", value: claimsWithout("sub") },
    { claims: "`sub` not a string", value: { ...ACCEPTED_CLAIMS, sub: 42 } },
  ])("should give exactly the not-signed-in refusal for $claims", async ({ value }) => {
    const result = await checkSignIn({ authorization: `Bearer ${TOKEN}`, verifyToken: verifierGiving(value) });

    expect(result).toStrictEqual(NOT_SIGNED_IN);
  });
});
