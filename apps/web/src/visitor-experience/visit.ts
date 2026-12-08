import { SnapshotStatus } from "../enums/index.js";

// Spec 007 FR-026, HLD §9.4: after unpublish the snapshot file holds exactly `{ "status": "unpublished" }`, as its one own
// member; anything else goes through the snapshot's check.
export const isUnpublishedNotice = (input: unknown): boolean => {
  if (typeof input !== "object" || input === null) return false;
  const [member, ...otherMembers] = Object.entries(input);
  return otherMembers.length === 0 && member?.[0] === "status" && member[1] === SnapshotStatus.Unpublished;
};
