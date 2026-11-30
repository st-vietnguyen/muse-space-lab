import type { Snapshot } from "@musespace/contracts";
import type { Story } from "@musespace/story-schema";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { loadKind, routeKind, type LoadKind, type RouteKind } from "../enums/index.js";
import { strings } from "../strings.js";
import { StoryPlayer } from "../ui/StoryPlayer.js";
import { slugFromPath, snapshotUrl } from "./route.js";
import { isSnapshotAnswer, readSnapshot } from "./snapshot.js";

type State =
  | { kind: typeof loadKind.loading }
  | { kind: typeof loadKind.notFound }
  | { kind: typeof loadKind.error }
  | { kind: typeof loadKind.ready; snapshot: Snapshot<Story> };

// What the page shows for each state that is not the exhibition itself.
const STATE_VIEWS: Record<Exclude<LoadKind, typeof loadKind.ready>, ReactElement> = {
  [loadKind.loading]: <p role="status">{strings.loading}</p>,
  [loadKind.notFound]: <p>{strings.exhibitionNotFound}</p>,
  [loadKind.error]: <p>{strings.exhibitionCannotBeShown}</p>,
};

const ROUTE_VIEWS: Record<Exclude<RouteKind, typeof routeKind.exhibition>, ReactElement> = {
  [routeKind.notFound]: <p>{strings.exhibitionNotFound}</p>,
  [routeKind.notExhibition]: <p>{strings.pageNotFound}</p>,
};

async function loadSnapshot(slug: string, signal: AbortSignal): Promise<State> {
  try {
    const response = await fetch(snapshotUrl(slug), { signal });
    if (!isSnapshotAnswer(response.ok, response.headers.get("content-type"))) return { kind: loadKind.notFound };
    const result = readSnapshot(await response.json(), location.href);
    return result.ok ? { kind: loadKind.ready, snapshot: result.snapshot } : { kind: loadKind.error };
  } catch {
    return { kind: loadKind.error };
  }
}

function ExhibitionView({ slug }: { slug: string }) {
  const [state, setState] = useState<State>({ kind: loadKind.loading });
  const [playing, setPlaying] = useState<string | null>(null);
  const snapshot = state.kind === loadKind.ready ? state.snapshot : null;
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

  if (state.kind !== loadKind.ready) return STATE_VIEWS[state.kind];
  const { exhibition, artworks } = state.snapshot;
  const playingArtwork = artworks.find((artwork) => artwork.id === playing);
  return (
    <>
      <h1 lang={exhibition.lang}>{exhibition.title}</h1>
      {artworks.map((artwork) => (
        <section className="artwork" key={artwork.id}>
          <h2>{artwork.title}</h2>
          <img src={artwork.image.url} alt={artwork.title} width={artwork.image.width} height={artwork.image.height} />
          {artwork.story ? (
            <button type="button" onClick={() => setPlaying((current) => current ?? artwork.id)}>
              {strings.startStory}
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
}

export function ExhibitionPage() {
  const route = slugFromPath(location.pathname);
  return (
    <main>{route.kind === routeKind.exhibition ? <ExhibitionView slug={route.slug} /> : ROUTE_VIEWS[route.kind]}</main>
  );
}
