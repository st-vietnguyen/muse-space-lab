import { expect, type Page, test } from "@playwright/test";

import darkJson from "../../apps/web/public/snapshots/exhibitions/sample-dark.json" with { type: "json" };
import type { Point3 } from "../../packages/gallery-layout/src/index.js";
import { dark } from "../gallery-layout/rooms.js";
import {
  artworkDrawnAtRest,
  type ArtworkShare,
  canvasOf,
  clickInOverview,
  colourOf,
  coloursAt,
  controlOf,
  everyColour,
  expectDarkRoomDrawn,
  expectGalleryFailedAboveGrid,
  expectNothingChanges,
  galleryOf,
  hungOf,
  hungSample,
  luminanceOf,
  midwayBetweenPlaces,
  moveBy,
  nearestColour,
  NEXT_ARTWORK,
  openRoom,
  overviewOf,
  pointBeside,
  pointOnArtwork,
  PREVIOUS_ARTWORK,
  recordBusy,
  type RoomSample,
  screenPointOf,
  statusOf,
  viewingInSample,
  viewOf,
  visitOrderOf,
  WHOLE_ROOM,
  WHOLE_ROOM_CONTROL,
} from "./gallery-support.js";
import { collectRequests, expectOnlyOwnGets, openPage, type sample } from "./support.js";

// Spec 007b T003: the dark sample in dark@1, base look (FR-005–FR-007, FR-009–FR-011, FR-013, FR-024's first part).
// The full look is fixed (`?measure&look=full`, T004), so the test browser's slow software drawing never switches it.

const DARK_PAGE = "/e/sample-dark?measure&look=full";
const DARK: RoomSample = { snapshot: darkJson as typeof sample, room: dark() };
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
// FR-005: the glow around a fitting's lens. In the overview, a point at the lens's height just outside the lens (its
// radius is 0.05 m), towards the room's open front, is at least this many times as bright as a point farther that way.
const NEAR_LENS = 0.1;
const AWAY_FROM_LENS = 0.4;
const GLOW_RATIO = 4;
// How far a fitting's lens is below its position: half the height of its housing (realistic-room.tsx).
const LENS_DROP = 0.08;
// Where an artwork's own colours are read when it is faced: this share of its size inside each edge; the middle of its
// mark over the top-left corner of its band, and the points where a mirrored or upside-down drawing would show it.
const INSIDE_SHARE = 0.1;
const MARK_MIDDLE: ArtworkShare = { across: 0.1, down: 0.1 };
const MIRRORED_MARK_MIDDLE: ArtworkShare = { across: 0.9, down: 0.1 };
const FLIPPED_MARK_MIDDLE: ArtworkShare = { across: 0.1, down: 0.9 };
// FR-005: the floor where it mirrors an artwork is at least this many times as bright as where it mirrors the dark wall
// beside it (the reflection's strength in dark@1 is 0.25 of a bright drawing against a dark wall).
const REFLECTION_RATIO = 1.2;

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

/**
 * Checks, facing an artwork at rest, that its pixels are the drawing's own (FR-007): its middle colour at its centre,
 * its band's colour a share inside each edge, its mark in its top-left corner and the band where a mirrored or
 * upside-down drawing would put the mark.
 */
async function expectOwnColours(page: Page, artworkId: string): Promise<void> {
  const { border, middle, mark } = colourOf(artworkId);
  const hung = hungOf(artworkId, DARK);
  const view = await viewOf(page, artworkId, DARK);
  const shares: ArtworkShare[] = [
    { across: 0.5, down: 0.5 },
    { across: INSIDE_SHARE, down: 0.5 },
    { across: 1 - INSIDE_SHARE, down: 0.5 },
    { across: 0.5, down: INSIDE_SHARE },
    { across: 0.5, down: 1 - INSIDE_SHARE },
    MARK_MIDDLE,
    MIRRORED_MARK_MIDDLE,
    FLIPPED_MARK_MIDDLE,
  ];

  const colours = await coloursAt(
    page,
    shares.map((share) => screenPointOf(view, pointOnArtwork(hung, share))),
  );

  expect(colours, artworkId).toEqual([middle, border, border, border, border, mark, border, border]);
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

/** Opens the dark sample and waits until its overview shows each artwork's colour. */
async function openDarkRoom(page: Page): Promise<void> {
  await openRoom(page, DARK_PAGE);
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
      await expectOwnColours(page, artworkId);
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
    const view = await overviewOf(page, DARK);
    const camera = view.pose.position;
    const { width, depth } = DARK.room.room;
    // The point of the floor (height 0) where the overview's camera sees a point of the room mirrored in it.
    const floorShowing = (point: Point3): Point3 => {
      const share = camera.y / (camera.y + point.y);
      return { x: camera.x + (point.x - camera.x) * share, y: 0, z: camera.z + (point.z - camera.z) * share };
    };
    const isOnFloor = ({ x, z }: Point3) => Math.abs(x) < width / 2 && Math.abs(z) < depth / 2;
    const midway = midwayBetweenPlaces(DARK.room);
    // Each artwork seen in the floor, with the wall midway between places nearest to it on its wall, seen in the floor.
    const pairs = hungSample(DARK)
      .filter(({ normal }) => normal.z === 1)
      .map(({ artworkId, center }) => {
        const nearest = midway
          .filter(({ z }) => z === center.z)
          .toSorted((one, other) => Math.abs(one.x - center.x) - Math.abs(other.x - center.x))[0];
        return { artworkId, artwork: floorShowing(center), wall: nearest && floorShowing(nearest) };
      })
      .filter(({ artwork, wall }) => isOnFloor(artwork) && wall !== undefined && isOnFloor(wall));
    expect(pairs.length, "artworks on the back wall seen in the floor").toBeGreaterThan(0);

    const luminances = (
      await coloursAt(
        page,
        pairs.flatMap(({ artwork, wall }) => [artwork, wall ?? artwork].map((point) => screenPointOf(view, point))),
      )
    ).map(luminanceOf);

    expect(
      pairs.map(({ artworkId }, index) => ({
        artworkId,
        isBrighter: (luminances[2 * index] ?? 0) > (luminances[2 * index + 1] ?? Number.NaN) * REFLECTION_RATIO,
      })),
    ).toEqual(pairs.map(({ artworkId }) => ({ artworkId, isBrighter: true })));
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
    const view = await overviewOf(page, DARK);
    const sideSlotIds = new Set(DARK.room.slots.filter(({ normal }) => normal.x !== 0).map(({ id }) => id));
    const fittings = (DARK.room.realism?.spotlights ?? []).filter(({ slotId }) => sideSlotIds.has(slotId));
    expect(fittings.length, "fittings on a side wall").toBeGreaterThan(0);
    // Points at the lens's height, towards the room's open front (+z).
    const towardsFront = ({ x, y, z }: Point3, distance: number): Point3 => ({ x, y: y - LENS_DROP, z: z + distance });

    const luminances = (
      await coloursAt(
        page,
        fittings.flatMap(({ position }) =>
          [NEAR_LENS, AWAY_FROM_LENS].map((distance) => screenPointOf(view, towardsFront(position, distance))),
        ),
      )
    ).map(luminanceOf);

    expect(
      fittings.map(({ slotId }, index) => ({
        slotId,
        isGlowing: (luminances[2 * index] ?? 0) >= (luminances[2 * index + 1] ?? Number.NaN) * GLOW_RATIO,
      })),
    ).toEqual(fittings.map(({ slotId }) => ({ slotId, isGlowing: true })));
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
});
