import type { FastifyReply } from "fastify";

/**
 * Answers a refused request with the status that comes with its code, and the body alone: `{ error }` and nothing more
 * (spec 009 FR-015, spec 010 FR-008). One reply for every set of codes, each with its own status table; each caller
 * checks the body against its contract type.
 */
export const sendRefusal = <Code extends string>(
  reply: FastifyReply,
  statusCodes: Record<Code, number>,
  body: { error: Code },
) => {
  const statusCode: number = statusCodes[body.error];
  return reply.code(statusCode).send(body);
};
