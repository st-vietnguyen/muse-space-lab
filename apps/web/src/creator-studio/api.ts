import { ApiRefusal, type Me, REFUSAL_STATUS_CODES, type RefusalResult, Role } from "@musespace/contracts";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import type { Session } from "../auth/session.js";

/** No usable answer from the server: none at all, another status, or a body of the wrong shape (spec 009 FR-008). */
export const UNAVAILABLE = { isUnavailable: true } as const;
const NOT_SIGNED_IN = { refusal: ApiRefusal.NotSignedIn } as const;
export const OK_STATUS = 200;
export const CREATED_STATUS = 201;

/** The server's answer to `/me`: the creator, a refusal's code, or unavailable (spec 009 FR-002, FR-004, FR-008). */
export type MeResult = Me | RefusalResult | typeof UNAVAILABLE;

/** The status of a server's answer and its JSON body; the body is undefined when there is none or it is not JSON. */
export type ServerAnswer = { status: number; body: unknown };

/** The key of the `/me` query, which a refused request asks again (spec 010 FR-020). */
export const ME_QUERY_KEY = ["me"] as const;

const meSchema = z.object({ userId: z.string(), email: z.string(), role: z.enum(Role) }) satisfies z.ZodType<Me>;
const refusedSchema = z.object({ error: z.string() });

/**
 * Sends a request to `url` with `token` as Bearer, and `body`, when there is one, as JSON. Undefined when no answer
 * came.
 */
export const askServer = async ({
  url,
  token,
  method = "GET",
  body,
}: {
  url: string;
  token: string;
  method?: string;
  body?: unknown;
}): Promise<ServerAnswer | undefined> => {
  const authorization = { Authorization: `Bearer ${token}` };
  const init =
    body === undefined
      ? { method, headers: authorization }
      : { method, headers: { ...authorization, "Content-Type": "application/json" }, body: JSON.stringify(body) };
  try {
    const response = await fetch(url, init);
    return { status: response.status, body: await response.json().catch(() => undefined) };
  } catch {
    return undefined;
  }
};

const isCodeOf = <Code extends string>(statusCodes: Record<Code, number>, code: string): code is Code =>
  Object.hasOwn(statusCodes, code);

/** The code of a refused `answer`: one of `statusCodes`, and only with its own status; undefined otherwise. */
export const codeOf = <Code extends string>(
  answer: ServerAnswer,
  statusCodes: Record<Code, number>,
): Code | undefined => {
  const code = refusedSchema.safeParse(answer.body).data?.error;
  return code !== undefined && isCodeOf(statusCodes, code) && statusCodes[code] === answer.status ? code : undefined;
};

/** The sign-in's refusal in `answer` (spec 009 FR-010 to FR-012); undefined when it is none. */
export const refusalOf = (answer: ServerAnswer): RefusalResult | undefined => {
  const refusal = codeOf(answer, REFUSAL_STATUS_CODES);
  return refusal === undefined ? undefined : { refusal };
};

/** Runs `request` with the access token of the session kept in this browser; without one, not signed in. */
export const withAccessToken = async <Result>(
  session: Session,
  request: (token: string) => Promise<Result>,
): Promise<Result | typeof NOT_SIGNED_IN> => {
  const token = await session.accessToken();
  return token === undefined ? NOT_SIGNED_IN : request(token);
};

/**
 * Sends one request to the server with the kept access token. The data counts only with `successStatus`, a fault (one
 * of `faultStatusCodes`) and a refusal only with their own status; anything else, or no answer, is unavailable (spec 010
 * FR-020, spec 011 FR-021).
 */
export const requestWithFaults = <Data, Fault extends string>({
  session,
  path,
  method,
  body,
  successStatus,
  dataOf,
  faultStatusCodes,
}: {
  session: Session;
  path: string;
  method?: string;
  body?: unknown;
  successStatus: number;
  dataOf: (body: unknown) => Data | undefined;
  faultStatusCodes: Record<Fault, number>;
}): Promise<Data | { fault: Fault } | RefusalResult | typeof UNAVAILABLE> =>
  withAccessToken(session, async (token) => {
    const answer = await askServer({ url: `${session.apiUrl}${path}`, token, method, body });
    if (answer === undefined) return UNAVAILABLE;
    if (answer.status === successStatus) return dataOf(answer.body) ?? UNAVAILABLE;
    const fault = codeOf(answer, faultStatusCodes);
    return fault === undefined ? (refusalOf(answer) ?? UNAVAILABLE) : { fault };
  });

// A refused request (spec 010 FR-020, spec 011 FR-021) asks `/me` again, so the creator area renews the sign-in once or ends it, or shows the refusal, as
// for `/me` (FR-020); the request itself shows nothing of it. A `/me` already on its way (the renewal's) is joined, not
// replaced, so its answer is the one the creator area acts on.
export const handOverRefusal = <Result extends object>(client: QueryClient, result: Result) => {
  if ("refusal" in result) void client.invalidateQueries({ queryKey: ME_QUERY_KEY }, { cancelRefetch: false });
  return result;
};

/**
 * Asks the server who is signed in with `token`. A refusal counts only with its own status; any other answer, one of
 * the wrong shape, or none at all, is unavailable.
 */
export const fetchMe = async (apiUrl: string, token: string): Promise<MeResult> => {
  const answer = await askServer({ url: `${apiUrl}/me`, token });
  if (answer === undefined) return UNAVAILABLE;
  if (answer.status === OK_STATUS) return meSchema.safeParse(answer.body).data ?? UNAVAILABLE;
  return refusalOf(answer) ?? UNAVAILABLE;
};

/** Who is signed in with the access token of the session kept in this browser; without one, not signed in. */
export const meOf = (session: Session): Promise<MeResult> =>
  withAccessToken(session, (token) => fetchMe(session.apiUrl, token));

/**
 * `/me` as server data, shared by the sign-in page and the creator area. Asked again only by the creator area's renewal,
 * "Try again" and a refused exhibition request: a refetch after a refusal, when the sign-in has ended, would replace the
 * refusal (FR-004).
 */
export const meQueryOf = (session: Session) =>
  queryOptions({
    queryKey: ME_QUERY_KEY,
    queryFn: () => meOf(session),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
