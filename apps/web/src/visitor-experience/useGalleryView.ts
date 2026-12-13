import type { Snapshot } from "@musespace/contracts";
import { type FrameBox, frameBoxOf, GalleryStatus } from "@musespace/gallery-engine";
import { neighbour, type Step, visitOrder } from "@musespace/gallery-layout";
import { type KeyboardEvent, useCallback, useMemo, useRef, useState } from "react";

import { sceneOf } from "./snapshot.js";

// Spec 006 FR-017: the arrow keys do what Previous and Next do; held with a modifier, they are left to the browser.
// A Map, so that an inherited property is never a step.
const KEY_STEPS: ReadonlyMap<string, Step> = new Map([
  ["ArrowLeft", -1],
  ["ArrowRight", 1],
]);

type GalleryViewReports = {
  /** Spec 007 FR-013: the room failed; told whether the keyboard focus is in the room's region. */
  onUnavailable: (hasFocus: boolean) => void;
  /**
   * Spec 007 FR-001, FR-002, FR-009: Start Story was used on the viewed artwork; `frameOf` gives its frame for the 3D
   * view's box at the moment it is called.
   */
  onStartStory: (artworkId: string, frameOf: () => FrameBox) => void;
};

// Spec 006 FR-013, FR-015 to FR-019: the room's scene, what the view shows, and the changes the controls make. The
// handlers given to the canvas keep their identity from render to render, as the canvas needs, so `onUnavailable` must
// keep its own. Spec 007 FR-013: a room that fails is reported with `onUnavailable`, which is told whether the keyboard
// focus is in the room's region (`regionRef`); the page then shows the grid. Spec 007 FR-001: Start Story can start a
// story when the room rests facing an artwork that has one; it reports the artwork and how to work out its frame for
// the 3D view's box (`stageRef`) whenever it is asked: when the story opens and when it closes (FR-009).
export const useGalleryView = (snapshot: Snapshot, { onUnavailable, onStartStory }: GalleryViewReports) => {
  const regionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState(GalleryStatus.Loading);
  // `null` is the whole room.
  const [viewedArtworkId, setViewedArtworkId] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  // Kept from render to render: the canvas compares the artworks' identity and loads its images again when they change.
  const scene = useMemo(() => sceneOf(snapshot), [snapshot]);
  const order = scene === null ? [] : visitOrder(scene.template, scene.artworks);
  const isRoomShown = status === GalleryStatus.Ready;
  const viewedArtwork = snapshot.artworks.find(({ id }) => id === viewedArtworkId);
  const viewing =
    isRoomShown && viewedArtwork !== undefined
      ? { title: viewedArtwork.title, number: order.indexOf(viewedArtwork.id) + 1, total: order.length }
      : null;
  const canStartStory = isRoomShown && !isMoving && viewedArtwork?.story !== undefined;

  const handleStep = (step: Step) => setViewedArtworkId((current) => neighbour(order, current, step));
  const handleKeyDown = (event: KeyboardEvent) => {
    const step = KEY_STEPS.get(event.key);
    const hasModifier = event.altKey || event.ctrlKey || event.shiftKey || event.metaKey;
    if (step === undefined || hasModifier || !isRoomShown) return;
    event.preventDefault();
    handleStep(step);
  };
  const handleStatusChange = useCallback(
    (nextStatus: GalleryStatus) => {
      setStatus(nextStatus);
      if (nextStatus === GalleryStatus.Failed)
        onUnavailable(regionRef.current?.contains(document.activeElement) ?? false);
    },
    [onUnavailable],
  );
  const handleStartStory = () => {
    const hung = scene?.artworks.find(({ artworkId }) => artworkId === viewedArtworkId);
    const stage = stageRef.current;
    if (!canStartStory || scene === null || hung === undefined || stage === null) return;
    onStartStory(hung.artworkId, () =>
      frameBoxOf({ template: scene.template, artwork: hung, viewBox: stage.getBoundingClientRect() }),
    );
  };

  return {
    regionRef,
    stageRef,
    scene,
    status,
    isRoomShown,
    isMoving,
    viewedArtworkId,
    viewing,
    canStartStory,
    handleStep,
    handleKeyDown,
    handleWholeRoom: () => setViewedArtworkId(null),
    handleSelect: setViewedArtworkId,
    handleMovingChange: setIsMoving,
    handleStatusChange,
    handleStartStory,
  };
};
