import {
  ContentLanguage,
  DESCRIPTION_MAX_LENGTH,
  type ExhibitionChange,
  type NewExhibition,
  RoomTemplate,
  TITLE_MAX_LENGTH,
} from "@musespace/contracts";
import { z } from "zod";

import { pathIdSchema } from "../path-id.js";
import { hasNoNullCharacter } from "../text.js";

// What a creator writes, on creation and in every change (FR-005): the title stored without the spaces around it.
// Lengths are UTF-16 code units, as the website's `maxLength` counts them.
const exhibitionFields = {
  title: z.string().trim().min(1).max(TITLE_MAX_LENGTH).refine(hasNoNullCharacter),
  description: z.string().max(DESCRIPTION_MAX_LENGTH).refine(hasNoNullCharacter),
  lang: z.enum(ContentLanguage),
};

/** The body of `POST /exhibitions`; any other field, the owner, the status and the revision among them, is refused. */
export const newExhibitionSchema = z.strictObject({
  ...exhibitionFields,
  template: z.literal(RoomTemplate.Minimal),
}) satisfies z.ZodType<NewExhibition>;

/** The body of `PUT /exhibitions/:id`: the fields and the revision they were changed against; the room never changes. */
export const exhibitionChangeSchema = z.strictObject({
  ...exhibitionFields,
  revision: z.int().min(1),
}) satisfies z.ZodType<ExhibitionChange>;

/** An exhibition's id in a path (FR-008): the routes check it with `pathIdOf`; kept by this name for spec 010's test. */
export const exhibitionIdSchema = pathIdSchema;
