import {
  ContentLanguage,
  type Exhibition,
  EXHIBITION_FAULT_STATUS_CODES,
  type ExhibitionChange,
  type ExhibitionFault,
  ExhibitionStatus,
  type ExhibitionSummary,
  type NewExhibition,
  type RefusalResult,
  RoomTemplate,
} from "@musespace/contracts";
import { mutationOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import type { Session } from "../auth/session.js";
import { askServer, codeOf, ME_QUERY_KEY, OK_STATUS, refusalOf, UNAVAILABLE, withAccessToken } from "./api.js";

/**
 * The server's answer to an exhibition request (spec 010 FR-001 to FR-008, FR-020): its data, a fault's code, a
 * refusal's code, or unavailable.
 */
export type ExhibitionResult<Data> = Data | { fault: ExhibitionFault } | RefusalResult | typeof UNAVAILABLE;

/** A deletion the server made. */
export const DELETED = { isDeleted: true } as const;

const EXHIBITIONS_REQUEST_PATH = "/exhibitions";
const CREATED_STATUS = 201;
const NO_CONTENT_STATUS = 204;

// The ids are UUIDs, as the editor's address takes only one.
const exhibitionSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  lang: z.enum(ContentLanguage),
  template: z.enum(RoomTemplate),
  status: z.enum(ExhibitionStatus),
  revision: z.int(),
}) satisfies z.ZodType<Exhibition>;
const summariesSchema = z.array(
  z.object({ id: z.uuid(), title: z.string(), status: z.enum(ExhibitionStatus), updatedAt: z.string() }),
) satisfies z.ZodType<ExhibitionSummary[]>;

const exhibitionOf = (body: unknown) => exhibitionSchema.safeParse(body).data;

/**
 * Sends one exhibition request with the kept access token. The data counts only with `successStatus`, a fault and a
 * refusal only with their own status; anything else, or no answer, is unavailable.
 */
const requestExhibitions = <Data>({
  session,
  path,
  method,
  body,
  successStatus,
  dataOf,
}: {
  session: Session;
  path: string;
  method?: string;
  body?: unknown;
  successStatus: number;
  dataOf: (body: unknown) => Data | undefined;
}): Promise<ExhibitionResult<Data>> =>
  withAccessToken(session, async (token) => {
    const answer = await askServer({ url: `${session.apiUrl}${path}`, token, method, body });
    if (answer === undefined) return UNAVAILABLE;
    if (answer.status === successStatus) return dataOf(answer.body) ?? UNAVAILABLE;
    const fault = codeOf(answer, EXHIBITION_FAULT_STATUS_CODES);
    return fault === undefined ? (refusalOf(answer) ?? UNAVAILABLE) : { fault };
  });

const exhibitionRequestPathOf = (id: string) => `${EXHIBITIONS_REQUEST_PATH}/${id}`;

/** The signed-in creator's exhibitions, most recently changed first (FR-001). */
export const listExhibitions = (session: Session) =>
  requestExhibitions({
    session,
    path: EXHIBITIONS_REQUEST_PATH,
    successStatus: OK_STATUS,
    dataOf: (body) => summariesSchema.safeParse(body).data,
  });

/** Creates a draft from `newExhibition` and gives it (FR-002). */
export const createExhibition = (session: Session, newExhibition: NewExhibition) =>
  requestExhibitions({
    session,
    path: EXHIBITIONS_REQUEST_PATH,
    method: "POST",
    body: newExhibition,
    successStatus: CREATED_STATUS,
    dataOf: exhibitionOf,
  });

/** The exhibition `id` (FR-003). */
export const readExhibition = (session: Session, id: string) =>
  requestExhibitions({ session, path: exhibitionRequestPathOf(id), successStatus: OK_STATUS, dataOf: exhibitionOf });

/** Saves `change` to the exhibition `id` and gives it with its new revision (FR-004). */
export const saveExhibition = (session: Session, id: string, change: ExhibitionChange) =>
  requestExhibitions({
    session,
    path: exhibitionRequestPathOf(id),
    method: "PUT",
    body: change,
    successStatus: OK_STATUS,
    dataOf: exhibitionOf,
  });

/** Deletes the exhibition `id` (FR-006, FR-007). */
export const deleteExhibition = (session: Session, id: string) =>
  requestExhibitions({
    session,
    path: exhibitionRequestPathOf(id),
    method: "DELETE",
    successStatus: NO_CONTENT_STATUS,
    dataOf: () => DELETED,
  });

// A refused request asks `/me` again, so the creator area renews the sign-in once or ends it, or shows the refusal, as
// for `/me` (FR-020); the request itself shows nothing of it. A `/me` already on its way (the renewal's) is joined, not
// replaced, so its answer is the one the creator area acts on.
const handOverRefusal = <Result extends object>(client: QueryClient, result: Result) => {
  if ("refusal" in result) void client.invalidateQueries({ queryKey: ME_QUERY_KEY }, { cancelRefetch: false });
  return result;
};

/** The creator's exhibitions as server data, with the `/me` query's settings. */
export const exhibitionsQueryOf = (session: Session) =>
  queryOptions({
    queryKey: ["exhibitions"],
    queryFn: async ({ client }) => handOverRefusal(client, await listExhibitions(session)),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

/** The creation of an exhibition. */
export const exhibitionCreationOf = (session: Session) =>
  mutationOptions({
    mutationFn: async (newExhibition: NewExhibition, { client }) =>
      handOverRefusal(client, await createExhibition(session, newExhibition)),
  });

/** The exhibition `id` as the server has it now; a refusal is handed over as for every exhibition request. */
export const latestExhibitionOf = async (client: QueryClient, session: Session, id: string) =>
  handOverRefusal(client, await readExhibition(session, id));

/** The exhibition `id` as server data, with the `/me` query's settings (FR-003, FR-015). */
export const exhibitionQueryOf = (session: Session, id: string) =>
  queryOptions({
    queryKey: ["exhibitions", id],
    queryFn: ({ client }) => latestExhibitionOf(client, session, id),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

/** The saving of a change to the exhibition `id` (FR-004, FR-016). */
export const exhibitionSavingOf = (session: Session, id: string) =>
  mutationOptions({
    mutationFn: async (change: ExhibitionChange, { client }) =>
      handOverRefusal(client, await saveExhibition(session, id, change)),
  });

/** The deletion of the exhibition `id` (FR-006, FR-007, FR-022). */
export const exhibitionDeletionOf = (session: Session, id: string) =>
  mutationOptions({
    mutationFn: async (_variables: void, { client }) => handOverRefusal(client, await deleteExhibition(session, id)),
  });
