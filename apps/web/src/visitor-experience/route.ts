import { routeKind } from "../enums/index.js";

// Spec 004 FR-005: the exhibition address is /e/{slug}; the slug follows HLD §9.4 and is never decoded.
export type Route =
  | { kind: typeof routeKind.exhibition; slug: string }
  | { kind: typeof routeKind.notExhibition }
  | { kind: typeof routeKind.notFound };

const SLUG = /^(?=.{3,60}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXHIBITION_PATH = /^\/e\/([^/]+)\/?$/;

export function slugFromPath(pathname: string): Route {
  const segment = EXHIBITION_PATH.exec(pathname)?.[1];
  if (segment === undefined) return { kind: routeKind.notExhibition };
  return SLUG.test(segment) ? { kind: routeKind.exhibition, slug: segment } : { kind: routeKind.notFound };
}

// Only called with a slug that slugFromPath accepted.
export function snapshotUrl(slug: string): string {
  return `/snapshots/exhibitions/${slug}.json`;
}
