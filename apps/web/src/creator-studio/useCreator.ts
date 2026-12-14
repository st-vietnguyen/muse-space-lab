import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";

import type { Session } from "../auth/session.js";
import { CreatorStep } from "../enums/index.js";
import { SIGN_IN_PATH } from "../page.js";
import { meQueryOf } from "./api.js";
import { creatorStepOf, RENEWAL_FAILED } from "./creator-step.js";

// Spec 009 FR-004 to FR-008: the creator area asks the server who is signed in and acts on the step its answer leads
// to (`creatorStepOf`): a refusal as not signed in is renewed once and `/me` asked again; a sign-in that cannot be
// renewed ends on the sign-in page; a refusal as not invited ends the sign-in and stays to say so; an unavailable server
// keeps the sign-in and waits for "Try again".
export const useCreator = (session: Session) => {
  const { data, refetch } = useQuery(meQueryOf(session));
  const [hasRenewed, setHasRenewed] = useState(false);
  const [isRenewalFailed, setIsRenewalFailed] = useState(false);
  const result = isRenewalFailed ? RENEWAL_FAILED : data;
  const step = result === undefined ? undefined : creatorStepOf({ result, hasRenewed });
  const me = data !== undefined && "email" in data ? data : undefined;

  const handleSignOut = async () => {
    await session.signOut();
    location.replace(SIGN_IN_PATH);
  };

  const handleTryAgain = () => void refetch();

  const renew = async () => {
    if ((await session.renew()) === undefined) {
      setIsRenewalFailed(true);
      return;
    }
    // Counted as renewed only once `/me` has answered the renewed sign-in, so its refusal before that is not taken as
    // the second one.
    await refetch();
    setHasRenewed(true);
  };

  // Once per step: the step changes only when `/me` answers differently or the renewal ends.
  const actOn = useEffectEvent((currentStep: CreatorStep) => {
    const stepActions = {
      [CreatorStep.Show]: () => {},
      [CreatorStep.Renew]: renew,
      [CreatorStep.SignInAgain]: handleSignOut,
      [CreatorStep.Refused]: () => session.signOut(),
      [CreatorStep.Unavailable]: () => {},
    } satisfies Record<CreatorStep, () => Promise<void> | void>;
    void stepActions[currentStep]();
  });

  useEffect(() => {
    if (step !== undefined) actOn(step);
  }, [step]);

  return { step, me, handleSignOut, handleTryAgain };
};
