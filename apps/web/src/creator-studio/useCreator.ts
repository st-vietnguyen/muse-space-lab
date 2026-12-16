import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";

import type { Session } from "../auth/session.js";
import { CreatorStep } from "../enums/index.js";
import { SIGN_IN_PATH } from "../page.js";
import { meQueryOf } from "./api.js";
import { creatorStepOf, RENEWAL_FAILED } from "./creator-step.js";

/** Whether a query's data is a refusal of the sign-in. */
const isRefusal = (data: unknown) => typeof data === "object" && data !== null && "refusal" in data;

// Spec 009 FR-004 to FR-008: the creator area asks the server who is signed in and acts on the step its answer leads
// to (`creatorStepOf`): a refusal as not signed in is renewed once and `/me` asked again, with every other request the
// old sign-in was refused (spec 010 FR-020), and once `/me` answers the creator again, a later refusal is renewed once
// too (once per refusal, the owner's answer in notes.md); a sign-in that cannot be renewed ends on the sign-in page; a
// refusal as not invited ends the sign-in and stays to say so; an unavailable server keeps the sign-in and waits for
// "Try again".
export const useCreator = (session: Session) => {
  const queryClient = useQueryClient();
  const { data, refetch } = useQuery(meQueryOf(session));
  const [hasRenewed, setHasRenewed] = useState(false);
  const [isRenewalFailed, setIsRenewalFailed] = useState(false);
  // Whether the creator has been shown; a renewal after that keeps the page shown (spec 010 FR-016).
  const [hasShownCreator, setHasShownCreator] = useState(false);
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
    // the second one. The pages kept on during the renewal get the data they were refused.
    await queryClient.invalidateQueries({ predicate: ({ state }) => isRefusal(state.data) });
    setHasRenewed(true);
  };

  // Once per step: the step changes only when `/me` answers differently or the renewal ends.
  const actOn = useEffectEvent((currentStep: CreatorStep) => {
    const stepActions = {
      // After the renewal has counted itself as done: TanStack Query tells the page of `/me`'s answer in a later task.
      [CreatorStep.Show]: () => {
        setHasShownCreator(true);
        setHasRenewed(false);
      },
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

  return { step, me, hasShownCreator, handleSignOut, handleTryAgain };
};
