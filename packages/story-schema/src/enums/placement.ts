/** Where a Memory Reveal puts its archival image. */
export const placement = { over: "over", beside: "beside" } as const;

export type PlacementKind = (typeof placement)[keyof typeof placement];
