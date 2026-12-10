/** The states of the story player while it loads its images and narration, moves its picture in, and plays. */
export enum PlayerStatus {
  Loading = "loading",
  /** Spec 007 FR-004: the media have loaded and the opening move runs; the story has not started. */
  Entering = "entering",
  Ready = "ready",
  Failed = "failed",
  /** Spec 007 FR-009: the story has stopped and the closing move runs; the dialog closes when it has ended. */
  Leaving = "leaving",
}
