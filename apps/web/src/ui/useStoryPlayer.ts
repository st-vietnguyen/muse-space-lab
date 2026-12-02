import type { Size, StoryPlayback } from "@musespace/story-runtime";
import {
  ClockStatus,
  createStoryCanvas,
  createStoryClock,
  createStoryPlayback,
  fitView,
  overlayBox,
  stageSize,
} from "@musespace/story-runtime";
import { archivalAssetIds, type Story, totalDurationMs } from "@musespace/story-schema";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";

import { PlayerStatus } from "../enums/index.js";
import { keySeekTargetMs, skipTargetMs } from "./player-seek.js";

type UseStoryPlayerOptions = {
  story: Story;
  artwork: Size & { url: string };
  /** The story's assets (its narration and archival images): asset id to address. */
  assets: Record<string, string>;
};

/** The elements the hook draws into and moves the focus between; the component attaches them. */
type StoryPlayerElements = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  clipRef: RefObject<HTMLDivElement | null>;
  artworkRef: RefObject<HTMLImageElement | null>;
  closeRef: RefObject<HTMLButtonElement | null>;
  playPauseRef: RefObject<HTMLButtonElement | null>;
  sliderRef: RefObject<HTMLInputElement | null>;
  /** The narration's sound element, rendered only when the story has narration. */
  audioRef: RefObject<HTMLAudioElement | null>;
  setArchivalElement: (assetId: string, element: HTMLImageElement | null) => void;
};

type StoryPlayerControls = {
  status: PlayerStatus;
  playback: ClockStatus;
  caption: string | null;
  /** The story's archival asset ids, one image element each. */
  archivalIds: readonly string[];
  hasNarration: boolean;
  lengthMs: number;
  elements: StoryPlayerElements;
  togglePlaying: () => void;
  skip: () => void;
  seek: (timeMs: number) => void;
  /** Seeks for a key of the progress bar; a key that does not seek changes nothing. */
  seekWithKey: (key: string) => void;
};

// Buffering (spec 003b) is playing while the narration catches up: the control pauses, as while playing.
const TOGGLE_ACTIONS: Record<ClockStatus, (storyPlayback: StoryPlayback) => void> = {
  [ClockStatus.Playing]: (storyPlayback) => storyPlayback.pause(),
  [ClockStatus.Buffering]: (storyPlayback) => storyPlayback.pause(),
  [ClockStatus.Finished]: (storyPlayback) => storyPlayback.restart(),
  [ClockStatus.Paused]: (storyPlayback) => storyPlayback.play(),
};

function loadImage(url: string): Promise<Size> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("image failed"));
    image.src = url;
  });
}

// The player's playback: it loads the images and the narration, runs the clock through the narration control and the
// frame loop, and draws each frame into the elements the component attaches. The component only renders what this
// returns.
export const useStoryPlayer = ({ story, artwork, assets }: UseStoryPlayerOptions): StoryPlayerControls => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const clipRef = useRef<HTMLDivElement>(null);
  const artworkRef = useRef<HTMLImageElement>(null);
  const archivalRefs = useRef(new Map<string, HTMLImageElement>());
  const closeRef = useRef<HTMLButtonElement>(null);
  const playPauseRef = useRef<HTMLButtonElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const storyPlaybackRef = useRef<StoryPlayback | null>(null);
  const renderRef = useRef<(() => void) | null>(null);
  const archivalSizes = useRef(new Map<string, Size>());
  const narrationUrl = story.narration ? assets[story.narration.assetId] : undefined;
  const hasNarration = narrationUrl !== undefined;
  const [areImagesLoaded, setAreImagesLoaded] = useState(false);
  // Spec 005 FR-009: the story starts when its narration can start playing too; a story without one needs none.
  const [isNarrationLoaded, setIsNarrationLoaded] = useState(!hasNarration);
  const [hasFailed, setHasFailed] = useState(false);
  const [playback, setPlayback] = useState<ClockStatus>(ClockStatus.Playing);
  const [caption, setCaption] = useState<string | null>(null);
  // Stable between renders: the image-loading effect depends on this list, and a new one at each render would
  // start loading the images again at every change of state.
  const archivalIds = useMemo(() => archivalAssetIds(story), [story]);
  const lengthMs = totalDurationMs(story);
  const { url: artworkUrl, width: artworkWidth, height: artworkHeight } = artwork;
  const isLoaded = areImagesLoaded && isNarrationLoaded;
  const status = hasFailed ? PlayerStatus.Failed : isLoaded ? PlayerStatus.Ready : PlayerStatus.Loading;

  // A command on the story's playback, drawn at once; nothing before it exists (the controls are disabled then).
  const command = (action: (storyPlayback: StoryPlayback) => void): void => {
    const storyPlayback = storyPlaybackRef.current;
    if (!storyPlayback) return;
    action(storyPlayback);
    renderRef.current?.();
  };

  const togglePlaying = (): void => command((storyPlayback) => TOGGLE_ACTIONS[playback](storyPlayback));

  const skip = (): void =>
    command((storyPlayback) => storyPlayback.seek(skipTargetMs(story, storyPlayback.read().sceneIndex)));

  const seek = (timeMs: number): void => command((storyPlayback) => storyPlayback.seek(timeMs));

  const seekWithKey = (key: string): void =>
    command((storyPlayback) => {
      const target = keySeekTargetMs(key, storyPlayback.read().timeMs, lengthMs);
      if (target !== undefined) storyPlayback.seek(target);
    });

  const elements: StoryPlayerElements = {
    dialogRef,
    clipRef,
    artworkRef,
    closeRef,
    playPauseRef,
    sliderRef,
    audioRef,
    setArchivalElement: (assetId, element) => {
      if (element) archivalRefs.current.set(assetId, element);
      else archivalRefs.current.delete(assetId);
    },
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadImage(artworkUrl), ...archivalIds.map((id) => loadImage(assets[id] ?? ""))]).then(
      (sizes) => {
        if (cancelled) return;
        // `sizes[0]` is the artwork; the archival images follow in the order of `archivalIds`.
        archivalIds.forEach((id, index) => archivalSizes.current.set(id, sizes[index + 1]!));
        setAreImagesLoaded(true);
      },
      () => {
        if (!cancelled) setHasFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [archivalIds, artworkUrl, assets]);

  useEffect(() => {
    if (status !== PlayerStatus.Ready) return;
    const clock = createStoryClock(story, () => performance.now());
    // Without narration `audioRef` holds no element, and the playback passes everything to the clock.
    const storyPlayback = createStoryPlayback(story, clock, audioRef.current);
    const canvas = createStoryCanvas(story);
    storyPlaybackRef.current = storyPlayback;
    storyPlayback.play();
    // Only a focus still on Close moves: it started there while the images loaded (FR-024).
    if (document.activeElement === closeRef.current) playPauseRef.current?.focus();
    let shownCaption: string | null = null;
    let shownPlayback: ClockStatus = ClockStatus.Playing;
    let frameRequest = 0;

    const render = (): void => {
      const reading = storyPlayback.read();
      const frame = canvas.frameAt(reading.timeMs);
      // Measured from the dialog: the window's size includes a scrollbar the dialog does not cover.
      const windowSize = { width: dialogRef.current?.clientWidth ?? 0, height: dialogRef.current?.clientHeight ?? 0 };
      const stage = stageSize(windowSize, frame.overlay);
      const placement = fitView(frame.view, { width: artworkWidth, height: artworkHeight }, stage);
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

    // On close or failure the narration is silenced and the playback is used no more: a reading or a command after
    // `dispose()` could start the element again (spec 005 FR-008). The progress bar goes back to 0, as after a failure
    // before the start.
    return () => {
      cancelAnimationFrame(frameRequest);
      if (sliderRef.current) sliderRef.current.value = "0";
      storyPlayback.dispose();
      canvas.dispose();
      storyPlaybackRef.current = null;
      renderRef.current = null;
    };
  }, [status, story, artworkWidth, artworkHeight]);

  // The narration's file is loaded when the player opens and given up when it closes (spec 005 FR-008, FR-009). This
  // effect comes after the one above, so on close `dispose()` has removed the playback's listeners before `load()`
  // empties the element. The address is set here and not in the markup, so a second run of the effect loads it again.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || narrationUrl === undefined) return;
    const handleCanPlay = (): void => setIsNarrationLoaded(true);
    const handleError = (): void => setHasFailed(true);
    audio.addEventListener("canplay", handleCanPlay);
    audio.addEventListener("error", handleError);
    audio.src = narrationUrl;
    return () => {
      audio.removeEventListener("canplay", handleCanPlay);
      audio.removeEventListener("error", handleError);
      audio.removeAttribute("src");
      audio.load();
    };
  }, [narrationUrl]);

  return {
    status,
    playback,
    // A failure during the story leaves no caption of a picture no longer shown, as a failure before the start.
    caption: status === PlayerStatus.Ready ? caption : null,
    archivalIds,
    hasNarration,
    lengthMs,
    elements,
    togglePlaying,
    skip,
    seek,
    seekWithKey,
  };
};
