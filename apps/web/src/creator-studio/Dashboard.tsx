import { ExhibitionStatus, type ExhibitionSummary } from "@musespace/contracts";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { exhibitionsQueryOf } from "./exhibitions-api.js";
import { exhibitionPathOf, NEW_EXHIBITION_PATH } from "./studio-view.js";

const STATUS_KEYS = {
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
              <a href={exhibitionPathOf(id)}>{title}</a> <span>{t(STATUS_KEYS[status])}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("studio.dashboard.empty")}</p>
      )}
    </>
  );
};

type ListUnavailableProps = {
  onTryAgain: () => void;
};

// FR-020: the list cannot be loaded; "Try again" asks for it again.
const ListUnavailable = ({ onTryAgain }: ListUnavailableProps) => {
  const { t } = useTranslation();

  return (
    <>
      <p role="alert">{t("studio.dashboard.cannotBeLoaded")}</p>
      <button type="button" onClick={onTryAgain}>
        {t("studio.tryAgain")}
      </button>
    </>
  );
};

type DashboardProps = {
  session: Session;
};

// Spec 010 FR-013: the dashboard at /studio. Nothing while the list loads or when the sign-in is refused, which the
// creator area shows (FR-020).
export const Dashboard = ({ session }: DashboardProps) => {
  const { t } = useTranslation();
  const { data, refetch } = useQuery(exhibitionsQueryOf(session));

  if (data === undefined || "refusal" in data) return null;
  return (
    <section>
      <h2>{t("studio.dashboard.title")}</h2>
      {Array.isArray(data) ? (
        <ExhibitionList exhibitions={data} />
      ) : (
        <ListUnavailable onTryAgain={() => void refetch()} />
      )}
    </section>
  );
};
