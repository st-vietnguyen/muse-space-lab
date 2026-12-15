import { spawnSync } from "node:child_process";

import { type LocalSupabase, LocalSupabaseNotRunningError, readLocalSupabase } from "./local-supabase.js";

// `with-local-supabase.ts <command…>`: runs the command with DATABASE_URL of the local Supabase (FR-011), and the
// sign-in service's address and public key for the server and the website (spec 009), and exits with its exit code.
// No other value of the status reaches the command. When the local Supabase is not running it stops before the
// command (FR-012). It reads and writes no file.

const [command, ...args] = process.argv.slice(2);

if (command === undefined) {
  process.stderr.write("Usage: with-local-supabase.ts <command…>\n");
  process.exit(1);
}

let localSupabase: LocalSupabase;
try {
  localSupabase = readLocalSupabase();
} catch (error) {
  if (!(error instanceof LocalSupabaseNotRunningError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}

const { databaseUrl, apiUrl, anonKey } = localSupabase;
const result = spawnSync(command, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: databaseUrl,
    SUPABASE_URL: apiUrl,
    VITE_SUPABASE_URL: apiUrl,
    VITE_SUPABASE_ANON_KEY: anonKey,
  },
});
if (result.error) {
  process.stderr.write(`${command} did not run: ${result.error.message}\n`);
  process.exit(1);
}
process.exit(result.status ?? 1);
