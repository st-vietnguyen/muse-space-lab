/** A smooth step from 0 at `from` to 1 at `to`, with no crease at either end. */
export const smoothStep = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};
