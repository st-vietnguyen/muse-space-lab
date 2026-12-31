import { AudioType } from "@musespace/contracts";

/** The types browsers give an MP3 or M4A file, each as the narration type it is (spec 012 FR-019). */
const BROWSER_AUDIO_TYPES = new Map<string, AudioType>([
  ["audio/mpeg", AudioType.Mpeg],
  ["audio/mp3", AudioType.Mpeg],
  ["audio/mp4", AudioType.Mp4],
  ["audio/x-m4a", AudioType.Mp4],
  ["audio/m4a", AudioType.Mp4],
]);

/** The extensions read when the browser gives no type, in lower case (spec 012, edge case "no type"). */
const AUDIO_TYPES_BY_EXTENSION = new Map<string, AudioType>([
  ["mp3", AudioType.Mpeg],
  ["m4a", AudioType.Mp4],
]);

/** The extensions the narration page reads, without their dot (FR-018). */
export const AUDIO_EXTENSIONS = [...AUDIO_TYPES_BY_EXTENSION.keys()];

/**
 * The narration type of a picked file (FR-019): from the type the browser gives, or, when it gives none, from the
 * extension `.mp3` or `.m4a` in any case; undefined for any other file, which the page refuses without a request.
 */
export const audioTypeOf = ({ type, name }: { type: string; name: string }): AudioType | undefined => {
  if (type !== "") return BROWSER_AUDIO_TYPES.get(type);
  const extension = /\.([^.]+)$/.exec(name)?.[1];
  return extension === undefined ? undefined : AUDIO_TYPES_BY_EXTENSION.get(extension.toLowerCase());
};
