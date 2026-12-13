import type { Snapshot } from "@musespace/contracts";
import type { Story } from "@musespace/story-schema";

import { LoadKind } from "../enums/index.js";
import { snapshotUrl } from "./route.js";
import { isSnapshotAnswer, readSnapshot } from "./snapshot.js";
import { isUnpublishedNotice } from "./visit.js";

// Spec 004 FR-003 to FR-005: an exhibition's static snapshot, read through the check every snapshot passes; spec 007
// FR-026: the notice of an unpublished exhibition is told apart before that check. Used by the exhibition page and by
// the timing check (spec 005 FR-023), which reads the narrated sample the same way.
export type SnapshotLoad =
  | { kind: LoadKind.Loading }
  | { kind: LoadKind.NotFound }
  | { kind: LoadKind.Unavailable }
  | { kind: LoadKind.Error }
  | { kind: LoadKind.Ready; snapshot: Snapshot<Story> };

export const loadSnapshot = async (slug: string, signal: AbortSignal): Promise<SnapshotLoad> => {
  try {
    const response = await fetch(snapshotUrl(slug), { signal });
    if (!isSnapshotAnswer(response.ok, response.headers.get("content-type"))) return { kind: LoadKind.NotFound };
    const content: unknown = await response.json();
    if (isUnpublishedNotice(content)) return { kind: LoadKind.Unavailable };
    const result = readSnapshot(content, location.href);
    return result.ok ? { kind: LoadKind.Ready, snapshot: result.snapshot } : { kind: LoadKind.Error };
  } catch {
    return { kind: LoadKind.Error };
  }
};
