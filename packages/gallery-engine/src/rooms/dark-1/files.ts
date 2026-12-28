import type { RoomFiles } from "../index.js";

// The files of dark@1, made by `pnpm room:dark-1` (SOURCES.md). Each address is worked out by the bundler from the
// file next to this one: the build copies the file with a hashed address (plan.md, "Where the engine finds the files").
export const DARK_1_FILES: RoomFiles = {
  surfaces: {
    wall: {
      base: {
        detail: new URL("./wall-detail-512.webp", import.meta.url).href,
        normal: new URL("./wall-normal-512.webp", import.meta.url).href,
        roughness: new URL("./wall-roughness-512.webp", import.meta.url).href,
      },
      sharp: {
        detail: new URL("./wall-detail-2048.webp", import.meta.url).href,
        normal: new URL("./wall-normal-2048.webp", import.meta.url).href,
        roughness: new URL("./wall-roughness-2048.webp", import.meta.url).href,
      },
    },
    floor: {
      base: {
        detail: new URL("./floor-detail-512.webp", import.meta.url).href,
        normal: new URL("./floor-normal-512.webp", import.meta.url).href,
        roughness: new URL("./floor-roughness-512.webp", import.meta.url).href,
      },
      sharp: {
        detail: new URL("./floor-detail-2048.webp", import.meta.url).href,
        normal: new URL("./floor-normal-2048.webp", import.meta.url).href,
        roughness: new URL("./floor-roughness-2048.webp", import.meta.url).href,
      },
    },
    ceiling: {
      base: {
        detail: new URL("./ceiling-detail-512.webp", import.meta.url).href,
        normal: new URL("./ceiling-normal-512.webp", import.meta.url).href,
        roughness: new URL("./ceiling-roughness-512.webp", import.meta.url).href,
      },
      sharp: {
        detail: new URL("./ceiling-detail-2048.webp", import.meta.url).href,
        normal: new URL("./ceiling-normal-2048.webp", import.meta.url).href,
        roughness: new URL("./ceiling-roughness-2048.webp", import.meta.url).href,
      },
    },
  },
  lightmaps: {
    leftWall: new URL("./lightmap-left-wall.webp", import.meta.url).href,
    backWall: new URL("./lightmap-back-wall.webp", import.meta.url).href,
    rightWall: new URL("./lightmap-right-wall.webp", import.meta.url).href,
    floor: new URL("./lightmap-floor.webp", import.meta.url).href,
    ceiling: new URL("./lightmap-ceiling.webp", import.meta.url).href,
  },
};
