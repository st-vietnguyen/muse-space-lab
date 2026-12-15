import type { Me } from "@musespace/contracts";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { CreatorStep, StudioView } from "../enums/index.js";
import { SIGN_IN_PATH } from "../page.js";
import { Dashboard } from "./Dashboard.js";
import { NewExhibitionPage } from "./NewExhibitionPage.js";
import { studioViewOf } from "./studio-view.js";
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
      <p role="alert">{t("studio.notInvited")}</p>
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

type StudioPageProps = {
  session: Session;
};

// Spec 010: the page of each view of the creator area. The editor's is not built yet: its address shows the header only.
const STUDIO_PAGES = {
  [StudioView.Dashboard]: ({ session }) => <Dashboard session={session} />,
  [StudioView.NewExhibition]: ({ session }) => <NewExhibitionPage session={session} />,
  [StudioView.Exhibition]: () => null,
} as const satisfies Record<StudioView, (props: StudioPageProps) => ReactNode>;

type StepViewProps = {
  me: Me | undefined;
  session: Session;
  view: StudioView | undefined;
  onSignOut: () => Promise<void>;
  onTryAgain: () => void;
};

// What each step shows; a renewal and the way back to the sign-in page show nothing while they run. A creator sees the
// signed-in header, then the page of the address's view.
const STEP_VIEWS = {
  [CreatorStep.Show]: ({ me, session, view, onSignOut }) =>
    me !== undefined && (
      <>
        <SignedIn email={me.email} onSignOut={onSignOut} />
        {view !== undefined && STUDIO_PAGES[view]({ session })}
      </>
    ),
  [CreatorStep.Renew]: () => null,
  [CreatorStep.SignInAgain]: () => null,
  [CreatorStep.Refused]: () => <Refusal />,
  [CreatorStep.Unavailable]: ({ onTryAgain }) => <Unavailable onTryAgain={onTryAgain} />,
} as const satisfies Record<CreatorStep, (props: StepViewProps) => ReactNode>;

type CreatorAreaProps = {
  session: Session;
};

// Spec 009 FR-002, FR-004 to FR-008: the creator area at /studio and the addresses of its views (spec 010 FR-013).
export const CreatorArea = ({ session }: CreatorAreaProps) => {
  const { t } = useTranslation();
  const { step, me, handleSignOut, handleTryAgain } = useCreator(session);
  const view = studioViewOf(location.pathname)?.view;

  return (
    <main>
      <h1>{t("studio.title")}</h1>
      {step !== undefined &&
        STEP_VIEWS[step]({ me, session, view, onSignOut: handleSignOut, onTryAgain: handleTryAgain })}
    </main>
  );
};
