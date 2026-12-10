/** The states of the story player while it loads its images and narration, moves its picture in, and plays. */
export enum PlayerStatus {
  Loading = "loading",
  /** Spec 007 FR-004: the media have loaded and the opening move runs; the story has not started. */
  Entering = "entering",
  Ready = "ready",
  Failed = "failed",
}
