import { describe, expect, test, vi } from "vitest";

import { createPageState, type PageWork } from "../../apps/web/src/auth/page-state.js";

// Spec 009 FR-001, FR-003, FR-004 (edge case "an answer that arrives after the person changed the email or the step"):
// the sign-in page's state, which changes with its step and its email, and how its requests run. A code request is
// dropped while one runs for the same state, and runs for a changed one; a code check is dropped while any check runs,
// whatever the state. Each run's work learns whether the page is still in the state it started in. Shape decided by the
// tests: `createPageState()` gives `change()`, `runSend(work)` and `runCheck(work)`; `work` gets `isCurrent`.

/** A work that runs until `finish` is called, recording each `isCurrent` it is given. */
function heldWork() {
  let finish: () => void = () => {};
  const work = vi.fn<PageWork>(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  return { work, finish: () => finish() };
}

const finishedWork = () => vi.fn<PageWork>(() => Promise.resolve());

describe("createPageState, code requests", () => {
  test("should drop a send asked again for the same page state while the first runs", async () => {
    const pageState = createPageState();
    const first = heldWork();
    const repeat = finishedWork();

    const running = pageState.runSend(first.work);
    await pageState.runSend(repeat);
    first.finish();
    await running;

    expect(first.work).toHaveBeenCalledTimes(1);
    expect(repeat).toHaveBeenCalledTimes(0);
  });

  test("should run a send asked after the page state changed while the first runs", async () => {
    const pageState = createPageState();
    const first = heldWork();
    const afterChange = finishedWork();

    const running = pageState.runSend(first.work);
    pageState.change();
    await pageState.runSend(afterChange);
    first.finish();
    await running;

    expect(afterChange).toHaveBeenCalledTimes(1);
  });

  test("should keep a newer send's marker when a send started before a change finishes after it", async () => {
    const pageState = createPageState();
    const older = heldWork();
    const newer = heldWork();
    const repeatOfNewer = finishedWork();

    const runningOlder = pageState.runSend(older.work);
    pageState.change();
    const runningNewer = pageState.runSend(newer.work);
    older.finish();
    await runningOlder;
    await pageState.runSend(repeatOfNewer);
    newer.finish();
    await runningNewer;

    expect(newer.work).toHaveBeenCalledTimes(1);
    expect(repeatOfNewer).toHaveBeenCalledTimes(0);
  });
});

describe("createPageState, code checks", () => {
  test("should drop a check asked while another check runs, also after the page state changed", async () => {
    const pageState = createPageState();
    const first = heldWork();
    const sameState = finishedWork();
    const changedState = finishedWork();

    const running = pageState.runCheck(first.work);
    await pageState.runCheck(sameState);
    pageState.change();
    await pageState.runCheck(changedState);
    first.finish();
    await running;

    expect(sameState).toHaveBeenCalledTimes(0);
    expect(changedState).toHaveBeenCalledTimes(0);
  });

  test("should run a check again once the running check has ended", async () => {
    const pageState = createPageState();
    const first = heldWork();
    const next = finishedWork();

    const running = pageState.runCheck(first.work);
    first.finish();
    await running;
    await pageState.runCheck(next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  test("should not let a running check hold back a send", async () => {
    const pageState = createPageState();
    const check = heldWork();
    const send = finishedWork();

    const running = pageState.runCheck(check.work);
    await pageState.runSend(send);
    check.finish();
    await running;

    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe.each(["runSend", "runCheck"] as const)("createPageState, %s", (run) => {
  test("should tell the work the page is current until the state changes, and not current after", async () => {
    const pageState = createPageState();
    const held = heldWork();
    const running = pageState[run](held.work);
    const isCurrent = held.work.mock.calls[0]?.[0];
    if (isCurrent === undefined) throw new Error("The work was not run");

    const beforeChange = isCurrent();
    pageState.change();
    const afterChange = isCurrent();
    held.finish();
    await running;

    expect([beforeChange, afterChange]).toEqual([true, false]);
  });

  test("should run again for the same page state after a work that rejected", async () => {
    const pageState = createPageState();
    const failing = vi.fn<PageWork>(() => Promise.reject(new Error("The request failed")));
    const next = finishedWork();

    await expect(pageState[run](failing)).rejects.toThrow("The request failed");
    await pageState[run](next);

    expect(next).toHaveBeenCalledTimes(1);
  });
});
