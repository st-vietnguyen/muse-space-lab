import { FILE_NAME_MAX_LENGTH, type MediaKind } from "@musespace/contracts";
import { z } from "zod";

import { hasNoNullCharacter } from "../text.js";

// Zod's `max` does not count UTF-16 code units (a trial: 128 emoji, 256 units, pass `max(255)`); `length` does.
const isWithinNameLength = (fileName: string) => fileName.length <= FILE_NAME_MAX_LENGTH;

/** The longest declared type the server reads; the domain judges which types are accepted (FR-001). */
const DECLARED_TYPE_MAX_LENGTH = 100;

/**
 * The body of `POST /media/images` and `POST /media/audio` (FR-001; spec 012 FR-001), one schema for both kinds: the
 * file name stored without the spaces around it, in UTF-16 code units as the website counts them; any declared type that
 * is text, judged by the domain for the route's kind, so one it does not accept is `unsupported-type`, not invalid; a
 * whole size, judged against the limits by the domain. Any other field is refused, a kind too: the route gives it.
 */
export const mediaUploadRequestSchema = z.strictObject({
  fileName: z.string().trim().min(1).refine(isWithinNameLength).refine(hasNoNullCharacter),
  type: z.string().max(DECLARED_TYPE_MAX_LENGTH),
  size: z.int().min(1),
});

/** An upload request as the schema gives it: the declared type not yet judged. */
export type MediaUploadBody = z.output<typeof mediaUploadRequestSchema>;

/** An upload request as the store takes it: the schema's body with the kind of the routes it came through. */
export type MediaUploadRequest<Kind extends MediaKind = MediaKind> = MediaUploadBody & { kind: Kind };
