import { useState } from "react";

import { useReducedMotion } from "../ui/useReducedMotion.js";

// Spec 007: the state of one visit of an exhibition page. FR-017: the page's own Reduced Motion state. The open story:
// the id of its artwork, or `null`; a second Start Story while one is open is ignored.
export const useExhibitionVisit = () => {
  const { isReducedMotion, toggleReducedMotion } = useReducedMotion();
  const [playingArtworkId, setPlayingArtworkId] = useState<string | null>(null);

  return {
    isReducedMotion,
    toggleReducedMotion,
    playingArtworkId,
    handleStartStory: (artworkId: string) => setPlayingArtworkId((current) => current ?? artworkId),
    handleCloseStory: () => setPlayingArtworkId(null),
  };
};
