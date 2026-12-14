import { ApiRefusal } from "@musespace/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState } from "react";

import { meQueryOf } from "../creator-studio/api.js";
import { SignInMessage, SignInStep } from "../enums/index.js";
import { STUDIO_PATH } from "../page.js";
import type { Session } from "./session.js";

// Spec 009 FR-001 to FR-005: the sign-in page's steps. A code is asked for any valid email and answered the same way
// (FR-001); a right code asks the server who is signed in, and only its refusal of the email as not invited keeps the
// person here, signed out (FR-004); anything else is the creator area's to show (FR-002, T007). A session kept in this
// browser goes to the creator area at once (FR-005).
export const useSignIn = (session: Session) => {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(SignInStep.Email);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<SignInMessage | null>(null);
  // Counts the changes of the step and of the email: an answer applies only to the page state it was asked from.
  const pageStateRef = useRef(0);
  // The page state a code request, or a check of a code, runs for; null while none runs.
  const sendingForRef = useRef<number | null>(null);
  const checkingForRef = useRef<number | null>(null);

  const changePageState = () => {
    pageStateRef.current += 1;
  };

  const moveTo = (nextStep: SignInStep) => {
    if (nextStep === step) return;
    changePageState();
    setStep(nextStep);
  };

  /**
   * Runs `work` for the page state of now. A call while the same work runs for the same state does nothing, as it
   * would ask the same again: its answer could replace the first one's, as the service's refusal of a code asked too
   * soon would (FR-001), or end a right code as wrong (FR-003). `work` gets `isCurrent`, which says whether the page
   * is still in that state, so an answer that comes after the step or the email changed applies to nothing.
   */
  const onceForPageState =
    (runningForRef: RefObject<number | null>, work: (isCurrent: () => boolean) => Promise<void>) => async () => {
      const startedFor = pageStateRef.current;
      if (runningForRef.current === startedFor) return;
      runningForRef.current = startedFor;
      try {
        await work(() => pageStateRef.current === startedFor);
      } finally {
        if (runningForRef.current === startedFor) runningForRef.current = null;
      }
    };

  const handleEmailChange = (nextEmail: string) => {
    changePageState();
    setEmail(nextEmail);
  };

  const handleUseAnotherEmail = () => {
    moveTo(SignInStep.Email);
    setCode("");
    setMessage(null);
  };

  const sendCode = async (isCurrent: () => boolean) => {
    const answer = await session.sendCode(email);
    if (!isCurrent()) return;
    setMessage(answer);
    if (answer === SignInMessage.CodeSent) moveTo(SignInStep.Code);
  };

  // A right code signs in even after the person moved on: the sign-in page sends a signed-in person to the creator
  // area (FR-005). The refusal of FR-004 always ends the sign-in; it is shown only where the code was entered.
  const checkCode = async (isCurrent: () => boolean) => {
    const token = await session.verifyCode(email, code);
    if (token === undefined) {
      if (!isCurrent()) return;
      setCode("");
      setMessage(SignInMessage.WrongCode);
      return;
    }
    const me = await queryClient.fetchQuery(meQueryOf(session));
    if (!("refusal" in me && me.refusal === ApiRefusal.NotInvited)) {
      location.replace(STUDIO_PATH);
      return;
    }
    await session.signOut();
    if (!isCurrent()) return;
    setCode("");
    moveTo(SignInStep.Email);
    setMessage(SignInMessage.NotInvited);
  };

  const handleSendCode = onceForPageState(sendingForRef, sendCode);
  const handleSignIn = onceForPageState(checkingForRef, checkCode);

  useEffect(() => {
    void session.accessToken().then((token) => {
      if (token !== undefined) location.replace(STUDIO_PATH);
    });
  }, [session]);

  return {
    step,
    email,
    handleEmailChange,
    code,
    setCode,
    message,
    handleSendCode,
    handleUseAnotherEmail,
    handleSignIn,
  };
};
