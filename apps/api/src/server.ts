import cors from "@fastify/cors";
import { ApiRefusal, type Me, type Refused } from "@musespace/contracts";
import Fastify from "fastify";

import type { SignInRefusal } from "./auth/sign-in.js";
import { checkHealth, HEALTH_TIMEOUT_MS } from "./health.js";

declare module "fastify" {
  interface FastifyContextConfig {
    /** A route anyone may call without a sign-in; only /health. */
    isOpen?: boolean;
  }
  interface FastifyRequest {
    /** The creator the sign-in hook found; set on every request that reaches a route that is not open. */
    creator: Me | null;
  }
}

export type ServerOptions = {
  pingDatabase: () => Promise<unknown>;
  /** The sign-in check of every request but /health; required, so no server is built without it. */
  authenticate: (authorization: string | undefined) => Promise<Me | SignInRefusal>;
  /** The only origin whose pages may read the answers in a browser (FR-016). */
  webOrigin: string;
  healthTimeoutMs?: number;
  shouldLog?: boolean;
};

const REFUSAL_STATUS_CODES = {
  [ApiRefusal.NotSignedIn]: 401,
  [ApiRefusal.NotInvited]: 403,
} as const satisfies Record<ApiRefusal, number>;

const SERVER_ERROR_STATUS_CODE = 500;

export const buildServer = ({
  pingDatabase,
  authenticate,
  webOrigin,
  healthTimeoutMs = HEALTH_TIMEOUT_MS,
  shouldLog = false,
}: ServerOptions) => {
  const server = Fastify({ logger: shouldLog });
  // First, so a preflight is answered before the sign-in hook, and every answer to the website, a refusal included,
  // carries its origin. A list, not a string: @fastify/cors sends a string back whatever the request's origin.
  void server.register(cors, { origin: [webOrigin], allowedHeaders: ["authorization"], methods: ["GET"] });
  server.decorateRequest("creator", null);

  // Every request but an open route's, a path with no route included, needs a sign-in (FR-010, FR-012). A refusal is
  // its code and nothing more (FR-015); a failed check is a 500 without detail, never a pass.
  server.addHook("onRequest", async (request, reply) => {
    if (request.routeOptions.config.isOpen) return;
    let result: Me | SignInRefusal;
    try {
      result = await authenticate(request.headers.authorization);
    } catch (error) {
      request.log.error(error);
      return reply.code(SERVER_ERROR_STATUS_CODE).send();
    }
    if ("refusal" in result) {
      return reply.code(REFUSAL_STATUS_CODES[result.refusal]).send({ error: result.refusal } satisfies Refused);
    }
    request.creator = result;
  });

  server.get("/health", { config: { isOpen: true } }, async (_request, reply) => {
    const { statusCode, body } = await checkHealth(pingDatabase, healthTimeoutMs);
    return reply.code(statusCode).send(body);
  });

  server.get("/me", async (request) => request.creator);
  return server;
};
