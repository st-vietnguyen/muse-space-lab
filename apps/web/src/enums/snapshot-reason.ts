/** Why a snapshot is refused (spec 004 FR-004, spec 006 FR-011). */
export enum SnapshotReason {
  NotObject = "not-object",
  Version = "version",
  UnknownField = "unknown-field",
  InvalidField = "invalid-field",
  InvalidStory = "invalid-story",
  MissingAsset = "missing-asset",
  BadAddress = "bad-address",
  UnknownTemplate = "unknown-template",
  BadLayout = "bad-layout",
}
