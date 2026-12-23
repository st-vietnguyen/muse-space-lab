import { ImageType, MediaFault } from "@musespace/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";

import type { Session } from "../auth/session.js";
import { UploadEventKind } from "../enums/index.js";
import { isUploadRunning, UPLOAD_IDLE, type UploadEvent, type UploadState, uploadStepOf } from "./image-upload.js";
import { imageConfirmationOf, imageRetryOf, imageUploadRequestOf, uploadImageFile } from "./media-api.js";

const imageTypeSchema = z.enum(ImageType);
/** A file whose type the server does not take is refused before anything is asked (FR-001, US1 scenario 4). */
const UNSUPPORTED_TYPE = { fault: MediaFault.UnsupportedType } as const;

// Spec 011 FR-019 to FR-021: one upload at a time: the request, the file sent straight to storage, then the confirm,
// each answer taken through `uploadStepOf`; and the retry of an image failed in processing. The images whose confirm or
// retry is on its way are shown as processing until its answer.
export const useImageUpload = (session: Session) => {
  const [upload, setUpload] = useState<UploadState>(UPLOAD_IDLE);
  const request = useMutation(imageUploadRequestOf(session));
  const confirmation = useMutation(imageConfirmationOf(session));
  const retry = useMutation(imageRetryOf(session));
  const processingIds = [confirmation, retry].flatMap(({ isPending, variables }) =>
    isPending && variables !== undefined ? [variables] : [],
  );

  const take = (event: UploadEvent) => setUpload((current) => uploadStepOf(current, event));

  const handlePick = async (file: File) => {
    take({ kind: UploadEventKind.Pick });
    const type = imageTypeSchema.safeParse(file.type).data;
    const requested =
      type === undefined ? UNSUPPORTED_TYPE : await request.mutateAsync({ fileName: file.name, type, size: file.size });
    take({ kind: UploadEventKind.RequestAnswer, result: requested });
    if (!("image" in requested)) return;
    const uploaded = await uploadImageFile(requested.upload, file);
    take({ kind: UploadEventKind.StorageAnswer, result: uploaded });
    if (!("isUploaded" in uploaded)) return;
    const confirmed = await confirmation.mutateAsync(requested.image.id);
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
