import { type ContentLanguage, ExhibitionFault, type ExhibitionStatus, type RoomTemplate } from "./enums/index.js";

/** The longest title and description the server stores, in UTF-16 code units (spec 010 FR-005). */
export const TITLE_MAX_LENGTH = 120;
export const DESCRIPTION_MAX_LENGTH = 2000;

/** What a creator writes about an exhibition, on creation and in every change. */
export type ExhibitionFields = { title: string; description: string; lang: ContentLanguage };

/** The body of a creation (FR-002). */
export type NewExhibition = ExhibitionFields & { template: RoomTemplate };

/** The body of a change: the fields and the revision the change was made against (FR-004). */
export type ExhibitionChange = ExhibitionFields & { revision: number };

/** One exhibition of the signed-in creator (FR-003). */
export type Exhibition = NewExhibition & { id: string; status: ExhibitionStatus; revision: number };

/** One line of the creator's list; `updatedAt` is an ISO time (FR-001). */
export type ExhibitionSummary = Pick<Exhibition, "id" | "title" | "status"> & { updatedAt: string };

/** The body of a refused exhibition request: its code and nothing more. */
export type ExhibitionRefused = { error: ExhibitionFault };

/** The HTTP status that comes with each exhibition fault: sent by the server, checked by the website. */
export const EXHIBITION_FAULT_STATUS_CODES = {
  [ExhibitionFault.NotFound]: 404,
  [ExhibitionFault.RevisionChanged]: 409,
  [ExhibitionFault.Published]: 409,
  [ExhibitionFault.Invalid]: 400,
} as const satisfies Record<ExhibitionFault, number>;
