import { connectDatabase } from "./database/database.js";
import { buildServer } from "./server.js";
import { readSettings } from "./settings.js";

const result = readSettings(process.env);

if ("fault" in result) {
  // The name of the setting and a code, never a value (FR-007).
  process.stderr.write(`Setting ${result.setting}: ${result.fault}\n`);
  process.exit(1);
}

const { databaseUrl, port, host } = result.settings;
const connection = connectDatabase(databaseUrl);
const server = buildServer({ pingDatabase: connection.ping, shouldLog: true });

await server.listen({ port, host });
