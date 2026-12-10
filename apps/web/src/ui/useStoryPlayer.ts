import type { ReducedFrame, Size, Still, StoryPlayback } from "@musespace/story-runtime";
import {
  ClockStatus,
  createStoryCanvas,
  createStoryClock,
  createStoryPlayback,
  fitView,
  overlayBox,
  reducedFrameAt,
  stageSize,
} from "@musespace/story-runtime";
import { archivalAssetIds, type Story, totalDurationMs } from "@musespace/story-schema";
import { createRef, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { PlayerStatus } from "../enums/index.js";
import { keySeekTargetMs, skipTargetMs } from "./player-seek.js";

type UseStoryPlayerOptions = {
  story: Story;
  artwork: Size & { url: string };
  /** The story's assets (its narration and archival images): asset id to address. */
  assets: Record<string, string>;
  /** Spec 005 FR-019, FR-020: the still pictures instead of the moving one, from the next frame on. */
  isReducedMotion: boolean;
};

/** The elements of one picture the frame loop draws into: its stage, the clipped artwork and the archival images. */
export type PictureLayerElements = {
  stageRef: RefObject<HTMLDivElement | null>;
  clipRef: RefObject<HTMLDivElement | null>;
  artworkRef: RefObject<HTMLImageElement | null>;
  archivalRefs: RefObject<Map<string, HTMLImageElement>>;
  setArchivalElement: (assetId: string, element: HTMLImageElement | null) => void;
};

/** The elements the hook draws into and moves the focus between; the component attaches them. */
type StoryPlayerElements = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  /** The picture shown; with Reduced Motion on, the still of the scene the story time is in. */
  picture: PictureLayerElements;
  /** With Reduced Motion on, the still of the scene before, underneath during a fade; rendered only then. */
  previousPicture: PictureLayerElements;
  closeRef: RefObject<HTMLButtonElement | null>;
  playPauseRef: RefObject<HTMLButtonElement | null>;
  sliderRef: RefObject<HTMLInputElement | null>;
  /** The narration's sound element, rendered only when the story has narration. */
  audioRef: RefObject<HTMLAudioElement | null>;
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

// Buffering (spec 003b) is playing while the narration catches up: the control pauses, as while playing. A finished
// story closes in the next frame (spec 007 FR-008); a press before it pauses, which leaves a finished clock as it is.
const TOGGLE_ACTIONS: Record<ClockStatus, (storyPlayback: StoryPlayback) => void> = {
  [ClockStatus.Playing]: (storyPlayback) => storyPlayback.pause(),
  [ClockStatus.Buffering]: (storyPlayback) => storyPlayback.pause(),
  [ClockStatus.Finished]: (storyPlayback) => storyPlayback.pause(),
  [ClockStatus.Paused]: (storyPlayback) => storyPlayback.play(),
};

type DrawPictureOptions = {
  layer: PictureLayerElements;
  picture: Still;
  /** The layer's opacity: 1, or how far a Reduced Motion fade is. */
  opacity: number;
  windowSize: Size;
  artworkSize: Size;
  archivalSizes: ReadonlyMap<string, Size>;
};

// One picture into one layer, for the moving picture and for both still ones: the artwork placed on its stage
// (spec 004 FR-013, FR-014) and clipped to it, and the archival image the picture names beside or over it.
const drawPicture = ({ layer, picture, opacity, windowSize, artworkSize, archivalSizes }: DrawPictureOptions): void => {
  const stage = stageSize(windowSize, picture.overlay);
  const placement = fitView(picture.view, artworkSize, stage);
  if (layer.stageRef.current) layer.stageRef.current.style.opacity = String(opacity);
  // The artwork is drawn only in the stage: beside an archival image nothing of it shows in the right part.
  if (layer.clipRef.current) layer.clipRef.current.style.width = `${stage.width}px`;
  const artworkImage = layer.artworkRef.current;
  if (artworkImage) {
    artworkImage.style.transform = `translate(${placement.left}px, ${placement.top}px) scale(${placement.scale})`;
  }
  for (const [id, archival] of layer.archivalRefs.current) {
    const size = archivalSizes.get(id);
    if (picture.overlay?.assetId === id && size) {
      const box = overlayBox(windowSize, picture.overlay, size);
      archival.style.left = `${box.left}px`;
      archival.style.top = `${box.top}px`;
      archival.style.width = `${box.width}px`;
      archival.style.height = `${box.height}px`;
      archival.style.opacity = String(picture.overlay.opacity);
    } else {
      archival.style.opacity = "0";
    }
  }
};

// Built once, so the layer is the same object at every render and can stand in an effect's dependencies.
const createPictureLayer = (): PictureLayerElements => {
  const archivalRefs = { current: new Map<string, HTMLImageElement>() };
  return {
    stageRef: createRef<HTMLDivElement>(),
    clipRef: createRef<HTMLDivElement>(),
    artworkRef: createRef<HTMLImageElement>(),
    archivalRefs,
    setArchivalElement: (assetId, element) => {
      if (element) archivalRefs.current.set(assetId, element);
      else archivalRefs.current.delete(assetId);
    },
  };
};

const loadImage = (url: string): Promise<Size> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("image failed"));
    image.src = url;
  });

// The player's playback: it loads the images and the narration, runs the clock through the narration control and the
// frame loop, and draws each frame into the elements the component attaches. The component only renders what this
// returns.
export const useStoryPlayer = ({
  story,
  artwork,
  assets,
  isReducedMotion,
}: UseStoryPlayerOptions): StoryPlayerControls => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [picture] = useState(createPictureLayer);
  const [previousPicture] = useState(createPictureLayer);
  const closeRef = useRef<HTMLButtonElement>(null);
  const playPauseRef = useRef<HTMLButtonElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const storyPlaybackRef = useRef<StoryPlayback | null>(null);
  const renderRef = useRef<(() => void) | null>(null);
  const archivalSizes = useRef(new Map<string, Size>());
  // Read by the frame loop, which runs on across a switch: the clock and the story time stay (spec 005 FR-021).
  const isReducedMotionRef = useRef(isReducedMotion);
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
    picture,
    previousPicture,
    closeRef,
    playPauseRef,
    sliderRef,
    audioRef,
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // Drawn in the commit that switches, before the page can be painted or read: the layer underneath, mounted by it,
  // is never shown unplaced, and the other mode's picture is there at once (spec 005 FR-018, FR-021).
  useLayoutEffect(() => {
    isReducedMotionRef.current = isReducedMotion;
    renderRef.current?.();
  }, [isReducedMotion]);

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
    // Spec 005 FR-009: with a failure every control but Close goes away or is disabled, so the focus goes to Close.
    if (status === PlayerStatus.Failed) closeRef.current?.focus();
    if (status !== PlayerStatus.Ready) return;
    const clock = createStoryClock(story, () => performance.now());
    // Without narration `audioRef` holds no element, and the playback passes everything to the clock.
    const storyPlayback = createStoryPlayback(story, clock, audioRef.current);
    const canvas = createStoryCanvas(story);
    const artworkSize = { width: artworkWidth, height: artworkHeight };
    storyPlaybackRef.current = storyPlayback;
    storyPlayback.play();
    // Only a focus still on Close moves: it started there while the images loaded (FR-024).
    if (document.activeElement === closeRef.current) playPauseRef.current?.focus();
    let shownCaption: string | null = null;
    let shownPlayback: ClockStatus = ClockStatus.Playing;
    let frameRequest = 0;

    // Spec 005 FR-019 to FR-021: with Reduced Motion on, the still pictures at the story time; otherwise the moving
    // picture, alone and fully shown. Both from the same reading of the one clock.
    const frameAt = (timeMs: number): ReducedFrame => {
      if (isReducedMotionRef.current) return reducedFrameAt(story, timeMs);
      const frame = canvas.frameAt(timeMs);
      return { still: frame, previous: null, mix: 1, caption: frame.caption };
    };

    const render = (): void => {
      const reading = storyPlayback.read();
      const frame = frameAt(reading.timeMs);
      // Measured from the dialog: the window's size includes a scrollbar the dialog does not cover.
      const windowSize = { width: dialogRef.current?.clientWidth ?? 0, height: dialogRef.current?.clientHeight ?? 0 };
      const drawInto = (layer: PictureLayerElements, shown: Still, opacity: number): void =>
        drawPicture({ layer, picture: shown, opacity, windowSize, artworkSize, archivalSizes: archivalSizes.current });
      drawInto(picture, frame.still, frame.mix);
      // The still of the scene before stays fully shown underneath during a fade (spec 005 FR-020).
      const previousStage = previousPicture.stageRef.current;
      if (previousStage) {
        previousStage.hidden = frame.previous === null;
        if (frame.previous) drawInto(previousPicture, frame.previous, 1);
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
    // Spec 007 FR-008: the story closes at its end, as with Close: in the frame that reaches it when it plays to its end,
    // and in the next frame after a command that reaches it (Skip, a seek, End). Not in the command's event: a dialog
    // closed while the mouse is pressed on the progress bar gives the focus back to its opener, and the browser's
    // handling of that press then takes it away again.
    const loop = (): void => {
      render();
      if (shownPlayback === ClockStatus.Finished) {
        dialogRef.current?.close();
        return;
      }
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
  }, [status, story, artworkWidth, artworkHeight, picture, previousPicture]);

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
