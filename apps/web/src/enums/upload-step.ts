/**
 * Where the upload of a picked file stands (spec 011 FR-019 to FR-021): nothing runs; the upload is requested; the file
 * goes to storage; the server processes it; the request was refused with a fault; or the upload could not be made.
 */
export enum UploadStep {
  Idle = "idle",
  Requesting = "requesting",
  Uploading = "uploading",
  Processing = "processing",
  Refused = "refused",
  Failed = "failed",
}
