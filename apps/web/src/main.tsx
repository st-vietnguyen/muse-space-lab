import "./i18n.js";
import "./styles.css";

import { lazy, type ReactNode, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";

import { AppPage } from "./enums/index.js";
import { pageOf } from "./page.js";
import { TimingCheck } from "./timing-check/TimingCheck.js";
import { ExhibitionPage } from "./visitor-experience/ExhibitionPage.js";

// Spec 009 FR-009: the creator pages, and the sign-in SDK with them, are loaded only on their own addresses.
const CreatorPages = lazy(async () => ({ default: (await import("./creator-studio/CreatorPages.js")).CreatorPages }));

const PAGES = {
  [AppPage.Visitor]: <ExhibitionPage />,
  [AppPage.TimingCheck]: <TimingCheck />,
  [AppPage.SignIn]: <CreatorPages page={AppPage.SignIn} />,
  [AppPage.Studio]: <CreatorPages page={AppPage.Studio} />,
} satisfies Record<AppPage, ReactNode>;

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Suspense fallback={null}>{PAGES[pageOf(location.pathname)]}</Suspense>
    </StrictMode>,
  );
}
