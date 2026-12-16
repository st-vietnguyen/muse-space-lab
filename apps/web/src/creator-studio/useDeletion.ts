import { type Exhibition, ExhibitionFault, ExhibitionStatus } from "@musespace/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import type { Session } from "../auth/session.js";
import { DeletionOutcome } from "../enums/index.js";
import { exhibitionDeletionOf } from "./exhibitions-api.js";
import { STUDIO_PATH } from "./studio-view.js";

/** What a delete refused with each fault leads to (FR-019, FR-022); the server answers a delete with no other fault. */
const FAULT_OUTCOMES = {
  [ExhibitionFault.NotFound]: DeletionOutcome.Gone,
  [ExhibitionFault.Published]: DeletionOutcome.RefusedAsPublished,
  [ExhibitionFault.RevisionChanged]: DeletionOutcome.Failed,
  [ExhibitionFault.Invalid]: DeletionOutcome.Failed,
} as const satisfies Record<ExhibitionFault, DeletionOutcome>;

/** Whether the confirmation stays open after each outcome, if it still was: only to try again (FR-020). */
const KEEPS_DIALOG_OPEN = {
  [DeletionOutcome.Failed]: true,
  [DeletionOutcome.RefusedAsPublished]: false,
  [DeletionOutcome.Gone]: false,
} as const satisfies Record<DeletionOutcome, boolean>;

type DeletionOptions = {
  session: Session;
  exhibition: Exhibition;
};

// Spec 010 FR-019, FR-020, FR-022: deleting the exhibition from its editor, after a confirmation. Done, the dashboard
// opens; refused as published, the confirmation closes and the editor says to unpublish first; answered not found, the
// editing ends. Not done right now (the server cannot be reached, or the sign-in is refused, which the creator area
// handles), the confirmation stays open and its "Delete" tries again; deleting cannot be undone, so nothing sends it
// again by itself. Whether a delete is on its way belongs to the request, not to the confirmation, which Escape can
// close meanwhile; it is set in the click's handler, so the editor stops saving before the request leaves.
export const useDeletion = ({ session, exhibition }: DeletionOptions) => {
  const { mutateAsync } = useMutation(exhibitionDeletionOf(session, exhibition.id));
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [outcome, setOutcome] = useState<DeletionOutcome>();
  const canDelete = exhibition.status !== ExhibitionStatus.Published && outcome !== DeletionOutcome.RefusedAsPublished;
  const isGone = outcome === DeletionOutcome.Gone;

  const handleOpen = () => {
    setOutcome(undefined);
    setIsDialogOpen(true);
  };

  const handleClose = () => setIsDialogOpen(false);

  const handleDelete = async () => {
    setIsDeleting(true);
    const result = await mutateAsync();
    // Deleted: the delete stays on its way until the dashboard has opened.
    if ("isDeleted" in result) return location.assign(STUDIO_PATH);
    const next = "fault" in result ? FAULT_OUTCOMES[result.fault] : DeletionOutcome.Failed;
    setIsDeleting(false);
    setOutcome(next);
    setIsDialogOpen((isOpen) => isOpen && KEEPS_DIALOG_OPEN[next]);
  };

  return {
    canDelete,
    isDeleting,
    isDialogOpen,
    hasFailed: outcome === DeletionOutcome.Failed,
    isGone,
    /** A delete on its way or done, or one that found the exhibition gone, ends the saving (FR-021). */
    hasEndedEditing: isDeleting || isGone,
    handleOpen,
    handleClose,
    handleDelete,
  };
};
