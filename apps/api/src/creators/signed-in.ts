import type { FastifyRequest } from "fastify";

/**
 * The signed-in creator's id, never one from the request: the sign-in hook sets the creator before every route that is
 * not open, and the creator routes are not.
 */
export const creatorIdOf = (request: FastifyRequest) => {
  if (request.creator === null) throw new Error("No creator on a route that needs a sign-in");
  return request.creator.userId;
};
