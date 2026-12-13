import { useEffect, useState } from "react";

import { LoadKind } from "../enums/index.js";
import { loadSnapshot, type SnapshotLoad } from "./load-snapshot.js";

// The exhibition's snapshot for the page: loading until it is read, then what the check made of it. An answer that comes
// after the page has moved on is dropped.
export const useSnapshot = (slug: string): SnapshotLoad => {
  const [snapshotLoad, setSnapshotLoad] = useState<SnapshotLoad>({ kind: LoadKind.Loading });

  useEffect(() => {
    const controller = new AbortController();
    void loadSnapshot(slug, controller.signal).then((next) => {
      if (!controller.signal.aborted) setSnapshotLoad(next);
    });
    return () => controller.abort();
  }, [slug]);

  return snapshotLoad;
};
