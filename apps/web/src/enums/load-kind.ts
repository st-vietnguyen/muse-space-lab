/** The states of the exhibition page while it loads its snapshot. */
export const loadKind = { loading: "loading", notFound: "not-found", error: "error", ready: "ready" } as const;

export type LoadKind = (typeof loadKind)[keyof typeof loadKind];
