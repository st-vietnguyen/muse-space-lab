import { type RefObject, useEffect } from "react";

// Spec 004 FR-024, spec 007 FR-021: opens the dialog of `dialogRef` as a modal dialog once, when the component that
// calls the hook is mounted: the page behind is then not operable and not reachable with Tab.
export const useModalDialog = (dialogRef: RefObject<HTMLDialogElement | null>): void => {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, [dialogRef]);
};
