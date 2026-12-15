/** What the creator area does with the server's answer to `/me` (spec 009 FR-004, FR-007, FR-008). */
export enum CreatorStep {
  Show = "show",
  Renew = "renew",
  SignInAgain = "sign-in-again",
  Refused = "refused",
  Unavailable = "unavailable",
}
