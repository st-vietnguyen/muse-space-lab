/** Why a stored media file failed (spec 011 FR-003, FR-006, FR-008); only `ProcessingFailed` can be retried (FR-007). */
export enum MediaFailure {
  NotUploaded = "not-uploaded",
  UnsupportedType = "unsupported-type",
  TypeMismatch = "type-mismatch",
  Unreadable = "unreadable",
  TooLarge = "too-large",
  TooManyPixels = "too-many-pixels",
  TooSmall = "too-small",
  OverQuota = "over-quota",
  ProcessingFailed = "processing-failed",
}
