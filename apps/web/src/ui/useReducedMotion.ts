import { useState, useSyncExternalStore } from "react";

type ReducedMotion = {
  isReducedMotion: boolean;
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
// as the component that calls the hook: one opening of the player, or the page.
export const useReducedMotion = (): ReducedMotion => {
  const isSystemOn = useSyncExternalStore(subscribeToSystemSetting, isSystemReducingMotion);
  const [visitorChoice, setVisitorChoice] = useState<boolean | null>(null);
  const isReducedMotion = visitorChoice ?? isSystemOn;
  return { isReducedMotion, toggleReducedMotion: () => setVisitorChoice(!isReducedMotion) };
};
