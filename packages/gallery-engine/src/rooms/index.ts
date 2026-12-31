import { DARK_1_FILES } from "./dark-1/files.js";

/** The addresses of one surface's pictures at one size: its grey detail, its normals and its roughness. */
export type SurfaceFiles = { detail: string; normal: string; roughness: string };

/** A surface's pictures at the size the first view needs and at the sharper size that may come after it. */
export type SurfaceSizes = { base: SurfaceFiles; sharp: SurfaceFiles };

/** The addresses of a realistic room's files: its surfaces' pictures and the lightmap of each plane. */
export type RoomFiles = {
  surfaces: { wall: SurfaceSizes; floor: SurfaceSizes; ceiling: SurfaceSizes };
  lightmaps: { leftWall: string; backWall: string; rightWall: string; floor: string; ceiling: string };
};

type RoomFilesTable = Readonly<Partial<Record<string, RoomFiles>>>;

/** The files of each realistic room, by `${id}@${version}`; a room drawn without files has none. */
export const ROOM_FILES: RoomFilesTable = {
  "dark@1": DARK_1_FILES,
};

type RoomId = { id: string; version: number };

/** The key of a room in ROOM_FILES. */
export const roomKeyOf = ({ id, version }: RoomId) => `${id}@${version}`;

/**
 * The files of a realistic room in `files` (ROOM_FILES unless given). A realistic room with no entry cannot be drawn:
 * this throws, and the canvas reports the room as failed (plan.md "Where the engine finds the files").
 */
export const roomFilesOf = (room: RoomId, files: RoomFilesTable = ROOM_FILES): RoomFiles => {
  const entry = files[roomKeyOf(room)];
  if (entry === undefined) throw new Error(`No files for the room ${roomKeyOf(room)}`);
  return entry;
};
