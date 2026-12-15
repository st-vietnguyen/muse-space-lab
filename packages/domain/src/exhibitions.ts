import { ExhibitionFault, ExhibitionStatus } from "@musespace/contracts";

/** What the rules need of a stored exhibition; `undefined` where no row has the id. */
export type StoredExhibition = { ownerId: string; status: ExhibitionStatus; revision: number; isDeleted: boolean };

/** A request for one exhibition, by the signed-in creator. */
export type ExhibitionRequest = { stored: StoredExhibition | undefined; creatorId: string };

/** Whether a request may go ahead, or the one fault it is refused with. */
export type ExhibitionDecision = { isAllowed: true } | { fault: ExhibitionFault };

/**
 * An exhibition is the business of its owner only, and a deleted one of nobody's (spec 010 FR-006, FR-008): another
 * creator's, a deleted or a missing exhibition is answered alike, not found, before any other rule, so no other fault
 * tells that a row exists. Only then does `decide` see the owner's row.
 */
const decideForOwner = (
  { stored, creatorId }: ExhibitionRequest,
  decide: (owned: StoredExhibition) => ExhibitionDecision,
): ExhibitionDecision =>
  stored !== undefined && !stored.isDeleted && stored.ownerId === creatorId
    ? decide(stored)
    : { fault: ExhibitionFault.NotFound };

/** The owner reads their exhibition, whatever its status (FR-003, FR-008). */
export const decideRead = (request: ExhibitionRequest): ExhibitionDecision =>
  decideForOwner(request, () => ({ isAllowed: true }));

/** A change needs the stored revision (FR-004). */
export const decideChange = ({ revision, ...request }: ExhibitionRequest & { revision: number }): ExhibitionDecision =>
  decideForOwner(request, (owned) =>
    revision === owned.revision ? { isAllowed: true } : { fault: ExhibitionFault.RevisionChanged },
  );

/** Only a draft or unpublished exhibition is deleted (FR-006, FR-007, OQ-17). */
export const decideDeletion = (request: ExhibitionRequest): ExhibitionDecision =>
  decideForOwner(request, (owned) =>
    owned.status === ExhibitionStatus.Published ? { fault: ExhibitionFault.Published } : { isAllowed: true },
  );
