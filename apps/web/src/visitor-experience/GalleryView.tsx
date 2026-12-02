import type { Snapshot } from "@musespace/contracts";
import { canUseWebGl, GalleryCanvas, GalleryStatus } from "@musespace/gallery-engine";
import { neighbour, type Step, visitOrder } from "@musespace/gallery-layout";
import { type KeyboardEvent, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { sceneOf } from "./snapshot.js";

const STATUS_KEYS = {
  [GalleryStatus.Loading]: "gallery.loading",
  [GalleryStatus.Ready]: "gallery.wholeRoom",
  [GalleryStatus.Failed]: "gallery.cannotBeShown",
} as const satisfies Record<GalleryStatus, string>;

// Spec 006 FR-017: the arrow keys do what Previous and Next do; held with a modifier, they are left to the browser.
const KEY_STEPS: Partial<Record<string, Step>> = { ArrowLeft: -1, ArrowRight: 1 };

type GalleryViewProps = {
  snapshot: Snapshot;
};

// Spec 006 FR-013, FR-015 to FR-019: the exhibition's room, or a message instead of it while it loads or when it cannot
// be drawn; the controls that change the view, and the status that names what is viewed.
export const GalleryView = ({ snapshot }: GalleryViewProps) => {
  const { t } = useTranslation();
  const [isWebGlUsable] = useState(canUseWebGl);
  const [engineStatus, setEngineStatus] = useState(GalleryStatus.Loading);
  // `null` is the whole room.
  const [viewedArtworkId, setViewedArtworkId] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  // Kept from render to render: the canvas loads its images again when it is given other artworks.
  const scene = useMemo(() => sceneOf(snapshot), [snapshot]);
  const order = useMemo(() => (scene === null ? [] : visitOrder(scene.template, scene.artworks)), [scene]);
  const status = scene !== null && isWebGlUsable ? engineStatus : GalleryStatus.Failed;
  const isRoomShown = status === GalleryStatus.Ready;
  const viewedArtwork = snapshot.artworks.find(({ id }) => id === viewedArtworkId);

  const handleStep = (step: Step) => setViewedArtworkId((current) => neighbour(order, current, step));
  const handleKeyDown = (event: KeyboardEvent) => {
    const step = KEY_STEPS[event.key];
    const hasModifier = event.altKey || event.ctrlKey || event.shiftKey || event.metaKey;
    if (step === undefined || hasModifier || !isRoomShown) return;
    event.preventDefault();
    handleStep(step);
  };

  return (
    <section
      className="gallery"
      aria-label={t("gallery.name")}
      aria-busy={isMoving}
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {scene !== null && status !== GalleryStatus.Failed ? (
        <div className="gallery-stage">
          <GalleryCanvas
            template={scene.template}
            artworks={scene.artworks}
            viewedArtworkId={viewedArtworkId}
            onSelect={setViewedArtworkId}
            onMovingChange={setIsMoving}
            onStatusChange={setEngineStatus}
          />
        </div>
      ) : null}
      {isRoomShown ? (
        <div className="gallery-controls">
          <button type="button" onClick={() => handleStep(-1)}>
            {t("gallery.previousArtwork")}
          </button>
          <button type="button" onClick={() => handleStep(1)}>
            {t("gallery.nextArtwork")}
          </button>
          <button type="button" onClick={() => setViewedArtworkId(null)}>
            {t("gallery.showWholeRoom")}
          </button>
        </div>
      ) : null}
      <p role="status">
        {isRoomShown && viewedArtwork !== undefined
          ? t("gallery.viewing", {
              title: viewedArtwork.title,
              number: order.indexOf(viewedArtwork.id) + 1,
              count: order.length,
            })
          : t(STATUS_KEYS[status])}
      </p>
    </section>
  );
};
