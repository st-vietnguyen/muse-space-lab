/** The names of the rules a story can break; they come back in the errors of `parseStory`. */
export enum StoryRule {
  SchemaVersion = "schema-version",
  SceneCount = "scene-count",
  StoryLength = "story-length",
  SceneId = "scene-id",
  SceneDuration = "scene-duration",
  EffectUnknown = "effect-unknown",
  EffectParams = "effect-params",
  FocusRegion = "focus-region",
  Narration = "narration",
  Transcript = "transcript",
  Format = "format",
}
