import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { LoadKind, RouteKind } from "../enums/index.js";
import { StoryPlayer } from "../ui/StoryPlayer.js";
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
  const { isReducedMotion, toggleReducedMotion, playingArtworkId, handleStartStory, handleCloseStory } =
    useExhibitionVisit();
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
  const playingArtwork = artworks.find((artwork) => artwork.id === playingArtworkId);
  return (
    <>
      <h1 lang={exhibition.lang}>{exhibition.title}</h1>
      <GalleryView snapshot={snapshotLoad.snapshot} isMotionReduced={isReducedMotion}>
        {/* Spec 007 FR-017: the page's own Reduced Motion control. */}
        <button type="button" aria-pressed={isReducedMotion} onClick={toggleReducedMotion}>
          {t("exhibition.reducedMotion")}
        </button>
      </GalleryView>
      {artworks.map((artwork) => (
        <section className="artwork" key={artwork.id}>
          <h2>{artwork.title}</h2>
          {/* Spec 006 FR-014: the list shows the gallery image; the story-size image waits for the story. */}
          <img
            src={artwork.galleryImage.url}
            alt={artwork.title}
            width={artwork.galleryImage.width}
            height={artwork.galleryImage.height}
          />
          {artwork.story ? (
            <button type="button" onClick={() => handleStartStory(artwork.id)}>
              {t("exhibition.startStory")}
            </button>
          ) : null}
        </section>
      ))}
      {playingArtwork?.story ? (
        <StoryPlayer
          story={playingArtwork.story}
          artwork={{ ...playingArtwork.image, title: playingArtwork.title }}
          assets={assetUrls}
          onClose={handleCloseStory}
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
