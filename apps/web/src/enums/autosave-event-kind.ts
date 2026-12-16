/**
 * What happens to the editor's changes (spec 010 FR-016 to FR-018): a change on the page, the end of the 2 seconds after
 * the last change, a save's answer, "Try again", and the two choices of a conflict.
 */
export enum AutosaveEventKind {
  Change = "change",
  TimerEnd = "timer-end",
  Answer = "answer",
  TryAgain = "try-again",
  LoadLatest = "load-latest",
  Overwrite = "overwrite",
}
