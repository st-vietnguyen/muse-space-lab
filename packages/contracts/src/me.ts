import type { ApiRefusal, Role } from "./enums/index.js";

/** The answer of `/me` for an invited creator (spec 009, FR-014). */
export type Me = { userId: string; email: string; role: Role };

/** The body of a refusal: its code and nothing more (FR-015). */
export type Refused = { error: ApiRefusal };
