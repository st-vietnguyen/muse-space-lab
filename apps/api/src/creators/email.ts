import { z } from "zod";

/** An email in its one form: without surrounding spaces, in lower case (FR-012, FR-017). */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
