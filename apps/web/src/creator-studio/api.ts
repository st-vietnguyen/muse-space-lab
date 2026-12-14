import {
  ApiRefusal,
  type Me,
  REFUSAL_STATUS_CODES,
  type RefusalResult,
  type Refused,
  Role,
} from "@musespace/contracts";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import type { Session } from "../auth/session.js";

/** The server's answer to `/me`: the creator, a refusal's code, or unavailable (spec 009 FR-002, FR-004, FR-008). */
export type MeResult = Me | RefusalResult | { isUnavailable: true };

const UNAVAILABLE = { isUnavailable: true } as const;
const NOT_SIGNED_IN = { refusal: ApiRefusal.NotSignedIn } as const;

const meSchema = z.object({ userId: z.string(), email: z.string(), role: z.enum(Role) }) satisfies z.ZodType<Me>;
const refusedSchema = z.object({ error: z.enum(ApiRefusal) }) satisfies z.ZodType<Refused>;

/**
 * Asks the server who is signed in with `token`. A refusal counts only with its own status; any other answer, one of
 * the wrong shape, or none at all, is unavailable.
 */
export const fetchMe = async (apiUrl: string, token: string): Promise<MeResult> => {
  try {
    const response = await fetch(`${apiUrl}/me`, { headers: { Authorization: `Bearer ${token}` } });
    const body: unknown = await response.json();
    if (response.ok) {
      const me = meSchema.safeParse(body);
      return me.success ? me.data : UNAVAILABLE;
    }
    const refused = refusedSchema.safeParse(body);
    return refused.success && REFUSAL_STATUS_CODES[refused.data.error] === response.status
      ? { refusal: refused.data.error }
      : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
};

/** Who is signed in with the access token of the session kept in this browser; without one, not signed in. */
export const meOf = async (session: Session): Promise<MeResult> => {
  const token = await session.accessToken();
  return token === undefined ? NOT_SIGNED_IN : fetchMe(session.apiUrl, token);
};

/**
 * `/me` as server data, shared by the sign-in page and the creator area. Asked again only by the creator area's renewal
 * and "Try again": a refetch after a refusal, when the sign-in has ended, would replace the refusal (FR-004).
 */
export const meQueryOf = (session: Session) =>
  queryOptions({
    queryKey: ["me"],
    queryFn: () => meOf(session),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
