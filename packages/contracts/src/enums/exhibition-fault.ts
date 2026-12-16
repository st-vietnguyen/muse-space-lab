/** Why the server refused a request about one exhibition (spec 010 FR-004 to FR-008); the only content of the refusal. */
export enum ExhibitionFault {
  NotFound = "not-found",
  RevisionChanged = "revision-changed",
  Published = "published",
  Invalid = "invalid",
}
