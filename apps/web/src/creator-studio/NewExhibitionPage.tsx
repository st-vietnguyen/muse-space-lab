import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { CreationFailure } from "../enums/index.js";
import { ExhibitionFields } from "./ExhibitionFields.js";
import { useNewExhibition } from "./useNewExhibition.js";

type NewExhibitionPageProps = {
  session: Session;
};

const FAILURE_KEYS = {
  [CreationFailure.Unavailable]: "studio.newExhibition.failed",
  [CreationFailure.Invalid]: "studio.newExhibition.refused",
} as const satisfies Record<CreationFailure, string>;

// Spec 010 FR-014, FR-020: the creation form at /studio/new.
export const NewExhibitionPage = ({ session }: NewExhibitionPageProps) => {
  const { t } = useTranslation();
  const { fields, isSubmitted, isCreating, failure, setFields, handleSubmit } = useNewExhibition(session);

  return (
    <form noValidate onSubmit={handleSubmit}>
      <h2>{t("studio.newExhibition.title")}</h2>
      <ExhibitionFields fields={fields} shouldNameMissing={isSubmitted} onFieldsChange={setFields} />
      {failure !== undefined && <p role="alert">{t(FAILURE_KEYS[failure])}</p>}
      <button type="submit" disabled={isCreating}>
        {t("studio.newExhibition.create")}
      </button>
    </form>
  );
};
