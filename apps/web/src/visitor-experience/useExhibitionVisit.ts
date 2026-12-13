import { canUseWebGl, type FrameBox } from "@musespace/gallery-engine";
import { useCallback, useState } from "react";

import { ViewMode } from "../enums/index.js";
import { useReducedMotion } from "../ui/useReducedMotion.js";
import { initialViewMode } from "./visit.js";

/** A story started in the room: the artwork's frame then, and how to work out its frame again when the story closes. */
type RoomOpening = { enterFrom: FrameBox; frameOf: () => FrameBox };

/**
 * One opening of the story player: the artwork whose story it plays, its number among the page's openings, where it was
 * started in the room (`null` from the grid), and whether its picture moves back to the room (spec 007 FR-009).
 */
type OpenStory = { artworkId: string; opening: number; room: RoomOpening | null; isLeaving: boolean };

// Spec 007: the state of one visit of an exhibition page. FR-012 to FR-014: the view shown; the room can be shown while
// the browser can draw 3D and the room has not failed, and without it the grid is shown. Whether the Visitor has used a
// switch, so the control of the view now shown takes the focus then and not when the page opens. Whether the view shown
// takes the focus: FR-021, once the intro is gone; FR-013, the grid, when the room had it when it failed; never after a
// switch. FR-020, FR-022: whether the intro is shown, from the page's opening until it is closed; nothing is stored.
// FR-017: the page's own Reduced Motion state; FR-019: the Visitor's choice in it, or `null`, the starting state of each
// player the page opens. The open story, or `null`. Each Start Story is a new opening; a close ends only its own
// opening, because a dialog closed by Escape reports its close after a Start Story used at once after it. FR-006: the
// room is paused while a story is open; FR-009: it draws again once the story leaves, and the picture moves back to the
// artwork's frame for the room's box at that moment.
export const useExhibitionVisit = () => {
  const { isReducedMotion, visitorChoice: reducedMotionChoice, toggleReducedMotion } = useReducedMotion();
  const [canShowRoom, setCanShowRoom] = useState(() => canUseWebGl());
  const [shouldFocusView, setShouldFocusView] = useState(false);
  const [isIntroShown, setIsIntroShown] = useState(true);
  const [chosenViewMode, setChosenViewMode] = useState(() => initialViewMode(canShowRoom));
  const [hasSwitchedView, setHasSwitchedView] = useState(false);
  const [openStory, setOpenStory] = useState<OpenStory | null>(null);
  const viewMode = canShowRoom ? chosenViewMode : ViewMode.Grid;

  // Kept from render to render: the room's canvas loads its images again when its status handler changes.
  const handleRoomUnavailable = useCallback((hasFocus: boolean) => {
    setCanShowRoom(false);
    setShouldFocusView(hasFocus);
  }, []);
  // A change asked for by one opening applies only while that opening is still the open story.
  const updateOpening = (opening: number, update: (current: OpenStory) => OpenStory | null) =>
    setOpenStory((current) => (current?.opening === opening ? update(current) : current));
  const switchTo = (mode: ViewMode) => {
    setChosenViewMode(mode);
    setHasSwitchedView(true);
    setShouldFocusView(false);
  };
  const handleCloseIntro = () => {
    setIsIntroShown(false);
    setShouldFocusView(true);
  };
  const handleStartStory = (artworkId: string, frameOf?: () => FrameBox) => {
    const roomOpening = frameOf === undefined ? null : { enterFrom: frameOf(), frameOf };
    setOpenStory((current) => ({
      artworkId,
      opening: (current?.opening ?? 0) + 1,
      room: roomOpening,
      isLeaving: false,
    }));
  };

  return {
    isReducedMotion,
    reducedMotionChoice,
    toggleReducedMotion,
    viewMode,
    canShowRoom,
    shouldFocusView,
    hasSwitchedView,
    handleShowGrid: () => switchTo(ViewMode.Grid),
    handleShowRoom: () => switchTo(ViewMode.Room),
    handleRoomUnavailable,
    isIntroShown,
    handleCloseIntro,
    openStory,
    isRoomPaused: openStory !== null && !openStory.isLeaving,
    handleStartStory,
    handleLeaveStory: (opening: number) => updateOpening(opening, (current) => ({ ...current, isLeaving: true })),
    handleCloseStory: (opening: number) => updateOpening(opening, () => null),
  };
};
