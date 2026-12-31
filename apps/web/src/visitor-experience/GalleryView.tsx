import type { Snapshot } from "@musespace/contracts";
import { type FrameBox, GalleryCanvas, GalleryStatus, RoomLook } from "@musespace/gallery-engine";
import { type PropsWithChildren, useState } from "react";
import { useTranslation } from "react-i18next";

import type { Measurement } from "./measurement.js";
import { MeasurementPanel } from "./MeasurementPanel.js";
import { useFocusWhen } from "./useFocusWhen.js";
import { useGalleryView } from "./useGalleryView.js";

const STATUS_KEYS = {
  [GalleryStatus.Loading]: "gallery.loading",
  [GalleryStatus.Ready]: "gallery.viewingWholeRoom",
  [GalleryStatus.Failed]: "gallery.cannotBeShown",
} as const satisfies Record<GalleryStatus, string>;

type GalleryViewProps = PropsWithChildren<{
  snapshot: Snapshot;
  isReducedMotion: boolean;
  isPaused: boolean;
  shouldTakeFocus: boolean;
  measurement: Measurement | null;
  look: RoomLook | null;
  onUnavailable: (hasFocus: boolean) => void;
  onStartStory: (artworkId: string, frameOf: () => FrameBox) => void;
  onLookChange: (look: RoomLook) => void;
}>;

// Spec 006 FR-013, FR-015 to FR-019: the exhibition's room, with a message while it loads; the controls that change the
// view, and the status that names what is viewed. Spec 007 FR-018: with Reduced Motion every change of view is a cut.
// `children` are the page's own controls, after the room's in the same row, which is there in every state. Spec 007
// FR-013: when the room fails, `onUnavailable` is called and the page shows the grid instead of this view. Spec 007
// FR-001: Start Story stays in its place, and is announced as unavailable (still in the Tab order, so it keeps the
// focus) while there is no story to start. FR-006: while `isPaused` the room draws nothing. FR-021: with
// `shouldTakeFocus` the region takes the keyboard focus, once the intro is gone. Spec 007b FR-021: a realistic room's
// look is named in `data-look`; with the measurement switch on, the look it fixes goes to the room, and the measurement
// panel stands under the room with the room's frame rate, which reaches this view only then. FR-015, FR-018: `look` is
// the look the room last reported to `onLookChange` in this visit, or `null` before it reports one; the room starts in
// it, or in the full look before any, so a room found slow is shown again in the lighter look after the grid.
export const GalleryView = ({
  snapshot,
  isReducedMotion,
  isPaused,
  shouldTakeFocus,
  measurement,
  look,
  onUnavailable,
  onStartStory,
  onLookChange,
  children,
}: GalleryViewProps) => {
  const { t } = useTranslation();
  const [roomFramesPerSecond, setRoomFramesPerSecond] = useState<number | null>(null);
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
      data-look={look ?? undefined}
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {scene !== null ? (
        <div ref={stageRef} className="gallery-stage">
          <GalleryCanvas
            template={scene.template}
            artworks={scene.artworks}
            viewedArtworkId={viewedArtworkId}
            isReducedMotion={isReducedMotion}
            isPaused={isPaused}
            fixedLook={measurement?.fixedLook ?? null}
            initialLook={look ?? RoomLook.Full}
            onSelect={handleSelect}
            onMovingChange={handleMovingChange}
            onStatusChange={handleStatusChange}
            onLookChange={onLookChange}
            onFrameRate={measurement === null ? undefined : setRoomFramesPerSecond}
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
      {measurement === null ? null : (
        <MeasurementPanel status={status} look={look} roomFramesPerSecond={roomFramesPerSecond} />
      )}
    </section>
  );
};
