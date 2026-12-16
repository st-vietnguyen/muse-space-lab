import type { Exhibition } from "@musespace/contracts";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { SaveState } from "../enums/index.js";
import { ConflictNotice } from "./ConflictNotice.js";
import { EXHIBITION_STATUS_KEYS } from "./Dashboard.js";
import { DeleteDialog } from "./DeleteDialog.js";
import { ExhibitionFields } from "./ExhibitionFields.js";
import { exhibitionQueryOf } from "./exhibitions-api.js";
import { SaveStatus } from "./SaveStatus.js";
import { STUDIO_PATH } from "./studio-view.js";
import { UnavailableNotice } from "./UnavailableNotice.js";
import { useAutosave } from "./useAutosave.js";
import { useDeletion } from "./useDeletion.js";

// FR-019: the exhibition was deleted, never existed, or is another creator's.
const ExhibitionGone = () => {
  const { t } = useTranslation();

  return (
    <>
      <p>{t("studio.editor.gone")}</p>
      <a href={STUDIO_PATH}>{t("studio.editor.backToDashboard")}</a>
    </>
  );
};

type EditorFormProps = {
  session: Session;
  exhibition: Exhibition;
  isSignedIn: boolean;
};

// FR-015 to FR-018, FR-022, FR-023: the exhibition's fields, as text, with its status word, saved on their own;
// disabled while a conflict waits for a choice. A draft or unpublished exhibition can be deleted after a confirmation;
// a published one says to unpublish it first.
const EditorForm = ({ session, exhibition, isSignedIn }: EditorFormProps) => {
  const { t } = useTranslation();
  const deletion = useDeletion({ session, exhibition });
  const {
    state,
    exhibitionName,
    isLatestUnavailable,
    handleFieldsChange,
    handleTryAgain,
    handleLoadLatest,
    handleOverwrite,
  } = useAutosave({ session, exhibition, isSignedIn, hasEndedEditing: deletion.hasEndedEditing });
  const isInConflict = state.saveState === SaveState.Conflict;

  if (state.saveState === SaveState.Gone || deletion.isGone) return <ExhibitionGone />;
  return (
    <section>
      <h2>{t("studio.editor.title")}</h2>
      <p>{t(EXHIBITION_STATUS_KEYS[exhibition.status])}</p>
      <fieldset disabled={isInConflict}>
        <ExhibitionFields fields={state.fields} shouldNameMissing isStored onFieldsChange={handleFieldsChange} />
      </fieldset>
      <SaveStatus saveState={state.saveState} canTryAgain={isSignedIn} onTryAgain={handleTryAgain} />
      {isInConflict && (
        <ConflictNotice
          isLatestUnavailable={isLatestUnavailable}
          onLoadLatest={handleLoadLatest}
          onOverwrite={handleOverwrite}
        />
      )}
      {deletion.canDelete ? (
        <button type="button" disabled={deletion.isDeleting} onClick={deletion.handleOpen}>
          {t("studio.delete.open")}
        </button>
      ) : (
        <p>{t("studio.delete.unpublishFirst")}</p>
      )}
      {deletion.isDialogOpen && (
        <DeleteDialog
          title={exhibitionName}
          isDeleting={deletion.isDeleting}
          hasFailed={deletion.hasFailed}
          onDelete={() => void deletion.handleDelete()}
          onClose={deletion.handleClose}
        />
      )}
    </section>
  );
};

type ExhibitionEditorProps = {
  session: Session;
  exhibitionId: string;
  /** Whether the creator area has confirmed the sign-in; the editor stays while it renews it or cannot reach the server. */
  isSignedIn: boolean;
};

// Spec 010 FR-015 to FR-022: the editor at /studio/exhibitions/<id>. Nothing while the exhibition loads or when the
// sign-in is refused, which the creator area shows (FR-020).
export const ExhibitionEditor = ({ session, exhibitionId, isSignedIn }: ExhibitionEditorProps) => {
  const { t } = useTranslation();
  const { data, refetch } = useQuery(exhibitionQueryOf(session, exhibitionId));

  if (data === undefined || "refusal" in data) return null;
  if ("isUnavailable" in data) {
    return <UnavailableNotice message={t("studio.editor.cannotBeLoaded")} onTryAgain={() => void refetch()} />;
  }
  if ("fault" in data) return <ExhibitionGone />;
  return <EditorForm session={session} exhibition={data} isSignedIn={isSignedIn} />;
};
