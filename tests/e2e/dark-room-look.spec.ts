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
  ENVIRONMENT_MADE,
  ENVIRONMENT_USED,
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
  NOTHING_HAPPENS_MS,
  openRoom,
  openSettledRoom,
  recordBusy,
  recordShaders,
  REFLECTION_RATIO,
  ROOM_SETTLING_TIMEOUT_MS,
  type RoomSample,
  type ShaderLog,
  SHARP_FILES,
  SHARP_NAME,
  sharpLoadsOf,
  statusOf,
  viewingInSample,
  visitOrderOf,
  WHOLE_ROOM,
  WHOLE_ROOM_CONTROL,
} from "./gallery-support.js";
import {
  countDrawCalls,
  countFrames,
  drawCalls,
  frameCalls,
  GRID_VIEW,
  gridOf,
  holdBack,
  nextFrames,
  ROOM_VIEW,
  type sample,
  slowFrames,
  switchOf,
} from "./support.js";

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
// The sharp surfaces: each picture of each surface at 2048 px (plan.md "File sizes"); the build adds a hash to each name.
const SHARP_URL = "**/*-2048-*.webp";
const SHARP_PX = 2048;
// Longer than FR-017's window of 3 s of drawing (plan.md "The frame-rate watch"): one interval this long, counted, makes
// the room slow at once, however fast it draws otherwise.
const LONG_GAP_MS = 3500;
// The frames a move draws before the page is hidden in it: the first of its run and at least one more, which the watch
// counts.
const FRAMES_BEFORE_HIDING = 3;
// How long a move may take to end once the room's frames go on after a long gap (ms).
const MOVE_END_TIMEOUT_MS = 20_000;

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

type FrameControl = {
  __frameControl: {
    isHeld: boolean;
    hold: () => void;
    release: () => void;
    show: () => void;
    hideAfter: (frames: number) => void;
  };
};

/**
 * From the page's start on, runs the page's animation frames through a control that can hold them: `holdFrames` keeps
 * each frame waiting until `releaseFrames`; `hidePageAfterFrames` marks the page hidden after a number of frames, as a
 * browser does when its tab is left (`document.hidden`, the `visibilitychange` event), and holds the frames, as a browser
 * draws none for a hidden page, until `showPage`. With `holdAfterShaderWith`, the frames are held from the end of the
 * first frame in which a WebGL shader holding that text was compiled (after `recordShaders` with that marker).
 */
async function controlFrames(
  page: Page,
  { holdAfterShaderWith = null }: { holdAfterShaderWith?: string | null } = {},
): Promise<void> {
  await page.addInitScript((marker) => {
    const original = window.requestAnimationFrame.bind(window);
    const waiting: FrameRequestCallback[] = [];
    let isHidden = false;
    let framesToHide = 0;
    let isHoldingAfterMarker = marker !== null;
    const setHidden = (isNowHidden: boolean) => {
      isHidden = isNowHidden;
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    };
    const isMarkerCompiled = () =>
      marker !== null && (window as unknown as Partial<ShaderLog>).__shadersAt?.[marker] !== undefined;
    const control: FrameControl["__frameControl"] = {
      isHeld: false,
      hold: () => {
        control.isHeld = true;
      },
      release: () => {
        control.isHeld = false;
        waiting.splice(0).forEach((callback) => window.requestAnimationFrame(callback));
      },
      show: () => {
        setHidden(false);
        control.release();
      },
      hideAfter: (frames) => {
        framesToHide = frames;
      },
    };
    (window as unknown as FrameControl).__frameControl = control;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => isHidden });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (isHidden ? "hidden" : "visible"),
    });
    window.requestAnimationFrame = (callback: FrameRequestCallback) =>
      original((time) => {
        if (control.isHeld) {
          waiting.push(callback);
          return;
        }
        callback(time);
        if (isHoldingAfterMarker && isMarkerCompiled()) {
          isHoldingAfterMarker = false;
          control.hold();
        }
        if (framesToHide === 0) return;
        framesToHide -= 1;
        if (framesToHide > 0) return;
        control.hold();
        setHidden(true);
      });
  }, holdAfterShaderWith);
}

async function holdFrames(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as FrameControl).__frameControl.hold());
}

async function releaseFrames(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as FrameControl).__frameControl.release());
}

async function isHoldingFrames(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as unknown as FrameControl).__frameControl.isHeld);
}

/** Marks the page hidden once it has run `frames` more frames (after `controlFrames`). */
async function hidePageAfterFrames(page: Page, frames: number): Promise<void> {
  await page.evaluate((frames) => (window as unknown as FrameControl).__frameControl.hideAfter(frames), frames);
}

/** Marks the page shown again, then lets its held frames run (after `hidePageAfterFrames`). */
async function showPage(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as FrameControl).__frameControl.show());
}

type StallLog = { __stalls: number };

/**
 * From the page's start on, makes the page's first WebGL call of one kind last `LONG_GAP_MS` longer, as a long piece of
 * the room's one-off work would: compiling a shader whose source holds `shaderWith`, or uploading a picture
 * `pictureWidth` pixels wide. Counts the stalls made (`stallsOf`).
 */
async function stallOnce(
  page: Page,
  { shaderWith = null, pictureWidth = null }: { shaderWith?: string | null; pictureWidth?: number | null },
): Promise<void> {
  await page.addInitScript(
    ({ shaderWith, pictureWidth, stallMs }) => {
      const log = window as unknown as StallLog;
      log.__stalls = 0;
      const stall = () => {
        if (log.__stalls > 0) return;
        log.__stalls += 1;
        const until = performance.now() + stallMs;
        while (performance.now() < until) {
          // The work lasts this long.
        }
      };
      const prototype = WebGL2RenderingContext.prototype as unknown as Record<
        string,
        (...values: unknown[]) => unknown
      >;
      const stallWhen = (name: string, isStalled: (values: unknown[]) => boolean) => {
        const original = prototype[name];
        if (original === undefined) throw new Error(`WebGL 2 has no ${name}`);
        prototype[name] = function (this: WebGL2RenderingContext, ...values: unknown[]) {
          if (isStalled(values)) stall();
          return original.apply(this, values);
        };
      };
      if (shaderWith !== null) {
        stallWhen("shaderSource", ([, source]) => typeof source === "string" && source.includes(shaderWith));
      }
      if (pictureWidth !== null) {
        const isPicture = (values: unknown[]) =>
          values.some((value) => value instanceof HTMLImageElement && value.width === pictureWidth);
        stallWhen("texImage2D", isPicture);
        stallWhen("texSubImage2D", isPicture);
      }
    },
    { shaderWith, pictureWidth, stallMs: LONG_GAP_MS },
  );
}

async function stallsOf(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as StallLog).__stalls);
}

type ImageLog = { __imageAddresses: string[] };

/**
 * From the page's start on, notes the address of every picture the page asks for through an image element, as Three.js's
 * texture loader does, whether the browser then takes the picture from its own memory or from the network (a request a
 * route or the page's request event sees only in the second case).
 */
async function recordImageAddresses(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const addresses: string[] = [];
    (window as unknown as ImageLog).__imageAddresses = addresses;
    const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    const setSource = source?.set;
    if (setSource === undefined) throw new Error("An image element has no address to set");
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...source,
      set(this: HTMLImageElement, address: string) {
        addresses.push(address);
        setSource.call(this, address);
      },
    });
  });
}

/** How many times the page has asked for a sharp surface since `recordImageAddresses`. */
async function sharpSurfacesAskedFor(page: Page): Promise<number> {
  const addresses = await page.evaluate(() => (window as unknown as ImageLog).__imageAddresses);
  return addresses.filter((address) => SHARP_NAME.test(new URL(address, page.url()).pathname)).length;
}

/** Waits until a move under way has ended and the room rests on the artwork Next views first from the overview. */
async function expectFirstMoveEnded(page: Page): Promise<void> {
  await expect(galleryOf(page)).toHaveAttribute("aria-busy", "false", { timeout: MOVE_END_TIMEOUT_MS });
  await expect(statusOf(page)).toHaveText(viewingInSample(viewedAfter(1, DARK), DARK));
  await nextFrames(page);
  await page.waitForTimeout(NOTHING_HAPPENS_MS);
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

// Spec 007b, review of the whole branch: FR-018, the lighter look lasts for the visit, also when the 3D view is left for
// the grid and shown again; FR-017 and the edge case "The page is hidden…", the watch counts only the time in which the
// room draws, so neither the time the page is hidden during a move nor the room's own one-off work after its first view
// (the environment map made, the sharp surfaces taken in) is counted as slow drawing. Each move below is shorter than the
// watch's window, so a room whose watch counts only its drawing cannot be found slow in it, however slowly the test
// browser draws; one gap of `LONG_GAP_MS` counted would make it slow at once.
test.describe("3D gallery, the dark room's look over the visit", () => {
  test("should keep the lighter look after a trip to the grid and back, and request no sharp surface again", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await recordImageAddresses(page);
    await slowFrames(page, SLOW_FRAME_MS);
    await openSettledRoom(page, { path: DARK_PATH, hasSharpSurfaces: true });
    await recordBusy(page);
    await moveNext(page, { moves: MOVES_TO_SWITCH, of: DARK });
    await expect(galleryOf(page)).toHaveAttribute("data-look", "lighter");
    expect(await sharpSurfacesAskedFor(page), "the sharp surfaces asked for before the trip").toBe(SHARP_FILES.length);

    await switchOf(page, GRID_VIEW).click();
    await expect(gridOf(page)).toBeVisible();
    await switchOf(page, ROOM_VIEW).click();
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await nextFrames(page);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    expect({
      look: await galleryOf(page).getAttribute("data-look"),
      sharpSurfaces: await sharpSurfacesAskedFor(page),
    }).toEqual({ look: "lighter", sharpSurfaces: SHARP_FILES.length });
  });

  test("should keep the full look after a trip to the grid and back, and request the sharp surfaces again", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await recordImageAddresses(page);
    await openSettledRoom(page, { path: DARK_PATH, hasSharpSurfaces: true });
    await expect(galleryOf(page)).toHaveAttribute("data-look", "full");
    expect(await sharpSurfacesAskedFor(page), "the sharp surfaces asked for before the trip").toBe(SHARP_FILES.length);

    await switchOf(page, GRID_VIEW).click();
    await expect(gridOf(page)).toBeVisible();
    await switchOf(page, ROOM_VIEW).click();
    await expect(statusOf(page)).toHaveText(WHOLE_ROOM);
    await nextFrames(page);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);

    expect({
      look: await galleryOf(page).getAttribute("data-look"),
      sharpSurfaces: await sharpSurfacesAskedFor(page),
    }).toEqual({ look: "full", sharpSurfaces: 2 * SHARP_FILES.length });
  });

  test("should stay in the full look after a move in which the page is hidden for longer than the watch's window", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await controlFrames(page);
    await openSettledRoom(page, { path: DARK_PATH, hasSharpSurfaces: true });
    await hidePageAfterFrames(page, FRAMES_BEFORE_HIDING);

    await controlOf(page, NEXT_ARTWORK).click();
    await expect.poll(() => page.evaluate(() => document.hidden)).toBe(true);
    // The page is hidden while the move is under way.
    await expect(galleryOf(page)).toHaveAttribute("aria-busy", "true");
    await page.waitForTimeout(LONG_GAP_MS);
    await showPage(page);
    await expectFirstMoveEnded(page);

    await expect(galleryOf(page)).toHaveAttribute("data-look", "full");
  });

  test("should stay in the full look after a move in which the room makes its environment map", async ({ page }) => {
    test.setTimeout(60_000);
    await stallOnce(page, { shaderWith: ENVIRONMENT_MADE });
    // The frames stop right after the first view's frame, which compiles the surfaces' shader with an environment map,
    // so the map, made after the room is shown and has drawn a frame, is made in the move.
    await recordShaders(page, [ENVIRONMENT_USED]);
    await controlFrames(page, { holdAfterShaderWith: ENVIRONMENT_USED });
    // The sharp surfaces stay away, so taking them in falls in no frame of this test.
    await holdBack(page, SHARP_URL);
    await openRoom(page, DARK_PATH);
    await expect.poll(() => isHoldingFrames(page), { timeout: ROOM_SETTLING_TIMEOUT_MS }).toBe(true);
    expect(await stallsOf(page), "the environment map made before the move").toBe(0);

    await controlOf(page, NEXT_ARTWORK).click();
    await expect(galleryOf(page)).toHaveAttribute("aria-busy", "true");
    await releaseFrames(page);
    await expectFirstMoveEnded(page);

    expect({ stalls: await stallsOf(page), look: await galleryOf(page).getAttribute("data-look") }).toEqual({
      stalls: 1,
      look: "full",
    });
  });

  test("should stay in the full look after a move in which the room takes in its sharp surfaces", async ({ page }) => {
    test.setTimeout(60_000);
    await stallOnce(page, { pictureWidth: SHARP_PX });
    await controlFrames(page);
    const releaseSharp = await holdBack(page, SHARP_URL);
    await openSettledRoom(page, { path: DARK_PATH, hasSharpSurfaces: false });
    // The sharp surfaces arrive while no frame is drawn, so the next frame, the move's first, is the one that takes them
    // in.
    await holdFrames(page);
    releaseSharp();
    await expect.poll(async () => (await sharpLoadsOf(page)).length).toBe(SHARP_FILES.length);
    await page.waitForTimeout(NOTHING_HAPPENS_MS);
    expect(await stallsOf(page), "a sharp surface taken in before the move").toBe(0);

    await controlOf(page, NEXT_ARTWORK).click();
    await expect(galleryOf(page)).toHaveAttribute("aria-busy", "true");
    await releaseFrames(page);
    await expectFirstMoveEnded(page);

    expect({ stalls: await stallsOf(page), look: await galleryOf(page).getAttribute("data-look") }).toEqual({
      stalls: 1,
      look: "full",
    });
  });
});
