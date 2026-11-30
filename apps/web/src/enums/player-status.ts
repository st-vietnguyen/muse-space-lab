/** The states of the story player while it loads its images. */
export const playerStatus = { loading: "loading", ready: "ready", failed: "failed" } as const;

export type PlayerStatus = (typeof playerStatus)[keyof typeof playerStatus];
