import { type Box, ClockStatus } from "@musespace/story-runtime";
import type { Story } from "@musespace/story-schema";
import { type ChangeEvent, type KeyboardEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { PlayerStatus } from "../enums/index.js";
import { PictureLayer } from "./PictureLayer.js";
import { isSeekKey } from "./player-seek.js";
import { SoundControls } from "./SoundControls.js";
import { TranscriptPanel } from "./TranscriptPanel.js";
import { useReducedMotion } from "./useReducedMotion.js";
import { useSoundLevel } from "./useSoundLevel.js";
import { useStoryPlayer } from "./useStoryPlayer.js";

export type StoryPlayerArtwork = { url: string; width: number; height: number; title: string };
// Contract: the player plays the story it was opened with. An opener that changes `story` or `artwork` under an
// open player gives it a new `key`, and unmounts it in `onClose` (the frame loop stops on unmount).
export type StoryPlayerProps = {
  story: Story;
  artwork: StoryPlayerArtwork;
  /** The story's assets (its narration and archival images): asset id to address. */
  assets: Record<string, string>;
  /** Spec 007 FR-029: the language of the story's texts, the caption and the transcript; without one none is marked. */
  lang?: string;
  /** Spec 007 FR-019: the player's starting Reduced Motion choice; `null` or none follows the system's setting. */
  initialReducedMotion?: boolean | null;
  /**
   * Spec 007 FR-002, FR-004: the box on the page the artwork's picture moves in from. With one, the page shows through,
   * dimmed, until the story plays, and the story starts after the opening move (at once with Reduced Motion on);
   * without one the player opens at once, over a black background.
   */
  enterFrom?: Box | null;
  /**
   * Spec 007 FR-009: called once the story has stopped, when the player closes with its picture shown and Reduced
   * Motion off; the opener resumes what is behind and answers with the box the picture moves back to. Without it the
   * player closes at once.
   */
  onLeave?: () => Box;
  onClose: () => void;
};

// Spec 007 FR-008: a finished story closes, so "Pause" stays on the control for the one frame before the close.
const PLAY_PAUSE_KEYS = {
  [ClockStatus.Playing]: "player.pause",
  [ClockStatus.Buffering]: "player.pause",
  [ClockStatus.Finished]: "player.pause",
  [ClockStatus.Paused]: "player.play",
} as const satisfies Record<ClockStatus, string>;

// While the picture moves back no archival image is shown (spec 007 FR-009).
const NO_ARCHIVAL_IMAGES: readonly string[] = [];

// The status's text by the player's status, unless the narration waits; empty when there is none to show.
const STATUS_KEYS = {
  [PlayerStatus.Loading]: "player.loading",
  [PlayerStatus.Entering]: null,
  [PlayerStatus.Ready]: null,
  [PlayerStatus.Failed]: null,
  [PlayerStatus.Leaving]: null,
} as const satisfies Record<PlayerStatus, string | null>;

// One player for the Visitor page and, later, the story editor's preview (spec 004 FR-026): it knows a story,
// its images and narration and what to do on close, and nothing about the page that opens it.
export const StoryPlayer = ({
  story,
  artwork,
  assets,
  lang,
  initialReducedMotion,
  enterFrom = null,
  onLeave,
  onClose,
}: StoryPlayerProps) => {
  const { t } = useTranslation();
  const { isReducedMotion, toggleReducedMotion } = useReducedMotion(initialReducedMotion);
  const {
    status,
    playback,
    caption,
    archivalIds,
    hasNarration,
    lengthMs,
    elements,
    requestClose,
    togglePlaying,
    skip,
    seek,
    seekWithKey,
  } = useStoryPlayer({ story, artwork, assets, isReducedMotion, enterFrom, onLeave });
  // Spec 005 FR-017: whether the transcript is shown is the player's UI state only; the playback never reads it.
  const [isTranscriptShown, setIsTranscriptShown] = useState(false);
  const { volume, isMuted, setVolume, toggleMuted } = useSoundLevel(elements.audioRef);
  const transcriptId = useId();
  // Spec 005 FR-007: the clock waits for the narration's data.
  const isWaiting = status === PlayerStatus.Ready && playback === ClockStatus.Buffering;
  // Spec 005 FR-007, FR-009: one status from the opening on, whose text changes, so a screen reader announces it.
  const statusKey = isWaiting ? "player.waiting" : STATUS_KEYS[status];
  // Spec 005 FR-015: the transcript is offered with the other controls of a story that plays.
  const transcript = status === PlayerStatus.Ready ? story.transcript : undefined;
  // Spec 007 FR-002: opened from a box, the player shows the page behind it, dimmed, until the story plays; FR-009: and
  // again while its picture moves back.
  const isLeaving = status === PlayerStatus.Leaving;
  const isOverRoom = isLeaving || (enterFrom !== null && status !== PlayerStatus.Ready);

  const handleSeekKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (!isSeekKey(event.key)) return;
    event.preventDefault();
    seekWithKey(event.key);
  };

  const handleSeekChange = (event: ChangeEvent<HTMLInputElement>): void => seek(Number(event.currentTarget.value));

  return (
    <dialog
      ref={elements.dialogRef}
      className={isOverRoom ? "story-player story-player-over-room" : "story-player"}
      aria-label={artwork.title}
      onClose={onClose}
    >
      {/* Spec 005 FR-020: during a Reduced Motion fade the still of the scene before lies under the one fading in. */}
      {status === PlayerStatus.Ready && isReducedMotion ? (
        <PictureLayer
          layer={elements.previousPicture}
          artwork={artwork}
          archivalIds={archivalIds}
          assets={assets}
          isHiddenFromAssistiveTechnology
        />
      ) : null}
      {/* Spec 007 FR-004, FR-009: the opening move moves this picture, the one the story then plays in, and the closing
          move moves it back, without the archival images. */}
      {status === PlayerStatus.Entering || status === PlayerStatus.Ready || isLeaving ? (
        <PictureLayer
          layer={elements.picture}
          artwork={artwork}
          archivalIds={isLeaving ? NO_ARCHIVAL_IMAGES : archivalIds}
          assets={assets}
        />
      ) : null}
      <p role="status">{statusKey === null ? null : t(statusKey)}</p>
      {status === PlayerStatus.Failed ? <p role="alert">{t("player.cannotBePlayed")}</p> : null}
      {/* Spec 007 FR-009: once the story has stopped, its sound element, caption and controls are gone. */}
      {hasNarration && !isLeaving ? <audio ref={elements.audioRef} preload="auto" /> : null}
      {isLeaving ? null : (
        <div className="story-overlay">
          {caption ? (
            <p className="story-caption" lang={lang}>
              {caption}
            </p>
          ) : null}
          <div className="story-controls">
            {status === PlayerStatus.Ready ? (
              <button ref={elements.playPauseRef} type="button" onClick={togglePlaying}>
                {t(PLAY_PAUSE_KEYS[playback])}
              </button>
            ) : null}
            {status === PlayerStatus.Ready ? (
              <button type="button" onClick={skip}>
                {t("player.skip")}
              </button>
            ) : null}
            <button ref={elements.closeRef} type="button" onClick={requestClose}>
              {t("player.close")}
            </button>
            <input
              ref={elements.sliderRef}
              type="range"
              aria-label={t("player.progress")}
              min={0}
              max={lengthMs}
              step="any"
              defaultValue={0}
              disabled={status !== PlayerStatus.Ready}
              onChange={handleSeekChange}
              onKeyDown={handleSeekKeyDown}
            />
            {status === PlayerStatus.Ready && hasNarration ? (
              <SoundControls volume={volume} isMuted={isMuted} onVolumeChange={setVolume} onMuteToggle={toggleMuted} />
            ) : null}
            {status === PlayerStatus.Ready ? (
              <button type="button" aria-pressed={isReducedMotion} onClick={toggleReducedMotion}>
                {t("player.reducedMotion")}
              </button>
            ) : null}
            {/* Last in the row and followed by its panel, so the shown panel is the next Tab stop after the button. */}
            {transcript === undefined ? null : (
              <button
                type="button"
                aria-expanded={isTranscriptShown}
                aria-controls={transcriptId}
                onClick={() => setIsTranscriptShown(!isTranscriptShown)}
              >
                {t("player.transcript")}
              </button>
            )}
          </div>
          {transcript === undefined ? null : (
            <TranscriptPanel id={transcriptId} transcript={transcript} lang={lang} isShown={isTranscriptShown} />
          )}
        </div>
      )}
    </dialog>
  );
};
