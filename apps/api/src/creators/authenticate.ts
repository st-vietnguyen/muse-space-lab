import { ApiRefusal, type Me } from "@musespace/contracts";

import { checkSignIn, type SignInRefusal, type VerifyToken } from "../auth/sign-in.js";
import type { creatorStore } from "./creators.js";
import { emailSchema } from "./email.js";

type CreatorChecks = Pick<ReturnType<typeof creatorStore>, "isInvited" | "recordCreator">;

/**
 * A request's creator (FR-012, FR-013): the sign-in, then the invitation list, then the creator record, whose stored
 * role is the creator's (HLD §9.3). An email `emailSchema` refuses cannot be on the list, so it is not invited.
 */
export const authenticate =
  ({ verifyToken, store }: { verifyToken: VerifyToken; store: CreatorChecks }) =>
  async (authorization: string | undefined): Promise<Me | SignInRefusal> => {
    const signIn = await checkSignIn({ authorization, verifyToken });
    if ("refusal" in signIn) return signIn;
    const isInvited = emailSchema.safeParse(signIn.email).success && (await store.isInvited(signIn.email));
    if (!isInvited) return { refusal: ApiRefusal.NotInvited };
    return { ...signIn, role: await store.recordCreator(signIn.userId) };
  };
