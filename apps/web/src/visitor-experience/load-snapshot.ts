import type { Snapshot } from "@musespace/contracts";
import type { Story } from "@musespace/story-schema";

import { LoadKind } from "../enums/index.js";
import { snapshotUrl } from "./route.js";
import { isSnapshotAnswer, readSnapshot } from "./snapshot.js";

// Spec 004 FR-003 to FR-005: an exhibition's static snapshot, read through the check every snapshot passes. Used by the
// exhibition page and by the timing check (spec 005 FR-023), which reads the narrated sample the same way.
export type SnapshotLoad =
  | { kind: LoadKind.Loading }
  | { kind: LoadKind.NotFound }
  | { kind: LoadKind.Error }
  | { kind: LoadKind.Ready; snapshot: Snapshot<Story> };

export const loadSnapshot = async (slug: string, signal: AbortSignal): Promise<SnapshotLoad> => {
  try {
    const response = await fetch(snapshotUrl(slug), { signal });
    if (!isSnapshotAnswer(response.ok, response.headers.get("content-type"))) return { kind: LoadKind.NotFound };
    const result = readSnapshot(await response.json(), location.href);
    return result.ok ? { kind: LoadKind.Ready, snapshot: result.snapshot } : { kind: LoadKind.Error };
  } catch {
    return { kind: LoadKind.Error };
  }
};
