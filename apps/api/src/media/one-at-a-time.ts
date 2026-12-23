/** Runs tasks one at a time, in the order they are given (FR-014). */
export type OneAtATime = { run: <T>(task: () => Promise<T>) => Promise<T> };

/**
 * A queue of tasks: each starts once the one before it ended, with a result or an error, and its caller gets its own
 * task's result or error. One per server process.
 */
export const oneAtATime = (): OneAtATime => {
  let previous: Promise<unknown> = Promise.resolve();
  return {
    run: (task) => {
      const result = previous.then(() => task());
      // The chain keeps no task's result, so a large one is released once its caller has it.
      previous = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  };
};
