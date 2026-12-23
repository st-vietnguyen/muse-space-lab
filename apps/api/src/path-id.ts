import type { FastifyRequest } from "fastify";
import { z } from "zod";

/** A route whose path names a row by its id. */
export type IdPath = { Params: { id: string } };

/** A row's id in a path: a UUID, checked before the store, which then never sees a malformed one. */
export const pathIdSchema = z.uuid();

/**
 * The path's id, or `undefined` when it is not a UUID: such an id is answered like an unknown one, without asking the
 * store (spec 010 FR-008, spec 011 FR-011).
 */
export const pathIdOf = (request: FastifyRequest<IdPath>) => pathIdSchema.safeParse(request.params.id).data;
