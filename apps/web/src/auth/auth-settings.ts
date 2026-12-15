import { z } from "zod";

const authEnvironmentSchema = z
  .object({
    VITE_SUPABASE_URL: z.string().min(1),
    VITE_SUPABASE_ANON_KEY: z.string().min(1),
    VITE_API_URL: z.string().min(1),
  })
  .transform((environment) => ({
    supabaseUrl: environment.VITE_SUPABASE_URL,
    anonKey: environment.VITE_SUPABASE_ANON_KEY,
    apiUrl: environment.VITE_API_URL,
  }));

/** The addresses and the public key the website signs in with (spec 009 FR-021). */
export type AuthSettings = z.output<typeof authEnvironmentSchema>;

/** The sign-in settings the website was built with, or null when any one of them is missing or empty (FR-021). */
export const readAuthSettings = (environment: Readonly<Record<string, unknown>>): AuthSettings | null => {
  const parsed = authEnvironmentSchema.safeParse(environment);
  return parsed.success ? parsed.data : null;
};
