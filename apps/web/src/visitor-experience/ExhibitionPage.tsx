import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { LoadKind, RouteKind, ViewMode } from "../enums/index.js";
import { StoryPlayer } from "../ui/StoryPlayer.js";
import { ArtworkGrid } from "./ArtworkGrid.js";
import { ExhibitionIntro } from "./ExhibitionIntro.js";
import { GalleryView } from "./GalleryView.js";
import { slugFromPath } from "./route.js";
import { useExhibitionVisit } from "./useExhibitionVisit.js";
import { useSnapshot } from "./useSnapshot.js";

// The text shown for each state that is not the exhibition itself, and for each address that is not one.
const STATE_KEYS = {
  [LoadKind.Loading]: "exhibition.loading",
  [LoadKind.NotFound]: "exhibition.notFound",
  [LoadKind.Unavailable]: "exhibition.unavailable",
  [LoadKind.Error]: "exhibition.cannotBeShown",
} as const satisfies Record<Exclude<LoadKind, LoadKind.Ready>, string>;

const ROUTE_KEYS = {
  [RouteKind.NotFound]: "exhibition.notFound",
  [RouteKind.NotExhibition]: "exhibition.pageNotFound",
} as const satisfies Record<Exclude<RouteKind, RouteKind.Exhibition>, string>;

type ExhibitionViewProps = {
  slug: string;
};

const ExhibitionView = ({ slug }: ExhibitionViewProps) => {
  const { t } = useTranslation();
  const snapshotLoad = useSnapshot(slug);
  const {
    isReducedMotion,
    reducedMotionChoice,
    toggleReducedMotion,
    viewMode,
    canShowRoom,
    shouldFocusView,
    hasSwitchedView,
    handleShowGrid,
    handleShowRoom,
    handleRoomUnavailable,
    isIntroShown,
    handleCloseIntro,
    openStory,
    isRoomPaused,
    handleStartStory,
    handleLeaveStory,
    handleCloseStory,
  } = useExhibitionVisit();
  const snapshot = snapshotLoad.kind === LoadKind.Ready ? snapshotLoad.snapshot : null;
  const assetUrls = useMemo(
    () => Object.fromEntries(Object.entries(snapshot?.assets ?? {}).map(([id, asset]) => [id, asset.url])),
    [snapshot],
  );

  if (snapshotLoad.kind !== LoadKind.Ready) {
    return (
      <p role={snapshotLoad.kind === LoadKind.Loading ? "status" : undefined}>{t(STATE_KEYS[snapshotLoad.kind])}</p>
    );
  }
  const { exhibition, artworks } = snapshotLoad.snapshot;
  const playingArtwork = artworks.find((artwork) => artwork.id === openStory?.artworkId);
  const openedInRoom = openStory?.room ?? null;
  // Spec 007 FR-009: a story started in the room leaves into it: the room draws again, and the picture moves back to
  // the artwork's frame for the room's box at that moment.
  const handleLeave =
    openStory === null || openedInRoom === null
      ? undefined
      : () => {
          handleLeaveStory(openStory.opening);
          return openedInRoom.frameOf();
        };
  // Spec 007 FR-017: the page's own Reduced Motion control, offered in both views.
  const reducedMotionControl = (
    <button type="button" aria-pressed={isReducedMotion} onClick={toggleReducedMotion}>
      {t("exhibition.reducedMotion")}
    </button>
  );
  // Spec 007 FR-014: after a switch the keyboard focus is on the switch control of the view now shown.
  return (
    <>
      <h1 lang={exhibition.lang}>{exhibition.title}</h1>
      {viewMode === ViewMode.Room ? (
        <GalleryView
          snapshot={snapshotLoad.snapshot}
          isMotionReduced={isReducedMotion}
          isPaused={isRoomPaused}
          shouldTakeFocus={shouldFocusView}
          onUnavailable={handleRoomUnavailable}
          onStartStory={handleStartStory}
        >
          <button type="button" autoFocus={hasSwitchedView} onClick={handleShowGrid}>
            {t("gallery.gridView")}
          </button>
          {reducedMotionControl}
        </GalleryView>
      ) : (
        <>
          {/* Spec 007 FR-013: without the room, the reason stands above the grid. */}
          {canShowRoom ? null : <p role="status">{t("gallery.cannotBeShown")}</p>}
          <ArtworkGrid artworks={artworks} shouldTakeFocus={shouldFocusView} onStartStory={handleStartStory}>
            {canShowRoom ? (
              <button type="button" autoFocus={hasSwitchedView} onClick={handleShowRoom}>
                {t("grid.roomView")}
              </button>
            ) : null}
            {reducedMotionControl}
          </ArtworkGrid>
        </>
      )}
      {isIntroShown ? <ExhibitionIntro exhibition={exhibition} viewMode={viewMode} onClose={handleCloseIntro} /> : null}
      {openStory !== null && playingArtwork?.story ? (
        <StoryPlayer
          key={openStory.opening}
          story={playingArtwork.story}
          artwork={{ ...playingArtwork.image, title: playingArtwork.title }}
          assets={assetUrls}
          lang={exhibition.lang}
          initialReducedMotion={reducedMotionChoice}
          enterFrom={openedInRoom?.enterFrom ?? null}
          onLeave={handleLeave}
          onClose={() => handleCloseStory(openStory.opening)}
        />
      ) : null}
    </>
  );
};

export const ExhibitionPage = () => {
  const { t } = useTranslation();
  const route = slugFromPath(location.pathname);
  return (
    <main>
      {route.kind === RouteKind.Exhibition ? <ExhibitionView slug={route.slug} /> : <p>{t(ROUTE_KEYS[route.kind])}</p>}
    </main>
  );
};
