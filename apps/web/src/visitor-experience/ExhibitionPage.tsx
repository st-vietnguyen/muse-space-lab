import type { Snapshot } from "@musespace/contracts";
import type { Story } from "@musespace/story-schema";
import { useEffect, useMemo, useState } from "react";
import { strings } from "../strings.js";
import { StoryPlayer } from "../ui/StoryPlayer.js";
import { slugFromPath, snapshotUrl } from "./route.js";
import { isSnapshotAnswer, readSnapshot } from "./snapshot.js";

type State =
  { kind: "loading" } | { kind: "not-found" } | { kind: "error" } | { kind: "ready"; snapshot: Snapshot<Story> };

async function loadSnapshot(slug: string, signal: AbortSignal): Promise<State> {
  try {
    const response = await fetch(snapshotUrl(slug), { signal });
    if (!isSnapshotAnswer(response.ok, response.headers.get("content-type"))) return { kind: "not-found" };
    const result = readSnapshot(await response.json(), location.href);
    return result.ok ? { kind: "ready", snapshot: result.snapshot } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

function ExhibitionView({ slug }: { slug: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [playing, setPlaying] = useState<string | null>(null);
  const snapshot = state.kind === "ready" ? state.snapshot : null;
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

  if (state.kind === "loading") return <p role="status">{strings.loading}</p>;
  if (state.kind === "not-found") return <p>{strings.exhibitionNotFound}</p>;
  if (state.kind === "error") return <p>{strings.exhibitionCannotBeShown}</p>;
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
    <main>
      {route.kind === "exhibition" ? <ExhibitionView slug={route.slug} /> : null}
      {route.kind === "not-found" ? <p>{strings.exhibitionNotFound}</p> : null}
      {route.kind === "not-exhibition" ? <p>{strings.pageNotFound}</p> : null}
    </main>
  );
}
