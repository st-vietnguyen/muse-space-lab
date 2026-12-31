import { describe, expect, test } from "vitest";

import { minutesAndSecondsOf } from "../../apps/web/src/creator-studio/audio-length.js";
import i18n from "../../apps/web/src/i18n.js";

// Spec 012 T012, FR-018 (added after the code, code review round 1): the length of a ready narration file as the
// narration page shows it, minutes and seconds, rounded to the nearest second (the lead's decision, notes.md
// "Deviations"). `minutesAndSecondsOf(durationMs)` gives `{ minutes, seconds }`; the page's text
// `studio.audio.length` writes them as m:ss, the seconds always two digits.

describe("minutesAndSecondsOf", () => {
  test.each([
    [0, { minutes: 0, seconds: 0 }],
    [499, { minutes: 0, seconds: 0 }],
    [500, { minutes: 0, seconds: 1 }],
    [65_000, { minutes: 1, seconds: 5 }],
    [59_499, { minutes: 0, seconds: 59 }],
    [59_500, { minutes: 1, seconds: 0 }],
    [299_499, { minutes: 4, seconds: 59 }],
    [299_500, { minutes: 5, seconds: 0 }],
    [300_000, { minutes: 5, seconds: 0 }],
    [54_988, { minutes: 0, seconds: 55 }],
  ])("should give %d ms as %j", (durationMs, expected) => {
    expect(minutesAndSecondsOf(durationMs)).toStrictEqual(expected);
  });
});

describe("the narration page's length text", () => {
  test.each([
    [0, "0:00"],
    [7_000, "0:07"],
    [65_000, "1:05"],
    [59_500, "1:00"],
    [299_499, "4:59"],
    [600_000, "10:00"],
  ])("should show %d ms as %s", (durationMs, text) => {
    expect(i18n.t("studio.audio.length", minutesAndSecondsOf(durationMs))).toBe(text);
  });
});
