import { AuthClient } from "@supabase/auth-js";

/**
 * The check of a token's signature and expiry (FR-010, FR-011). `getClaims` checks an ES256 token locally with the
 * sign-in service's public keys (cached by the client) and asks the service (`getUser`) for any other; the claims, or
 * null when the token is refused. An exception is left to `checkSignIn`, which refuses on it.
 */
export const createTokenVerifier = (supabaseUrl: string) => {
  const client = new AuthClient({
    url: `${supabaseUrl}/auth/v1`,
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  });
  return async (token: string) => (await client.getClaims(token)).data?.claims ?? null;
};
