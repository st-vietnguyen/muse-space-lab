import { type Texture, TextureLoader } from "three";

/**
 * Textures loaded for a room and kept until `release`, which disposes them: React Three Fiber does not dispose
 * textures. A texture that arrives after `release` is disposed at once, and `isReleased` tells a caller not to use it.
 * The loader can be swapped; it defaults to Three's `TextureLoader`.
 */
export type KeptTextures = {
  load: (url: string) => Promise<Texture>;
  release: () => void;
  isReleased: () => boolean;
};

export const newKeptTextures = (loader: Pick<TextureLoader, "loadAsync"> = new TextureLoader()): KeptTextures => {
  const textures: Texture[] = [];
  let isReleased = false;
  return {
    load: async (url) => {
      const texture = await loader.loadAsync(url);
      if (isReleased) texture.dispose();
      else textures.push(texture);
      return texture;
    },
    release: () => {
      isReleased = true;
      textures.splice(0).forEach((texture) => texture.dispose());
    },
    isReleased: () => isReleased,
  };
};
