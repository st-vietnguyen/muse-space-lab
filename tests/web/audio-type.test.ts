import { describe, expect, test } from "vitest";

import { audioTypeOf } from "../../apps/web/src/creator-studio/audio-type.js";
import { AudioType } from "../../packages/contracts/src/index.js";

// Spec 012 T011, FR-019 (plan, "The website"; spec, edge case "A browser that gives no type"): the type the narration
// page declares for a picked file. The type the browser gives decides: `audio/mpeg` and `audio/mp3` are MP3,
// `audio/mp4`, `audio/x-m4a` and `audio/m4a` are M4A, any other type is no narration type, whatever the file's name.
// Only when the browser gives no type does the extension decide, `.mp3` or `.m4a` in any case. No type means the page
// refuses the file as unsupported without a request. Shape decided by the plan: `audioTypeOf({ type, name })`, which a
// `File` fits, gives an `AudioType` or `undefined`.

describe("audioTypeOf with the type the browser gives", () => {
  test.each([
    ["audio/mpeg", AudioType.Mpeg],
    ["audio/mp3", AudioType.Mpeg],
    ["audio/mp4", AudioType.Mp4],
    ["audio/x-m4a", AudioType.Mp4],
    ["audio/m4a", AudioType.Mp4],
  ])("should give %j as %j", (type, audioType) => {
    expect(audioTypeOf({ type, name: "narration" })).toBe(audioType);
  });

  test.each(["audio/wav", "video/mp4", "audio/x-wav", "audio/ogg", "image/jpeg"])(
    "should give no type for %j",
    (type) => {
      expect(audioTypeOf({ type, name: "narration" })).toBeUndefined();
    },
  );

  test("should take the browser's type over the extension", () => {
    expect(audioTypeOf({ type: "audio/mpeg", name: "narration.m4a" })).toBe(AudioType.Mpeg);
    expect(audioTypeOf({ type: "audio/mp4", name: "narration.mp3" })).toBe(AudioType.Mp4);
  });

  test("should give no type for a type that is not ours, even with an .mp3 name", () => {
    expect(audioTypeOf({ type: "audio/wav", name: "narration.mp3" })).toBeUndefined();
  });
});

describe("audioTypeOf when the browser gives no type", () => {
  test.each([
    ["narration.mp3", AudioType.Mpeg],
    ["narration.MP3", AudioType.Mpeg],
    ["narration.m4a", AudioType.Mp4],
    ["narration.M4A", AudioType.Mp4],
    ["take.two.final.Mp3", AudioType.Mpeg],
  ])("should give %j as %j", (name, audioType) => {
    expect(audioTypeOf({ type: "", name })).toBe(audioType);
  });

  test.each(["narration.wav", "narration", "narration.mp3.wav", "narration.mp4", "narrationmp3", "narration.mp3 "])(
    "should give no type for %j",
    (name) => {
      expect(audioTypeOf({ type: "", name })).toBeUndefined();
    },
  );

  test("should read the type of a File the browser gave no type", () => {
    expect(audioTypeOf(new File([new Uint8Array([0xff, 0xfb])], "narration.m4a", { type: "" }))).toBe(AudioType.Mp4);
  });
});
