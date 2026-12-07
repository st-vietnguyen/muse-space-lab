import { afterEach, describe, expect, test, vi } from "vitest";

import {
  ClockStatus,
  createStoryClock,
  createStoryPlayback,
  NarrationReportType,
  type Reading,
} from "../../packages/story-runtime/src/index.js";
import type { Story } from "../../packages/story-schema/src/story.js";
import { createSimulatedAudio } from "./simulated-audio.js";
import { narrationFromZero, narrationToEnd, referenceTiming, withoutNarration } from "./stories.js";

// Spec 005 FR-001 to FR-008, FR-010, FR-011, SC-001: the narration control keeps a sound element in line with the
// story clock. Time is a variable the test sets, shared by the clock and the simulated element; no test waits.
// Reference timing: scenes 15 s + 25 s + 25 s = 65 000 ms, narration from S = 5 000 ms lasting D = 55 000 ms (span
// 5 000 to 60 000 ms). The reference sound file is 54 988 ms long (plan.md, "The sound file").
const S = 5_000;
const REFERENCE_FILE_MS = 54_988;
// A file longer than the span, so the element is still playing when the story time leaves it.
const LONG_FILE_MS = 70_000;
// One frame of the player's loop.
const FRAME_MS = 16;

function setup({ story = referenceTiming, fileMs = REFERENCE_FILE_MS }: { story?: Story; fileMs?: number } = {}) {
  let source = 0;
  const now = () => source;
  const clock = createStoryClock(story, now);
  const audio = createSimulatedAudio(now, fileMs);
  const playback = createStoryPlayback(story, clock, audio);
  const finished = vi.fn();
  clock.onFinished(finished);
  const advance = (ms: number) => {
    source += ms;
  };
  return {
    clock,
    audio,
    playback,
    finished,
    advance,
    // The player's frame loop: a reading every frame for `durationMs` of simulated time; `beforeReading` runs at each
    // frame with the time that passed, before its reading. Gives back the control's readings.
    frames: (durationMs: number, beforeReading: (passedMs: number) => void = () => undefined) => {
      const readAfter = (passedMs: number) => {
        advance(passedMs);
        beforeReading(passedMs);
        return playback.read();
      };
      const steps = Math.floor(durationMs / FRAME_MS);
      return [...Array.from({ length: steps }, () => readAfter(FRAME_MS)), readAfter(durationMs - steps * FRAME_MS)];
    },
    // |story time − (S + narration position)|, from one reading (by default the clock's now) and the element's position.
    gap: (reading: Reading = clock.read()) => Math.abs(reading.timeMs - (S + audio.currentTime * 1_000)),
  };
}

// A story played up to `timeMs` inside the span: the first reading there starts the element, which reports it.
function playingAt(timeMs: number, options: { story?: Story; fileMs?: number } = {}) {
  const playingStory = setup(options);
  playingStory.playback.play();
  playingStory.advance(timeMs);
  playingStory.playback.read();
  playingStory.audio.emit(NarrationReportType.Playing);
  return playingStory;
}

// Lets promise callbacks run: the control handles the rejection of the element's `play()` a few microtasks later.
const settlePromises = (turns = 10): Promise<void> =>
  turns === 0 ? Promise.resolve() : Promise.resolve().then(() => settlePromises(turns - 1));

afterEach(() => {
  vi.useRealTimers();
});

describe("the lead-in", () => {
  test("should leave the element paused and never played through readings up to 4 999 ms", () => {
    const { playback, audio, frames, clock } = setup();
    playback.play();
    frames(4_999);
    expect(clock.read().timeMs).toBe(4_999);
    expect(audio.playCount()).toBe(0);
    expect(audio.paused).toBe(true);
  });
});

describe("the start at S", () => {
  test("should play the element from where it stands at the first reading at or after 5 000 and play it once", () => {
    const { playback, audio, advance, frames } = setup();
    playback.play();
    advance(4_990);
    playback.read();
    advance(18);
    expect(playback.read()).toMatchObject({ timeMs: 5_008, narrationMs: 8 });
    expect(audio.currentTime * 1_000).toBe(0);
    expect(audio.paused).toBe(false);
    expect(audio.playCount()).toBe(1);
    frames(1_000);
    expect(audio.playCount()).toBe(1);
  });
});

describe("the element's events", () => {
  test.each([NarrationReportType.Playing, NarrationReportType.Seeked])(
    "should set the next reading's time to S + the element's position after a %s event",
    (type) => {
      const { audio, advance, clock } = playingAt(20_000);
      audio.slip(80);
      advance(500);
      audio.emit(type);
      expect(clock.read().timeMs).toBe(20_420);
      expect(clock.read().timeMs).toBe(S + audio.currentTime * 1_000);
    },
  );

  test("should stop the time on waiting and continue from S + the element's position on playing", () => {
    const { audio, advance, clock } = playingAt(20_000);
    audio.stall();
    advance(2_000);
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: ClockStatus.Buffering });
    audio.slip(30);
    audio.resume();
    expect(clock.read()).toMatchObject({ timeMs: 19_970, status: ClockStatus.Playing });
    advance(500);
    expect(clock.read().timeMs).toBe(20_470);
  });

  test.each([NarrationReportType.TimeUpdate, NarrationReportType.Seeked])(
    "should keep the story buffering on a %s event while the element waits",
    (type) => {
      const { audio, advance, clock } = playingAt(20_000);
      audio.stall();
      audio.emit(type);
      advance(1_000);
      expect(clock.read()).toMatchObject({ timeMs: 20_000, status: ClockStatus.Buffering });
    },
  );
});

describe("in step", () => {
  // Corrected by T011 (FR-032): it ran 60 ms behind, which the control no longer leaves so; beyond 50 ms see
  // "following the narration between its reports".
  test("should leave the element alone while it runs 40 ms behind and close the gap at its next timeupdate", () => {
    const { audio, frames, gap } = playingAt(20_000);
    audio.slip(40);
    const setsBefore = audio.positionSetCount();
    const gaps = Array.from({ length: 4 }).map(() => {
      frames(250);
      return gap();
    });
    expect(Math.max(...gaps)).toBeLessThanOrEqual(100);
    expect(gaps).toEqual([40, 40, 40, 40]);
    expect(audio.positionSetCount()).toBe(setsBefore);
    audio.emit(NarrationReportType.TimeUpdate);
    expect(gap()).toBe(0);
  });
});

// T011 (FR-032): while the story plays inside the span and the element plays, every reading and every command compares
// the clock's narration position with the element's; more than 50 ms apart, the element's position goes to the clock as
// a position report and the reading is the clock's after it. The element is only read.
const FOLLOW_LIMIT_MS = 50;

describe("following the narration between its reports", () => {
  test("should report a narration that slipped 60 ms behind at the next reading, with no event and no position write", () => {
    const { audio, advance, playback, clock } = playingAt(20_000);
    audio.slip(60);
    const writes = audio.positionSetCount();
    advance(FRAME_MS);
    const reading = playback.read();
    expect(reading.timeMs).toBe(19_956);
    expect(reading.timeMs).toBe(S + audio.currentTime * 1_000);
    expect(clock.read().timeMs).toBe(19_956);
    expect(audio.positionSetCount()).toBe(writes);
    advance(250);
    expect(playback.read().timeMs).toBe(20_206);
  });

  test.each([
    ["behind", 50],
    ["ahead of", -50],
  ])("should report nothing for a narration 50 ms %s the clock and let the clock run on", (_side, behindMs) => {
    const { audio, advance, playback } = playingAt(20_000);
    audio.slip(behindMs);
    expect(playback.read().timeMs).toBe(20_000);
    advance(500);
    expect(playback.read().timeMs).toBe(20_500);
    expect(audio.currentTime * 1_000).toBe(15_500 - behindMs);
  });

  test.each([
    ["behind", 51, 19_949],
    ["ahead of", -51, 20_051],
  ])("should bring the clock to a narration 51 ms %s it at the reading", (_side, behindMs, timeMs) => {
    const { audio, playback } = playingAt(20_000);
    audio.slip(behindMs);
    expect(playback.read().timeMs).toBe(timeMs);
  });

  test("should take the clock forward to a narration 60 ms ahead of it", () => {
    const { audio, advance, playback } = playingAt(20_000);
    audio.slip(-60);
    const writes = audio.positionSetCount();
    advance(FRAME_MS);
    expect(playback.read().timeMs).toBe(20_076);
    expect(audio.positionSetCount()).toBe(writes);
  });

  test("should follow a narration 60 ms behind on a play() while it already plays, without playing it again", () => {
    const { audio, playback, clock } = playingAt(20_000);
    audio.slip(60);
    const plays = audio.playCount();
    playback.play();
    expect(clock.read().timeMs).toBe(19_940);
    expect(audio.playCount()).toBe(plays);
  });
});

// SC-001, FR-032: a narration whose position stands still while the clock runs, read every frame. The gap of each
// reading is |story time − (S + the element's position)|; frames of 16 ms make the clock run 16, 32, 48 and then 64 ms
// ahead, where the reading reports the element and shows the gap closed.
describe("a narration that stands still while the clock runs", () => {
  // The control's readings every frame for `durationMs` while the element's position stands still (it moves back at
  // each frame by the time that passed), and the gap of each. The position is the same at every reading, so the gaps
  // can be taken after the frames.
  const standingGaps = ({ audio, frames, gap }: ReturnType<typeof setup>, durationMs: number) =>
    frames(durationMs, (passedMs) => audio.slip(passedMs)).map((reading) => gap(reading));
  const STANDING_200_MS_GAPS = [16, 32, 48, 0, 16, 32, 48, 0, 16, 32, 48, 0, 8];

  test("should keep every reading within 50 ms of a narration that stands for 200 ms right after its start at S", () => {
    const playingStory = setup();
    playingStory.playback.play();
    playingStory.advance(5_000);
    expect(playingStory.playback.read().timeMs).toBe(S);
    const gaps = standingGaps(playingStory, 200);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(FOLLOW_LIMIT_MS);
    expect(gaps).toEqual(STANDING_200_MS_GAPS);
    expect(playingStory.audio.positionSetCount()).toBe(0);
  });

  test("should keep every reading within 50 ms of a narration that stands for 200 ms after a resume", () => {
    const playingStory = playingAt(20_000);
    playingStory.playback.pause();
    playingStory.advance(3_000);
    playingStory.playback.play();
    const writes = playingStory.audio.positionSetCount();
    const gaps = standingGaps(playingStory, 200);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(FOLLOW_LIMIT_MS);
    expect(gaps).toEqual(STANDING_200_MS_GAPS);
    expect(playingStory.audio.positionSetCount()).toBe(writes);
  });

  test("should keep every reading within 50 ms of a narration that stands for 200 ms while and after it seeks", () => {
    const playingStory = playingAt(20_000);
    playingStory.playback.seek(30_000);
    const writes = playingStory.audio.positionSetCount();
    const whileSeeking = standingGaps(playingStory, 100);
    playingStory.audio.emit(NarrationReportType.Seeked);
    const afterSeeked = standingGaps(playingStory, 100);
    expect(Math.max(...whileSeeking, ...afterSeeked)).toBeLessThanOrEqual(FOLLOW_LIMIT_MS);
    expect(whileSeeking).toEqual([16, 32, 48, 0, 16, 32, 36]);
    expect(afterSeeked).toEqual([16, 32, 48, 0, 16, 32, 36]);
    expect(playingStory.audio.currentTime).toBe(25);
    expect(playingStory.audio.positionSetCount()).toBe(writes);
  });
});

describe("following the narration only while it plays inside the span", () => {
  test("should report nothing for a narration 60 ms away while the story is paused", () => {
    const { audio, advance, playback } = playingAt(20_000);
    playback.pause();
    audio.slip(60);
    advance(1_000);
    expect(playback.read()).toMatchObject({ timeMs: 20_000, status: ClockStatus.Paused });
  });

  test("should report nothing for a narration 60 ms away while the story waits for it", () => {
    const { audio, frames, playback } = playingAt(20_000);
    audio.stall();
    audio.slip(60);
    frames(1_000);
    expect(playback.read()).toMatchObject({ timeMs: 20_000, status: ClockStatus.Buffering });
  });

  test("should play on in silence past a narration that ended before the span does, without pulling the clock back", () => {
    const { audio, frames, playback } = playingAt(50_000, { fileMs: 50_000 });
    frames(5_000);
    expect(audio.ended).toBe(true);
    frames(1_000);
    expect(playback.read()).toMatchObject({ timeMs: 56_000, status: ClockStatus.Playing, narrationMs: 51_000 });
    expect(audio.currentTime * 1_000).toBe(50_000);
  });

  test("should keep the clock's time in the lead-in while an element plays there", () => {
    const { audio, advance, playback } = setup();
    playback.play();
    void audio.play();
    advance(2_000);
    expect(playback.read()).toMatchObject({ timeMs: 2_000, status: ClockStatus.Playing });
    expect(playback.read().narrationMs).toBeUndefined();
  });

  test("should keep the clock's time after the span while an element 500 ms away still plays there", () => {
    const { audio, advance, playback } = playingAt(58_000, { fileMs: LONG_FILE_MS });
    advance(3_000);
    audio.slip(500);
    expect(audio.paused).toBe(false);
    expect(playback.read()).toMatchObject({ timeMs: 61_000, status: ClockStatus.Playing });
  });

  test("should not read the element at all for a story without narration", () => {
    let source = 0;
    const now = () => source;
    const clock = createStoryClock(withoutNarration, now);
    const accessed: string[] = [];
    const watched = new Proxy(createSimulatedAudio(now, REFERENCE_FILE_MS), {
      get: (target, key, receiver) => {
        accessed.push(String(key));
        return Reflect.get(target, key, receiver);
      },
    });
    const playback = createStoryPlayback(withoutNarration, clock, watched);
    playback.play();
    Array.from({ length: 1_000 }).forEach(() => {
      source += FRAME_MS;
      playback.read();
    });
    playback.seek(30_000);
    playback.pause();
    playback.play();
    playback.read();
    expect(accessed).toEqual([]);
  });
});

describe("pause", () => {
  test("should pause the element in the same call and resume it after 10 minutes from the same position", () => {
    const { playback, audio, advance, frames } = playingAt(20_000);
    advance(1_000);
    audio.emit(NarrationReportType.TimeUpdate);
    const pausedAtMs = audio.currentTime * 1_000;
    expect(pausedAtMs).toBe(16_000);
    playback.pause();
    expect(audio.paused).toBe(true);
    advance(600_000);
    frames(1_000);
    playback.play();
    expect(audio.paused).toBe(false);
    const moved = Math.abs(audio.currentTime * 1_000 - pausedAtMs);
    expect(moved).toBeLessThanOrEqual(50);
    expect(moved).toBe(0);
    expect(playback.read().narrationMs).toBe(audio.currentTime * 1_000);
  });

  test("should pause the element while it waits and not resume the story on its playing event", () => {
    const { playback, audio, advance, clock } = playingAt(20_000);
    audio.stall();
    playback.pause();
    expect(audio.paused).toBe(true);
    audio.emit(NarrationReportType.Playing);
    advance(2_000);
    expect(playback.read()).toMatchObject({ timeMs: 20_000, status: ClockStatus.Paused });
    expect(clock.read().status).toBe(ClockStatus.Paused);
    expect(audio.paused).toBe(true);
  });
});

describe("seek", () => {
  test("should move a playing element to 25 s in the same call and be in step after seeked and playing", () => {
    const { playback, audio, advance, gap } = playingAt(20_000);
    playback.seek(30_000);
    expect(audio.currentTime).toBe(25);
    expect(audio.paused).toBe(false);
    audio.slip(70);
    advance(200);
    audio.emit(NarrationReportType.Seeked);
    audio.emit(NarrationReportType.Playing);
    expect(gap()).toBeLessThanOrEqual(100);
    expect(gap()).toBe(0);
  });

  test("should move a paused element to 15.02 s, keep it paused, and play it from there", () => {
    const { playback, audio, frames } = playingAt(10_000);
    playback.pause();
    const plays = audio.playCount();
    playback.seek(20_020);
    expect(audio.currentTime).toBeCloseTo(15.02, 9);
    expect(audio.paused).toBe(true);
    frames(1_000);
    expect(audio.paused).toBe(true);
    expect(audio.playCount()).toBe(plays);
    playback.play();
    expect(audio.paused).toBe(false);
    expect(audio.currentTime).toBeCloseTo(15.02, 9);
  });

  test.each([2_000, 62_000])("should pause a playing element in the same call on a seek to %s ms", (timeMs) => {
    const { playback, audio } = playingAt(20_000);
    playback.seek(timeMs);
    expect(audio.paused).toBe(true);
  });

  test("should position and play the element in the same call on a seek from the lead-in into the span", () => {
    const { playback, audio, advance } = setup();
    playback.play();
    advance(1_000);
    playback.read();
    playback.seek(30_000);
    expect(audio.currentTime).toBe(25);
    expect(audio.paused).toBe(false);
    expect(audio.playCount()).toBe(1);
  });

  test("should move a waiting element and continue the story from the target when it plays", () => {
    const { playback, audio, advance, clock } = playingAt(20_000);
    audio.stall();
    playback.seek(30_000);
    expect(audio.currentTime).toBe(25);
    audio.emit(NarrationReportType.Seeked);
    audio.resume();
    expect(clock.read()).toMatchObject({ timeMs: 30_000, status: ClockStatus.Playing });
    advance(500);
    expect(clock.read().timeMs).toBe(30_500);
  });
});

describe("the span's end", () => {
  test("should pause an element that is still playing at the reading at 60 000 ms", () => {
    const { audio, advance, playback } = playingAt(59_000, { fileMs: LONG_FILE_MS });
    advance(990);
    playback.read();
    expect(audio.paused).toBe(false);
    advance(10);
    expect(playback.read().timeMs).toBe(60_000);
    expect(audio.paused).toBe(true);
  });

  test("should not play again an element that ended at 54 988 ms, and run the clock on to the story's end", () => {
    const { audio, frames, playback, finished } = playingAt(50_000);
    frames(9_988);
    expect(audio.ended).toBe(true);
    audio.emit(NarrationReportType.TimeUpdate);
    expect(playback.read().timeMs).toBe(59_988);
    frames(12);
    expect(audio.playCount()).toBe(1);
    expect(audio.paused).toBe(true);
    frames(5_000);
    expect(playback.read()).toMatchObject({ timeMs: 65_000, status: ClockStatus.Finished });
    expect(audio.playCount()).toBe(1);
    expect(finished).toHaveBeenCalledTimes(1);
  });
});

describe("the story's end and replay", () => {
  test("should pause an element that is still playing at the first reading after the story ended", () => {
    const { audio, advance, playback } = playingAt(58_000, { fileMs: LONG_FILE_MS });
    advance(8_000);
    expect(audio.paused).toBe(false);
    expect(playback.read().status).toBe(ClockStatus.Finished);
    expect(audio.paused).toBe(true);
  });

  test("should replay from time 0 and play the ended element from position 0 at the reading at S", () => {
    const { audio, frames, advance, playback } = playingAt(50_000);
    frames(15_000);
    expect(playback.read().status).toBe(ClockStatus.Finished);
    expect(audio.ended).toBe(true);
    playback.restart();
    expect(playback.read().timeMs).toBe(0);
    expect(audio.paused).toBe(true);
    frames(4_990);
    expect(audio.paused).toBe(true);
    expect(audio.playCount()).toBe(1);
    advance(10);
    expect(playback.read().timeMs).toBe(5_000);
    expect(audio.paused).toBe(false);
    expect(audio.currentTime).toBe(0);
    expect(audio.playCount()).toBe(2);
  });

  test("should position the element at 0 and play it in the same call on restart when the narration starts at 0", () => {
    const { audio, advance, playback } = setup({ story: narrationFromZero, fileMs: 30_000 });
    playback.play();
    expect(audio.paused).toBe(false);
    advance(66_000);
    expect(playback.read().status).toBe(ClockStatus.Finished);
    expect(audio.paused).toBe(true);
    const writes = audio.positionSetCount();
    playback.restart();
    expect(audio.currentTime).toBe(0);
    expect(audio.paused).toBe(false);
    expect(audio.playCount()).toBe(2);
    expect(audio.positionSetCount()).toBe(writes + 1);
  });
});

// Review of the whole branch, RF1 (FR-002, FR-005, FR-006; plan.md, "Seek"): a seek into the lead-in writes position 0,
// so a narration that reached the end of its sound file (54 988 ms, shorter than D) plays again at S; a seek after the
// span writes nothing.
describe("a seek into the lead-in", () => {
  test("should play the ended element again from position 0 at S after a seek to 1 000 ms past the span's end", () => {
    const { audio, frames, advance, playback } = playingAt(50_000);
    frames(11_000);
    expect(playback.read()).toMatchObject({ timeMs: 61_000, status: ClockStatus.Playing });
    expect(audio.ended).toBe(true);
    playback.seek(1_000);
    frames(3_990);
    expect(audio.paused).toBe(true);
    expect(audio.playCount()).toBe(1);
    advance(10);
    expect(playback.read()).toMatchObject({ timeMs: 5_000, status: ClockStatus.Playing, narrationMs: 0 });
    expect(audio.paused).toBe(false);
    expect(audio.playCount()).toBe(2);
    expect(audio.currentTime).toBe(0);
  });

  test("should play the ended element again from position 0 at S after a seek to 0 from the finished story and play", () => {
    const { audio, frames, advance, playback } = playingAt(50_000);
    frames(15_000);
    expect(playback.read().status).toBe(ClockStatus.Finished);
    expect(audio.ended).toBe(true);
    playback.seek(0);
    playback.play();
    frames(4_990);
    expect(audio.paused).toBe(true);
    expect(audio.playCount()).toBe(1);
    advance(10);
    expect(playback.read()).toMatchObject({ timeMs: 5_000, status: ClockStatus.Playing, narrationMs: 0 });
    expect(audio.paused).toBe(false);
    expect(audio.playCount()).toBe(2);
    expect(audio.currentTime).toBe(0);
  });

  test("should write position 0 once on a seek from inside the span to 1 000 ms and play from there at S", () => {
    const { audio, frames, advance, playback } = playingAt(20_000);
    const writes = audio.positionSetCount();
    const plays = audio.playCount();
    playback.seek(1_000);
    expect(audio.positionSetCount()).toBe(writes + 1);
    expect(audio.currentTime).toBe(0);
    expect(audio.paused).toBe(true);
    frames(3_990);
    advance(10);
    expect(playback.read()).toMatchObject({ timeMs: 5_000, narrationMs: 0 });
    expect(audio.paused).toBe(false);
    expect(audio.playCount()).toBe(plays + 1);
    expect(audio.positionSetCount()).toBe(writes + 1);
    expect(audio.currentTime).toBe(0);
  });

  test("should write no position on a seek from inside the span to 62 000 ms, after the span", () => {
    const { audio, playback } = playingAt(20_000);
    const writes = audio.positionSetCount();
    playback.seek(62_000);
    expect(audio.positionSetCount()).toBe(writes);
    expect(audio.currentTime).toBe(15);
    expect(audio.paused).toBe(true);
  });
});

describe("a narration that ends with the story", () => {
  test("should finish the story once on the element's last position and pause the element at the next reading", () => {
    const { audio, advance, playback, clock, finished } = playingAt(30_000, {
      story: narrationToEnd,
      fileMs: 61_000,
    });
    audio.slip(-200);
    advance(34_800);
    expect(audio.currentTime).toBe(60);
    expect(clock.read()).toMatchObject({ timeMs: 64_800, status: ClockStatus.Playing });
    audio.emit(NarrationReportType.TimeUpdate);
    expect(finished).toHaveBeenCalledTimes(1);
    expect(playback.read()).toMatchObject({ timeMs: 65_000, status: ClockStatus.Finished });
    expect(audio.paused).toBe(true);
    playback.read();
    expect(finished).toHaveBeenCalledTimes(1);
  });
});

describe("a refused start", () => {
  test("should pause the clock on NotAllowedError, and start the element in the same call on the next play", async () => {
    const { audio, advance, playback, clock } = setup();
    audio.refusePlay("NotAllowedError");
    playback.play();
    advance(5_000);
    playback.read();
    expect(audio.playCount()).toBeGreaterThanOrEqual(1);
    await settlePromises();
    expect(clock.read()).toMatchObject({ timeMs: 5_000, status: ClockStatus.Paused });
    advance(3_000);
    expect(playback.read()).toMatchObject({ timeMs: 5_000, status: ClockStatus.Paused });
    audio.allowPlay();
    const plays = audio.playCount();
    playback.play();
    expect(audio.playCount()).toBe(plays + 1);
    expect(audio.paused).toBe(false);
    expect(audio.currentTime).toBe(0);
    advance(1_000);
    audio.emit(NarrationReportType.TimeUpdate);
    expect(playback.read()).toMatchObject({ timeMs: 6_000, status: ClockStatus.Playing });
  });

  test("should not pause the clock on AbortError", async () => {
    const { audio, advance, playback } = setup();
    audio.refusePlay("AbortError");
    playback.play();
    advance(5_000);
    playback.read();
    await settlePromises();
    advance(1_000);
    expect(playback.read()).toMatchObject({ timeMs: 6_000, status: ClockStatus.Playing });
  });
});

describe("close", () => {
  test("should pause the element in the same call, remove its four listeners, and let later events change nothing", () => {
    const { audio, advance, playback, clock } = playingAt(20_000);
    expect(audio.listenerTypes()).toEqual([
      NarrationReportType.Playing,
      NarrationReportType.Seeked,
      NarrationReportType.TimeUpdate,
      NarrationReportType.Waiting,
    ]);
    playback.dispose();
    expect(audio.paused).toBe(true);
    expect(audio.listenerTypes()).toEqual([]);
    audio.slip(500);
    audio.emit(NarrationReportType.TimeUpdate);
    audio.emit(NarrationReportType.Playing);
    audio.emit(NarrationReportType.Waiting);
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 21_000, status: ClockStatus.Playing });
  });

  test("should have no timer at any point from creation to close", async () => {
    vi.useFakeTimers();
    const { audio, advance, playback, frames } = setup();
    const timerCounts = [vi.getTimerCount()];
    const step = (action: () => void) => {
      action();
      timerCounts.push(vi.getTimerCount());
    };
    step(() => playback.play());
    step(() => frames(6_000));
    step(() => audio.emit(NarrationReportType.TimeUpdate));
    step(() => audio.stall());
    step(() => audio.resume());
    step(() => playback.pause());
    step(() => playback.seek(30_000));
    step(() => playback.play());
    step(() => playback.seek(2_000));
    step(() => playback.restart());
    step(() => audio.refusePlay("NotAllowedError"));
    step(() => {
      advance(5_000);
      playback.read();
    });
    await settlePromises();
    timerCounts.push(vi.getTimerCount());
    step(() => playback.dispose());
    expect(timerCounts.every((count) => count === 0)).toBe(true);
  });
});

describe("without narration", () => {
  // Each command through the control, and the same command straight to a clock on the same time source.
  const runTwin = (story: Story, hasElement: boolean) => {
    let source = 0;
    const now = () => source;
    const clock = createStoryClock(story, now);
    const twin = createStoryClock(story, now);
    const audio = createSimulatedAudio(now, REFERENCE_FILE_MS);
    const playback = createStoryPlayback(story, clock, hasElement ? audio : null);
    const finished = vi.fn();
    const twinFinished = vi.fn();
    clock.onFinished(finished);
    twin.onFinished(twinFinished);
    const pairs: [unknown, unknown][] = [];
    const compare = () => pairs.push([playback.read(), twin.read()]);
    const commands: [() => void, () => void][] = [
      [() => playback.play(), () => twin.play()],
      [() => (source += 10_000), () => undefined],
      [() => playback.seek(30_000), () => twin.seek(30_000)],
      [() => (source += 2_000), () => undefined],
      [() => playback.pause(), () => twin.pause()],
      [() => (source += 5_000), () => undefined],
      [() => playback.play(), () => twin.play()],
      [() => (source += 40_000), () => undefined],
      [() => playback.restart(), () => twin.restart()],
      [() => (source += 1_000), () => undefined],
    ];
    commands.forEach(([command, twinCommand]) => {
      command();
      twinCommand();
      compare();
    });
    playback.dispose();
    return { pairs, finished, twinFinished, audio };
  };

  test.each<[string, Story, boolean]>([
    ["a story without narration and an element", withoutNarration, true],
    ["a story without narration and no element", withoutNarration, false],
    ["a narrated story and no element", referenceTiming, false],
  ])("should read and command exactly like the clock for %s", (_name, story, hasElement) => {
    const { pairs, finished, twinFinished } = runTwin(story, hasElement);
    pairs.forEach(([reading, twinReading]) => expect(reading).toEqual(twinReading));
    expect(finished).toHaveBeenCalledTimes(1);
    expect(twinFinished).toHaveBeenCalledTimes(1);
  });

  test("should never touch the element given with a story without narration", () => {
    const { audio } = runTwin(withoutNarration, true);
    expect(audio.playCount()).toBe(0);
    expect(audio.pauseCount()).toBe(0);
    expect(audio.positionSetCount()).toBe(0);
    expect(audio.listenerTypes()).toEqual([]);
  });
});

describe("no readings for a while (a tab in the background)", () => {
  test("should not start the element without a reading, and start it at 20 s at the first reading at 25 000 ms", () => {
    const { audio, advance, playback } = setup();
    playback.play();
    advance(3_000);
    playback.read();
    advance(22_000);
    expect(audio.playCount()).toBe(0);
    expect(audio.paused).toBe(true);
    expect(playback.read().timeMs).toBe(25_000);
    expect(audio.currentTime).toBe(20);
    expect(audio.paused).toBe(false);
  });

  test("should move the clock by the element's timeupdate events while no reading is taken", () => {
    const { audio, advance, clock } = playingAt(20_000);
    audio.slip(50);
    advance(10_000);
    audio.emit(NarrationReportType.TimeUpdate);
    expect(audio.currentTime * 1_000).toBe(24_950);
    expect(clock.read().timeMs).toBe(29_950);
  });

  test("should pause an element still playing at 61 000 ms at the first reading after the span's end", () => {
    const { audio, advance, playback } = playingAt(58_000, { fileMs: LONG_FILE_MS });
    advance(3_000);
    expect(audio.paused).toBe(false);
    expect(playback.read()).toMatchObject({ timeMs: 61_000, status: ClockStatus.Playing });
    expect(audio.paused).toBe(true);
  });
});

// T005b (FR-002, FR-004, FR-005): before `play()` the control writes the element's position only when the element
// stands more than 50 ms from the reading's narration position; 50 ms is half of AC-07's limit of 100 ms for narration
// and picture in step (plan.md, "Starting and silencing"). A write is a seek, which a browser follows with a hold.
const WRITE_TOLERANCE_MS = 50;

// A story paused at 20 000 ms (narration position 15 000 ms) whose paused element was then moved back by `behindMs`
// (forward when negative).
function pausedWithElementBehind(behindMs: number) {
  const pausedStory = playingAt(20_000);
  pausedStory.playback.pause();
  pausedStory.audio.slip(behindMs);
  return pausedStory;
}

describe("writing the element's position before it plays", () => {
  test("should resume an element standing where it was paused without a position write", () => {
    const { playback, audio, advance, frames } = playingAt(20_000);
    advance(1_000);
    audio.emit(NarrationReportType.TimeUpdate);
    playback.pause();
    advance(3_000);
    frames(1_000);
    const writes = audio.positionSetCount();
    const plays = audio.playCount();
    playback.play();
    expect(audio.playCount()).toBe(plays + 1);
    expect(audio.paused).toBe(false);
    expect(audio.positionSetCount()).toBe(writes);
    expect(audio.currentTime * 1_000).toBe(16_000);
  });

  test.each([0, 7, 50])(
    "should play the element from 0 without a position write when the first reading is %i ms into the span",
    (intoSpanMs) => {
      const { playback, audio, advance } = setup();
      playback.play();
      advance(4_990);
      playback.read();
      advance(10 + intoSpanMs);
      expect(playback.read()).toMatchObject({ timeMs: S + intoSpanMs, narrationMs: intoSpanMs });
      expect(audio.positionSetCount()).toBe(0);
      expect(audio.playCount()).toBe(1);
      expect(audio.paused).toBe(false);
      expect(audio.currentTime).toBe(0);
    },
  );

  test("should write the position 51 ms before playing when the first reading is 51 ms into the span", () => {
    const { playback, audio, advance } = setup();
    playback.play();
    advance(4_990);
    playback.read();
    advance(61);
    expect(playback.read()).toMatchObject({ timeMs: 5_051, narrationMs: 51 });
    expect(audio.positionSetCount()).toBe(1);
    expect(audio.playCount()).toBe(1);
    expect(audio.paused).toBe(false);
    expect(audio.currentTime * 1_000).toBe(51);
  });

  test.each([
    ["behind", 50],
    ["ahead of", -50],
  ])("should play an element 50 ms %s the reading's narration position without a position write", (_side, behindMs) => {
    const { playback, audio } = pausedWithElementBehind(behindMs);
    const writes = audio.positionSetCount();
    playback.play();
    expect(audio.positionSetCount()).toBe(writes);
    expect(audio.paused).toBe(false);
    expect(audio.currentTime * 1_000).toBe(15_000 - behindMs);
  });

  test.each([
    ["behind", 51],
    ["ahead of", -51],
  ])(
    "should write the position once before playing an element 51 ms %s the reading's narration position",
    (_side, behindMs) => {
      const { playback, audio } = pausedWithElementBehind(behindMs);
      const writes = audio.positionSetCount();
      playback.play();
      expect(audio.positionSetCount()).toBe(writes + 1);
      expect(audio.paused).toBe(false);
      expect(audio.currentTime * 1_000).toBe(15_000);
    },
  );

  test("should write the position 20 s once and play at the first reading after no reading from 3 000 to 25 000 ms", () => {
    const { audio, advance, playback } = setup();
    playback.play();
    advance(3_000);
    playback.read();
    advance(22_000);
    playback.read();
    expect(audio.positionSetCount()).toBe(1);
    expect(audio.currentTime).toBe(20);
    expect(audio.paused).toBe(false);
  });

  test("should write the position once on a seek while paused and not again on the play after it", () => {
    const { playback, audio } = playingAt(10_000);
    playback.pause();
    const writes = audio.positionSetCount();
    playback.seek(20_020);
    expect(audio.positionSetCount()).toBe(writes + 1);
    playback.play();
    expect(audio.positionSetCount()).toBe(writes + 1);
    expect(audio.paused).toBe(false);
    expect(audio.currentTime).toBeCloseTo(15.02, 9);
  });

  test.each([
    ["paused", true],
    ["playing", false],
  ])("should write the position on a seek of 30 ms while the story is %s", (_state, isPaused) => {
    const { playback, audio } = playingAt(20_000);
    if (isPaused) playback.pause();
    const writes = audio.positionSetCount();
    playback.seek(20_030);
    expect(audio.positionSetCount()).toBe(writes + 1);
    expect(audio.currentTime * 1_000).toBeCloseTo(15_030, 6);
    expect(audio.paused).toBe(isPaused);
  });

  test("should write position 0 on restart after the file ended and none at the start at S after it", () => {
    const { audio, frames, advance, playback } = playingAt(50_000);
    frames(15_000);
    expect(audio.ended).toBe(true);
    const writes = audio.positionSetCount();
    playback.restart();
    expect(audio.positionSetCount()).toBe(writes + 1);
    expect(audio.ended).toBe(false);
    frames(4_990);
    advance(10);
    expect(playback.read().timeMs).toBe(5_000);
    expect(audio.positionSetCount()).toBe(writes + 1);
    expect(audio.paused).toBe(false);
    expect(audio.currentTime).toBe(0);
  });

  test("should take the time S + P from the playing report after a start without a write, 30 ms apart before it", () => {
    const { playback, audio, advance, clock, gap } = setup();
    playback.play();
    advance(4_990);
    playback.read();
    advance(40);
    playback.read();
    advance(80);
    expect(gap()).toBeLessThanOrEqual(WRITE_TOLERANCE_MS);
    expect(gap()).toBe(30);
    audio.emit(NarrationReportType.Playing);
    expect(clock.read().timeMs).toBe(S + 80);
    expect(clock.read().timeMs).toBe(S + audio.currentTime * 1_000);
  });

  test("should take the time S + P from the playing report after a resume without a write, 40 ms apart before it", () => {
    const { playback, audio, advance, clock, gap } = pausedWithElementBehind(40);
    playback.play();
    advance(100);
    expect(gap()).toBeLessThanOrEqual(WRITE_TOLERANCE_MS);
    expect(gap()).toBe(40);
    audio.emit(NarrationReportType.Playing);
    expect(clock.read().timeMs).toBe(20_060);
    expect(clock.read().timeMs).toBe(S + audio.currentTime * 1_000);
  });
});
