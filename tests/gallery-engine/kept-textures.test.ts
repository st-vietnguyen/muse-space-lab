import { describe, expect, type Mock, test, vi } from "vitest";

// The module by its file: the package's index also loads React Three Fiber, which does not run in Node.
import { newKeptTextures } from "../../packages/gallery-engine/src/kept-textures.js";

// Spec 007b T007, FR-011 (plan.md "Surfaces"): both texture loaders of the room keep what they load until `release`,
// which disposes it; a texture that arrives after `release` is disposed at once. The test gives `newKeptTextures` a
// loader whose loads it holds, so it decides when each texture arrives and whether a load fails.

// `three` does not resolve from the repo's root, so the texture's type comes from the loader `newKeptTextures` takes.
type Loader = NonNullable<Parameters<typeof newKeptTextures>[0]>;
type Texture = Awaited<ReturnType<Loader["loadAsync"]>>;
type Load = { texture: Texture; dispose: Mock<() => void>; arrive: () => void; fail: () => void };

const FIRST_URL = "/rooms/dark-1/wall-sharp.webp";
const SECOND_URL = "/rooms/dark-1/floor-sharp.webp";

/** A texture with only a `dispose` spy: all the module calls on it. */
const fakeTextureOf = (dispose: Mock<() => void>): Texture => ({ dispose }) as unknown as Texture;

/** Kept textures over a loader that holds each load until the test lets it arrive or fail. */
const keptTexturesWithHeldLoads = () => {
  const loads = new Map<string, Load>();
  const loadAsync = (url: string) =>
    new Promise<Texture>((resolve, reject) => {
      const dispose = vi.fn<() => void>();
      const texture = fakeTextureOf(dispose);
      loads.set(url, {
        texture,
        dispose,
        arrive: () => resolve(texture),
        fail: () => reject(new Error(`${url} was not found`)),
      });
    });
  const loadOf = (url: string): Load => {
    const load = loads.get(url);
    if (load === undefined) throw new Error(`${url} was not requested`);
    return load;
  };
  return { keptTextures: newKeptTextures({ loadAsync }), loadOf };
};

describe("newKeptTextures before release", () => {
  test("should return the loaded texture without disposing it", async () => {
    const { keptTextures, loadOf } = keptTexturesWithHeldLoads();

    const loading = keptTextures.load(FIRST_URL);
    const { texture, dispose, arrive } = loadOf(FIRST_URL);
    arrive();

    expect(await loading).toBe(texture);
    expect(dispose).toHaveBeenCalledTimes(0);
  });

  // With Three's own loader, as the room's two loaders use it.
  test("should not be released", () => {
    expect(newKeptTextures().isReleased()).toBe(false);
  });
});

describe("newKeptTextures on release", () => {
  test("should dispose each kept texture once, and none again on a second release", async () => {
    const { keptTextures, loadOf } = keptTexturesWithHeldLoads();
    const loadings = [keptTextures.load(FIRST_URL), keptTextures.load(SECOND_URL)];
    [FIRST_URL, SECOND_URL].forEach((url) => loadOf(url).arrive());
    await Promise.all(loadings);

    keptTextures.release();
    const disposalsAfterFirst = [FIRST_URL, SECOND_URL].map((url) => loadOf(url).dispose.mock.calls.length);
    keptTextures.release();
    const disposalsAfterSecond = [FIRST_URL, SECOND_URL].map((url) => loadOf(url).dispose.mock.calls.length);

    expect(disposalsAfterFirst).toEqual([1, 1]);
    expect(disposalsAfterSecond).toEqual([1, 1]);
  });

  test("should be released", () => {
    const { keptTextures } = keptTexturesWithHeldLoads();

    keptTextures.release();

    expect(keptTextures.isReleased()).toBe(true);
  });

  test("should dispose a texture that arrives after release at once and still return it", async () => {
    const { keptTextures, loadOf } = keptTexturesWithHeldLoads();
    const loading = keptTextures.load(FIRST_URL);
    const { texture, dispose, arrive } = loadOf(FIRST_URL);

    keptTextures.release();
    arrive();

    expect(await loading).toBe(texture);
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

describe("newKeptTextures with a failed load", () => {
  test("should reject the load and dispose only the texture that arrived on release", async () => {
    const { keptTextures, loadOf } = keptTexturesWithHeldLoads();
    const failing = keptTextures.load(FIRST_URL);
    const arriving = keptTextures.load(SECOND_URL);
    loadOf(FIRST_URL).fail();
    loadOf(SECOND_URL).arrive();

    await expect(failing).rejects.toThrow(`${FIRST_URL} was not found`);
    await arriving;
    keptTextures.release();

    expect([FIRST_URL, SECOND_URL].map((url) => loadOf(url).dispose.mock.calls.length)).toEqual([0, 1]);
  });
});
