import {
  type Exhibition,
  EXHIBITION_FAULT_STATUS_CODES,
  ExhibitionFault,
  type ExhibitionRefused,
} from "@musespace/contracts";
import type { FastifyInstance, FastifyReply } from "fastify";

import { creatorIdOf } from "../creators/signed-in.js";
import { CREATED_STATUS_CODE, NO_CONTENT_STATUS_CODE } from "../http-status.js";
import { type IdPath, pathIdOf } from "../path-id.js";
import { sendRefusal } from "../refusal.js";
import { exhibitionChangeSchema, newExhibitionSchema } from "./exhibition-schemas.js";
import type { ExhibitionStore } from "./exhibitions.js";

type ExhibitionResult = Exhibition | { fault: ExhibitionFault };

/** An exhibition fault, with its status and its code alone. */
export const sendFault = (reply: FastifyReply, fault: ExhibitionFault) =>
  sendRefusal(reply, EXHIBITION_FAULT_STATUS_CODES, { error: fault } satisfies ExhibitionRefused);

// The store's answer: the exhibition, or its fault with the fault's status.
const sendResult = (reply: FastifyReply, result: ExhibitionResult) =>
  "fault" in result ? sendFault(reply, result.fault) : reply.send(result);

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

  server.get<IdPath>("/exhibitions/:id", async (request, reply) => {
    const id = pathIdOf(request);
    if (id === undefined) return sendFault(reply, ExhibitionFault.NotFound);
    return sendResult(reply, await store.read(creatorIdOf(request), id));
  });

  server.put<IdPath>("/exhibitions/:id", async (request, reply) => {
    const id = pathIdOf(request);
    if (id === undefined) return sendFault(reply, ExhibitionFault.NotFound);
    const change = exhibitionChangeSchema.safeParse(request.body);
    if (!change.success) return sendFault(reply, ExhibitionFault.Invalid);
    return sendResult(reply, await store.change(creatorIdOf(request), id, change.data));
  });

  server.delete<IdPath>("/exhibitions/:id", async (request, reply) => {
    const id = pathIdOf(request);
    if (id === undefined) return sendFault(reply, ExhibitionFault.NotFound);
    const refused = await store.remove(creatorIdOf(request), id);
    return refused === undefined ? reply.code(NO_CONTENT_STATUS_CODE).send() : sendFault(reply, refused.fault);
  });
};
