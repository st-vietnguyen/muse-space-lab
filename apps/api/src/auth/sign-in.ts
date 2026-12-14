import { ApiRefusal, type Me } from "@musespace/contracts";
import { z } from "zod";

/** Checks a token and gives its claims, or null when it is refused. */
export type VerifyToken = (token: string) => Promise<unknown>;
type SignedIn = Omit<Me, "role">;
export type SignInRefusal = { refusal: ApiRefusal };

// Exactly `Bearer <token>`: one space, a non-empty token without white space.
const BEARER_HEADER = /^Bearer (\S+)$/;
// The sign-in service's own codes: the role of a signed-in user, the method of a sign-in by an email one-time code.
const SIGNED_IN_ROLE = "authenticated";
const EMAIL_CODE_METHOD = "otp";

// The claims of a signed-in user from an email one-time code, with an email (FR-011). Anything else is refused.
const signedInClaimsSchema = z.object({
  role: z.literal(SIGNED_IN_ROLE),
  sub: z.string(),
  email: z.string().min(1),
  is_anonymous: z.literal(false).optional(),
  amr: z
    .array(z.object({ method: z.string() }))
    .refine((entries) => entries.some((entry) => entry.method === EMAIL_CODE_METHOD)),
});

// The verifier's answer; one that throws or rejects refuses the token like null.
const verifiedClaims = async (verifyToken: VerifyToken, token: string) => {
  try {
    return await verifyToken(token);
  } catch {
    return null;
  }
};

/**
 * The sign-in a request carries (FR-010, FR-011): the user id and the email, or the not-signed-in refusal, which never
 * says which check failed (FR-015).
 */
export const checkSignIn = async ({
  authorization,
  verifyToken,
}: {
  authorization: string | undefined;
  verifyToken: VerifyToken;
}): Promise<SignedIn | SignInRefusal> => {
  const token = BEARER_HEADER.exec(authorization ?? "")?.[1];
  const claims = token === undefined ? null : await verifiedClaims(verifyToken, token);
  const parsed = signedInClaimsSchema.safeParse(claims);
  return parsed.success ? { userId: parsed.data.sub, email: parsed.data.email } : { refusal: ApiRefusal.NotSignedIn };
};
