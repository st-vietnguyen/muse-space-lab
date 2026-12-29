import { FILE_NAME_MAX_LENGTH, type MediaKind } from "@musespace/contracts";
import { z } from "zod";

import { hasNoNullCharacter } from "../text.js";

// Zod's `max` does not count UTF-16 code units (a trial: 128 emoji, 256 units, pass `max(255)`); `length` does.
const isWithinNameLength = (fileName: string) => fileName.length <= FILE_NAME_MAX_LENGTH;

/** The longest declared type the server reads; the domain judges which types are accepted (FR-001). */
const DECLARED_TYPE_MAX_LENGTH = 100;

/**
 * The body of `POST /media/images` (FR-001): the file name stored without the spaces around it, in UTF-16 code units as
 * the website counts them; any declared type that is text, so one the server does not accept is `unsupported-type`, not
 * invalid; a whole size, judged against the limits by the domain. Any other field is refused.
 */
export const imageUploadRequestSchema = z.strictObject({
  fileName: z.string().trim().min(1).refine(isWithinNameLength).refine(hasNoNullCharacter),
  type: z.string().max(DECLARED_TYPE_MAX_LENGTH),
  size: z.int().min(1),
});

/** An upload request as the schema gives it: the declared type not yet judged. */
export type ImageUploadBody = z.output<typeof imageUploadRequestSchema>;

/** An upload request as the store takes it: the schema's body with the kind of the routes it came through. */
export type MediaUploadRequest<Kind extends MediaKind = MediaKind> = ImageUploadBody & { kind: Kind };
