import { GalleryStatus } from "@musespace/gallery-engine";
import { useEffect, useState } from "react";

/** What the measurement panel reads from the page itself; `null` until it is known. */
export type PageReadings = {
  timeToFirstViewMs: number | null;
  downloadBytes: number | null;
  pageFramesPerSecond: number | null;
};

type FirstView = { atMs: number; downloadBytes: number };

// The page's frame rate is worked out over about this many milliseconds.
const PAGE_FRAME_RATE_MS = 1000;

// Spec 007b plan.md "Measurement switch": the bytes the page took over the network, its own document included, for
// every response that had ended at `atMs`.
const downloadBefore = (atMs: number): number =>
  [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")]
    .filter((entry): entry is PerformanceResourceTiming => entry instanceof PerformanceResourceTiming)
    .filter(({ responseEnd }) => responseEnd <= atMs)
    .reduce((bytes, { transferSize }) => bytes + transferSize, 0);

// Spec 007b FR-021: the time to the room's first view (the page's clock when the room is first `Ready`), the download
// before it, and the page's own frame rate, counted with frames it asks for only while this hook is mounted: the panel
// that uses it is mounted only while the measurement switch is on.
export const useMeasurement = (status: GalleryStatus): PageReadings => {
  const [firstView, setFirstView] = useState<FirstView | null>(null);
  const [pageFramesPerSecond, setPageFramesPerSecond] = useState<number | null>(null);

  useEffect(() => {
    if (status !== GalleryStatus.Ready || firstView !== null) return;
    const atMs = performance.now();
    setFirstView({ atMs, downloadBytes: downloadBefore(atMs) });
  }, [status, firstView]);

  useEffect(() => {
    let frames = 0;
    let countedFrom = performance.now();
    let request = requestAnimationFrame(function count(now) {
      frames += 1;
      if (now - countedFrom >= PAGE_FRAME_RATE_MS) {
        setPageFramesPerSecond((frames * PAGE_FRAME_RATE_MS) / (now - countedFrom));
        frames = 0;
        countedFrom = now;
      }
      request = requestAnimationFrame(count);
    });
    return () => cancelAnimationFrame(request);
  }, []);

  return {
    timeToFirstViewMs: firstView?.atMs ?? null,
    downloadBytes: firstView?.downloadBytes ?? null,
    pageFramesPerSecond,
  };
};
