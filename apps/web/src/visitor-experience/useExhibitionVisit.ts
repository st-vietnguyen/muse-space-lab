import { canUseWebGl, type FrameBox } from "@musespace/gallery-engine";
import { useCallback, useState } from "react";

import { ViewMode } from "../enums/index.js";
import { useReducedMotion } from "../ui/useReducedMotion.js";
import { initialViewMode } from "./visit.js";

/**
 * One opening of the story player: the artwork whose story it plays, its number among the page's openings, and the
 * artwork's frame in the room it was started in (`null` from the grid).
 */
type OpenStory = { artworkId: string; opening: number; enterFrom: FrameBox | null };

// Spec 007: the state of one visit of an exhibition page. FR-012 to FR-014: the view shown; the room can be shown while
// the browser can draw 3D and the room has not failed, and without it the grid is shown. Whether the Visitor has used a
// switch, so the control of the view now shown takes the focus then and not when the page opens. FR-013: whether the grid
// takes the focus, because the room had it when it failed. FR-017: the page's own Reduced Motion state; FR-019: the
// Visitor's choice in it, or `null`, the starting state of each player the page opens. The open story, or `null`. Each
// Start Story is a new opening; a close ends only its own opening, because a dialog closed by Escape reports its close
// after a Start Story used at once after it. FR-006: the room is paused while a story is open.
export const useExhibitionVisit = () => {
  const { isReducedMotion, visitorChoice: reducedMotionChoice, toggleReducedMotion } = useReducedMotion();
  const [room, setRoom] = useState(() => ({ canShow: canUseWebGl(), shouldFocusGrid: false }));
  const canShowRoom = room.canShow;
  const [chosenViewMode, setChosenViewMode] = useState(() => initialViewMode(canShowRoom));
  const [hasSwitchedView, setHasSwitchedView] = useState(false);
  const [openStory, setOpenStory] = useState<OpenStory | null>(null);
  const viewMode = canShowRoom ? chosenViewMode : ViewMode.Grid;

  // Kept from render to render: the room's canvas loads its images again when its status handler changes.
  const handleRoomUnavailable = useCallback(
    (hasFocus: boolean) => setRoom({ canShow: false, shouldFocusGrid: hasFocus }),
    [],
  );
  const switchTo = (mode: ViewMode) => {
    setChosenViewMode(mode);
    setHasSwitchedView(true);
  };

  return {
    isReducedMotion,
    reducedMotionChoice,
    toggleReducedMotion,
    viewMode,
    canShowRoom,
    shouldFocusGrid: room.shouldFocusGrid,
    hasSwitchedView,
    handleShowGrid: () => switchTo(ViewMode.Grid),
    handleShowRoom: () => switchTo(ViewMode.Room),
    handleRoomUnavailable,
    openStory,
    isRoomPaused: openStory !== null,
    handleStartStory: (artworkId: string, enterFrom: FrameBox | null = null) =>
      setOpenStory((current) => ({ artworkId, opening: (current?.opening ?? 0) + 1, enterFrom })),
    handleCloseStory: (opening: number) => setOpenStory((current) => (current?.opening === opening ? null : current)),
  };
};
