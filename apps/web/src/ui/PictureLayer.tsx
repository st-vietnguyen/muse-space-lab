import type { StoryPlayerArtwork } from "./StoryPlayer.js";
import type { PictureLayerElements } from "./useStoryPlayer.js";

type PictureLayerProps = {
  layer: PictureLayerElements;
  artwork: StoryPlayerArtwork;
  /** The story's archival asset ids, one image element each, mounted from the start. */
  archivalIds: readonly string[];
  assets: Record<string, string>;
  /** The picture underneath a Reduced Motion fade: a second view of the same artwork, not announced again. */
  isHiddenFromAssistiveTechnology?: boolean;
};

// One picture of the story: a whole-window stage with the clipped artwork and the archival images, which the frame
// loop places (spec 004 FR-007 to FR-012). With Reduced Motion on, a second one lies underneath during a fade (005 FR-020).
export const PictureLayer = ({
  layer,
  artwork,
  archivalIds,
  assets,
  isHiddenFromAssistiveTechnology = false,
}: PictureLayerProps) => (
  <div ref={layer.stageRef} className="story-stage" aria-hidden={isHiddenFromAssistiveTechnology || undefined}>
    <div ref={layer.clipRef} className="story-clip">
      <img
        ref={layer.artworkRef}
        className="story-artwork"
        src={artwork.url}
        alt={artwork.title}
        width={artwork.width}
        height={artwork.height}
      />
    </div>
    {archivalIds.map((id) => (
      <img
        key={id}
        ref={(element) => layer.setArchivalElement(id, element)}
        className="story-archival"
        src={assets[id]}
        alt=""
      />
    ))}
  </div>
);
