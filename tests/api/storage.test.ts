import { setTimeout as sleep } from "node:timers/promises";

import { afterEach, describe, expect, test } from "vitest";

import { s3MediaStorage } from "../../apps/api/src/media/storage.js";
import { holdPort } from "../support/processes.js";

// Spec 011 T004: a storage call that never gets an answer ends when its `abortSignal` fires, because the signal
// reaches the SDK's request (plan "Storage": the attempt's deadline bounds every storage call). The storage address
// is a port that accepts the connection and never answers; the settings are made up.

const ABORT_AFTER_MS = 200;
// Far below the test's limit: a request the signal does not reach waits for ever and fails here, not on the limit.
const SETTLE_LIMIT_MS = 2_000;
const TEST_LIMIT_MS = 10_000;

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

describe("s3MediaStorage against a storage that never answers", () => {
  test(
    "should reject sizeOf as aborted once its signal fires while the request waits for an answer",
    { timeout: TEST_LIMIT_MS },
    async () => {
      let connectionCount = 0;
      const held = await holdPort(() => {
        connectionCount += 1;
      });
      closers.push(held.close);
      const storage = s3MediaStorage({
        s3Url: `http://127.0.0.1:${held.port}/storage/v1/s3`,
        region: "made-up-region",
        accessKeyId: "made-up-access-key-id",
        secretAccessKey: "made-up-secret-access-key",
        publicUrl: "http://127.0.0.1:1/storage/v1/object/public/media-public",
      });
      const stopWaiting = new AbortController();

      const outcome = await Promise.race([
        storage.sizeOf("creator/image", { abortSignal: AbortSignal.timeout(ABORT_AFTER_MS) }).then(
          () => ({ name: "answered" }),
          (error: unknown) => error,
        ),
        sleep(SETTLE_LIMIT_MS, { name: "still waiting" }, { signal: stopWaiting.signal }).catch(() => undefined),
      ]);
      stopWaiting.abort();

      expect(outcome).toMatchObject({ name: "AbortError" });
      expect(connectionCount).toBe(1);
    },
  );
});
