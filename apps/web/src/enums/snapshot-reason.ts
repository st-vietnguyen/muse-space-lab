/** Why a snapshot is refused (spec 004 FR-004). */
export const snapshotReason = {
  notObject: "not-object",
  version: "version",
  unknownField: "unknown-field",
  invalidField: "invalid-field",
  invalidStory: "invalid-story",
  missingAsset: "missing-asset",
  badAddress: "bad-address",
} as const;

export type SnapshotReason = (typeof snapshotReason)[keyof typeof snapshotReason];
