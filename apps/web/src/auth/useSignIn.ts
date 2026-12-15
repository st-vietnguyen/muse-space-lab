import { ApiRefusal } from "@musespace/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { meQueryOf } from "../creator-studio/api.js";
import { SignInMessage, SignInStep } from "../enums/index.js";
import { STUDIO_PATH } from "../page.js";
import { createPageState } from "./page-state.js";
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
  // Changes with the step and the email: an answer applies only to the page state it was asked from.
  const [pageState] = useState(createPageState);

  const moveTo = (nextStep: SignInStep) => {
    if (nextStep === step) return;
    pageState.change();
    setStep(nextStep);
  };

  const handleEmailChange = (nextEmail: string) => {
    pageState.change();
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

  const handleSendCode = () => pageState.runSend(sendCode);
  const handleSignIn = () => pageState.runCheck(checkCode);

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
