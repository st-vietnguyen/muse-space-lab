import type { ChangeEvent } from "react";
import { useTranslation } from "react-i18next";

type SoundControlsProps = {
  /** The narration's level, from 0 (silent) to 1 (full). */
  volume: number;
  isMuted: boolean;
  onVolumeChange: (volume: number) => void;
  onMuteToggle: () => void;
};

/** The volume slider's step: the arrow keys move it by 5% of the full level (spec 005 FR-012). */
const VOLUME_STEP = 0.05;

// Spec 005 FR-012, FR-013: one button that mutes and unmutes and says which with `aria-pressed`, and the volume as a
// slider that says its level in percent. Both are native controls, so Tab, Space, Enter and the arrow keys work.
export const SoundControls = ({ volume, isMuted, onVolumeChange, onMuteToggle }: SoundControlsProps) => {
  const { t } = useTranslation();

  const handleVolumeChange = (event: ChangeEvent<HTMLInputElement>): void =>
    onVolumeChange(Number(event.currentTarget.value));

  return (
    <>
      <button type="button" aria-pressed={isMuted} onClick={onMuteToggle}>
        {isMuted ? t("player.unmute") : t("player.mute")}
      </button>
      <input
        type="range"
        className="story-volume"
        aria-label={t("player.volume")}
        aria-valuetext={t("player.volumeLevel", { percent: Math.round(volume * 100) })}
        min={0}
        max={1}
        step={VOLUME_STEP}
        value={volume}
        onChange={handleVolumeChange}
      />
    </>
  );
};
