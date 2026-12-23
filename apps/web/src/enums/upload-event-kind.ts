/**
 * What happens to the upload of a picked file (spec 011 FR-019 to FR-021): a file picked, and the answers of the upload
 * request, of the storage and of the confirm.
 */
export enum UploadEventKind {
  Pick = "pick",
  RequestAnswer = "request-answer",
  StorageAnswer = "storage-answer",
  ConfirmAnswer = "confirm-answer",
}
