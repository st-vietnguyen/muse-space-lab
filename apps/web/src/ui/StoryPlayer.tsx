import { ClockStatus } from "@musespace/story-runtime";
import type { Story } from "@musespace/story-schema";
import type { ChangeEvent, KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { PlayerStatus } from "../enums/index.js";
import { isSeekKey } from "./player-seek.js";
import { useStoryPlayer } from "./useStoryPlayer.js";

export type StoryPlayerArtwork = { url: string; width: number; height: number; title: string };
// Contract: the player plays the story it was opened with. An opener that changes `story` or `artwork` under an
// open player gives it a new `key`, and unmounts it in `onClose` (the frame loop stops on unmount).
export type StoryPlayerProps = {
  story: Story;
  artwork: StoryPlayerArtwork;
  /** The story's assets (its narration and archival images): asset id to address. */
  assets: Record<string, string>;
  onClose: () => void;
};

const PLAY_PAUSE_KEYS = {
  [ClockStatus.Playing]: "player.pause",
  [ClockStatus.Buffering]: "player.pause",
  [ClockStatus.Finished]: "player.replay",
  [ClockStatus.Paused]: "player.play",
} as const satisfies Record<ClockStatus, string>;

// One player for the Visitor page and, later, the story editor's preview (spec 004 FR-026): it knows a story,
// its images and narration and what to do on close, and nothing about the page that opens it.
export const StoryPlayer = ({ story, artwork, assets, onClose }: StoryPlayerProps) => {
  const { t } = useTranslation();
  const {
    status,
    playback,
    caption,
    archivalIds,
    hasNarration,
    lengthMs,
    elements,
    togglePlaying,
    skip,
    seek,
    seekWithKey,
  } = useStoryPlayer({ story, artwork, assets });
  // Spec 005 FR-007: the clock waits for the narration's data.
  const isWaiting = status === PlayerStatus.Ready && playback === ClockStatus.Buffering;

  const handleSeekKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (!isSeekKey(event.key)) return;
    event.preventDefault();
    seekWithKey(event.key);
  };

  const handleSeekChange = (event: ChangeEvent<HTMLInputElement>): void => seek(Number(event.currentTarget.value));

  return (
    <dialog ref={elements.dialogRef} className="story-player" aria-label={artwork.title} onClose={onClose}>
      {status === PlayerStatus.Ready ? (
        <div className="story-stage">
          <div ref={elements.clipRef} className="story-clip">
            <img
              ref={elements.artworkRef}
              className="story-artwork"
              src={artwork.url}
              alt={artwork.title}
              width={artwork.width}
              height={artwork.height}
            />
          </div>
          {archivalIds.map((id) => (
            <img
              key={id}
              ref={(element) => elements.setArchivalElement(id, element)}
              className="story-archival"
              src={assets[id]}
              alt=""
            />
          ))}
        </div>
      ) : null}
      {status === PlayerStatus.Loading ? <p role="status">{t("player.loading")}</p> : null}
      {status === PlayerStatus.Failed ? <p role="alert">{t("player.cannotBePlayed")}</p> : null}
      {isWaiting ? <p role="status">{t("player.waiting")}</p> : null}
      {hasNarration ? <audio ref={elements.audioRef} preload="auto" /> : null}
      {caption ? <p className="story-caption">{caption}</p> : null}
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
        <button ref={elements.closeRef} type="button" onClick={() => elements.dialogRef.current?.close()}>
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
      </div>
    </dialog>
  );
};
