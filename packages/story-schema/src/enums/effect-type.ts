/** The effects a scene can have (HLD §6.5). */
export const effectType = {
  cinematicFocus: "cinematic-focus",
  memoryReveal: "memory-reveal",
  finalReveal: "final-reveal",
} as const;

export type EffectType = (typeof effectType)[keyof typeof effectType];
