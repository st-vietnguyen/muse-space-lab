import { ApiRefusal, type Role } from "./enums/index.js";

/** The answer of `/me` for an invited creator (spec 009, FR-014). */
export type Me = { userId: string; email: string; role: Role };

/** The body of a refusal: its code and nothing more (FR-015). */
export type Refused = { error: ApiRefusal };

/** A refusal as a result inside an app, not the body sent over the wire (that is `Refused`). */
export type RefusalResult = { refusal: ApiRefusal };

/** The HTTP status that comes with each refusal (FR-010, FR-012): sent by the server, checked by the website. */
export const REFUSAL_STATUS_CODES = {
  [ApiRefusal.NotSignedIn]: 401,
  [ApiRefusal.NotInvited]: 403,
} as const satisfies Record<ApiRefusal, number>;
