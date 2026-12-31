import type { AudioUpload, ImageUpload, MediaAudio, MediaFault, MediaImage } from "@musespace/contracts";

import { UploadEventKind, UploadStep } from "../enums/index.js";
import type { UNAVAILABLE } from "./api.js";
import type { ImageResult, UPLOADED } from "./media-api.js";

/** Where the upload of a picked file stands; a refused request keeps its fault (FR-019). */
export type UploadState =
  { step: UploadStep.Refused; fault: MediaFault } | { step: Exclude<UploadStep, UploadStep.Refused> };

/** What happens to the upload of an image or a narration file: a file picked, and the answer of each request it makes. */
export type UploadEvent =
  | { kind: UploadEventKind.Pick }
  | { kind: UploadEventKind.RequestAnswer; result: ImageResult<ImageUpload | AudioUpload> }
  | { kind: UploadEventKind.StorageAnswer; result: typeof UPLOADED | typeof UNAVAILABLE }
  | { kind: UploadEventKind.ConfirmAnswer; result: ImageResult<MediaImage | MediaAudio> };

export const UPLOAD_IDLE: UploadState = { step: UploadStep.Idle };
const REQUESTING: UploadState = { step: UploadStep.Requesting };
const UPLOADING: UploadState = { step: UploadStep.Uploading };
const PROCESSING: UploadState = { step: UploadStep.Processing };
const FAILED: UploadState = { step: UploadStep.Failed };

/** The steps during which an upload runs: a file picked then changes nothing, and the picker is disabled. */
const RUNNING_STEPS: ReadonlySet<UploadStep> = new Set([
  UploadStep.Requesting,
  UploadStep.Uploading,
  UploadStep.Processing,
]);

/** Whether an upload runs in `state`. */
export const isUploadRunning = ({ step }: UploadState) => RUNNING_STEPS.has(step);

/** Whether `result` is the upload request's answer, with the stored file and its upload address. */
export const isUploadAnswer = <Upload extends ImageUpload | AudioUpload>(
  result: ImageResult<Upload>,
): result is Upload => "upload" in result;

/** The request's answer: the file goes to storage; a fault is shown; a refusal of the sign-in or no answer fails it. */
const requestedStateOf = (result: ImageResult<ImageUpload | AudioUpload>): UploadState => {
  if (isUploadAnswer(result)) return UPLOADING;
  return "fault" in result ? { step: UploadStep.Refused, fault: result.fault } : FAILED;
};

/**
 * Spec 011 FR-019 to FR-021: what `event` does to the upload `state`. Each answer counts only in the step that waits for
 * it. The confirm's image or fault ends the upload, and the list shows the image as it stands; a confirm not answered,
 * or refused for the sign-in, fails it, and the stored image waits in the list.
 */
export const uploadStepOf = (state: UploadState, event: UploadEvent): UploadState => {
  switch (event.kind) {
    case UploadEventKind.Pick:
      return isUploadRunning(state) ? state : REQUESTING;
    case UploadEventKind.RequestAnswer:
      return state.step === UploadStep.Requesting ? requestedStateOf(event.result) : state;
    case UploadEventKind.StorageAnswer:
      if (state.step !== UploadStep.Uploading) return state;
      return "isUploaded" in event.result ? PROCESSING : FAILED;
    case UploadEventKind.ConfirmAnswer:
      if (state.step !== UploadStep.Processing) return state;
      return "id" in event.result || "fault" in event.result ? UPLOAD_IDLE : FAILED;
  }
};
