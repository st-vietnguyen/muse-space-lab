import type { Me } from "@musespace/contracts";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { CreatorStep } from "../enums/index.js";
import { SIGN_IN_PATH } from "../page.js";
import { useCreator } from "./useCreator.js";

type SignedInProps = {
  email: string;
  onSignOut: () => Promise<void>;
};

// Spec 009 FR-002, FR-006: the email the server says is signed in, and the sign-out.
const SignedIn = ({ email, onSignOut }: SignedInProps) => {
  const { t } = useTranslation();

  return (
    <>
      <p>{t("studio.signedInAs", { email })}</p>
      <button type="button" onClick={() => void onSignOut()}>
        {t("studio.signOut")}
      </button>
    </>
  );
};

// Spec 009 FR-004: the email is no longer invited; the sign-in has ended.
const Refusal = () => {
  const { t } = useTranslation();

  return (
    <>
      <p role="alert">{t("signIn.notInvited")}</p>
      <a href={SIGN_IN_PATH}>{t("studio.backToSignIn")}</a>
    </>
  );
};

type UnavailableProps = {
  onTryAgain: () => void;
};

// Spec 009 FR-008: the server cannot be reached or answered an error; the sign-in is kept.
const Unavailable = ({ onTryAgain }: UnavailableProps) => {
  const { t } = useTranslation();

  return (
    <>
      <p role="alert">{t("studio.cannotBeLoaded")}</p>
      <button type="button" onClick={onTryAgain}>
        {t("studio.tryAgain")}
      </button>
    </>
  );
};

type StepViewProps = {
  me: Me | undefined;
  onSignOut: () => Promise<void>;
  onTryAgain: () => void;
};

// What each step shows; a renewal and the way back to the sign-in page show nothing while they run.
const STEP_VIEWS = {
  [CreatorStep.Show]: ({ me, onSignOut }) => me !== undefined && <SignedIn email={me.email} onSignOut={onSignOut} />,
  [CreatorStep.Renew]: () => null,
  [CreatorStep.SignInAgain]: () => null,
  [CreatorStep.Refused]: () => <Refusal />,
  [CreatorStep.Unavailable]: ({ onTryAgain }) => <Unavailable onTryAgain={onTryAgain} />,
} as const satisfies Record<CreatorStep, (props: StepViewProps) => ReactNode>;

type CreatorAreaProps = {
  session: Session;
};

// Spec 009 FR-002, FR-004 to FR-008: the creator area at /studio.
export const CreatorArea = ({ session }: CreatorAreaProps) => {
  const { t } = useTranslation();
  const { step, me, handleSignOut, handleTryAgain } = useCreator(session);

  return (
    <main>
      <h1>{t("studio.title")}</h1>
      {step !== undefined && STEP_VIEWS[step]({ me, onSignOut: handleSignOut, onTryAgain: handleTryAgain })}
    </main>
  );
};
