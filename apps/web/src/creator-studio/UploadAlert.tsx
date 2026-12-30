import type { MediaFault } from "@musespace/contracts";

import { UploadStep } from "../enums/index.js";
import type { UploadState } from "./image-upload.js";

type UploadAlertProps = {
  upload: UploadState;
  refusalOf: (fault: MediaFault) => string;
  notUploaded: string;
};

// Spec 011 FR-019, FR-021, spec 012 FR-019, FR-021: a refused upload with its reason (`refusalOf` its fault), or an
// upload that could not be made (`notUploaded`); nothing while one runs or after it ended.
export const UploadAlert = ({ upload, refusalOf, notUploaded }: UploadAlertProps) => {
  if (upload.step === UploadStep.Refused) return <p role="alert">{refusalOf(upload.fault)}</p>;
  return upload.step === UploadStep.Failed && <p role="alert">{notUploaded}</p>;
};
