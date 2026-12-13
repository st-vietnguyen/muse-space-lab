import { type Box, fitView, type Placement, type Size, stageSize } from "@musespace/story-runtime";

/** Spec 007 FR-004, FR-009: how long the opening and the closing move take. */
export const MOVE_MS = 600;

// The whole artwork, as a view of it: the story's first place shows it (spec 004 FR-013).
const WHOLE_ARTWORK = { x: 0, y: 0, width: 1, height: 1 };

/** The transform that places the natural-size picture (`transform-origin: 0 0`) at `placement`. */
export const transformOf = ({ left, top, scale }: Placement): string =>
  `translate(${left}px, ${top}px) scale(${scale})`;

/**
 * The transform that puts the natural-size picture (`transform-origin: 0 0`) on `box`: the box's width and, when the
 * proportions differ, centred on it from top to bottom (spec 007 "Assumptions").
 */
export const transformOnto = (box: Box, artwork: Size): string => {
  const scale = box.width / artwork.width;
  return transformOf({ left: box.left, top: box.top + (box.height - artwork.height * scale) / 2, scale });
};

/** The story's first place in a window: the box of the whole artwork at story time 0 (spec 004 FR-013). */
export const firstPlace = (windowSize: Size, artwork: Size): Box => {
  const { scale, left, top } = fitView(WHOLE_ARTWORK, artwork, stageSize(windowSize, null));
  return { left, top, width: artwork.width * scale, height: artwork.height * scale };
};
