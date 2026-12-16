/** Where an uploaded file stands (spec 011, HLD §9.2): waiting for its upload, being processed, ready, or failed. */
export enum MediaStatus {
  Pending = "pending",
  Processing = "processing",
  Ready = "ready",
  Failed = "failed",
}
