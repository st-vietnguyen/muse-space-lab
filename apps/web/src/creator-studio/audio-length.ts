const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/**
 * A narration file's length in whole minutes and the seconds left, rounded to the nearest second (spec 012 FR-018:
 * minutes and seconds; the rounding is the lead's decision, notes.md "Deviations").
 */
export const minutesAndSecondsOf = (durationMs: number) => {
  const totalSeconds = Math.round(durationMs / MS_PER_SECOND);
  return { minutes: Math.floor(totalSeconds / SECONDS_PER_MINUTE), seconds: totalSeconds % SECONDS_PER_MINUTE };
};
