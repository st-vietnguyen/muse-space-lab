/** Where the timing check's run stands, and so what the page offers (spec 005 FR-023, FR-025). */
export enum TimingPhase {
  Ready = "ready",
  Loading = "loading",
  Running = "running",
  Refused = "refused",
  StallOffered = "stall-offered",
  Stalling = "stalling",
  Done = "done",
  /** The narrated sample could not be read, so the check cannot run. */
  Failed = "failed",
  /** The sound element failed during the main run or the stall step. */
  RunFailed = "run-failed",
}
