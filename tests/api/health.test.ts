import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { HealthState } from "../../apps/api/src/enums/index.js";
import { checkHealth, HEALTH_TIMEOUT_MS } from "../../apps/api/src/health.js";

// Spec 008 T002: the health check, with a fake ping.

const OK_ANSWER = { statusCode: 200, body: { status: HealthState.Ok, database: HealthState.Ok } };
const UNAVAILABLE_ANSWER = {
  statusCode: 503,
  body: { status: HealthState.Unavailable, database: HealthState.Unavailable },
};

describe("checkHealth", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("should answer 200 with both states ok when the ping resolves", async () => {
    expect(await checkHealth(() => Promise.resolve(), HEALTH_TIMEOUT_MS)).toEqual(OK_ANSWER);
  });

  test("should answer 503 with both states unavailable and no error text when the ping rejects", async () => {
    const answer = await checkHealth(
      () => Promise.reject(new Error("connection refused secret-host")),
      HEALTH_TIMEOUT_MS,
    );

    expect(answer).toEqual(UNAVAILABLE_ANSWER);
    expect(JSON.stringify(answer)).not.toContain("secret-host");
  });

  test("should have a time limit of 3000 ms", () => {
    expect(HEALTH_TIMEOUT_MS).toBe(3000);
  });

  test("should give no answer at 2999 ms and the 503 answer at 3000 ms when the ping never settles", async () => {
    const answers: unknown[] = [];
    void checkHealth(() => new Promise<void>(() => {}), HEALTH_TIMEOUT_MS).then((answer) => answers.push(answer));

    await vi.advanceTimersByTimeAsync(2999);
    expect(answers).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(answers).toEqual([UNAVAILABLE_ANSWER]);
  });

  test("should leave no timer behind when the ping resolves first", async () => {
    await checkHealth(() => Promise.resolve(), HEALTH_TIMEOUT_MS);

    expect(vi.getTimerCount()).toBe(0);
  });

  test("should leave no timer behind when the ping rejects first", async () => {
    await checkHealth(() => Promise.reject(new Error("down")), HEALTH_TIMEOUT_MS);

    expect(vi.getTimerCount()).toBe(0);
  });

  test("should raise no unhandled rejection when the ping rejects after the time limit", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown): number => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      let rejectPing: (error: Error) => void = () => {};
      const ping = (): Promise<void> =>
        new Promise<void>((_resolve, reject) => {
          rejectPing = reject;
        });
      const answers: unknown[] = [];
      void checkHealth(ping, HEALTH_TIMEOUT_MS).then((answer) => answers.push(answer));

      await vi.advanceTimersByTimeAsync(HEALTH_TIMEOUT_MS);
      rejectPing(new Error("late failure"));
      await vi.advanceTimersByTimeAsync(10);
      // unhandledRejection fires after the microtask queue drains, on a real tick.
      vi.useRealTimers();
      await new Promise((resolve) => setImmediate(resolve));

      expect(answers).toEqual([UNAVAILABLE_ANSWER]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  test("should call the ping once per check, and again for the next check", async () => {
    const ping = vi.fn(() => Promise.resolve());

    await checkHealth(ping, HEALTH_TIMEOUT_MS);
    expect(ping).toHaveBeenCalledTimes(1);

    await checkHealth(ping, HEALTH_TIMEOUT_MS);
    expect(ping).toHaveBeenCalledTimes(2);
  });

  test("should answer 200 again after a failed check when the ping recovers", async () => {
    const ping = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce();

    expect((await checkHealth(ping, HEALTH_TIMEOUT_MS)).statusCode).toBe(503);
    expect(await checkHealth(ping, HEALTH_TIMEOUT_MS)).toEqual(OK_ANSWER);
  });

  test("should answer 503 with both states unavailable and leave no timer when the ping throws synchronously", async () => {
    const throwingPing = (): Promise<void> => {
      throw new Error("connection refused secret-host");
    };

    const answer = await checkHealth(throwingPing, HEALTH_TIMEOUT_MS);

    expect(answer).toEqual(UNAVAILABLE_ANSWER);
    expect(JSON.stringify(answer)).not.toContain("secret-host");
    expect(vi.getTimerCount()).toBe(0);
  });
});
