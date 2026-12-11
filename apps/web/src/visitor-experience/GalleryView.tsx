import type { Snapshot } from "@musespace/contracts";
import { type FrameBox, GalleryCanvas, GalleryStatus } from "@musespace/gallery-engine";
import type { PropsWithChildren } from "react";
import { useTranslation } from "react-i18next";

import { useFocusWhen } from "./useFocusWhen.js";
import { useGalleryView } from "./useGalleryView.js";

const STATUS_KEYS = {
  [GalleryStatus.Loading]: "gallery.loading",
  [GalleryStatus.Ready]: "gallery.viewingWholeRoom",
  [GalleryStatus.Failed]: "gallery.cannotBeShown",
} as const satisfies Record<GalleryStatus, string>;

type GalleryViewProps = PropsWithChildren<{
  snapshot: Snapshot;
  isMotionReduced: boolean;
  isPaused: boolean;
  shouldTakeFocus: boolean;
  onUnavailable: (hasFocus: boolean) => void;
  onStartStory: (artworkId: string, frameOf: () => FrameBox) => void;
}>;

// Spec 006 FR-013, FR-015 to FR-019: the exhibition's room, with a message while it loads; the controls that change the
// view, and the status that names what is viewed. Spec 007 FR-018: with Reduced Motion every change of view is a cut.
// `children` are the page's own controls, after the room's in the same row, which is there in every state. Spec 007
// FR-013: when the room fails, `onUnavailable` is called and the page shows the grid instead of this view. Spec 007
// FR-001: Start Story stays in its place, and is announced as unavailable (still in the Tab order, so it keeps the
// focus) while there is no story to start. FR-006: while `isPaused` the room draws nothing. FR-021: with
// `shouldTakeFocus` the region takes the keyboard focus, once the intro is gone.
export const GalleryView = ({
  snapshot,
  isMotionReduced,
  isPaused,
  shouldTakeFocus,
  onUnavailable,
  onStartStory,
  children,
}: GalleryViewProps) => {
  const { t } = useTranslation();
  const {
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
    handleWholeRoom,
    handleSelect,
    handleMovingChange,
    handleStatusChange,
    handleStartStory,
  } = useGalleryView(snapshot, { onUnavailable, onStartStory });
  useFocusWhen(regionRef, shouldTakeFocus);

  return (
    <section
      ref={regionRef}
      className="gallery"
      aria-label={t("gallery.regionLabel")}
      aria-busy={isMoving}
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {scene !== null ? (
        <div ref={stageRef} className="gallery-stage">
          <GalleryCanvas
            template={scene.template}
            artworks={scene.artworks}
            viewedArtworkId={viewedArtworkId}
            isMotionReduced={isMotionReduced}
            isPaused={isPaused}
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
            <button type="button" aria-disabled={!canStartStory} onClick={handleStartStory}>
              {t("exhibition.startStory")}
            </button>
          </>
        ) : null}
        {children}
      </div>
      <p role="status">{viewing === null ? t(STATUS_KEYS[status]) : t("gallery.viewingArtwork", viewing)}</p>
    </section>
  );
};
