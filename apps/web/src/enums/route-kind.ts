/** The kinds of address the app tells apart (spec 004 FR-005). */
export const routeKind = { exhibition: "exhibition", notExhibition: "not-exhibition", notFound: "not-found" } as const;

export type RouteKind = (typeof routeKind)[keyof typeof routeKind];
