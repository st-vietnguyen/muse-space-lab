import { useState, useSyncExternalStore } from "react";

type ReducedMotion = {
  isReducedMotion: boolean;
  /** The Visitor's own choice, or `null` while Reduced Motion follows the system's setting. */
  visitorChoice: boolean | null;
  toggleReducedMotion: () => void;
};

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const subscribeToSystemSetting = (onChange: () => void): (() => void) => {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

const isSystemReducingMotion = (): boolean => window.matchMedia(REDUCED_MOTION_QUERY).matches;

// Spec 005 FR-018, spec 007 FR-017: Reduced Motion follows the system's setting, also when it changes while the player
// or the page is open, until the Visitor uses the control; from then on the Visitor's choice holds. Both last as long
// as the component that calls the hook: one opening of the player, or the page. Spec 007 FR-019: `initialChoice` is a
// choice made before, which counts as one made here (the page's choice for the player it opens).
export const useReducedMotion = (initialChoice: boolean | null = null): ReducedMotion => {
  const isSystemOn = useSyncExternalStore(subscribeToSystemSetting, isSystemReducingMotion);
  const [visitorChoice, setVisitorChoice] = useState(initialChoice);
  const isReducedMotion = visitorChoice ?? isSystemOn;
  return { isReducedMotion, visitorChoice, toggleReducedMotion: () => setVisitorChoice(!isReducedMotion) };
};
