// Spec 011 FR-006, spec 012 FR-006: a processing attempt's deadline, as the time it has left.

/** The milliseconds a processing attempt has left before its deadline, read when asked. */
export type TimeLeft = () => number;

/** The time left, or a throw when none is: the attempt then fails `processing-failed` and can be retried. */
export const timeLeftOrThrow = (timeLeftMs: TimeLeft) => {
  const left = timeLeftMs();
  if (left <= 0) throw new Error("No time left for the processing attempt");
  return left;
};
