/** Why the creation form could not create an exhibition (spec 010 FR-020): the server is unavailable, or refused the fields. */
export enum CreationFailure {
  Unavailable = "unavailable",
  Invalid = "invalid",
}
