import { createTokenVerifier } from "./auth/token.js";
import { authenticate } from "./creators/authenticate.js";
import { creatorStore } from "./creators/creators.js";
import { connectDatabase } from "./database/database.js";
import { exhibitionStore } from "./exhibitions/exhibitions.js";
import { buildServer } from "./server.js";
import { readSettings, settingFaultLine } from "./settings.js";

const result = readSettings(process.env);

if ("fault" in result) {
  process.stderr.write(settingFaultLine(result));
  process.exit(1);
}

const { databaseUrl, port, host, supabaseUrl, webOrigin } = result.settings;
const connection = connectDatabase(databaseUrl);
const server = buildServer({
  pingDatabase: connection.ping,
  authenticate: authenticate({
    verifyToken: createTokenVerifier(supabaseUrl),
    store: creatorStore(connection.database),
  }),
  webOrigin,
  exhibitions: exhibitionStore(connection.database),
  shouldLog: true,
});

await server.listen({ port, host });
