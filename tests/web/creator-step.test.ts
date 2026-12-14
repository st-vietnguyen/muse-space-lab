import { describe, expect, test } from "vitest";

import { creatorStepOf } from "../../apps/web/src/creator-studio/creator-step.js";
import { CreatorStep } from "../../apps/web/src/enums/index.js";
import { ApiRefusal, Role } from "../../packages/contracts/src/index.js";

// Spec 009 FR-004, FR-007, FR-008 (plan, "The website"): what the creator area does with the server's answer to `/me`.
// A creator is shown; a refusal as not signed in is renewed once, and signed in again when it comes back after the
// renewal or the renewal fails; a refusal as not invited is shown as such; no usable answer is "cannot be loaded" with
// "Try again". The `result` is `fetchMe`'s (tests/web/api.test.ts); shape decided by the tests: a failed renewal is
// passed as the result `{ isRenewalFailed: true }`, next to `fetchMe`'s `{ isUnavailable: true }`.

const ME = { userId: "6f1c2a3b-0d4e-4f5a-8b6c-7d8e9f0a1b2c", email: "ana@example.com", role: Role.Creator };
const NOT_SIGNED_IN = { refusal: ApiRefusal.NotSignedIn };
const NOT_INVITED = { refusal: ApiRefusal.NotInvited };
const UNAVAILABLE = { isUnavailable: true } as const;
const RENEWAL_FAILED = { isRenewalFailed: true } as const;

/** Before the renewal (`false`) and after it (`true`). */
const RENEWAL_STATES = [false, true];

describe("creatorStepOf", () => {
  test.each(RENEWAL_STATES)("should show a creator (renewed: %s)", (hasRenewed) => {
    expect(creatorStepOf({ result: ME, hasRenewed })).toBe(CreatorStep.Show);
  });

  test("should renew a sign-in refused as not signed in before any renewal", () => {
    expect(creatorStepOf({ result: NOT_SIGNED_IN, hasRenewed: false })).toBe(CreatorStep.Renew);
  });

  test("should sign in again when the sign-in is refused as not signed in after the renewal", () => {
    expect(creatorStepOf({ result: NOT_SIGNED_IN, hasRenewed: true })).toBe(CreatorStep.SignInAgain);
  });

  test.each(RENEWAL_STATES)("should sign in again when the renewal failed (renewed: %s)", (hasRenewed) => {
    expect(creatorStepOf({ result: RENEWAL_FAILED, hasRenewed })).toBe(CreatorStep.SignInAgain);
  });

  test.each(RENEWAL_STATES)("should show the refusal of an email not invited (renewed: %s)", (hasRenewed) => {
    expect(creatorStepOf({ result: NOT_INVITED, hasRenewed })).toBe(CreatorStep.Refused);
  });

  test.each(RENEWAL_STATES)(
    "should say the creator area cannot be loaded when unavailable (renewed: %s)",
    (hasRenewed) => {
      expect(creatorStepOf({ result: UNAVAILABLE, hasRenewed })).toBe(CreatorStep.Unavailable);
    },
  );
});
