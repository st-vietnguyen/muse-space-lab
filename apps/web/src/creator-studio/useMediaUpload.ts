import {
  type AudioUpload,
  type AudioUploadRequest,
  type ImageUpload,
  type ImageUploadRequest,
  type MediaAudio,
  MediaFault,
  type MediaImage,
} from "@musespace/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import type { Session } from "../auth/session.js";
import { UploadEventKind } from "../enums/index.js";
import {
  isUploadAnswer,
  isUploadRunning,
  UPLOAD_IDLE,
  type UploadEvent,
  type UploadState,
  uploadStepOf,
} from "./image-upload.js";
import { type MediaMutations, uploadMediaFile } from "./media-api.js";

/** A file whose type the server does not take is refused before anything is asked (FR-001, FR-019). */
const UNSUPPORTED_TYPE = { fault: MediaFault.UnsupportedType } as const;

/** The upload request of `file` declared as `type`; none for a file of no type the kind takes (FR-001, FR-019). */
export const uploadRequestOf = <FileType>(file: File, type: FileType | undefined) =>
  type === undefined ? undefined : { fileName: file.name, type, size: file.size };

/**
 * One kind of media as the upload needs it: its mutations, the upload request of a picked file (none for a file the kind
 * does not take), and the stored file of an upload request's answer.
 */
export type MediaUploadKind<
  UploadRequest extends ImageUploadRequest | AudioUploadRequest,
  Upload extends ImageUpload | AudioUpload,
  MediaFile extends MediaImage | MediaAudio,
> = {
  mutations: MediaMutations<UploadRequest, Upload, MediaFile>;
  requestOf: (file: File) => UploadRequest | undefined;
  storedFileOf: (upload: Upload) => { id: string };
};

// Spec 011 FR-019 to FR-021, spec 012 FR-019 to FR-021: one upload at a time of the kind `kind` describes: the request,
// the file sent straight to storage, then the confirm, each answer taken through `uploadStepOf`; and the retry of a file
// failed in processing. The files whose confirm or retry is on its way are shown as processing until its answer.
export const useMediaUpload = <
  UploadRequest extends ImageUploadRequest | AudioUploadRequest,
  Upload extends ImageUpload | AudioUpload,
  MediaFile extends MediaImage | MediaAudio,
>(
  session: Session,
  { mutations, requestOf, storedFileOf }: MediaUploadKind<UploadRequest, Upload, MediaFile>,
) => {
  const [upload, setUpload] = useState<UploadState>(UPLOAD_IDLE);
  const request = useMutation(mutations.uploadRequestOf(session));
  const confirmation = useMutation(mutations.confirmationOf(session));
  const retry = useMutation(mutations.retryOf(session));
  const processingIds = [confirmation, retry].flatMap(({ isPending, variables }) =>
    isPending && variables !== undefined ? [variables] : [],
  );

  const take = (event: UploadEvent) => setUpload((current) => uploadStepOf(current, event));

  const handlePick = async (file: File) => {
    take({ kind: UploadEventKind.Pick });
    const uploadRequest = requestOf(file);
    const requested = uploadRequest === undefined ? UNSUPPORTED_TYPE : await request.mutateAsync(uploadRequest);
    take({ kind: UploadEventKind.RequestAnswer, result: requested });
    if (!isUploadAnswer(requested)) return;
    const uploaded = await uploadMediaFile(requested.upload, file);
    take({ kind: UploadEventKind.StorageAnswer, result: uploaded });
    if (!("isUploaded" in uploaded)) return;
    const confirmed = await confirmation.mutateAsync(storedFileOf(requested).id);
    take({ kind: UploadEventKind.ConfirmAnswer, result: confirmed });
  };

  return {
    upload,
    isRunning: isUploadRunning(upload),
    processingIds,
    handlePick,
    handleRetry: (id: string) => retry.mutate(id),
  };
};
