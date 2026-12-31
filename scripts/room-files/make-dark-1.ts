import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

import { DARK_1 } from "../../packages/gallery-layout/src/index.js";
import { RoomPlane, RoomSurface } from "./enums/index.js";
import { lightmapOf, lightmapSizeOf } from "./lightmap.js";
import { mapSeedsOf, type Pixels, surfaceOf, toByte } from "./surfaces.js";

// `pnpm room:dark-1`: makes every file of the room dark@1 (spec 007b FR-002, FR-005, FR-023) from its data and saves it
// as WebP into the engine's folder of the room, with `SOURCES.md`, the record of each file's source and licence.
// Run by whoever changes the room, never by the build; the files are committed.

const ROOM_FOLDER = new URL("../../packages/gallery-engine/src/rooms/dark-1/", import.meta.url);
const SCRIPT = "`scripts/room-files/make-dark-1.ts`";
const LICENCE = "Made for the project";

// Base textures load before the first view, sharp ones after it (plan, "File sizes").
const SURFACE_SIZES = { base: 512, sharp: 2048 };
const LIGHTMAP_SIDE = 512;
const CEILING_LIGHTMAP_SIDE = 256;

const MAPS = ["detail", "normal", "roughness"] as const;

// WebP quality per map: the normals and the light show banding sooner than the grain.
const QUALITY = { detail: 80, normal: 90, roughness: 75, lightmap: 90 } as const;

type RoomFile = { name: string; source: string };

const saveWebp = async ({ name, pixels, quality }: { name: string; pixels: Pixels; quality: number }) => {
  const { width, height, channels, data } = pixels;
  await sharp(data, { raw: { width, height, channels } })
    .webp({ quality, effort: 6 })
    .toFile(fileURLToPath(new URL(name, ROOM_FOLDER)));
};

const saveSurfaces = (surface: RoomSurface) =>
  Object.values(SURFACE_SIZES).flatMap((size) => {
    const maps = surfaceOf({ surface, size });
    return MAPS.map(async (map): Promise<RoomFile> => {
      const name = `${surface}-${map}-${size}.webp`;
      await saveWebp({ name, pixels: maps[map], quality: QUALITY[map] });
      return { name, source: `${SCRIPT}, seed ${mapSeedsOf(surface)[map]}` };
    });
  });

const saveLightmap = async (plane: RoomPlane): Promise<RoomFile> => {
  const longestSide = plane === RoomPlane.Ceiling ? CEILING_LIGHTMAP_SIDE : LIGHTMAP_SIDE;
  const { width, height, values } = lightmapOf({
    template: DARK_1,
    plane,
    ...lightmapSizeOf({ template: DARK_1, plane, longestSide }),
  });
  const data = Uint8Array.from(values, toByte);
  const name = `lightmap-${plane}.webp`;
  await saveWebp({ name, pixels: { width, height, channels: 1, data }, quality: QUALITY.lightmap });
  return { name, source: `${SCRIPT}, from the spotlights and room light of \`DARK_1\`` };
};

const recordOf = (files: readonly RoomFile[]) =>
  [
    "# Files of the room dark@1",
    "",
    "Made by `pnpm room:dark-1` from the room's data (`packages/gallery-layout/src/templates/dark-1.ts`); do not edit",
    "them by hand. Spec 007b FR-023: every file the room draws from is named here with its source and licence.",
    "",
    "| File | Source | Licence |",
    "|---|---|---|",
    ...files.map(({ name, source }) => `| \`${name}\` | ${source} | ${LICENCE} |`),
    "",
  ].join("\n");

await mkdir(ROOM_FOLDER, { recursive: true });
const files = await Promise.all([
  ...Object.values(RoomSurface).flatMap(saveSurfaces),
  ...Object.values(RoomPlane).map(saveLightmap),
]);
await writeFile(new URL("SOURCES.md", ROOM_FOLDER), recordOf(files));
