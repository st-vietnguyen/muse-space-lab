/**
 * How the last delete from the editor ended, when it did not delete (spec 010 FR-019, FR-020, FR-022): it could not be
 * done right now; it was refused because the exhibition is published; or the exhibition no longer exists.
 */
export enum DeletionOutcome {
  Failed = "failed",
  RefusedAsPublished = "refused-as-published",
  Gone = "gone",
}
