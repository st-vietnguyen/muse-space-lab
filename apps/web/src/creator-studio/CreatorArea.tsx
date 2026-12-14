import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { meQueryOf } from "./api.js";

type CreatorAreaProps = {
  session: Session;
};

// Spec 009 FR-002: the creator area shows the email the server says is signed in.
export const CreatorArea = ({ session }: CreatorAreaProps) => {
  const { t } = useTranslation();
  const { data: me } = useQuery(meQueryOf(session));

  return (
    <main>
      <h1>{t("studio.title")}</h1>
      {me !== undefined && "email" in me && <p>{t("studio.signedInAs", { email: me.email })}</p>}
    </main>
  );
};
