import { useEffect, useRef, useState } from "react";

import { LoadKind, TimingPhase } from "../enums/index.js";
import { loadSnapshot } from "../visitor-experience/load-snapshot.js";
import { NARRATED_SLUG, narratedSampleOf } from "./narrated-sample.js";
import { createTimingRun, type TimingRun, type TimingRunBrowser, type TimingState } from "./timing-run.js";

type TimingCheckControls = TimingState & {
  start: () => void;
  continueAfterRefusal: () => void;
  measureStall: () => void;
  skipStall: () => void;
  endStall: () => void;
};

/** The browser's own sound elements, frames and time, for the run. */
const browserOf = (): TimingRunBrowser => ({
  createAudio: (url) => new Audio(url),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (request) => cancelAnimationFrame(request),
  now: () => performance.now(),
  pageUrl: location.href,
  uniqueValue: () => String(Date.now()),
});

// The timing check's page state: it loads the narrated sample, then hands the tester's actions to one run, which
// reports its phase and results. On unmount the run stops and gives every sound file up.
export const useTimingCheck = (): TimingCheckControls => {
  const [state, setState] = useState<TimingState>({ phase: TimingPhase.Loading, results: {} });
  const runRef = useRef<TimingRun | null>(null);

  const act = (action: (run: TimingRun) => void) => (): void => {
    if (runRef.current) action(runRef.current);
  };

  useEffect(() => {
    const controller = new AbortController();
    void loadSnapshot(NARRATED_SLUG, controller.signal).then((load) => {
      if (controller.signal.aborted) return;
      const sample = load.kind === LoadKind.Ready ? narratedSampleOf(load.snapshot) : undefined;
      if (!sample) {
        setState({ phase: TimingPhase.Failed, results: {} });
        return;
      }
      runRef.current = createTimingRun({ sample, browser: browserOf(), onChange: setState });
      setState({ phase: TimingPhase.Ready, results: {} });
    });
    return () => {
      controller.abort();
      runRef.current?.dispose();
      runRef.current = null;
    };
  }, []);

  return {
    ...state,
    start: act((run) => run.start()),
    continueAfterRefusal: act((run) => run.continueAfterRefusal()),
    measureStall: act((run) => run.measureStall()),
    skipStall: act((run) => run.skipStall()),
    endStall: act((run) => run.endStall()),
  };
};
