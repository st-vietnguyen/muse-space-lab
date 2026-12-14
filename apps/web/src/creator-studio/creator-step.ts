import { ApiRefusal } from "@musespace/contracts";

import { CreatorStep } from "../enums/index.js";
import type { MeResult } from "./api.js";

/** A renewal of the sign-in that failed, in place of the server's answer (FR-007). */
export const RENEWAL_FAILED = { isRenewalFailed: true } as const;

/** The server's answer to `/me`, or a failed renewal. */
type CreatorResult = MeResult | typeof RENEWAL_FAILED;

// A refusal as not signed in is renewed once (FR-007); one as not invited is shown (FR-004).
const REFUSAL_STEPS = {
  [ApiRefusal.NotSignedIn]: (hasRenewed: boolean) => (hasRenewed ? CreatorStep.SignInAgain : CreatorStep.Renew),
  [ApiRefusal.NotInvited]: () => CreatorStep.Refused,
} as const satisfies Record<ApiRefusal, (hasRenewed: boolean) => CreatorStep>;

/**
 * Spec 009 FR-004, FR-007, FR-008: what the creator area does with `result`, before or after the one renewal it tries.
 */
export const creatorStepOf = ({ result, hasRenewed }: { result: CreatorResult; hasRenewed: boolean }): CreatorStep => {
  if ("isRenewalFailed" in result) return CreatorStep.SignInAgain;
  if ("isUnavailable" in result) return CreatorStep.Unavailable;
  if ("refusal" in result) return REFUSAL_STEPS[result.refusal](hasRenewed);
  return CreatorStep.Show;
};
