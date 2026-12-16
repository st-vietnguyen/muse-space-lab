import { expect, type Locator, type Page, type Route } from "@playwright/test";

import {
  answer,
  API_ORIGIN,
  type ApiStandIn,
  type AuthStandIn,
  callOf,
  fakeApi,
  fakeAuth,
  INVITED_EMAIL,
  type IssuedSession,
  signInCheckOf,
  signInThroughPage,
  type StandInCall,
} from "./auth-support.js";

// Spec 010: the stand-in for the server's exhibition routes in the browser tests, next to the stand-ins of spec 009
// (`auth-support.ts`), with the same sign-in check as its `/me`. The real routes and store are covered by the
// integration tests (notes.md, "Decisions taken while drafting").

/** A creator other than the signed-in one, whose exhibitions the signed-in creator must never see. */
export const OTHER_CREATOR_EMAIL = "chi@example.com";

/** The longest title and description the server stores (spec 010 FR-005), as the page must limit them. */
export const TITLE_LIMIT = 120;
export const DESCRIPTION_LIMIT = 2000;

/** The labels of the exhibition's fields, on the creation form and in the editor. */
const TITLE_LABEL = "Title";
const DESCRIPTION_LABEL = "Description";
const LANGUAGE_LABEL = "Language";
const ROOM_LABEL = "Room";

/** An exhibition as the server stand-in keeps it: the server's fields, and its owner by email. */
export type StandInExhibition = {
  id: string;
  ownerEmail: string;
  title: string;
  description: string;
  lang: string;
  template: string;
  status: string;
  revision: number;
  updatedAt: string;
};

/** What ends just before the next exhibition request, after `/me` has answered (spec 010 FR-020). */
export type Ending = "sign-in" | "invitation";

/** The fields a change of an exhibition sets (FR-004). */
export type StandInChange = Partial<Pick<StandInExhibition, "title" | "description" | "lang">>;

/** The exhibition routes' stand-in; a test may change its fields while the page is open. */
export type ExhibitionStandIn = {
  calls: StandInCall[];
  /** Every creator's exhibitions; each request sees only those of the signed-in email. */
  stored: StandInExhibition[];
  /**
   * Ends the sign-in (its token is refused as not signed in) or the email's invitation (refused as not invited) at the
   * next exhibition request; the server stand-in's `/me` follows from then on, as the real server's would.
   */
  nextRequestEnds: Ending | undefined;
  /**
   * A change another tab saves just before the next save (`PUT`) arrives: stored with the revision one more, so that
   * save carries a revision that is no longer the stored one (spec 010 FR-004, FR-018).
   */
  nextSaveMeets: StandInChange | undefined;
};

/** The path of the list and of a creation. */
export const EXHIBITIONS_PATH = "/exhibitions";
const CREATED_STATUS = 201;
const NOT_FOUND = { error: "not-found" };

/** The server's path of one exhibition: read with `GET`, saved with `PUT`. */
export function exhibitionRequestPathOf(id: string): string {
  return `${EXHIBITIONS_PATH}/${id}`;
}

/** The address of the editor of the exhibition `id` (spec 010, "Assumptions"). */
export function editorPathOf(id: string): string {
  return `/studio/exhibitions/${id}`;
}

const ENDINGS = {
  "sign-in": (api: ApiStandIn, { accessToken }: IssuedSession) => {
    api.refusedTokens.push(accessToken);
  },
  invitation: (api: ApiStandIn, { email }: IssuedSession) => {
    api.invitedEmails = api.invitedEmails.filter((invitedEmail) => invitedEmail !== email);
  },
} satisfies Record<Ending, (api: ApiStandIn, session: IssuedSession) => void>;

const textOf = (value: unknown) => (typeof value === "string" ? value : "");

/** An exhibition of the signed-in creator by default: a draft in English, in the minimal room, at revision 1. */
export function standInExhibition(fields: Partial<StandInExhibition> = {}): StandInExhibition {
  return {
    id: crypto.randomUUID(),
    ownerEmail: INVITED_EMAIL,
    title: "Spring light",
    description: "Paintings of the river at dawn.",
    lang: "en",
    template: "minimal@1",
    status: "draft",
    revision: 1,
    updatedAt: "2026-12-01T09:00:00.000Z",
    ...fields,
  };
}

/** The exhibitions of `email`, most recently changed first, as the server lists them (FR-001). */
const summariesOf = (stored: readonly StandInExhibition[], email: string) =>
  stored
    .filter(({ ownerEmail }) => ownerEmail === email)
    .toSorted((first, second) => second.updatedAt.localeCompare(first.updatedAt))
    .map(({ id, title, status, updatedAt }) => ({ id, title, status, updatedAt }));

/** An exhibition as the server answers it (FR-002, FR-003): without its owner and the time of its last change. */
const exhibitionOf = ({ id, title, description, lang, template, status, revision }: StandInExhibition) => ({
  id,
  title,
  description,
  lang,
  template,
  status,
  revision,
});

/**
 * Stores `change` to `exhibition` in `standIn`, with the revision one more and a new time of change, as a new object,
 * so the exhibitions a test passed in stay as they were; gives the stored exhibition.
 */
function storeChange(
  standIn: ExhibitionStandIn,
  exhibition: StandInExhibition,
  change: StandInChange,
): StandInExhibition {
  const changed = { ...exhibition, ...change, revision: exhibition.revision + 1, updatedAt: new Date().toISOString() };
  standIn.stored = standIn.stored.map((stored) => (stored.id === exhibition.id ? changed : stored));
  return changed;
}

/**
 * Answers a request for one exhibition of `email` (FR-003, FR-004, FR-008): `GET` reads it; `PUT` stores the body's
 * fields when the body's revision is the stored one, after the change of another tab the test asked for
 * (`nextSaveMeets`). Not one of `email`'s exhibitions, or another method: `not-found`.
 */
function answerOneExhibition({
  route,
  standIn,
  call,
  email,
}: {
  route: Route;
  standIn: ExhibitionStandIn;
  call: StandInCall;
  email: string;
}) {
  const exhibition = standIn.stored.find(
    ({ id, ownerEmail }) => exhibitionRequestPathOf(id) === call.path && ownerEmail === email,
  );
  if (exhibition === undefined || !["GET", "PUT"].includes(call.method)) return answer(route, 404, NOT_FOUND);
  if (call.method === "GET") return answer(route, 200, exhibitionOf(exhibition));
  const otherTabChange = standIn.nextSaveMeets;
  standIn.nextSaveMeets = undefined;
  const current = otherTabChange === undefined ? exhibition : storeChange(standIn, exhibition, otherTabChange);
  if (call.body.revision !== current.revision) return answer(route, 409, { error: "revision-changed" });
  const saved = storeChange(standIn, current, {
    title: textOf(call.body.title),
    description: textOf(call.body.description),
    lang: textOf(call.body.lang),
  });
  return answer(route, 200, exhibitionOf(saved));
}

/**
 * The server's exhibition routes, after the sign-in check of its `/me` (`signInCheckOf`): `GET /exhibitions` lists the
 * signed-in email's exhibitions, `POST /exhibitions` stores a draft of revision 1 from the body's fields and answers it;
 * `GET /exhibitions/<id>` answers one of the signed-in email's exhibitions, `PUT /exhibitions/<id>` stores the body's
 * title, description and language when the body's revision is the stored one (409 `revision-changed` otherwise) and
 * answers the exhibition with its revision one more; any other exhibition, or another method, is 404 `not-found`.
 * Records every request it gets. Registered after `fakeApi`, so it answers the exhibition paths before it.
 */
export async function fakeExhibitions(
  page: Page,
  { auth, api, exhibitions = [] }: { auth: AuthStandIn; api: ApiStandIn; exhibitions?: readonly StandInExhibition[] },
): Promise<ExhibitionStandIn> {
  const standIn: ExhibitionStandIn = {
    calls: [],
    stored: [...exhibitions],
    nextRequestEnds: undefined,
    nextSaveMeets: undefined,
  };
  await page.route(`${API_ORIGIN}${EXHIBITIONS_PATH}**`, async (route) => {
    const call = await callOf(route);
    standIn.calls.push(call);
    const firstCheck = signInCheckOf({ auth, api, authorization: call.authorization });
    if ("session" in firstCheck && standIn.nextRequestEnds !== undefined) {
      ENDINGS[standIn.nextRequestEnds](api, firstCheck.session);
      standIn.nextRequestEnds = undefined;
    }
    const check = signInCheckOf({ auth, api, authorization: call.authorization });
    if ("refused" in check) return answer(route, check.status, check.refused);
    if (call.path !== EXHIBITIONS_PATH)
      return answerOneExhibition({ route, standIn, call, email: check.session.email });
    if (call.method === "GET") return answer(route, 200, summariesOf(standIn.stored, check.session.email));
    const created = standInExhibition({
      ownerEmail: check.session.email,
      title: textOf(call.body.title),
      description: textOf(call.body.description),
      lang: textOf(call.body.lang),
      template: textOf(call.body.template),
      updatedAt: new Date().toISOString(),
    });
    standIn.stored.push(created);
    return answer(route, CREATED_STATUS, exhibitionOf(created));
  });
  return standIn;
}

/**
 * Puts the stand-ins in place, with `exhibitions` stored, and signs the invited email in through the sign-in page; the
 * dashboard is then at /studio.
 */
export async function signInWithExhibitions(
  page: Page,
  exhibitions: readonly StandInExhibition[] = [],
): Promise<{ auth: AuthStandIn; api: ApiStandIn; exhibitions: ExhibitionStandIn }> {
  const auth = await fakeAuth(page);
  const api = await fakeApi(page, { auth });
  const exhibitionStandIn = await fakeExhibitions(page, { auth, api, exhibitions });
  await signInThroughPage(page);
  return { auth, api, exhibitions: exhibitionStandIn };
}

/**
 * Puts the stand-ins in place with `exhibition` stored, signs the invited email in, opens the exhibition's editor and
 * waits until it shows the exhibition's title.
 */
export async function openEditor(
  page: Page,
  exhibition: StandInExhibition,
): Promise<{ auth: AuthStandIn; api: ApiStandIn; exhibitions: ExhibitionStandIn }> {
  const standIns = await signInWithExhibitions(page, [exhibition]);
  await page.goto(editorPathOf(exhibition.id));
  await expect(titleFieldOf(page)).toHaveValue(exhibition.title);
  return standIns;
}

export function titleFieldOf(page: Page): Locator {
  return page.getByRole("textbox", { name: TITLE_LABEL, exact: true });
}

export function descriptionFieldOf(page: Page): Locator {
  return page.getByRole("textbox", { name: DESCRIPTION_LABEL, exact: true });
}

export function languageFieldOf(page: Page): Locator {
  return page.getByRole("combobox", { name: LANGUAGE_LABEL, exact: true });
}

export function roomFieldOf(page: Page): Locator {
  return page.getByRole("combobox", { name: ROOM_LABEL, exact: true });
}

/** The option a select field shows as chosen. */
export function chosenOptionOf(field: Locator): Locator {
  return field.locator("option:checked");
}
