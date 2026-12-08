import type { Snapshot } from "@musespace/contracts";
import { GalleryCanvas, GalleryStatus } from "@musespace/gallery-engine";
import type { PropsWithChildren } from "react";
import { useTranslation } from "react-i18next";

import { useGalleryView } from "./useGalleryView.js";

const STATUS_KEYS = {
  [GalleryStatus.Loading]: "gallery.loading",
  [GalleryStatus.Ready]: "gallery.viewingWholeRoom",
  [GalleryStatus.Failed]: "gallery.cannotBeShown",
} as const satisfies Record<GalleryStatus, string>;

type GalleryViewProps = PropsWithChildren<{
  snapshot: Snapshot;
  isMotionReduced: boolean;
}>;

// Spec 006 FR-013, FR-015 to FR-019: the exhibition's room, or a message instead of it while it loads or when it cannot
// be drawn; the controls that change the view, and the status that names what is viewed. Spec 007 FR-018: with Reduced
// Motion every change of view is a cut. `children` are the page's own controls, after the room's in the same row, which
// is there in every state.
export const GalleryView = ({ snapshot, isMotionReduced, children }: GalleryViewProps) => {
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
            isMotionReduced={isMotionReduced}
            onSelect={handleSelect}
            onMovingChange={handleMovingChange}
            onStatusChange={handleStatusChange}
          />
        </div>
      ) : null}
      <div className="gallery-controls">
        {isRoomShown ? (
          <>
            <button type="button" onClick={() => handleStep(-1)}>
              {t("gallery.previousArtwork")}
            </button>
            <button type="button" onClick={() => handleStep(1)}>
              {t("gallery.nextArtwork")}
            </button>
            <button type="button" onClick={handleWholeRoom}>
              {t("gallery.wholeRoom")}
            </button>
          </>
        ) : null}
        {children}
      </div>
      <p role="status">{viewing === null ? t(STATUS_KEYS[status]) : t("gallery.viewingArtwork", viewing)}</p>
    </section>
  );
};
