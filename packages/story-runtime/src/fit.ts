import { RevealPlacement } from "@musespace/story-schema";

// Pure layout of the artwork and the archival image in a window (spec 004 FR-010, FR-013).
export type Rect = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };
export type Placement = { scale: number; left: number; top: number };
export type Overlay = { assetId: string; placement: RevealPlacement; opacity: number };
export type Box = { left: number; top: number; width: number; height: number };

const MARGIN = 0.05;
const BESIDE_SHARE = 0.4;
const OVER_FILL = 0.7;
const BESIDE_FILL = 0.9;

const hasArea = (size: Size): boolean => size.width > 0 && size.height > 0;
const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

// Offset of the scaled artwork along one axis: centred view, then cover the stage, then the margin.
function offsetOn(stage: number, artwork: number, start: number, length: number): number {
  const centred = stage / 2 - (start + length / 2);
  const covered = artwork >= stage ? clamp(centred, stage - artwork, 0) : (stage - artwork) / 2;
  const low = MARGIN * stage - start;
  const high = (1 - MARGIN) * stage - start - length;
  return clamp(covered, low, high);
}

export function fitView(view: Rect, artwork: Size, stage: Size): Placement {
  if (!hasArea(stage)) {
    return { scale: 0, left: 0, top: 0 };
  }
  const usable = 1 - 2 * MARGIN;
  const scale = Math.min(
    (usable * stage.width) / (view.width * artwork.width),
    (usable * stage.height) / (view.height * artwork.height),
  );
  return {
    scale,
    left: offsetOn(
      stage.width,
      artwork.width * scale,
      view.x * artwork.width * scale,
      view.width * artwork.width * scale,
    ),
    top: offsetOn(
      stage.height,
      artwork.height * scale,
      view.y * artwork.height * scale,
      view.height * artwork.height * scale,
    ),
  };
}

export function stageSize(window: Size, overlay: Overlay | null): Size {
  if (overlay === null || overlay.placement === RevealPlacement.Over) return window;
  return {
    width: window.width * (1 - BESIDE_SHARE * overlay.opacity),
    height: window.height,
  };
}

export function overlayBox(window: Size, overlay: Overlay, image: Size): Box {
  const empty: Box = { left: 0, top: 0, width: 0, height: 0 };
  if (!hasArea(window) || !hasArea(image)) return empty;
  const beside = overlay.placement === RevealPlacement.Beside;
  const partWidth = beside ? window.width * BESIDE_SHARE * overlay.opacity : window.width;
  const partLeft = window.width - partWidth;
  const fill = beside ? BESIDE_FILL : OVER_FILL;
  const scale = Math.min((fill * partWidth) / image.width, (fill * window.height) / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    left: partLeft + (partWidth - width) / 2,
    top: (window.height - height) / 2,
    width,
    height,
  };
}
