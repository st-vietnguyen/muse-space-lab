import { performance } from "node:perf_hooks";

import type { TimeLeft } from "../../apps/api/src/media/time-left.js";
import { PROCESSING_TIMEOUT_MS } from "../../packages/contracts/src/index.js";

// Spec 011 T003, spec 012 T006: the memory and time of one processing call, for the measuring children of
// image-memory.test.ts and audio-memory.test.ts. A module of its own, which imports neither Vitest nor the database:
// the children run under plain tsx.

/** How often the resident memory is read while a file is processed (spec 011 plan.md "Processing"). */
const SAMPLE_INTERVAL_MS = 20;

/** The time an attempt that starts now has left, read when asked: the 10 minutes of spec 011 FR-006. */
export const timeLeftFromNow = (): TimeLeft => {
  const deadline = performance.now() + PROCESSING_TIMEOUT_MS;
  return () => deadline - performance.now();
};

/**
 * Runs `processing` with an attempt's deadline and gives what it returned, the resident memory just before it was
 * called, the highest resident memory read while it ran, and how long it took.
 */
export const measuredRun = async <Result>(processing: (timeLeftMs: TimeLeft) => Promise<Result>) => {
  const rssBeforeBytes = process.memoryUsage().rss;
  let peakRssBytes = rssBeforeBytes;
  const sampler = setInterval(() => {
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
  }, SAMPLE_INTERVAL_MS);

  const startedAt = performance.now();
  const result = await processing(timeLeftFromNow());
  const processingMs = Math.round(performance.now() - startedAt);
  clearInterval(sampler);
  return { result, rssBeforeBytes, peakRssBytes, processingMs };
};
