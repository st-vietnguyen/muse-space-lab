/** The states of the exhibition page while it loads its snapshot. */
export enum LoadKind {
  Loading = "loading",
  NotFound = "not-found",
  Unavailable = "unavailable",
  Error = "error",
  Ready = "ready",
}
