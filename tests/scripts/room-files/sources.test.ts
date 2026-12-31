import { existsSync, readdirSync, readFileSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { ROOT } from "../../support/processes.js";

// Spec 007b T002, FR-023: every file dark@1 draws from is public domain or made for the project, and `SOURCES.md`
// next to the room names each one with its source and licence. plan.md names what the record holds, not its shape.
// Here: a Markdown table whose rows start with the file's name in backticks, then its source (the script and seed
// that made it, or where it was taken from), then its licence:
//   | File | Source | Licence |
//   | `wall-detail-512.webp` | `scripts/room-files/make-dark-1.ts`, seed 11 | Made for the project |
// The room's code (`.ts` files) is not a file the room draws from.

const ROOM_FOLDER = `${ROOT}packages/gallery-engine/src/rooms/dark-1/`;
const RECORD = "SOURCES.md";
// FR-023: made for the project, or public domain (CC0 is the public-domain dedication).
const ALLOWED_LICENCE = /^(made for the project|public domain|cc0)\b/i;

type Entry = { file: string; source: string; licence: string };

// The rows of the record that name a file.
const entriesOf = (record: string): Entry[] =>
  record
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("| `"))
    .map((line) => {
      const [file = "", source = "", licence = ""] = line
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim());
      return { file: file.replaceAll("`", ""), source, licence };
    });

const recordedEntries = () => entriesOf(readFileSync(`${ROOM_FOLDER}${RECORD}`, "utf8"));

// The files of the room's folder the room draws from: all but its code and the record.
const roomFiles = () => readdirSync(ROOM_FOLDER).filter((name) => !name.endsWith(".ts") && name !== RECORD);

describe("the record of dark@1's files", () => {
  test("should have files for the room to draw from", () => {
    expect(roomFiles().length).toBeGreaterThan(0);
  });

  test("should name every file of the room", () => {
    const named = new Set(recordedEntries().map(({ file }) => file));

    expect(roomFiles().filter((file) => !named.has(file))).toEqual([]);
  });

  test("should name only files that exist in the room's folder", () => {
    const entries = recordedEntries();

    expect(entries.length).toBeGreaterThan(0);
    expect(entries.filter(({ file }) => file.includes("/") || !existsSync(`${ROOM_FOLDER}${file}`))).toEqual([]);
  });

  test("should give each file a source and a licence that is public domain or made for the project", () => {
    expect(recordedEntries().filter(({ source, licence }) => source === "" || !ALLOWED_LICENCE.test(licence))).toEqual(
      [],
    );
  });
});
