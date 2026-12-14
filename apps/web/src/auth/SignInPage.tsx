import { type FormEvent, type Ref, useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { SignInMessage, SignInStep } from "../enums/index.js";
import type { Session } from "./session.js";
import { useSignIn } from "./useSignIn.js";

// The sign-in service sends a code of 6 digits (spec 009 FR-001).
const CODE_LENGTH = 6;

// Each message's text, and whether it is an error, announced as an alert; the others are announced as a status.
const MESSAGES = {
  [SignInMessage.CodeSent]: { key: "signIn.codeSent", isAlert: false },
  [SignInMessage.CodeNotSent]: { key: "signIn.codeNotSent", isAlert: true },
  [SignInMessage.WrongCode]: { key: "signIn.wrongCode", isAlert: true },
  [SignInMessage.NotInvited]: { key: "signIn.notInvited", isAlert: true },
} as const satisfies Record<SignInMessage, { key: string; isAlert: boolean }>;

type EmailFormProps = {
  email: string;
  fieldRef: Ref<HTMLInputElement>;
  onEmailChange: (email: string) => void;
  onSendCode: () => Promise<void>;
};

const EmailForm = ({ email, fieldRef, onEmailChange, onSendCode }: EmailFormProps) => {
  const { t } = useTranslation();
  const emailId = useId();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void onSendCode();
  };

  return (
    <form onSubmit={handleSubmit}>
      <label htmlFor={emailId}>{t("signIn.email")}</label>
      <input
        ref={fieldRef}
        id={emailId}
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(event) => onEmailChange(event.target.value)}
      />
      <button type="submit">{t("signIn.sendCode")}</button>
    </form>
  );
};

type CodeFormProps = {
  code: string;
  fieldRef: Ref<HTMLInputElement>;
  onCodeChange: (code: string) => void;
  onSignIn: () => Promise<void>;
  onSendCode: () => Promise<void>;
  onUseAnotherEmail: () => void;
};

const CodeForm = ({ code, fieldRef, onCodeChange, onSignIn, onSendCode, onUseAnotherEmail }: CodeFormProps) => {
  const { t } = useTranslation();
  const codeId = useId();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void onSignIn();
  };

  return (
    <>
      <form onSubmit={handleSubmit}>
        <label htmlFor={codeId}>{t("signIn.code")}</label>
        <input
          ref={fieldRef}
          id={codeId}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern={`[0-9]{${CODE_LENGTH}}`}
          maxLength={CODE_LENGTH}
          required
          value={code}
          onChange={(event) => onCodeChange(event.target.value)}
        />
        <button type="submit">{t("signIn.signIn")}</button>
      </form>
      <button type="button" onClick={() => void onSendCode()}>
        {t("signIn.sendNewCode")}
      </button>
      <button type="button" onClick={onUseAnotherEmail}>
        {t("signIn.useAnotherEmail")}
      </button>
    </>
  );
};

type SignInPageProps = {
  session: Session;
};

// Spec 009 FR-001 to FR-005: the email step, then the code step, with the page's messages.
export const SignInPage = ({ session }: SignInPageProps) => {
  const { t } = useTranslation();
  const {
    step,
    email,
    handleEmailChange,
    code,
    setCode,
    message,
    handleSendCode,
    handleUseAnotherEmail,
    handleSignIn,
  } = useSignIn(session);
  // The field of the step shown, and the step it was last focused for.
  const fieldRef = useRef<HTMLInputElement>(null);
  const focusedStepRef = useRef(step);
  const shownMessage = message === null ? null : MESSAGES[message];

  // When the step changes, its controls replace the focused one: the focus goes to the new step's field, not to the
  // page. The first step keeps the page's own focus.
  useEffect(() => {
    if (focusedStepRef.current === step) return;
    focusedStepRef.current = step;
    fieldRef.current?.focus();
  }, [step]);

  return (
    <main>
      <h1>{t("signIn.title")}</h1>
      {step === SignInStep.Email ? (
        <EmailForm email={email} fieldRef={fieldRef} onEmailChange={handleEmailChange} onSendCode={handleSendCode} />
      ) : (
        <CodeForm
          code={code}
          fieldRef={fieldRef}
          onCodeChange={setCode}
          onSignIn={handleSignIn}
          onSendCode={handleSendCode}
          onUseAnotherEmail={handleUseAnotherEmail}
        />
      )}
      <p role="status">{shownMessage?.isAlert === false && t(shownMessage.key)}</p>
      <p role="alert">{shownMessage?.isAlert === true && t(shownMessage.key)}</p>
    </main>
  );
};
