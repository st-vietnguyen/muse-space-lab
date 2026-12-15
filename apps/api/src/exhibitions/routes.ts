import {
  type Exhibition,
  EXHIBITION_FAULT_STATUS_CODES,
  ExhibitionFault,
  type ExhibitionRefused,
} from "@musespace/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { sendRefusal } from "../refusal.js";
import { exhibitionChangeSchema, exhibitionIdSchema, newExhibitionSchema } from "./exhibition-schemas.js";
import type { ExhibitionStore } from "./exhibitions.js";

const CREATED_STATUS_CODE = 201;
const NO_CONTENT_STATUS_CODE = 204;

type ExhibitionPath = { Params: { id: string } };
type ExhibitionResult = Exhibition | { fault: ExhibitionFault };

/** An exhibition fault, with its status and its code alone. */
export const sendFault = (reply: FastifyReply, fault: ExhibitionFault) =>
  sendRefusal(reply, EXHIBITION_FAULT_STATUS_CODES, { error: fault } satisfies ExhibitionRefused);

// The store's answer: the exhibition, or its fault with the fault's status.
const sendResult = (reply: FastifyReply, result: ExhibitionResult) =>
  "fault" in result ? sendFault(reply, result.fault) : reply.send(result);

// The signed-in creator's id, never one from the request: the sign-in hook sets the creator before every route that
// is not open, and these are not.
const creatorIdOf = (request: FastifyRequest) => {
  if (request.creator === null) throw new Error("No creator on a route that needs a sign-in");
  return request.creator.userId;
};

// The path's id, or `undefined` when it is not a UUID: such an id is answered like an unknown one, without asking the
// store (FR-008).
const exhibitionIdOf = (request: FastifyRequest<ExhibitionPath>) =>
  exhibitionIdSchema.safeParse(request.params.id).data;

/**
 * The exhibition routes of the signed-in creator (FR-001 to FR-008), registered behind the sign-in hook. A body the
 * schemas refuse is answered invalid and never reaches the store; a fault is its status and code alone.
 */
export const exhibitionRoutes = (store: ExhibitionStore) => async (server: FastifyInstance) => {
  server.get("/exhibitions", async (request) => store.list(creatorIdOf(request)));

  server.post("/exhibitions", async (request, reply) => {
    const newExhibition = newExhibitionSchema.safeParse(request.body);
    if (!newExhibition.success) return sendFault(reply, ExhibitionFault.Invalid);
    return reply.code(CREATED_STATUS_CODE).send(await store.create(creatorIdOf(request), newExhibition.data));
  });

  server.get<ExhibitionPath>("/exhibitions/:id", async (request, reply) => {
    const id = exhibitionIdOf(request);
    if (id === undefined) return sendFault(reply, ExhibitionFault.NotFound);
    return sendResult(reply, await store.read(creatorIdOf(request), id));
  });

  server.put<ExhibitionPath>("/exhibitions/:id", async (request, reply) => {
    const id = exhibitionIdOf(request);
    if (id === undefined) return sendFault(reply, ExhibitionFault.NotFound);
    const change = exhibitionChangeSchema.safeParse(request.body);
    if (!change.success) return sendFault(reply, ExhibitionFault.Invalid);
    return sendResult(reply, await store.change(creatorIdOf(request), id, change.data));
  });

  server.delete<ExhibitionPath>("/exhibitions/:id", async (request, reply) => {
    const id = exhibitionIdOf(request);
    if (id === undefined) return sendFault(reply, ExhibitionFault.NotFound);
    const refused = await store.remove(creatorIdOf(request), id);
    return refused === undefined ? reply.code(NO_CONTENT_STATUS_CODE).send() : sendFault(reply, refused.fault);
  });
};
