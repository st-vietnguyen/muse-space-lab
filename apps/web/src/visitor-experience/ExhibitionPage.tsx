import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { LoadKind, RouteKind } from "../enums/index.js";
import { StoryPlayer } from "../ui/StoryPlayer.js";
import { GalleryView } from "./GalleryView.js";
import { loadSnapshot, type SnapshotLoad } from "./load-snapshot.js";
import { slugFromPath } from "./route.js";

// The text shown for each state that is not the exhibition itself, and for each address that is not one.
const STATE_KEYS = {
  [LoadKind.Loading]: "exhibition.loading",
  [LoadKind.NotFound]: "exhibition.notFound",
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
  const [state, setState] = useState<SnapshotLoad>({ kind: LoadKind.Loading });
  const [playing, setPlaying] = useState<string | null>(null);
  const snapshot = state.kind === LoadKind.Ready ? state.snapshot : null;
  const assetUrls = useMemo(
    () => Object.fromEntries(Object.entries(snapshot?.assets ?? {}).map(([id, asset]) => [id, asset.url])),
    [snapshot],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadSnapshot(slug, controller.signal).then((next) => {
      if (!controller.signal.aborted) setState(next);
    });
    return () => controller.abort();
  }, [slug]);

  if (state.kind !== LoadKind.Ready) {
    return <p role={state.kind === LoadKind.Loading ? "status" : undefined}>{t(STATE_KEYS[state.kind])}</p>;
  }
  const { exhibition, artworks } = state.snapshot;
  const playingArtwork = artworks.find((artwork) => artwork.id === playing);
  return (
    <>
      <h1 lang={exhibition.lang}>{exhibition.title}</h1>
      <GalleryView snapshot={state.snapshot} />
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
            <button type="button" onClick={() => setPlaying((current) => current ?? artwork.id)}>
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
          onClose={() => setPlaying(null)}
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
