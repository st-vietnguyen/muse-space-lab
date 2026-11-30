import { createStoryCanvas, createStoryClock, fitView, overlayBox, stageSize } from "@musespace/story-runtime";
import type { Size, StoryClock } from "@musespace/story-runtime";
import { totalDurationMs, type Story } from "@musespace/story-schema";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { strings } from "../strings.js";

export type StoryPlayerArtwork = { url: string; width: number; height: number; title: string };
export type StoryPlayerProps = {
  story: Story;
  artwork: StoryPlayerArtwork;
  /** The story's archival images: asset id to address. */
  assets: Record<string, string>;
  onClose: () => void;
};

type Status = "loading" | "ready" | "failed";

function archivalIds(story: Story): string[] {
  const ids = new Set<string>();
  for (const scene of story.scenes) if (scene.effect.type === "memory-reveal") ids.add(scene.effect.params.assetId);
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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const artworkRef = useRef<HTMLImageElement>(null);
  const archivalRef = useRef<HTMLImageElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const clockRef = useRef<StoryClock | null>(null);
  const renderRef = useRef<(() => void) | null>(null);
  const archivalSizes = useRef(new Map<string, Size>());
  const [status, setStatus] = useState<Status>("loading");
  const [playing, setPlaying] = useState(true);
  const [caption, setCaption] = useState<string | null>(null);
  const ids = archivalIds(story);
  const [archivalId, setArchivalId] = useState<string | null>(ids[0] ?? null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const wanted = archivalIds(story);
    Promise.all([loadImage(artwork.url), ...wanted.map((id) => loadImage(assets[id] ?? ""))]).then(
      (sizes) => {
        if (cancelled) return;
        // `sizes[0]` is the artwork; the archival images follow in the order of `wanted`.
        wanted.forEach((id, index) => archivalSizes.current.set(id, sizes[index + 1]!));
        setStatus("ready");
      },
      () => {
        if (!cancelled) setStatus("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [story, artwork.url, assets]);

  useEffect(() => {
    if (status !== "ready") return;
    const clock = createStoryClock(story, () => performance.now());
    const canvas = createStoryCanvas(story);
    clockRef.current = clock;
    clock.play();
    let shownCaption: string | null = null;
    let shownArchival: string | null = archivalIds(story)[0] ?? null;
    let frameRequest = 0;

    const render = (): void => {
      const reading = clock.read();
      const frame = canvas.frameAt(reading.timeMs);
      const windowSize = { width: window.innerWidth, height: window.innerHeight };
      const placement = fitView(
        frame.view,
        { width: artwork.width, height: artwork.height },
        stageSize(windowSize, frame.overlay),
      );
      const artworkImage = artworkRef.current;
      if (artworkImage) {
        artworkImage.style.transform = `translate(${placement.left}px, ${placement.top}px) scale(${placement.scale})`;
      }
      const archival = archivalRef.current;
      if (archival) {
        const size = frame.overlay ? archivalSizes.current.get(frame.overlay.assetId) : undefined;
        if (frame.overlay && size) {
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
      if (frame.caption !== shownCaption) {
        shownCaption = frame.caption;
        setCaption(frame.caption);
      }
      const nextArchival = frame.overlay?.assetId ?? shownArchival;
      if (nextArchival !== shownArchival) {
        shownArchival = nextArchival;
        setArchivalId(nextArchival);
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
    if (playing) clockRef.current?.pause();
    else clockRef.current?.play();
    renderRef.current?.();
    setPlaying(!playing);
  }

  function seekTo(event: ChangeEvent<HTMLInputElement>): void {
    clockRef.current?.seek(Number(event.currentTarget.value));
    renderRef.current?.();
  }

  const archivalUrl = archivalId === null ? undefined : assets[archivalId];

  return (
    <dialog ref={dialogRef} className="story-player" aria-label={artwork.title} onClose={onClose}>
      {status === "ready" ? (
        <div className="story-stage">
          <img
            ref={artworkRef}
            className="story-artwork"
            src={artwork.url}
            alt={artwork.title}
            width={artwork.width}
            height={artwork.height}
          />
          {archivalUrl ? <img ref={archivalRef} className="story-archival" src={archivalUrl} alt="" /> : null}
        </div>
      ) : null}
      {status === "loading" ? <p role="status">{strings.loadingStory}</p> : null}
      {status === "failed" ? <p role="alert">{strings.storyCannotBePlayed}</p> : null}
      {caption ? <p className="story-caption">{caption}</p> : null}
      <div className="story-controls">
        {status === "ready" ? (
          <button type="button" onClick={togglePlaying}>
            {playing ? strings.pause : strings.play}
          </button>
        ) : null}
        <button type="button" onClick={() => dialogRef.current?.close()}>
          {strings.close}
        </button>
        <input
          ref={sliderRef}
          type="range"
          aria-label={strings.progress}
          min={0}
          max={totalDurationMs(story)}
          step="any"
          defaultValue={0}
          disabled={status !== "ready"}
          onChange={seekTo}
        />
      </div>
    </dialog>
  );
}
