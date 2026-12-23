import cors from "@fastify/cors";
import { ExhibitionFault, type Me, REFUSAL_STATUS_CODES, type RefusalResult, type Refused } from "@musespace/contracts";
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from "fastify";

import type { ExhibitionStore } from "./exhibitions/exhibitions.js";
import { exhibitionRoutes, sendFault } from "./exhibitions/routes.js";
import { checkHealth, HEALTH_TIMEOUT_MS } from "./health.js";
import { type MediaOptions, mediaRoutes } from "./media/routes.js";
import { sendRefusal } from "./refusal.js";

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
  authenticate: (authorization: string | undefined) => Promise<Me | RefusalResult>;
  /** The only origin whose pages may read the answers in a browser (FR-016). */
  webOrigin: string;
  /** The exhibitions of each creator (spec 010); required, as `authenticate` is. */
  exhibitions: ExhibitionStore;
  /** The images of each creator, their storage, the queue that processes them and the clock (spec 011); required. */
  media: MediaOptions;
  healthTimeoutMs?: number;
  shouldLog?: boolean;
};

const SERVER_ERROR_STATUS_CODE = 500;
// The codes of Fastify's errors for a body it cannot read: not JSON, empty, too large, a content type it does not parse.
const BODY_ERROR_CODE_PREFIX = "FST_ERR_CTP_";

// The codes of the paths Fastify's router refuses before any route: one that is not URL-decodable, and a parameter over
// its length limit. Neither can name an exhibition, so a signed-in creator is answered not found (FR-008).
const ROUTER_REFUSED_PATH_CODES = new Set(["FST_ERR_BAD_URL", "FST_ERR_MAX_PARAM_LENGTH"]);

const isBodyError = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  String(error.code).startsWith(BODY_ERROR_CODE_PREFIX);

export const buildServer = ({
  pingDatabase,
  authenticate,
  webOrigin,
  exhibitions,
  media,
  healthTimeoutMs = HEALTH_TIMEOUT_MS,
  shouldLog = false,
}: ServerOptions) => {
  // The sign-in check of a request (FR-010, FR-012): gives the creator, or sends the answer and gives `undefined`. A
  // refusal is its code and nothing more (FR-015); a failed check is a 500 without detail, never a pass.
  const signedInCreatorOf = async (request: FastifyRequest, reply: FastifyReply) => {
    let result: Me | RefusalResult;
    try {
      result = await authenticate(request.headers.authorization);
    } catch (error) {
      request.log.error(error);
      await reply.code(SERVER_ERROR_STATUS_CODE).send();
      return undefined;
    }
    if (!("refusal" in result)) return result;
    await sendRefusal(reply, REFUSAL_STATUS_CODES, { error: result.refusal } satisfies Refused);
    return undefined;
  };

  const server = Fastify({
    logger: shouldLog,
    // A path the router refuses gets the sign-in check first (FR-009), as every other one; these answers carry no CORS
    // headers, since no hook runs. Any other framework error is a 500 without detail.
    frameworkErrors: async (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
      if (!ROUTER_REFUSED_PATH_CODES.has(error.code)) {
        request.log.error(error);
        return reply.code(SERVER_ERROR_STATUS_CODE).send();
      }
      const creator = await signedInCreatorOf(request, reply);
      return creator === undefined ? reply : sendFault(reply, ExhibitionFault.NotFound);
    },
  });
  // First, so a preflight is answered before the sign-in hook, and every answer to the website, a refusal included,
  // carries its origin. A list, not a string: @fastify/cors sends a string back whatever the request's origin. The
  // methods and headers are those the website's requests send (spec 010 FR-011).
  void server.register(cors, {
    origin: [webOrigin],
    allowedHeaders: ["authorization", "content-type"],
    methods: ["GET", "POST", "PUT", "DELETE"],
  });
  server.decorateRequest("creator", null);

  // Every request but an open route's needs a sign-in: a path with no route too, and one the router refuses
  // (`frameworkErrors`, above).
  server.addHook("onRequest", async (request, reply) => {
    if (request.routeOptions.config.isOpen) return;
    const creator = await signedInCreatorOf(request, reply);
    if (creator === undefined) return reply;
    request.creator = creator;
  });

  // A body Fastify cannot read is invalid, as one the schemas refuse (spec 010 FR-005); any other error is a 500
  // without detail, as the sign-in hook's.
  server.setErrorHandler((error, request, reply) => {
    if (isBodyError(error)) return sendFault(reply, ExhibitionFault.Invalid);
    request.log.error(error);
    return reply.code(SERVER_ERROR_STATUS_CODE).send();
  });

  server.get("/health", { config: { isOpen: true } }, async (_request, reply) => {
    const { statusCode, body } = await checkHealth(pingDatabase, healthTimeoutMs);
    return reply.code(statusCode).send(body);
  });

  server.get("/me", async (request) => request.creator);
  void server.register(exhibitionRoutes(exhibitions));
  void server.register(mediaRoutes(media));
  return server;
};
