import { expect, type Page, test } from "@playwright/test";

import darkJson from "../../apps/web/public/snapshots/exhibitions/sample-dark.json" with { type: "json" };
import { dark } from "../gallery-layout/rooms.js";
import {
  artworkDrawnAtRest,
  type BusyChange,
  busyFor,
  canvasOf,
  clickInOverview,
  controlOf,
  expectDarkRoomDrawn,
  expectOwnColours,
  FIRST_SAMPLE,
  floorReflectionsOf,
  galleryOf,
  GLOW_RATIO,
  hungOf,
  lensSurroundsOf,
  LOADING_GALLERY,
  moveBy,
  NEXT_ARTWORK,
  openRoom,
  openSettledRoom,
  recordBusy,
  REFLECTION_RATIO,
  type RoomSample,
  statusOf,
  viewingInSample,
  visitOrderOf,
  WHOLE_ROOM,
  WHOLE_ROOM_CONTROL,
} from "./gallery-support.js";
import { countDrawCalls, countFrames, drawCalls, frameCalls, gridOf, type sample, slowFrames } from "./support.js";

// Spec 007b T006, FR-015–FR-019 (plan.md "Two looks", "The frame-rate watch"): the dark room starts in the full look
// and, once it has drawn below 55 frames per second for 3 s of drawing, switches by itself to the lighter look, once:
// with no "Loading gallery…", no grid, and the camera, the viewed artwork and the move under way unchanged. The lighter
// look keeps the room's shape, frames, spotlight pools and darkening, drops the floor's reflection and the glow (FR-016),
// and so draws less; still slow, it stays lighter (FR-018). A fixed look never switches, a room at rest is never
// switched, and minimal@1 has no look at all (FR-003).
// The 3D view names its look in `data-look` (T004).

const DARK_PATH = "/e/sample-dark";
const DARK: RoomSample = { snapshot: darkJson as typeof sample, room: dark() };
// Each frame callback runs this much after its frame, so the room draws about 30 frames per second, below the 55 of
// FR-017, whatever the test browser's own speed.
const SLOW_FRAME_MS = 20;
// How long the room rests while the test watches that it is not switched.
const REST_MS = 5000;
// FR-017's window is 3 s of drawing; three moves of 1.2 s each fill it, a fourth move is drawn after the switch.
const MOVES_TO_SWITCH = 3;
// The move under way at the switch keeps its course (FR-017): it is busy as long as the first move, give or take this
// much (ms) for the frame in which each move ends, which a slowed frame, or one that sets up the lighter look's
// materials, makes longer. A move started again at the switch, about 0.6 s into the third move, is busy that much longer.
const MOVE_KEPT_MARGIN_MS = 400;

type FallbackLog = { __fallbacks: string[] };

test.use({ viewport: { width: 1280, height: 720 } });

/**
 * Records from now on, at every change of the page, whether it shows "Loading gallery…" or no longer shows the 3D
 * view's canvas (the room replaced, by the grid or by a reload); read them with `fallbacksOf`.
 */
async function recordFallbacks(page: Page): Promise<void> {
  await page.evaluate((loadingText) => {
    const fallbacks: string[] = [];
    (window as unknown as FallbackLog).__fallbacks = fallbacks;
    new MutationObserver(() => {
      if (document.body.textContent?.includes(loadingText)) fallbacks.push("loading");
      if (document.querySelector("canvas") === null) fallbacks.push("no canvas");
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, LOADING_GALLERY);
}

async function fallbacksOf(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as FallbackLog).__fallbacks);
}

/** The artwork Next views after `moves` presses from the overview, in a sample's order of places. */
function viewedAfter(moves: number, of: RoomSample): string {
  const order = visitOrderOf(of);
  const artworkId = order[(moves - 1) % order.length];
  if (artworkId === undefined) throw new Error("The sample has no artwork");
  return artworkId;
}

/**
 * Presses Next `moves` times from where the room rests, `from` presses after the overview, each time waiting until the
 * room rests and its status names the next artwork of a sample (after `recordBusy`). Gives each move's busy changes.
 */
async function moveNext(
  page: Page,
  { moves, from = 0, of }: { moves: number; from?: number; of: RoomSample },
): Promise<BusyChange[][]> {
  const presses = Array.from({ length: moves }, (_, index) => from + index + 1);
  const changesOfMoves: BusyChange[][] = [];
  for (const press of presses) {
    changesOfMoves.push(await moveBy(page, () => controlOf(page, NEXT_ARTWORK).click()));
    await expect(statusOf(page)).toHaveText(viewingInSample(viewedAfter(press, of), of));
  }
  return changesOfMoves;
}

/**
 * Presses Next once, `from` presses after the overview, waiting until the room rests, and gives the WebGL draw calls
 * per frame requested during that move (after `countDrawCalls`, `countFrames` and `recordBusy`).
 */
async function drawsPerFrameOfNextMove(page: Page, from: number): Promise<number> {
  const drawsBefore = await drawCalls(page);
  const framesBefore = await frameCalls(page);
  await moveNext(page, { moves: 1, from, of: DARK });
  const frames = (await frameCalls(page)) - framesBefore;
  expect(frames, "frames drawn during the move").toBeGreaterThan(0);
  return ((await drawCalls(page)) - drawsBefore) / frames;
}

test.describe("3D gallery, the dark room's looks", () => {
  test("should keep the room's shape, frames, spotlight pools, darkening and the artworks' own colours in the lighter look, and drop the floor's reflection and the glow", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openSettledRoom(page, { path: `${DARK_PATH}?measure&look=lighter`, hasSharpSurfaces: false });
    await expect(galleryOf(page)).toHaveAttribute("data-look", "lighter");

    await expectDarkRoomDrawn(page, DARK);

    // At rest in the overview: the inverse of gallery-dark.spec.ts's checks of the full look's reflection and glow.
    const reflections = await floorReflectionsOf(page, DARK);
    expect(
      reflections.map(({ artworkId, artwork, wall }) => ({ artworkId, isBrighter: artwork > wall * REFLECTION_RATIO })),
    ).toEqual(reflections.map(({ artworkId }) => ({ artworkId, isBrighter: false })));
    const surrounds = await lensSurroundsOf(page, DARK);
    expect(
      surrounds.map(({ slotId, nearLens, awayFromLens }) => ({
        slotId,
        isGlowing: nearLens >= awayFromLens * GLOW_RATIO,
      })),
    ).toEqual(surrounds.map(({ slotId }) => ({ slotId, isGlowing: false })));

    for (const artworkId of visitOrderOf(DARK)) {
      await moveBy(page, () => clickInOverview(page, hungOf(artworkId, DARK).center, DARK));
      await artworkDrawnAtRest(page, artworkId, DARK);
      await expectOwnColours(page, artworkId, DARK);
      await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
      await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    }
    await expect(galleryOf(page)).toHaveAttribute("data-look", "lighter");
  });

  test("should switch to the lighter look after three slow moves, with no loading, no grid, the move under way kept, and the viewed artwork, its status and its picture kept", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await slowFrames(page, SLOW_FRAME_MS);
    await openSettledRoom(page, { path: DARK_PATH, hasSharpSurfaces: true });
    await expect(galleryOf(page)).toHaveAttribute("data-look", "full");
    await recordBusy(page);
    await recordFallbacks(page);

    const [firstMove = [], , thirdMove = []] = await moveNext(page, { moves: MOVES_TO_SWITCH, of: DARK });

    await expect(galleryOf(page)).toHaveAttribute("data-look", "lighter");
    expect(busyFor(firstMove), "the first move's busy time").toBeGreaterThan(0);
    expect(
      Math.abs(busyFor(thirdMove) - busyFor(firstMove)),
      "the third move's busy time against the first's",
    ).toBeLessThanOrEqual(MOVE_KEPT_MARGIN_MS);
    await expect(statusOf(page)).toHaveText(viewingInSample(viewedAfter(MOVES_TO_SWITCH, DARK), DARK));
    await artworkDrawnAtRest(page, viewedAfter(MOVES_TO_SWITCH, DARK), DARK);
    expect(await fallbacksOf(page)).toEqual([]);
    await expect(gridOf(page)).toHaveCount(0);
    await expect(canvasOf(page)).toHaveCount(1);
  });

  test("should make fewer draw calls per frame after the switch to the lighter look than before it", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await countDrawCalls(page);
    await countFrames(page);
    await slowFrames(page, SLOW_FRAME_MS);
    await openSettledRoom(page, { path: DARK_PATH, hasSharpSurfaces: true });
    await recordBusy(page);

    const drawsInFullLook = await drawsPerFrameOfNextMove(page, 0);
    await expect(galleryOf(page)).toHaveAttribute("data-look", "full");
    await moveNext(page, { moves: MOVES_TO_SWITCH - 1, from: 1, of: DARK });
    await expect(galleryOf(page)).toHaveAttribute("data-look", "lighter");
    const drawsInLighterLook = await drawsPerFrameOfNextMove(page, MOVES_TO_SWITCH);

    expect(drawsInLighterLook).toBeLessThan(drawsInFullLook);
    // Still slow, the room stays in the lighter look (FR-018).
    await expect(galleryOf(page)).toHaveAttribute("data-look", "lighter");
  });

  test("should stay in the full look after the same slow moves when the full look is fixed", async ({ page }) => {
    test.setTimeout(60_000);
    await slowFrames(page, SLOW_FRAME_MS);
    await openSettledRoom(page, { path: `${DARK_PATH}?measure&look=full`, hasSharpSurfaces: true });
    await recordBusy(page);

    await moveNext(page, { moves: MOVES_TO_SWITCH + 1, of: DARK });

    await expect(galleryOf(page)).toHaveAttribute("data-look", "full");
  });

  test("should stay in the full look while the room rests for 5 s with slow frames", async ({ page }) => {
    await slowFrames(page, SLOW_FRAME_MS);
    await openRoom(page, DARK_PATH);

    await page.waitForTimeout(REST_MS);

    await expect(galleryOf(page)).toHaveAttribute("data-look", "full");
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
  });

  test("should name no look in minimal@1 after the same slow moves", async ({ page }) => {
    test.setTimeout(60_000);
    await slowFrames(page, SLOW_FRAME_MS);
    await openRoom(page);
    await recordBusy(page);
    await expect(galleryOf(page)).not.toHaveAttribute("data-look");

    await moveNext(page, { moves: MOVES_TO_SWITCH + 1, of: FIRST_SAMPLE });

    await expect(galleryOf(page)).not.toHaveAttribute("data-look");
    await expect(gridOf(page)).toHaveCount(0);
  });
});
