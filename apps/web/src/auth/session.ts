import { SignInMessage } from "../enums/index.js";
import { authConnection } from "./auth-client.js";

/** The website's sign-in as codes and strings, so no type of the SDK leaves `auth/` (plan, "The website"). */
export type Session = {
  /** The server's address, which the creator pages ask with the access token. */
  apiUrl: string;
  /** Asks the sign-in service to send a code to `email`, making the user on a first code (FR-001). */
  sendCode: (email: string) => Promise<SignInMessage.CodeSent | SignInMessage.CodeNotSent>;
  /** The access token of a right code; undefined for a wrong or expired one (FR-003). */
  verifyCode: (email: string, code: string) => Promise<string | undefined>;
  /** The access token of the session kept in this browser; undefined without one. */
  accessToken: () => Promise<string | undefined>;
  /** The access token of the renewed session; undefined when the session cannot be renewed (FR-007). */
  renew: () => Promise<string | undefined>;
  /** Ends the session in this browser only (FR-004, FR-006). */
  signOut: () => Promise<void>;
};

const sessionOf = ({ client, apiUrl }: NonNullable<typeof authConnection>): Session => ({
  apiUrl,
  sendCode: async (email) => {
    const { error } = await client.signInWithOtp({ email, options: { shouldCreateUser: true } });
    return error === null ? SignInMessage.CodeSent : SignInMessage.CodeNotSent;
  },
  verifyCode: async (email, code) =>
    (await client.verifyOtp({ email, token: code, type: "email" })).data.session?.access_token,
  accessToken: async () => (await client.getSession()).data.session?.access_token,
  renew: async () => (await client.refreshSession()).data.session?.access_token,
  signOut: async () => {
    await client.signOut({ scope: "local" });
  },
});

/** The sign-in, or null when the website was built without the sign-in settings (FR-021). */
export const session = authConnection === null ? null : sessionOf(authConnection);
