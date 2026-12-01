import type { Size, StoryClock } from "@musespace/story-runtime";
import {
  ClockStatus,
  createStoryCanvas,
  createStoryClock,
  fitView,
  overlayBox,
  stageSize,
} from "@musespace/story-runtime";
import { EffectType, sceneStartsMs, type Story, totalDurationMs } from "@musespace/story-schema";
import { type ChangeEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { PlayerStatus } from "../enums/index.js";

export type StoryPlayerArtwork = { url: string; width: number; height: number; title: string };
// Contract: the player plays the story it was opened with. An opener that changes `story` or `artwork` under an
// open player gives it a new `key`, and unmounts it in `onClose` (the frame loop stops on unmount).
export type StoryPlayerProps = {
  story: Story;
  artwork: StoryPlayerArtwork;
  /** The story's archival images: asset id to address. */
  assets: Record<string, string>;
  onClose: () => void;
};

const KEY_SEEK_MS = 5000;

// Buffering (spec 003b) is playing while the narration catches up: the control pauses, as while playing.
const TOGGLE_ACTIONS: Record<ClockStatus, (clock: StoryClock) => void> = {
  [ClockStatus.Playing]: (clock) => clock.pause(),
  [ClockStatus.Buffering]: (clock) => clock.pause(),
  [ClockStatus.Finished]: (clock) => clock.restart(),
  [ClockStatus.Paused]: (clock) => clock.play(),
};

const PLAY_PAUSE_KEYS = {
  [ClockStatus.Playing]: "player.pause",
  [ClockStatus.Buffering]: "player.pause",
  [ClockStatus.Finished]: "player.replay",
  [ClockStatus.Paused]: "player.play",
} as const satisfies Record<ClockStatus, string>;

function archivalIds(story: Story): string[] {
  const ids = new Set<string>();
  for (const scene of story.scenes)
    if (scene.effect.type === EffectType.MemoryReveal) ids.add(scene.effect.params.assetId);
  return [...ids];
}

function loadImage(url: string): Promise<Size> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("image failed"));
    image.src = url;
  });
}

// One player for the Visitor page and, later, the story editor's preview (spec 004 FR-026): it knows a story,
// its images and what to do on close, and nothing about the page that opens it.
export function StoryPlayer({ story, artwork, assets, onClose }: StoryPlayerProps) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const clipRef = useRef<HTMLDivElement>(null);
  const artworkRef = useRef<HTMLImageElement>(null);
  const archivalRefs = useRef(new Map<string, HTMLImageElement>());
  const closeRef = useRef<HTMLButtonElement>(null);
  const playPauseRef = useRef<HTMLButtonElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const clockRef = useRef<StoryClock | null>(null);
  const renderRef = useRef<(() => void) | null>(null);
  const archivalSizes = useRef(new Map<string, Size>());
  const [status, setStatus] = useState<PlayerStatus>(PlayerStatus.Loading);
  const [playback, setPlayback] = useState<ClockStatus>(ClockStatus.Playing);
  const [caption, setCaption] = useState<string | null>(null);
  const ids = useMemo(() => archivalIds(story), [story]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadImage(artwork.url), ...ids.map((id) => loadImage(assets[id] ?? ""))]).then(
      (sizes) => {
        if (cancelled) return;
        // `sizes[0]` is the artwork; the archival images follow in the order of `ids`.
        ids.forEach((id, index) => archivalSizes.current.set(id, sizes[index + 1]!));
        setStatus(PlayerStatus.Ready);
      },
      () => {
        if (!cancelled) setStatus(PlayerStatus.Failed);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ids, artwork.url, assets]);

  useEffect(() => {
    if (status !== PlayerStatus.Ready) return;
    const clock = createStoryClock(story, () => performance.now());
    const canvas = createStoryCanvas(story);
    clockRef.current = clock;
    clock.play();
    // Only a focus still on Close moves: it started there while the images loaded (FR-024).
    if (document.activeElement === closeRef.current) playPauseRef.current?.focus();
    let shownCaption: string | null = null;
    let shownPlayback: ClockStatus = ClockStatus.Playing;
    let frameRequest = 0;

    const render = (): void => {
      const reading = clock.read();
      const frame = canvas.frameAt(reading.timeMs);
      // Measured from the dialog: the window's size includes a scrollbar the dialog does not cover.
      const windowSize = { width: dialogRef.current?.clientWidth ?? 0, height: dialogRef.current?.clientHeight ?? 0 };
      const stage = stageSize(windowSize, frame.overlay);
      const placement = fitView(frame.view, { width: artwork.width, height: artwork.height }, stage);
      // The artwork is drawn only in the stage: beside an archival image nothing of it shows in the right part.
      if (clipRef.current) clipRef.current.style.width = `${stage.width}px`;
      const artworkImage = artworkRef.current;
      if (artworkImage) {
        artworkImage.style.transform = `translate(${placement.left}px, ${placement.top}px) scale(${placement.scale})`;
      }
      for (const [id, archival] of archivalRefs.current) {
        const size = archivalSizes.current.get(id);
        if (frame.overlay?.assetId === id && size) {
          const box = overlayBox(windowSize, frame.overlay, size);
          archival.style.left = `${box.left}px`;
          archival.style.top = `${box.top}px`;
          archival.style.width = `${box.width}px`;
          archival.style.height = `${box.height}px`;
          archival.style.opacity = String(frame.overlay.opacity);
        } else {
          archival.style.opacity = "0";
        }
      }
      if (sliderRef.current) sliderRef.current.value = String(reading.timeMs);
      if (reading.status !== shownPlayback) {
        shownPlayback = reading.status;
        setPlayback(reading.status);
      }
      if (frame.caption !== shownCaption) {
        shownCaption = frame.caption;
        setCaption(frame.caption);
      }
    };
    renderRef.current = render;
    const loop = (): void => {
      render();
      frameRequest = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(frameRequest);
      canvas.dispose();
      clockRef.current = null;
      renderRef.current = null;
    };
  }, [status, story, artwork.width, artwork.height]);

  function togglePlaying(): void {
    if (clockRef.current) TOGGLE_ACTIONS[playback](clockRef.current);
    renderRef.current?.();
  }

  function skip(): void {
    const clock = clockRef.current;
    if (!clock) return;
    const next = sceneStartsMs(story)[clock.read().sceneIndex + 1];
    clock.seek(next ?? totalDurationMs(story));
    renderRef.current?.();
  }

  function seekWithKey(event: KeyboardEvent<HTMLInputElement>): void {
    const clock = clockRef.current;
    if (!clock) return;
    const target: Record<string, () => number> = {
      ArrowLeft: () => clock.read().timeMs - KEY_SEEK_MS,
      ArrowRight: () => clock.read().timeMs + KEY_SEEK_MS,
      Home: () => 0,
      End: () => totalDurationMs(story),
    };
    const timeFor = target[event.key];
    if (!timeFor) return;
    event.preventDefault();
    clock.seek(timeFor());
    renderRef.current?.();
  }

  function seekTo(event: ChangeEvent<HTMLInputElement>): void {
    clockRef.current?.seek(Number(event.currentTarget.value));
    renderRef.current?.();
  }

  return (
    <dialog ref={dialogRef} className="story-player" aria-label={artwork.title} onClose={onClose}>
      {status === PlayerStatus.Ready ? (
        <div className="story-stage">
          <div ref={clipRef} className="story-clip">
            <img
              ref={artworkRef}
              className="story-artwork"
              src={artwork.url}
              alt={artwork.title}
              width={artwork.width}
              height={artwork.height}
            />
          </div>
          {ids.map((id) => (
            <img
              key={id}
              ref={(element) => {
                if (element) archivalRefs.current.set(id, element);
                else archivalRefs.current.delete(id);
              }}
              className="story-archival"
              src={assets[id]}
              alt=""
            />
          ))}
        </div>
      ) : null}
      {status === PlayerStatus.Loading ? <p role="status">{t("player.loading")}</p> : null}
      {status === PlayerStatus.Failed ? <p role="alert">{t("player.cannotBePlayed")}</p> : null}
      {caption ? <p className="story-caption">{caption}</p> : null}
      <div className="story-controls">
        {status === PlayerStatus.Ready ? (
          <button ref={playPauseRef} type="button" onClick={togglePlaying}>
            {t(PLAY_PAUSE_KEYS[playback])}
          </button>
        ) : null}
        {status === PlayerStatus.Ready ? (
          <button type="button" onClick={skip}>
            {t("player.skip")}
          </button>
        ) : null}
        <button ref={closeRef} type="button" onClick={() => dialogRef.current?.close()}>
          {t("player.close")}
        </button>
        <input
          ref={sliderRef}
          type="range"
          aria-label={t("player.progress")}
          min={0}
          max={totalDurationMs(story)}
          step="any"
          defaultValue={0}
          disabled={status !== PlayerStatus.Ready}
          onChange={seekTo}
          onKeyDown={seekWithKey}
        />
      </div>
    </dialog>
  );
}
