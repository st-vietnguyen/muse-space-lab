import Fastify from "fastify";

import { checkHealth, HEALTH_TIMEOUT_MS } from "./health.js";

export type ServerOptions = {
  pingDatabase: () => Promise<unknown>;
  healthTimeoutMs?: number;
  shouldLog?: boolean;
};

export const buildServer = ({
  pingDatabase,
  healthTimeoutMs = HEALTH_TIMEOUT_MS,
  shouldLog = false,
}: ServerOptions) => {
  const server = Fastify({ logger: shouldLog });
  server.get("/health", async (_request, reply) => {
    const { statusCode, body } = await checkHealth(pingDatabase, healthTimeoutMs);
    return reply.code(statusCode).send(body);
  });
  return server;
};
