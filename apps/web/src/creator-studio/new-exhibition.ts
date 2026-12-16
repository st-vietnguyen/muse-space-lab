import { type Exhibition, ExhibitionFault, type NewExhibition, RoomTemplate } from "@musespace/contracts";

import { CreationFailure } from "../enums/index.js";
import type { FieldValues } from "./ExhibitionFields.js";
import type { ExhibitionResult } from "./exhibitions-api.js";

/** The exhibition to send, or undefined while the title is spaces only or no language is chosen (spec 010 FR-014). */
export const newExhibitionOf = ({ title, description, lang }: FieldValues): NewExhibition | undefined =>
  title.trim() === "" || lang === undefined ? undefined : { title, description, lang, template: RoomTemplate.Minimal };

/**
 * Why the creation failed; none while it runs, once it worked, or when the sign-in was refused, which the creator area
 * shows (FR-020).
 */
export const failureOf = (result: ExhibitionResult<Exhibition> | undefined): CreationFailure | undefined => {
  if (result === undefined || "id" in result || "refusal" in result) return undefined;
  return "fault" in result && result.fault === ExhibitionFault.Invalid
    ? CreationFailure.Invalid
    : CreationFailure.Unavailable;
};
