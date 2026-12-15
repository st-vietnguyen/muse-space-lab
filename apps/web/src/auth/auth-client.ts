import { AuthClient } from "@supabase/auth-js";

import { readAuthSettings } from "./auth-settings.js";

// Each setting read by its name: Vite writes the whole environment, every `VITE_*` value, where `import.meta.env` is read
// as one object.
const settings = readAuthSettings({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
  VITE_API_URL: import.meta.env.VITE_API_URL,
});

/**
 * The website's one sign-in client, which keeps the session in `localStorage` and renews it, with the server's address;
 * null when the website was built without the sign-in settings (spec 009 FR-021).
 */
export const authConnection =
  settings === null
    ? null
    : {
        client: new AuthClient({
          url: `${settings.supabaseUrl}/auth/v1`,
          headers: { apikey: settings.anonKey },
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        }),
        apiUrl: settings.apiUrl,
      };
