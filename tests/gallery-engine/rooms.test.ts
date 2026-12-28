import { existsSync } from "node:fs";

import { describe, expect, test } from "vitest";

// The module by its file: the package's index also loads Three.js, which does not run in Node.
import { ROOM_FILES, roomFilesOf } from "../../packages/gallery-engine/src/rooms/index.js";
import { DARK_1 } from "../../packages/gallery-layout/src/index.js";

// Spec 007b T003, FR-011, FR-013: the engine finds a realistic room's files by the room's id and version
// (`${id}@${version}`, plan.md "Where the engine finds the files"). For each surface (wall, floor, ceiling) the files
// name a base and a sharp size of its detail, normal and roughness pictures; for each wall, the floor and the ceiling a
// lightmap. The names are those T002's script gives (`<surface>-<map>-<size>.webp`, `lightmap-<plane>.webp`; notes.md,
// "Deviations"). minimal@1 draws from no file of its own.

const SURFACES = ["wall", "floor", "ceiling"] as const;
const MAPS = ["detail", "normal", "roughness"] as const;
const SIZES = [
  { look: "base", pixels: 512 },
  { look: "sharp", pixels: 2048 },
] as const;
const PLANES = [
  { plane: "leftWall", name: "left-wall" },
  { plane: "backWall", name: "back-wall" },
  { plane: "rightWall", name: "right-wall" },
  { plane: "floor", name: "floor" },
  { plane: "ceiling", name: "ceiling" },
] as const;
const ROOM_FOLDER = "/packages/gallery-engine/src/rooms/dark-1/";

// A room's files, for tests that need them to exist.
function filesOf(room: string) {
  const files = ROOM_FILES[room];
  if (files === undefined) throw new Error(`No files for ${room}`);
  return files;
}

describe("the files of the realistic rooms", () => {
  test("should have files for dark@1 and none for minimal@1", () => {
    expect(ROOM_FILES["dark@1"]).toBeDefined();
    expect(ROOM_FILES["minimal@1"]).toBeUndefined();
  });

  test("should name for each surface of dark@1 a base and a sharp file of each picture, in the room's folder", () => {
    const { surfaces } = filesOf("dark@1");

    const named = SURFACES.flatMap((surface) =>
      SIZES.flatMap(({ look, pixels }) =>
        MAPS.map((map) => ({ address: surfaces[surface][look][map], name: `${surface}-${map}-${pixels}.webp` })),
      ),
    );

    expect(named.filter(({ address, name }) => !address.endsWith(`${ROOM_FOLDER}${name}`))).toEqual([]);
    expect(named.filter(({ address }) => !existsSync(new URL(address)))).toEqual([]);
  });

  test("should name a lightmap for each wall, the floor and the ceiling of dark@1, in the room's folder", () => {
    const { lightmaps } = filesOf("dark@1");

    const named = PLANES.map(({ plane, name }) => ({ address: lightmaps[plane], name: `lightmap-${name}.webp` }));

    expect(named.filter(({ address, name }) => !address.endsWith(`${ROOM_FOLDER}${name}`))).toEqual([]);
    expect(named.filter(({ address }) => !existsSync(new URL(address)))).toEqual([]);
  });
});

// Plan.md "Where the engine finds the files": the canvas takes a realistic room's files by the room's id and version; a
// realistic room with no entry fails, and the canvas reports the room as failed.
describe("roomFilesOf", () => {
  test("should give dark@1 its own entry", () => {
    expect(roomFilesOf(DARK_1)).toBe(ROOM_FILES["dark@1"]);
  });

  test("should give the entry under the room's id and version from the table it is given", () => {
    const files = filesOf("dark@1");

    expect(roomFilesOf({ id: "dark", version: 2 }, { "dark@1": undefined, "dark@2": files })).toBe(files);
  });

  test("should fail for a realistic room with no entry", () => {
    expect(() => roomFilesOf(DARK_1, {})).toThrow("No files for the room dark@1");
    expect(() => roomFilesOf({ ...DARK_1, version: 2 })).toThrow("No files for the room dark@2");
  });
});
