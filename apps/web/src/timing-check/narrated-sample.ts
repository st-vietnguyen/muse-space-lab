import type { Snapshot } from "@musespace/contracts";
import type { Story } from "@musespace/story-schema";

/** The narrated sample: its story, the narration's start `S` and the address of its sound file. */
export type NarratedSample = { story: Story; narrationStartMs: number; narrationUrl: string };

/** The exhibition whose story and narration the timing check runs (spec 005 FR-023, FR-028). */
export const NARRATED_SLUG = "sample-narrated";

/** The first artwork of a snapshot whose story has narration and its sound file; `undefined` when there is none. */
export const narratedSampleOf = ({ artworks, assets }: Snapshot<Story>): NarratedSample | undefined =>
  artworks.flatMap(({ story }) => {
    if (!story?.narration) return [];
    const { narration } = story;
    const narrationUrl = assets[narration.assetId]?.url;
    return narrationUrl ? [{ story, narrationStartMs: narration.startAtMs, narrationUrl }] : [];
  })[0];
