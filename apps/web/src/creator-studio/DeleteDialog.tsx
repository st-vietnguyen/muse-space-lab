import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { useModalDialog } from "../ui/useModalDialog.js";

type DeleteDialogProps = {
  title: string;
  /** Whether the delete is on its way: "Delete" waits for its answer. */
  isDeleting: boolean;
  /** Whether the last delete could not be done right now; "Delete" tries again (FR-020). */
  hasFailed: boolean;
  onDelete: () => void;
  onClose: () => void;
};

// Spec 010 FR-022, FR-023: the confirmation of a delete, a modal dialog that names the exhibition's title as text.
// "Cancel" and Escape close it; `onClose` follows. "Cancel" comes first, so the dialog opens with the focus on it, not on
// the delete, which cannot be undone.
export const DeleteDialog = ({ title, isDeleting, hasFailed, onDelete, onClose }: DeleteDialogProps) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const questionId = useId();
  useModalDialog(dialogRef);

  return (
    <dialog ref={dialogRef} aria-labelledby={questionId} onClose={onClose}>
      <p id={questionId}>{t("studio.delete.question", { title })}</p>
      {hasFailed && <p role="alert">{t("studio.delete.cannotDeleteNow")}</p>}
      <button type="button" onClick={() => dialogRef.current?.close()}>
        {t("studio.delete.cancel")}
      </button>
      <button type="button" disabled={isDeleting} onClick={onDelete}>
        {t("studio.delete.delete")}
      </button>
    </dialog>
  );
};
