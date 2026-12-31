/**
 * The frames a room has drawn, as the watch counts them (spec 007b FR-017, FR-018). `framesPerSecond` is the frames
 * over the last second of counted time; `isSlow` turns true once the counted time reaches `WINDOW_MS` and the frames
 * over its last `WINDOW_MS` are fewer than `SLOW_BELOW` per second, and then stays true.
 */
export type FrameWatch = {
  readonly framesPerSecond: number;
  readonly isSlow: boolean;
  /** The counted time, in milliseconds. */
  readonly countedMs: number;
  /** The counted time at the end of each interval of the last `WINDOW_MS`, oldest first. */
  readonly intervalEnds: readonly number[];
  /** The time of the frame before, or `null` before the first frame and after `endRun`. */
  readonly lastFrameAt: number | null;
};

/** A drawn frame: its time, and whether the frame before it was not drawn for a move under way. */
export type WatchedFrame = { now: number; isFirstOfRun: boolean };

// How much counted time the slowness is judged over, in milliseconds (plan.md "The frame-rate watch").
const WINDOW_MS = 3000;
// A room that draws fewer frames per second than this over `WINDOW_MS` is slow (FR-017).
const SLOW_BELOW = 55;
const SECOND_MS = 1000;

export const newFrameWatch = (): FrameWatch => ({
  framesPerSecond: 0,
  isSlow: false,
  countedMs: 0,
  intervalEnds: [],
  lastFrameAt: null,
});

/**
 * The watch after one more drawn frame. The time up to the first frame of a run is not counted, however long; every
 * other interval is. A frame at the same time as the one before counts once.
 */
export const watchFrames = (watch: FrameWatch, { now, isFirstOfRun }: WatchedFrame): FrameWatch => {
  if (watch.lastFrameAt === now) return watch;
  if (isFirstOfRun || watch.lastFrameAt === null) return { ...watch, lastFrameAt: now };
  const countedMs = watch.countedMs + now - watch.lastFrameAt;
  const intervalEnds = [...watch.intervalEnds, countedMs].filter((end) => end > countedMs - WINDOW_MS);
  const isSlowNow = countedMs >= WINDOW_MS && intervalEnds.length < (SLOW_BELOW * WINDOW_MS) / SECOND_MS;
  return {
    framesPerSecond: intervalEnds.filter((end) => end > countedMs - SECOND_MS).length,
    isSlow: watch.isSlow || isSlowNow,
    countedMs,
    intervalEnds,
    lastFrameAt: now,
  };
};

/**
 * The watch with its run ended from outside the drawing (the page was hidden, the room did one-off work): the time up to
 * the next frame is not counted, as for the first frame of a run; what was counted stays.
 */
export const endRun = (watch: FrameWatch): FrameWatch => ({ ...watch, lastFrameAt: null });
