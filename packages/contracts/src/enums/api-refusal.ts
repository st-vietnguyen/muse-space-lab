/** Why the server refused a request (spec 009, FR-010 to FR-012); the only content of a refusal (FR-015). */
export enum ApiRefusal {
  NotSignedIn = "not-signed-in",
  NotInvited = "not-invited",
}
