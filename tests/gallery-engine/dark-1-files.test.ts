import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { ROOT } from "../support/processes.js";

// Spec 007b T008, FR-002: the files of dark@1 never change once the room is merged. Each file of the room's folder has
// its SHA-256 written here, as the corner's measurement left them (T005, notes.md "Measurements"): the surfaces at both
// sizes and the lightmaps the room draws from, the record of their sources (FR-023) and the code that names them for
// the engine. A changed, added or removed file fails here, and the change has to become dark@2 (HLD §5, ADR-001).

const ROOM_FOLDER = `${ROOT}packages/gallery-engine/src/rooms/dark-1/`;

const FINGERPRINTS: Record<string, string> = {
  "SOURCES.md": "3d888006aca02e490f417f8eb78994734c1e1bbb50fea41046a3bc7d85312b6d",
  "ceiling-detail-2048.webp": "2e9fb9d9c057883f723e0d6f72b353313fc3072701e9dfec70af80078e858633",
  "ceiling-detail-512.webp": "41e1e6e00e1eafd720f5a30ff99c58cdcf482e4bfb6e53ebcc8b6f58235eac6d",
  "ceiling-normal-2048.webp": "205eb66a0edf8baf46672459ab96f819e0b26c2c25b90191b297eb702c040c56",
  "ceiling-normal-512.webp": "a9575f50a98f3432743c6284511938d18c8e0c069bd0c972e06f7b74a3f655f8",
  "ceiling-roughness-2048.webp": "d7526b5d157a15f1cb70bbd958810449f38d8fb9b384eb20c7e4054d935e7aac",
  "ceiling-roughness-512.webp": "3940a70ec74ca2727795384a11056093079b5ec5b5184dfc6b1a1a0ebc5a21e9",
  "files.ts": "894b62bb701d6196d9aa37f2fac8f0324a94c2577c68c5b6bc59c709db82d81f",
  "floor-detail-2048.webp": "5495d0a67109392e2ed056f0355daa28be08567bd77bdcfcf607780c036fbe5b",
  "floor-detail-512.webp": "064bb960af4b319441c82095f3ed602addb4605bb292ea79c6f20f754bb1ee2a",
  "floor-normal-2048.webp": "262b662bc7a105d8b0092f047e0ee4db58383f9023e9ed05119dc05ded83904b",
  "floor-normal-512.webp": "8efd78d24f4489eded6c57161b2b4a763ac6fc63b3e47ba8805c9fc9e043e228",
  "floor-roughness-2048.webp": "a8bd24d098af32998ef1b3e4c4ac96f09eabc142cdbc091b5b5528e33ca0ecea",
  "floor-roughness-512.webp": "e46b7b39eba131e80b12c63907e5c7d0727774cfe6f174eed4e420d224212020",
  "lightmap-back-wall.webp": "8f757c91aad4e78bdef66ed2e6fc5850bccbe83538b02f533d8444535ee8016b",
  "lightmap-ceiling.webp": "bc4e7da63d296ad400d8b75509e4e80cb01662f441dc8c3e5bacac433f8eceb7",
  "lightmap-floor.webp": "6b67b5df1fb3104f13e8e8dd4ab544908156c010de234562fa091e679a057c32",
  "lightmap-left-wall.webp": "cfea1d30ef7d87249d02d323c584539dc960ae6775ca00959a7aeb82d8f4b6aa",
  "lightmap-right-wall.webp": "39581e59c4cf56a6fb05b4888c54468d16dd83fd3e5b479da1e8ad65f2bbfbb5",
  "wall-detail-2048.webp": "27322a972f92ed82bfbf4e7254ad3b675235325ee72bad732cc73490c68f939e",
  "wall-detail-512.webp": "7e61304015fefd49f0923fb6f8078691fabc12f72c733c52f05727627da69cf7",
  "wall-normal-2048.webp": "6a97f06e71f53a23f2dab00f067857f483039420ec043bdea7b141e3ac1abf93",
  "wall-normal-512.webp": "cfd890ac9a09e11ac28db27075c9e210763839d79ee4103300a52ca5f3f249ec",
  "wall-roughness-2048.webp": "30a041ca671c1dbe0c9462899fbd1089e671ba9f4750fe07a0a695bda4c16eda",
  "wall-roughness-512.webp": "0bafc70aebda984a2e7996ffb9dc3f4cbbbfc4f2f5917095e71aa95f5d0148b5",
};

const sha256Of = (file: string) =>
  createHash("sha256")
    .update(readFileSync(`${ROOM_FOLDER}${file}`))
    .digest("hex");

describe("the files of dark@1 are fixed (FR-002)", () => {
  test("should hold exactly the files written here, none added and none removed", () => {
    expect(readdirSync(ROOM_FOLDER).toSorted()).toEqual(Object.keys(FINGERPRINTS).toSorted());
  });

  test.each(Object.entries(FINGERPRINTS))("should give %s the SHA-256 written here", (file, fingerprint) => {
    expect(sha256Of(file)).toBe(fingerprint);
  });
});
