import { ExhibitionFault, ExhibitionStatus } from "@musespace/contracts";

import { decideForOwner, type Decision, type OwnerRequest } from "./ownership.js";

/** What the rules need of a stored exhibition; `undefined` where no row has the id. */
export type StoredExhibition = { ownerId: string; status: ExhibitionStatus; revision: number; isDeleted: boolean };

/** A request for one exhibition, by the signed-in creator. */
export type ExhibitionRequest = OwnerRequest<StoredExhibition>;

/** Whether a request may go ahead, or the one fault it is refused with. */
export type ExhibitionDecision = Decision<ExhibitionFault>;

/** The owner reads their exhibition, whatever its status (FR-003, FR-008). */
export const decideRead = (request: ExhibitionRequest): ExhibitionDecision =>
  decideForOwner(request, ExhibitionFault.NotFound, () => ({ isAllowed: true }));

/** A change needs the stored revision (FR-004). */
export const decideChange = ({ revision, ...request }: ExhibitionRequest & { revision: number }): ExhibitionDecision =>
  decideForOwner(request, ExhibitionFault.NotFound, (owned): ExhibitionDecision =>
    revision === owned.revision ? { isAllowed: true } : { fault: ExhibitionFault.RevisionChanged },
  );

/** Only a draft or unpublished exhibition is deleted (FR-006, FR-007, OQ-17). */
export const decideDeletion = (request: ExhibitionRequest): ExhibitionDecision =>
  decideForOwner(request, ExhibitionFault.NotFound, (owned): ExhibitionDecision =>
    owned.status === ExhibitionStatus.Published ? { fault: ExhibitionFault.Published } : { isAllowed: true },
  );
