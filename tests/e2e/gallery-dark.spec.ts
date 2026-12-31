import { expect, type Page, test } from "@playwright/test";

import darkJson from "../../apps/web/public/snapshots/exhibitions/sample-dark.json" with { type: "json" };
import { dark } from "../gallery-layout/rooms.js";
import {
  artworkDrawnAtRest,
  busyChanges,
  canvasOf,
  clickInOverview,
  colourOf,
  coloursAt,
  controlOf,
  everyColour,
  expectCutTo,
  expectDarkRoomDrawn,
  expectGalleryFailedAboveGrid,
  expectNothingChanges,
  expectOwnColours,
  expectStoryPlays,
  floorReflectionsOf,
  galleryOf,
  GLOW_RATIO,
  hungOf,
  hungSample,
  lensSurroundsOf,
  midwayBetweenPlaces,
  moveBy,
  nearestColour,
  NEXT_ARTWORK,
  openRoom,
  openSettledRoom,
  overviewOf,
  pointBeside,
  PREVIOUS_ARTWORK,
  recordBusy,
  REFLECTION_RATIO,
  type RoomSample,
  screenPointOf,
  startInRoom,
  statusOf,
  viewingInSample,
  viewOf,
  visitOrderOf,
  WHOLE_ROOM,
  WHOLE_ROOM_CONTROL,
} from "./gallery-support.js";
import { closeWithButton, collectRequests, dialogOf, expectOnlyOwnGets, openPage, sample, START } from "./support.js";

// Spec 007b T003: the dark sample in dark@1, base look (FR-005–FR-007, FR-009–FR-011, FR-013, FR-024's first part).
// The full look is fixed (`?measure&look=full`, T004), so the test browser's slow software drawing never switches it.

const DARK_PAGE = "/e/sample-dark?measure&look=full";
const DARK: RoomSample = { snapshot: darkJson as typeof sample, room: dark() };
// The dark sample's artworks that have a story, by id: read from the file, since the sample's type gives each one.
const STORIED_ARTWORKS = darkJson.artworks.filter((artwork) => "story" in artwork).map(({ id }) => id);
// A base file of the room, which the first view needs (FR-011, FR-013); large enough that the build keeps it a file of
// its own, with a hashed address.
const BASE_FILE_URL = "**/wall-normal-512*.webp";
// A lightmap the first view needs, smaller than Vite's 4 KB inline limit: the build keeps it a file of its own too
// (apps/web/vite.config.ts), so its loading can fail like any other file's.
const SMALL_FILE_URL = "**/lightmap-floor*.webp";
// How far inside the camera-side edge of an artwork on a side wall its colour is read in the overview, in metres: the
// first whole pixel inside that edge, which the side of the frame in front of it covers unless the artwork is drawn
// over the frame (FR-006, FR-007).
const INSIDE_SIDE_EDGE = 0.07;

test.use({ viewport: { width: 1280, height: 720 } });

/**
 * Waits until the overview shows each artwork's middle colour at its centre: exactly on the back wall, and as the
 * nearest of the drawings' and the room's colours on the side walls, which the overview sees at a slant (as 006 does).
 */
async function expectOverviewColours(page: Page): Promise<void> {
  const artworks = hungSample(DARK);
  await expect(async () => {
    const view = await overviewOf(page, DARK);
    const colours = await coloursAt(
      page,
      artworks.map(({ center }) => screenPointOf(view, center)),
    );
    expect(
      colours.map((colour, index) => {
        const { normal } = artworks[index] ?? { normal: { z: 0 } };
        return normal.z === 1 ? colour : nearestColour(colour, everyColour(DARK.room));
      }),
    ).toEqual(artworks.map(({ artworkId }) => colourOf(artworkId).middle));
  }).toPass({ timeout: 5000 });
}

/** Does `action` and checks that the room then rests facing an artwork, named by the status, where its pose puts it. */
async function viewBy(page: Page, action: () => Promise<void>, artworkId: string): Promise<void> {
  await moveBy(page, action);
  await expect(statusOf(page)).toHaveText(viewingInSample(artworkId, DARK));
  await artworkDrawnAtRest(page, artworkId, DARK);
}

/**
 * Answers the room's files at `url` with 404 and checks that the page shows "The 3D gallery cannot be shown" above the
 * grid and no canvas (FR-011, FR-013), and that a request for one of them was made.
 */
async function expectFailureWithout(page: Page, url: string): Promise<void> {
  let answered = 0;
  await page.route(url, async (route) => {
    answered += 1;
    await route.fulfill({ status: 404, body: "" });
  });

  await openPage(page, DARK_PAGE);

  await expectGalleryFailedAboveGrid(page);
  await expect(canvasOf(page)).toHaveCount(0);
  expect(answered).toBeGreaterThan(0);
}

/**
 * Opens the dark sample, waits until what it loads after its first view has arrived (T007), and then until its overview
 * shows each artwork's colour.
 */
async function openDarkRoom(page: Page): Promise<void> {
  await openSettledRoom(page, { path: DARK_PAGE, hasSharpSurfaces: true });
  await expectOverviewColours(page);
}

test.describe("3D gallery, the dark room", () => {
  test("should name dark@1 and hang at least two artworks in the dark sample, leaving places empty", () => {
    expect(DARK.snapshot.template).toEqual({ id: "dark", version: 1 });
    expect(DARK.snapshot.artworks.length).toBeGreaterThanOrEqual(2);
    expect(hungSample(DARK).length).toBeLessThan(DARK.room.slots.length);
  });

  test("should show the dark room viewing the whole room, with each artwork's middle colour at its centre in the overview", async ({
    page,
  }) => {
    await openRoom(page, DARK_PAGE);

    await expect(canvasOf(page)).toHaveCount(1);
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectOverviewColours(page);
  });

  test("should rest facing each artwork after a click on it, where its pose puts it, in the drawing's own colours", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openDarkRoom(page);
    await recordBusy(page);

    for (const artworkId of visitOrderOf(DARK)) {
      await viewBy(page, () => clickInOverview(page, hungOf(artworkId, DARK).center, DARK), artworkId);
      await expectOwnColours(page, artworkId, DARK);
      await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
      await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    }
    await expectOverviewColours(page);
  });

  test("should draw dark walls, a pool of light above each frame and at each empty place, a frame around each artwork and its shadow below it", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openDarkRoom(page);

    await expectDarkRoomDrawn(page, DARK);
  });

  test("should show each artwork on the back wall reflected in the floor, brighter than the dark wall's reflection beside it", async ({
    page,
  }) => {
    await openDarkRoom(page);

    const reflections = await floorReflectionsOf(page, DARK);

    expect(
      reflections.map(({ artworkId, artwork, wall }) => ({ artworkId, isBrighter: artwork > wall * REFLECTION_RATIO })),
    ).toEqual(reflections.map(({ artworkId }) => ({ artworkId, isBrighter: true })));
  });

  test("should change neither the status nor the picture after a click on the wall between places, the floor, an empty place, a spotlight's fitting, a frame or the wall above it", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openDarkRoom(page);
    await recordBusy(page);
    const hungSlotIds = new Set(hungSample(DARK).map(({ slotId }) => slotId));
    const emptyPlace = DARK.room.slots.find(({ id }) => !hungSlotIds.has(id));
    const [betweenPlaces] = midwayBetweenPlaces(DARK.room);
    if (emptyPlace === undefined || betweenPlaces === undefined) throw new Error("dark@1 has no empty place");
    const floor = { x: 0, y: 0, z: -2 };
    const fitting = DARK.room.realism?.spotlights.find(({ slotId }) => slotId === emptyPlace.id);
    if (fitting === undefined) throw new Error(`dark@1 has no spotlight for ${emptyPlace.id}`);

    for (const point of [betweenPlaces, floor, emptyPlace.center, fitting.position]) {
      await expectNothingChanges(page, () => clickInOverview(page, point, DARK));
    }

    const [first] = visitOrderOf(DARK);
    if (first === undefined) throw new Error("The dark sample has no artwork");
    await viewBy(page, () => clickInOverview(page, hungOf(first, DARK).center, DARK), first);
    const hung = hungOf(first, DARK);
    const { border } = DARK.room.realism?.frame ?? { border: 0 };
    const view = await viewOf(page, first, DARK);
    const onFrame = screenPointOf(view, pointBeside(hung, { along: 0, up: hung.height / 2 + border / 2 }));
    const aboveFrame = screenPointOf(view, pointBeside(hung, { along: 0, up: hung.height / 2 + border + 0.1 }));
    // That the frame is drawn at `onFrame` is checked by `expectDarkRoomDrawn`, in the test above.
    for (const { x, y } of [onFrame, aboveFrame]) {
      await expectNothingChanges(page, () => page.mouse.click(x, y));
    }
    await expect(statusOf(page)).toHaveText(viewingInSample(first, DARK));
  });

  test("should view the artworks in the order of their places with Next, after the last the first, the last with Previous from the first and from the whole room", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openDarkRoom(page);
    await recordBusy(page);
    const order = visitOrderOf(DARK);
    const [first] = order;
    const last = order.at(-1);
    if (first === undefined || last === undefined) throw new Error("The dark sample has no artwork");
    const next = () => controlOf(page, NEXT_ARTWORK).click();
    const previous = () => controlOf(page, PREVIOUS_ARTWORK).click();

    for (const artworkId of order) {
      await viewBy(page, next, artworkId);
    }
    await viewBy(page, next, first);
    await viewBy(page, previous, last);
    await moveBy(page, () => controlOf(page, WHOLE_ROOM_CONTROL).click());
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await expectOverviewColours(page);
    await viewBy(page, previous, last);
  });

  test("should do what Next and Previous do with the arrow keys on the region", async ({ page }) => {
    test.setTimeout(60_000);
    await openDarkRoom(page);
    await recordBusy(page);
    const [first, second] = visitOrderOf(DARK);
    const last = visitOrderOf(DARK).at(-1);
    if (first === undefined || second === undefined || last === undefined) {
      throw new Error("The dark sample has fewer than two artworks");
    }

    await galleryOf(page).focus();
    await expect(galleryOf(page)).toBeFocused();
    await viewBy(page, () => page.keyboard.press("ArrowRight"), first);
    await viewBy(page, () => page.keyboard.press("ArrowRight"), second);
    await viewBy(page, () => page.keyboard.press("ArrowLeft"), first);
    await viewBy(page, () => page.keyboard.press("ArrowLeft"), last);
  });

  test("should show The 3D gallery cannot be shown above the grid and no canvas when a base file of the room answers 404", async ({
    page,
  }) => {
    await expectFailureWithout(page, BASE_FILE_URL);
  });

  test("should show The 3D gallery cannot be shown above the grid and no canvas when a lightmap smaller than the inline limit answers 404", async ({
    page,
  }) => {
    await expectFailureWithout(page, SMALL_FILE_URL);
  });

  test("should show each artwork on a side wall in its own band colour just inside its edge nearest the camera in the overview, over its frame", async ({
    page,
  }) => {
    await openDarkRoom(page);
    const view = await overviewOf(page, DARK);
    const sideArtworks = hungSample(DARK).filter(({ normal }) => normal.x !== 0);
    expect(sideArtworks.length, "artworks on a side wall").toBeGreaterThan(0);
    // The edge nearest the open front, where the camera stands: on the left wall (normal +x) the artwork's left edge as
    // a person facing it sees it, on the right wall its right edge.
    const insideEdge = sideArtworks.map((hung) =>
      screenPointOf(view, pointBeside(hung, { along: -hung.normal.x * (hung.width / 2 - INSIDE_SIDE_EDGE), up: 0 })),
    );

    const colours = await coloursAt(page, insideEdge);

    expect(
      sideArtworks.map(({ artworkId }, index) => ({
        artworkId,
        colour: nearestColour(colours[index] ?? { red: 0, green: 0, blue: 0 }, everyColour(DARK.room)),
      })),
    ).toEqual(sideArtworks.map(({ artworkId }) => ({ artworkId, colour: colourOf(artworkId).border })));
  });

  test("should draw a glow around the lens of each fitting on a side wall, brighter just outside the lens than farther from it", async ({
    page,
  }) => {
    await openDarkRoom(page);

    const surrounds = await lensSurroundsOf(page, DARK);

    expect(
      surrounds.map(({ slotId, nearLens, awayFromLens }) => ({
        slotId,
        isGlowing: nearLens >= awayFromLens * GLOW_RATIO,
      })),
    ).toEqual(surrounds.map(({ slotId }) => ({ slotId, isGlowing: true })));
  });
  test("should make only GET requests to the page's own site and none for a story-size image while showing the dark room", async ({
    page,
    baseURL,
  }) => {
    const requests = collectRequests(page);

    await openDarkRoom(page);
    await page.waitForLoadState("networkidle");

    expectOnlyOwnGets(
      requests,
      baseURL,
      DARK.snapshot.artworks.map(({ image }) => image.url),
    );
  });

  // Spec 007b T008, FR-024: the whole dark sample. Each of its artworks showing its own colours on screen is checked by
  // "should rest facing each artwork after a click on it", which faces every artwork of the sample.
  test("should hang at least as many artworks in the dark sample as in the first, a wide, a tall and a square one among them, and at least one with a story", () => {
    const shapes = DARK.snapshot.artworks.map(({ galleryImage: { width, height } }) => ({
      isWide: width > height,
      isTall: width < height,
      isSquare: width === height,
    }));

    expect(DARK.snapshot.artworks.length).toBeGreaterThanOrEqual(sample.artworks.length);
    expect({
      hasWide: shapes.some(({ isWide }) => isWide),
      hasTall: shapes.some(({ isTall }) => isTall),
      hasSquare: shapes.some(({ isSquare }) => isSquare),
      hasStory: STORIED_ARTWORKS.length > 0,
    }).toEqual({ hasWide: true, hasTall: true, hasSquare: true, hasStory: true });
  });

  // Spec 007b FR-009 (spec 007 FR-006, FR-010): a story started in the dark room plays, and closing it shows the room as
  // before, facing the artwork, at rest; with only GET requests to the page's own site, and none for the story-size
  // image of an artwork whose story was not opened.
  test("should open the story of an artwork with one with Start Story, play it, and after Close show the room facing that artwork at rest, with only GET requests to the page's own site", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    const [storied] = STORIED_ARTWORKS;
    if (storied === undefined) throw new Error("No artwork of the dark sample has a story");
    const requests = collectRequests(page);
    await openDarkRoom(page);
    await recordBusy(page);
    await viewBy(page, () => clickInOverview(page, hungOf(storied, DARK).center, DARK), storied);

    await expectStoryPlays(page, startInRoom);
    await closeWithButton(page);

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(statusOf(page)).toHaveText(viewingInSample(storied, DARK));
    await expect(controlOf(page, START.name)).toBeFocused();
    await artworkDrawnAtRest(page, storied, DARK);
    await expect(galleryOf(page)).not.toHaveAttribute("aria-busy", "true");
    expectOnlyOwnGets(
      requests,
      baseURL,
      DARK.snapshot.artworks.filter(({ id }) => id !== storied).map(({ image }) => image.url),
    );
  });

  // Spec 007b FR-009 (spec 007 FR-017, FR-018): with Reduced Motion on, a change of view in the dark room is a cut, as in
  // minimal@1 (visit-reduced-motion.spec.ts). The second Next starts from the first artwork, whose colour fills the
  // canvas's middle, so only a cut shows the second artwork's there at the first reading.
  test("should cut to the next artwork on Next with Reduced Motion on, never be busy", async ({ page }) => {
    test.setTimeout(60_000);
    const [first, second] = visitOrderOf(DARK);
    if (first === undefined || second === undefined) throw new Error("The dark sample has fewer than two artworks");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openDarkRoom(page);
    await recordBusy(page);
    const next = () => controlOf(page, NEXT_ARTWORK).click();

    await expectCutTo(page, next, { artworkId: first, of: DARK });
    await expectCutTo(page, next, { artworkId: second, of: DARK });

    expect(await busyChanges(page)).toEqual([]);
  });
});
