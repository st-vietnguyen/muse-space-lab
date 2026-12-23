import { describe, expect, test } from "vitest";

import { oneAtATime } from "../../apps/api/src/media/one-at-a-time.js";

// Spec 011 FR-014: the server processes one image at a time, and the others wait their turn in order. Each task starts
// only after the one before it ended, whether it ended with a result or an error; each caller gets its own task's
// result or error, and an error never stops the tasks after it.

/** A promise the test settles when it chooses. */
const held = <T>() => {
  let settle: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
};

/** Lets every task that may start now start, so a test sees what has not started. */
const settleWaitingWork = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("oneAtATime", () => {
  test("should end three tasks in the order given when the first is the slowest", async () => {
    const queue = oneAtATime();
    const first = held<void>();
    const ended: number[] = [];

    const runs = [
      queue.run(async () => {
        await first.promise;
        ended.push(1);
      }),
      queue.run(async () => {
        ended.push(2);
      }),
      queue.run(async () => {
        ended.push(3);
      }),
    ];
    first.settle();
    await Promise.all(runs);

    expect(ended).toEqual([1, 2, 3]);
  });

  test("should start the second task only after the first ended", async () => {
    const queue = oneAtATime();
    const first = held<void>();
    const started: string[] = [];

    const firstRun = queue.run(async () => {
      started.push("first");
      await first.promise;
    });
    const secondRun = queue.run(async () => {
      started.push("second");
    });
    await settleWaitingWork();

    expect(started).toEqual(["first"]);

    first.settle();
    await Promise.all([firstRun, secondRun]);

    expect(started).toEqual(["first", "second"]);
  });

  test("should give a task's error to its caller and still run the next task", async () => {
    const queue = oneAtATime();
    const failure = new Error("storage did not answer");

    const failedRun = queue.run(async () => {
      throw failure;
    });
    const nextRun = queue.run(async () => "next ran");

    await expect(failedRun).rejects.toBe(failure);
    await expect(nextRun).resolves.toBe("next ran");
  });

  test("should give each caller the result of its own task", async () => {
    const queue = oneAtATime();

    const results = await Promise.all([
      queue.run(async () => "first image"),
      queue.run(async () => 2),
      queue.run(async () => ({ image: "third" })),
    ]);

    expect(results).toEqual(["first image", 2, { image: "third" }]);
  });
});
