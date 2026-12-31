import type { Me } from "@musespace/contracts";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { CreatorStep, StudioView } from "../enums/index.js";
import { SIGN_IN_PATH } from "../page.js";
import { AudioPage } from "./AudioPage.js";
import { Dashboard } from "./Dashboard.js";
import { ExhibitionEditor } from "./ExhibitionEditor.js";
import { ImagesPage } from "./ImagesPage.js";
import { NewExhibitionPage } from "./NewExhibitionPage.js";
import { type StudioAddress, studioViewOf } from "./studio-view.js";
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
  address: StudioAddress;
  isSignedIn: boolean;
};

// Specs 010 to 012: the page of each view of the creator area.
const StudioPage = ({ session, address, isSignedIn }: StudioPageProps) => {
  switch (address.view) {
    case StudioView.Dashboard:
      return <Dashboard session={session} />;
    case StudioView.NewExhibition:
      return <NewExhibitionPage session={session} />;
    case StudioView.Exhibition:
      return <ExhibitionEditor session={session} exhibitionId={address.exhibitionId} isSignedIn={isSignedIn} />;
    case StudioView.Images:
      return <ImagesPage session={session} />;
    case StudioView.Audio:
      return <AudioPage session={session} />;
  }
};

type StepViewProps = {
  me: Me | undefined;
  onSignOut: () => Promise<void>;
  onTryAgain: () => void;
};

// What each step shows above the page; a renewal and the way back to the sign-in page show nothing there while they run.
const STEP_VIEWS = {
  [CreatorStep.Show]: ({ me, onSignOut }) => me !== undefined && <SignedIn email={me.email} onSignOut={onSignOut} />,
  [CreatorStep.Renew]: () => null,
  [CreatorStep.SignInAgain]: () => null,
  [CreatorStep.Refused]: () => <Refusal />,
  [CreatorStep.Unavailable]: ({ onTryAgain }) => <Unavailable onTryAgain={onTryAgain} />,
} as const satisfies Record<CreatorStep, (props: StepViewProps) => ReactNode>;

// Whether each step shows the page of the address's view: a creator sees it, and once the creator has seen it, a renewal
// and a server that cannot be reached keep it as it was, so the editor's unsaved changes stay on the page (spec 010
// FR-016). Before that, the page would ask the server with a sign-in that is being renewed.
const STEP_SHOWS_PAGE = {
  [CreatorStep.Show]: () => true,
  [CreatorStep.Renew]: (hasShownCreator) => hasShownCreator,
  [CreatorStep.SignInAgain]: () => false,
  [CreatorStep.Refused]: () => false,
  [CreatorStep.Unavailable]: (hasShownCreator) => hasShownCreator,
} as const satisfies Record<CreatorStep, (hasShownCreator: boolean) => boolean>;

type CreatorAreaProps = {
  session: Session;
};

// Spec 009 FR-002, FR-004 to FR-008: the creator area at /studio and the addresses of its views (spec 010 FR-013): the
// signed-in header, then the view's page.
export const CreatorArea = ({ session }: CreatorAreaProps) => {
  const { t } = useTranslation();
  const { step, me, hasShownCreator, handleSignOut, handleTryAgain } = useCreator(session);
  const address = studioViewOf(location.pathname);

  return (
    <main>
      <h1>{t("studio.title")}</h1>
      {step !== undefined && STEP_VIEWS[step]({ me, onSignOut: handleSignOut, onTryAgain: handleTryAgain })}
      {step !== undefined && address !== undefined && STEP_SHOWS_PAGE[step](hasShownCreator) && (
        <StudioPage session={session} address={address} isSignedIn={step === CreatorStep.Show} />
      )}
    </main>
  );
};
