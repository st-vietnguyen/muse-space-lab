// Spec 004 FR-005: the exhibition address is /e/{slug}; the slug follows HLD §9.4 and is never decoded.
export type Route = { kind: "exhibition"; slug: string } | { kind: "not-exhibition" } | { kind: "not-found" };

const SLUG = /^(?=.{3,60}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXHIBITION_PATH = /^\/e\/([^/]+)\/?$/;

export function slugFromPath(pathname: string): Route {
  const segment = EXHIBITION_PATH.exec(pathname)?.[1];
  if (segment === undefined) return { kind: "not-exhibition" };
  return SLUG.test(segment) ? { kind: "exhibition", slug: segment } : { kind: "not-found" };
}

// Only called with a slug that slugFromPath accepted.
export function snapshotUrl(slug: string): string {
  return `/snapshots/exhibitions/${slug}.json`;
}
