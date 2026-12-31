/** Why the server refused a request about media files (spec 011 FR-001, FR-003, FR-007, FR-011, FR-012); nothing changed. */
export enum MediaFault {
  NotFound = "not-found",
  Invalid = "invalid",
  UnsupportedType = "unsupported-type",
  TooLarge = "too-large",
  OverQuota = "over-quota",
  NotUploaded = "not-uploaded",
  AlreadyProcessed = "already-processed",
  Processing = "processing",
  NotRetryable = "not-retryable",
  NotReady = "not-ready",
}
