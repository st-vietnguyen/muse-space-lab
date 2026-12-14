import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { session } from "../auth/session.js";
import { SignInPage } from "../auth/SignInPage.js";
import { AppPage } from "../enums/index.js";
import { CreatorArea } from "./CreatorArea.js";

type CreatorPagesProps = {
  page: AppPage.SignIn | AppPage.Studio;
};

// One client for the creator pages' server data; the creator area's renewal is the only retry (plan, "The website").
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

// Spec 009: the sign-in page and the creator area, loaded only on their own addresses (FR-009). Without the sign-in
// settings, both say that sign-in is not available (FR-021).
export const CreatorPages = ({ page }: CreatorPagesProps) => {
  const { t } = useTranslation();

  if (session === null) {
    return (
      <main>
        <p>{t("creatorPages.notAvailable")}</p>
      </main>
    );
  }
  return (
    <QueryClientProvider client={queryClient}>
      {page === AppPage.SignIn ? <SignInPage session={session} /> : <CreatorArea session={session} />}
    </QueryClientProvider>
  );
};
