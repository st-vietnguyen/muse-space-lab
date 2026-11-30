/** What a story clock is doing. */
export const clockStatus = { paused: "paused", playing: "playing", finished: "finished" } as const;

export type ClockStatus = (typeof clockStatus)[keyof typeof clockStatus];
