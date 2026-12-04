import type { Snapshot } from "@musespace/contracts";
import { canUseWebGl, GalleryStatus } from "@musespace/gallery-engine";
import { neighbour, type Step, visitOrder } from "@musespace/gallery-layout";
import { type KeyboardEvent, useMemo, useState } from "react";

import { sceneOf } from "./snapshot.js";

// Spec 006 FR-017: the arrow keys do what Previous and Next do; held with a modifier, they are left to the browser.
// A Map, so that an inherited property is never a step.
const KEY_STEPS: ReadonlyMap<string, Step> = new Map([
  ["ArrowLeft", -1],
  ["ArrowRight", 1],
]);

// Spec 006 FR-013, FR-015 to FR-019: the room's scene, what the view shows, and the changes the controls make. The
// setters handed to the canvas keep their identity from render to render, as the canvas needs.
export const useGalleryView = (snapshot: Snapshot) => {
  const [isWebGlUsable] = useState(canUseWebGl);
  const [engineStatus, setEngineStatus] = useState(GalleryStatus.Loading);
  // `null` is the whole room.
  const [viewedArtworkId, setViewedArtworkId] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  // Kept from render to render: the canvas compares the artworks' identity and loads its images again when they change.
  const scene = useMemo(() => sceneOf(snapshot), [snapshot]);
  const order = scene === null ? [] : visitOrder(scene.template, scene.artworks);
  const status = scene !== null && isWebGlUsable ? engineStatus : GalleryStatus.Failed;
  const isRoomShown = status === GalleryStatus.Ready;
  const viewedArtwork = snapshot.artworks.find(({ id }) => id === viewedArtworkId);
  const viewing =
    isRoomShown && viewedArtwork !== undefined
      ? { title: viewedArtwork.title, number: order.indexOf(viewedArtwork.id) + 1, total: order.length }
      : null;

  const handleStep = (step: Step) => setViewedArtworkId((current) => neighbour(order, current, step));
  const handleKeyDown = (event: KeyboardEvent) => {
    const step = KEY_STEPS.get(event.key);
    const hasModifier = event.altKey || event.ctrlKey || event.shiftKey || event.metaKey;
    if (step === undefined || hasModifier || !isRoomShown) return;
    event.preventDefault();
    handleStep(step);
  };

  return {
    scene,
    status,
    isRoomShown,
    isMoving,
    viewedArtworkId,
    viewing,
    handleStep,
    handleKeyDown,
    handleWholeRoom: () => setViewedArtworkId(null),
    handleSelect: setViewedArtworkId,
    handleMovingChange: setIsMoving,
    handleStatusChange: setEngineStatus,
  };
};
