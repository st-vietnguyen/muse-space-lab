import { RouteKind } from "../enums/index.js";

// Spec 004 FR-005: the exhibition address is /e/{slug}; the slug follows HLD §9.4 and is never decoded.
export type Route =
  { kind: RouteKind.Exhibition; slug: string } | { kind: RouteKind.NotExhibition } | { kind: RouteKind.NotFound };

const SLUG = /^(?=.{3,60}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXHIBITION_PATH = /^\/e\/([^/]+)\/?$/;

export function slugFromPath(pathname: string): Route {
  const segment = EXHIBITION_PATH.exec(pathname)?.[1];
  if (segment === undefined) return { kind: RouteKind.NotExhibition };
  return SLUG.test(segment) ? { kind: RouteKind.Exhibition, slug: segment } : { kind: RouteKind.NotFound };
}

// Only called with a slug that slugFromPath accepted.
export function snapshotUrl(slug: string): string {
  return `/snapshots/exhibitions/${slug}.json`;
}
