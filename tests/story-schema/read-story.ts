import { parseStory, type Story } from "../../packages/story-schema/src/story.js";

// Reads a test story through parseStory, so the tests use real Story values; an invalid test story is a broken test.
export function readStory(input: object): Story {
  const result = parseStory(input);
  if (!result.ok) throw new Error(`Test story is invalid: ${JSON.stringify(result.errors)}`);
  return result.story;
}
