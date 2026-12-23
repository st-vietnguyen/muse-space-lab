/** What the owner check needs of a stored row; a row that can be deleted says whether it is. */
export type OwnedRow = { ownerId: string; isDeleted?: boolean };

/** A request for one row, by the signed-in creator; `stored` is `undefined` where no row has the id. */
export type OwnerRequest<Stored extends OwnedRow> = { stored: Stored | undefined; creatorId: string };

/** Whether a request may go ahead, or the one fault it is refused with. */
export type Decision<Fault> = { isAllowed: true } | { fault: Fault };

/**
 * A row is the business of its owner only, and a deleted one of nobody's (spec 010 FR-006, FR-008; spec 011 FR-011):
 * another creator's, a deleted or a missing row is answered alike, with `notFound`, before any other rule, so no other
 * fault tells that a row exists. Only then does `decide` see the owner's row.
 */
export const decideForOwner = <Stored extends OwnedRow, Fault>(
  { stored, creatorId }: OwnerRequest<Stored>,
  notFound: Fault,
  decide: (owned: Stored) => Decision<Fault>,
): Decision<Fault> =>
  stored !== undefined && !stored.isDeleted && stored.ownerId === creatorId ? decide(stored) : { fault: notFound };
