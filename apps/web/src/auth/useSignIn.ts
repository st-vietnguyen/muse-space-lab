import { ApiRefusal } from "@musespace/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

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
  // A code is checked once at a time: a second submit while the first runs would end as a wrong code (FR-003) and
  // could replace the refusal of FR-004.
  const isCheckingCodeRef = useRef(false);

  const handleSendCode = async () => {
    const answer = await session.sendCode(email);
    setMessage(answer);
    if (answer === SignInMessage.CodeSent) setStep(SignInStep.Code);
  };

  const handleUseAnotherEmail = () => {
    setStep(SignInStep.Email);
    setCode("");
    setMessage(null);
  };

  const checkCode = async () => {
    const token = await session.verifyCode(email, code);
    setCode("");
    if (token === undefined) {
      setMessage(SignInMessage.WrongCode);
      return;
    }
    const me = await queryClient.fetchQuery(meQueryOf(session));
    if ("refusal" in me && me.refusal === ApiRefusal.NotInvited) {
      await session.signOut();
      setStep(SignInStep.Email);
      setMessage(SignInMessage.NotInvited);
      return;
    }
    location.replace(STUDIO_PATH);
  };

  const handleSignIn = async () => {
    if (isCheckingCodeRef.current) return;
    isCheckingCodeRef.current = true;
    try {
      await checkCode();
    } finally {
      isCheckingCodeRef.current = false;
    }
  };

  useEffect(() => {
    void session.accessToken().then((token) => {
      if (token !== undefined) location.replace(STUDIO_PATH);
    });
  }, [session]);

  return { step, email, setEmail, code, setCode, message, handleSendCode, handleUseAnotherEmail, handleSignIn };
};
