/// <reference types="vite/client" />

// Spec 009 FR-021: the sign-in settings the website is built with; without any one of them, sign-in is not available.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_API_URL?: string;
}
