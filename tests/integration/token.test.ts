import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, inject, test, vi } from "vitest";

import { checkSignIn } from "../../apps/api/src/auth/sign-in.js";
import { createTokenVerifier } from "../../apps/api/src/auth/token.js";
import { ApiRefusal } from "../../packages/contracts/src/index.js";
import { claimsOf, codeToken, passwordToken, uniqueEmail } from "./auth-support.js";

// Spec 009 T003: the real token check on the local sign-in service (FR-010, FR-011). A token from an email code is
// accepted; a changed, re-signed, expired or foreign token is refused, and so is a valid password sign-in. A changed
// token whose header sends the check to the sign-in service instead of the local key (no `alg`, `HS256`, or a `kid`
// no key has) is refused there too. Every address is new to the service.

const NOT_SIGNED_IN = { refusal: ApiRefusal.NotSignedIn };

const verifyToken = createTokenVerifier(inject("localSupabase").apiUrl);

const checkToken = (token: string) => checkSignIn({ authorization: `Bearer ${token}`, verifyToken });

const encodePart = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

// The token with its payload's email changed and, when given, its header replaced; the signature is the original's.
function forgedToken({ token, email, header }: { token: string; email: string; header?: Record<string, unknown> }) {
  const [originalHeader = "", , signature = ""] = token.split(".");
  const forgedHeader = header === undefined ? originalHeader : encodePart(header);
  return [forgedHeader, encodePart({ ...claimsOf(token), email }), signature].join(".");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the token check on the local sign-in service", () => {
  test("should accept a code token, with the user id the sign-in service gave and the token's email", async () => {
    const email = uniqueEmail("token-code");
    const { accessToken, userId } = await codeToken(email);

    expect(await checkToken(accessToken)).toStrictEqual({ userId, email });
  });

  test("should refuse a code token whose payload's email is changed", async () => {
    const { accessToken } = await codeToken(uniqueEmail("token-changed"));

    const forged = forgedToken({ token: accessToken, email: uniqueEmail("token-changed-to") });

    expect(await checkToken(forged)).toStrictEqual(NOT_SIGNED_IN);
  });

  test("should refuse a code token with the signature of another code token", async () => {
    const [first, second] = await Promise.all([
      codeToken(uniqueEmail("token-signed-first")),
      codeToken(uniqueEmail("token-signed-second")),
    ]);
    const [header = "", payload = ""] = first.accessToken.split(".");
    const otherSignature = second.accessToken.split(".")[2] ?? "";

    expect(await checkToken([header, payload, otherSignature].join("."))).toStrictEqual(NOT_SIGNED_IN);
  });

  test("should refuse the public key", async () => {
    expect(await checkToken(inject("localSupabase").anonKey)).toStrictEqual(NOT_SIGNED_IN);
  });

  test("should refuse the service role key", async () => {
    expect(await checkToken(inject("localSupabase").serviceRoleKey)).toStrictEqual(NOT_SIGNED_IN);
  });

  test("should refuse a code token once the clock is past its expiry", async () => {
    const { accessToken } = await codeToken(uniqueEmail("token-expired"));
    const { exp } = claimsOf(accessToken);
    if (typeof exp !== "number") throw new Error("The code token has no expiry");

    vi.setSystemTime((exp + 1) * 1000);

    expect(await checkToken(accessToken)).toStrictEqual(NOT_SIGNED_IN);
  });

  test("should verify the password token of a confirmed user and refuse it for its sign-in method", async () => {
    const email = uniqueEmail("token-password");
    const { accessToken } = await passwordToken(email);

    const claims = await verifyToken(accessToken);

    expect(claims).toMatchObject({ email, amr: [expect.objectContaining({ method: "password" })] });
    expect(await checkToken(accessToken)).toStrictEqual(NOT_SIGNED_IN);
  });
});

describe("a changed code token whose header sends the check to the sign-in service", () => {
  test.each([
    { header: "`alg: none` without `kid`", value: { alg: "none", typ: "JWT" } },
    { header: "`alg: HS256` without `kid`", value: { alg: "HS256", typ: "JWT" } },
    { header: "a `kid` no key has", value: { alg: "ES256", kid: randomUUID(), typ: "JWT" } },
  ])("should give no claims for a header with $header", async ({ value }) => {
    const { accessToken } = await codeToken(uniqueEmail("token-header"));

    const forged = forgedToken({ token: accessToken, email: uniqueEmail("token-header-to"), header: value });

    await expect(verifyToken(forged)).resolves.toBeNull();
  });
});
