import type { Snapshot } from "@musespace/contracts";
import { GalleryCanvas, GalleryStatus } from "@musespace/gallery-engine";
import { useTranslation } from "react-i18next";

import { useGalleryView } from "./useGalleryView.js";

const STATUS_KEYS = {
  [GalleryStatus.Loading]: "gallery.loading",
  [GalleryStatus.Ready]: "gallery.viewingWholeRoom",
  [GalleryStatus.Failed]: "gallery.cannotBeShown",
} as const satisfies Record<GalleryStatus, string>;

type GalleryViewProps = {
  snapshot: Snapshot;
};

// Spec 006 FR-013, FR-015 to FR-019: the exhibition's room, or a message instead of it while it loads or when it cannot
// be drawn; the controls that change the view, and the status that names what is viewed.
export const GalleryView = ({ snapshot }: GalleryViewProps) => {
  const { t } = useTranslation();
  const {
    scene,
    status,
    isRoomShown,
    isMoving,
    viewedArtworkId,
    viewing,
    handleStep,
    handleKeyDown,
    handleWholeRoom,
    handleSelect,
    handleMovingChange,
    handleStatusChange,
  } = useGalleryView(snapshot);

  return (
    <section
      className="gallery"
      aria-label={t("gallery.regionLabel")}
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
            onSelect={handleSelect}
            onMovingChange={handleMovingChange}
            onStatusChange={handleStatusChange}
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
          <button type="button" onClick={handleWholeRoom}>
            {t("gallery.wholeRoom")}
          </button>
        </div>
      ) : null}
      <p role="status">{viewing === null ? t(STATUS_KEYS[status]) : t("gallery.viewingArtwork", viewing)}</p>
    </section>
  );
};
