import { ExhibitionStatus, type ExhibitionSummary } from "@musespace/contracts";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { exhibitionsQueryOf } from "./exhibitions-api.js";
import { AUDIO_PATH, exhibitionPathOf, IMAGES_PATH, NEW_EXHIBITION_PATH } from "./studio-view.js";
import { UnavailableNotice } from "./UnavailableNotice.js";

/** The word for each status of an exhibition (FR-013, FR-015). */
export const EXHIBITION_STATUS_KEYS = {
  [ExhibitionStatus.Draft]: "exhibitionStatus.draft",
  [ExhibitionStatus.Published]: "exhibitionStatus.published",
  [ExhibitionStatus.Unpublished]: "exhibitionStatus.unpublished",
} as const satisfies Record<ExhibitionStatus, string>;

type ExhibitionListProps = {
  exhibitions: ExhibitionSummary[];
};

// FR-013, FR-014, FR-023: each exhibition with a link to its editor holding its title, as text, and its status word.
const ExhibitionList = ({ exhibitions }: ExhibitionListProps) => {
  const { t } = useTranslation();

  return (
    <>
      <a href={NEW_EXHIBITION_PATH}>{t("studio.dashboard.newExhibition")}</a>
      {exhibitions.length > 0 ? (
        <ul>
          {exhibitions.map(({ id, title, status }) => (
            <li key={id}>
              <a href={exhibitionPathOf(id)}>{title}</a> <span>{t(EXHIBITION_STATUS_KEYS[status])}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("studio.dashboard.empty")}</p>
      )}
    </>
  );
};

type DashboardProps = {
  session: Session;
};

// Spec 010 FR-013: the dashboard at /studio, with links to the images page (spec 011 FR-018) and the narration page
// (spec 012 FR-018). Nothing while the list loads or when the sign-in is refused, which the creator area shows
// (FR-020).
export const Dashboard = ({ session }: DashboardProps) => {
  const { t } = useTranslation();
  const { data, refetch } = useQuery(exhibitionsQueryOf(session));

  if (data === undefined || "refusal" in data) return null;
  return (
    <section>
      <h2>{t("studio.dashboard.title")}</h2>
      <a href={IMAGES_PATH}>{t("studio.dashboard.images")}</a> <a href={AUDIO_PATH}>{t("studio.dashboard.audio")}</a>
      {Array.isArray(data) ? (
        <ExhibitionList exhibitions={data} />
      ) : (
        <UnavailableNotice message={t("studio.dashboard.cannotBeLoaded")} onTryAgain={() => void refetch()} />
      )}
    </section>
  );
};
