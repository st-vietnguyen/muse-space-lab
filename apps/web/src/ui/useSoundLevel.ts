import { type RefObject, useEffect, useState } from "react";

type SoundLevel = {
  /** The narration's level, from 0 (silent) to 1 (full). */
  volume: number;
  isMuted: boolean;
  setVolume: (volume: number) => void;
  toggleMuted: () => void;
};

// Spec 005 FR-013, FR-014: each opening of the player starts at full level, not muted, and keeps both only while it is
// open. The level and mute act on the sound element only, at once, playing or paused; muted, the narration keeps its
// position and keeps driving the clock.
export const useSoundLevel = (audioRef: RefObject<HTMLAudioElement | null>): SoundLevel => {
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = isMuted;
  }, [audioRef, volume, isMuted]);

  return { volume, isMuted, setVolume, toggleMuted: () => setIsMuted(!isMuted) };
};
