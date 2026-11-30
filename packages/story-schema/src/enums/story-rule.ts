/** The names of the rules a story can break; they come back in the errors of `parseStory`. */
export const storyRule = {
  schemaVersion: "schema-version",
  sceneCount: "scene-count",
  storyLength: "story-length",
  sceneId: "scene-id",
  sceneDuration: "scene-duration",
  effectUnknown: "effect-unknown",
  effectParams: "effect-params",
  focusRegion: "focus-region",
  narration: "narration",
  transcript: "transcript",
  format: "format",
} as const;

export type StoryRule = (typeof storyRule)[keyof typeof storyRule];
