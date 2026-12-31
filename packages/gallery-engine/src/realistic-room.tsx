import type { GalleryTemplate, HungArtwork, Point3, RealisticLook, SurfaceLook } from "@musespace/gallery-layout";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BoxGeometry,
  Color,
  ConstantAlphaFactor,
  CustomBlending,
  Float32BufferAttribute,
  HalfFloatType,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  OneFactor,
  OneMinusConstantAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  type Texture,
  Vector2,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import { RoomLook } from "./enums/index.js";
import { newKeptTextures } from "./kept-textures.js";
import { type RoomFiles, roomFilesOf, type SurfaceFiles } from "./rooms/index.js";
import { turnedToFace } from "./turned-to-face.js";

/** One surface's pictures, loaded. */
export type SurfaceTextures = { detail: Texture; normal: Texture; roughness: Texture };

/** A realistic room's base pictures and lightmaps, loaded: what its first view needs (spec 007b FR-011). */
export type RoomTextures = {
  surfaces: { wall: SurfaceTextures; floor: SurfaceTextures; ceiling: SurfaceTextures };
  lightmaps: { leftWall: Texture; backWall: Texture; rightWall: Texture; floor: Texture; ceiling: Texture };
};

/** The stencil value an artwork writes, so that nothing drawn after it changes its pixels (spec 007b FR-007). */
export const ARTWORK_STENCIL = 1;

// The lightmaps hold the light as a share of the brightest spotlight's (pool centre about 0.55, the room's dim light
// about 0.12, notes.md "Deviations"); this gain makes a pool show its surface a few times brighter than its own colour.
// Three.js divides diffuse light by π.
const LIGHTMAP_GAIN = 8 * Math.PI;
// How far a frame's shadow lies in front of its wall, and the floor's mirror above the floor, in metres.
const SHADOW_GAP = 0.002;
const MIRROR_HEIGHT = 0.002;
// A light fitting: a dark housing above its place, with a glowing lens underneath.
const FITTING = { radius: 0.07, height: 0.16, lensRadius: 0.05, housing: "#1c1b1d", lens: "#fff3df" } as const;
// The layer of the fittings' lenses: only they are drawn into the glow.
const GLOW_LAYER = 1;
// The glow and the floor's mirror are drawn at half the canvas's size (plan.md, "Glow", "Floor reflection").
const HALF = 0.5;
// The blur of the environment map made from Three.js's `RoomEnvironment`, as its own example uses it.
const ENVIRONMENT_BLUR = 0.04;
// The shape of the environment map that `PMREMGenerator.fromScene` makes in Three.js 0.187.0 (its `_allocateTarget`,
// which no public method fills a given target with): a cube of 256 px, its smallest size, with its prefiltered levels
// down to 8 px (its `LOD_MIN` of 3), in half floats. A surface's shader depends on this shape, not on the pixels.
const PMREM_CUBE_PX = 256;
const PMREM_SMALLEST_LEVEL_PX = 8;
// No sharp surface has arrived, or none is wanted.
const NO_SHARP_TEXTURES: ReadonlyMap<string, Texture> = new Map();

type CanvasSize = { width: number; height: number };

// The size in pixels of a picture drawn at half the canvas's size.
const halfSizeOf = (size: CanvasSize, pixelRatio: number): CanvasSize => ({
  width: Math.round(size.width * pixelRatio * HALF),
  height: Math.round(size.height * pixelRatio * HALF),
});

const loadSurface = async (
  { detail, normal, roughness }: SurfaceFiles,
  load: (url: string) => Promise<Texture>,
): Promise<SurfaceTextures> => {
  const [detailTexture, normalTexture, roughnessTexture] = await Promise.all([
    load(detail),
    load(normal),
    load(roughness),
  ]);
  return { detail: detailTexture, normal: normalTexture, roughness: roughnessTexture };
};

// Spec 007b FR-012: each map's sharp texture once it has arrived, its base texture until then.
const sharpestOf = (
  base: SurfaceTextures,
  files: SurfaceFiles,
  sharp: ReadonlyMap<string, Texture>,
): SurfaceTextures => ({
  detail: sharp.get(files.detail) ?? base.detail,
  normal: sharp.get(files.normal) ?? base.normal,
  roughness: sharp.get(files.roughness) ?? base.roughness,
});

// The base textures of a room with each sharp one that has arrived in its place.
const withSharpTextures = (
  { surfaces, lightmaps }: RoomTextures,
  files: RoomFiles["surfaces"],
  sharp: ReadonlyMap<string, Texture>,
): RoomTextures => ({
  surfaces: {
    wall: sharpestOf(surfaces.wall, files.wall.sharp, sharp),
    floor: sharpestOf(surfaces.floor, files.floor.sharp, sharp),
    ceiling: sharpestOf(surfaces.ceiling, files.ceiling.sharp, sharp),
  },
  lightmaps,
});

type SharpTexturesInput = { files: RoomFiles["surfaces"]; isWanted: boolean; onOneOffWork: () => void };

// Spec 007b FR-012, FR-013, FR-016, plan.md "Loading": while `isWanted` (the full look, after the first view), loads the
// sharp picture of each surface's map and gives each one that has arrived, by its address. A sharp file that fails is
// let go: its base texture stays. The loaded ones are disposed when they are no longer wanted or the room goes. FR-017:
// the frame that first draws another set of them uploads the new ones, so `onOneOffWork` is called in it.
const useSharpTextures = ({ files, isWanted, onOneOffWork }: SharpTexturesInput): ReadonlyMap<string, Texture> => {
  const [loaded, setLoaded] = useState(NO_SHARP_TEXTURES);
  const sharp = isWanted ? loaded : NO_SHARP_TEXTURES;
  // The sharp textures of the frame drawn last.
  const drawnTextures = useRef(sharp);

  useFrame(() => {
    if (drawnTextures.current === sharp) return;
    drawnTextures.current = sharp;
    onOneOffWork();
  });

  useEffect(() => {
    if (!isWanted) return;
    const { load, release, isReleased } = newKeptTextures();
    Object.values(files)
      .flatMap(({ sharp }) => Object.values(sharp))
      .forEach((url) => {
        load(url).then(
          (texture) => {
            if (!isReleased()) setLoaded((arrived) => new Map(arrived).set(url, texture));
          },
          () => {},
        );
      });
    return () => {
      release();
      setLoaded(NO_SHARP_TEXTURES);
    };
  }, [files, isWanted]);

  return sharp;
};

// The environment map that gives the room's surfaces their sheen (FR-005), made from Three.js's `RoomEnvironment`.
const makeEnvironment = (renderer: WebGLRenderer): WebGLCubeRenderTarget => {
  const generator = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = generator.fromScene(room, ENVIRONMENT_BLUR);
  room.dispose();
  generator.dispose();
  return environment;
};

// A black environment map of the shape `makeEnvironment` gives, allocated and never drawn into (WebGL starts a
// texture at zero), so it adds no light.
const makeBlackEnvironment = (renderer: WebGLRenderer): WebGLCubeRenderTarget => {
  const target = new WebGLCubeRenderTarget(PMREM_CUBE_PX, {
    minFilter: LinearMipmapLinearFilter,
    generateMipmaps: false,
    type: HalfFloatType,
    colorSpace: LinearSRGBColorSpace,
    depthBuffer: false,
  });
  const levels = Math.log2(PMREM_CUBE_PX / PMREM_SMALLEST_LEVEL_PX) + 1;
  // Each level by its size alone, as Three.js lists a drawn target's levels; its types know only levels with pixels.
  Object.assign(target.texture, {
    mipmaps: Array.from({ length: levels }, (_, level) => ({
      width: PMREM_CUBE_PX >> level,
      height: PMREM_CUBE_PX >> level,
    })),
    isPMREMTexture: true,
  });
  renderer.initRenderTarget(target);
  return target;
};

// Spec 007b FR-011, FR-012, plan.md "Surfaces": the environment map, made once the room has been shown and has drawn a
// frame, in either look (it costs too much before the first view). Until then the surfaces have a black map of the
// same shape, so they are drawn from the first frame with the shader the real map needs, and its arrival changes only
// a texture, with no shader to compile. Both are disposed with the room. FR-017: `onMade` is called in the frame that
// makes it, once it is made.
const useRoomEnvironment = (isShown: boolean, onMade: () => void): Texture | null => {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const [black, setBlack] = useState<WebGLCubeRenderTarget | null>(null);
  const [environment, setEnvironment] = useState<WebGLCubeRenderTarget | null>(null);
  const hasDrawnShown = useRef(false);
  const isMade = useRef(false);

  // A layout effect runs before the first frame is drawn, so that frame already has the black map.
  useLayoutEffect(() => {
    const target = makeBlackEnvironment(gl);
    setBlack(target);
    return () => target.dispose();
  }, [gl]);

  useFrame(() => {
    if (!isShown || isMade.current) return;
    if (!hasDrawnShown.current) {
      hasDrawnShown.current = true;
      invalidate();
      return;
    }
    isMade.current = true;
    setEnvironment(makeEnvironment(gl));
    onMade();
  });

  useEffect(() => () => environment?.dispose(), [environment]);

  return (environment ?? black)?.texture ?? null;
};

/** Loads a realistic room's base pictures and lightmaps with `load`; fails when one of them fails. */
export const loadRoomTextures = async (
  { surfaces, lightmaps }: RoomFiles,
  load: (url: string) => Promise<Texture>,
): Promise<RoomTextures> => {
  const [wall, floor, ceiling, leftWall, backWall, rightWall, floorLight, ceilingLight] = await Promise.all([
    loadSurface(surfaces.wall.base, load),
    loadSurface(surfaces.floor.base, load),
    loadSurface(surfaces.ceiling.base, load),
    load(lightmaps.leftWall),
    load(lightmaps.backWall),
    load(lightmaps.rightWall),
    load(lightmaps.floor),
    load(lightmaps.ceiling),
  ]);
  return {
    surfaces: { wall, floor, ceiling },
    lightmaps: { leftWall, backWall, rightWall, floor: floorLight, ceiling: ceilingLight },
  };
};

type PlaneProps = {
  center: Point3;
  normal: Point3;
  width: number;
  height: number;
  colour: string;
  surface: SurfaceLook;
  textures: SurfaceTextures;
  lightmap: Texture;
  environment: RoomEnvironmentMap;
};

// The environment map of a room's surfaces (`null` only before the black one is made) and how strongly it shows.
type RoomEnvironmentMap = { texture: Texture | null; intensity: number };

// A wall, the floor or the ceiling: the room's data gives its colour and material, the lightmap its light (FR-008).
const RoomPlane = ({ center, normal, width, height, colour, surface, textures, lightmap, environment }: PlaneProps) => (
  <mesh position={[center.x, center.y, center.z]} quaternion={turnedToFace(normal)}>
    <planeGeometry args={[width, height]} />
    <meshStandardMaterial
      color={colour}
      map={textures.detail}
      normalMap={textures.normal}
      roughnessMap={textures.roughness}
      roughness={surface.roughness}
      metalness={surface.metalness}
      lightMap={lightmap}
      lightMapIntensity={LIGHTMAP_GAIN}
      envMap={environment.texture}
      envMapIntensity={environment.intensity}
    />
  </mesh>
);

type MirrorProps = { width: number; depth: number; strength: number };

// Spec 007b FR-005: the room's light reflected in the floor, by a mirror just above it, at half the canvas's size,
// blended over the floor at the reflection's strength (a constant share, so the floor and the walls share one
// material and the first view compiles one program for them).
const FloorMirror = ({ width, depth, strength }: MirrorProps) => {
  const size = useThree((state) => state.size);
  const pixelRatio = useThree((state) => state.viewport.dpr);
  const mirror = useMemo(() => {
    const half = halfSizeOf(size, pixelRatio);
    const reflector = new Reflector(new PlaneGeometry(width, depth), {
      textureWidth: half.width,
      textureHeight: half.height,
      multisample: 0,
    });
    Object.assign(reflector.material, {
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: ConstantAlphaFactor,
      blendDst: OneMinusConstantAlphaFactor,
      blendAlpha: strength,
    });
    return reflector;
  }, [width, depth, strength, size.width, size.height, pixelRatio]);
  useEffect(
    () => () => {
      mirror.dispose();
      mirror.geometry.dispose();
    },
    [mirror],
  );
  return <primitive object={mirror} position={[0, MIRROR_HEIGHT, 0]} quaternion={turnedToFace({ x: 0, y: 1, z: 0 })} />;
};

type SurfacesProps = {
  template: GalleryTemplate;
  look: RealisticLook;
  textures: RoomTextures;
  environment: RoomEnvironmentMap;
  isReflecting: boolean;
};

// The three walls, the floor and the ceiling; the front stays open. The floor reflects only when `isReflecting`.
const Surfaces = ({ template: { room, surfaces }, look, textures, environment, isReflecting }: SurfacesProps) => {
  const { width, depth, height } = room;
  const wall = { colour: surfaces.wall, surface: look.surfaces.wall, textures: textures.surfaces.wall, environment };
  return (
    <>
      <RoomPlane
        {...wall}
        center={{ x: 0, y: height / 2, z: -depth / 2 }}
        normal={{ x: 0, y: 0, z: 1 }}
        width={width}
        height={height}
        lightmap={textures.lightmaps.backWall}
      />
      <RoomPlane
        {...wall}
        center={{ x: -width / 2, y: height / 2, z: 0 }}
        normal={{ x: 1, y: 0, z: 0 }}
        width={depth}
        height={height}
        lightmap={textures.lightmaps.leftWall}
      />
      <RoomPlane
        {...wall}
        center={{ x: width / 2, y: height / 2, z: 0 }}
        normal={{ x: -1, y: 0, z: 0 }}
        width={depth}
        height={height}
        lightmap={textures.lightmaps.rightWall}
      />
      <RoomPlane
        center={{ x: 0, y: 0, z: 0 }}
        normal={{ x: 0, y: 1, z: 0 }}
        width={width}
        height={depth}
        colour={surfaces.floor}
        surface={look.surfaces.floor}
        textures={textures.surfaces.floor}
        lightmap={textures.lightmaps.floor}
        environment={environment}
      />
      {isReflecting && <FloorMirror width={width} depth={depth} strength={look.reflection.strength} />}
      <RoomPlane
        center={{ x: 0, y: height, z: 0 }}
        normal={{ x: 0, y: -1, z: 0 }}
        width={width}
        height={depth}
        colour={surfaces.ceiling}
        surface={look.surfaces.ceiling}
        textures={textures.surfaces.ceiling}
        lightmap={textures.lightmaps.ceiling}
        environment={environment}
      />
    </>
  );
};

// The shadow's darkness at each point: full over the frame's shape, lowered by its drop, and fading out smoothly over
// `spread` around it. Written here, never taken from a story (CLAUDE.md §3 rule 2).
const SHADOW_VERTEX = `
  varying vec2 vPosition;
  void main() {
    vPosition = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const SHADOW_FRAGMENT = `
  uniform vec2 halfSize;
  uniform float spread;
  uniform float strength;
  varying vec2 vPosition;
  void main() {
    float outside = length(max(abs(vPosition) - halfSize, 0.0));
    gl_FragColor = vec4(0.0, 0.0, 0.0, strength * (1.0 - smoothstep(0.0, spread, outside)));
  }
`;

type Light = GalleryTemplate["light"];

// A box in one colour under the room's hemisphere light, shaded per face once, here: a lit material would cost the
// first view another shader program (the frames get the room's dim light, plan.md "The room's data").
const litBox = ({ width, height, depth, colour, light }: BoxSize & { colour: string; light: Light }): BoxGeometry => {
  const geometry = new BoxGeometry(width, height, depth);
  const normals = geometry.getAttribute("normal");
  const sky = new Color(light.sky);
  const ground = new Color(light.ground);
  const base = new Color(colour);
  const shades = Array.from({ length: normals.count }, (_, index) =>
    ground
      .clone()
      .lerp(sky, (normals.getY(index) + 1) / 2)
      .multiply(base)
      .multiplyScalar(light.intensity)
      .toArray(),
  );
  geometry.setAttribute("color", new Float32BufferAttribute(shades.flat(), 3));
  return geometry;
};

type BoxSize = { width: number; height: number; depth: number };

type FrameBarProps = { position: Point3; size: BoxSize; colour: string; light: Light };

const FrameBar = ({ position, size, colour, light }: FrameBarProps) => {
  const geometry = useMemo(() => litBox({ ...size, colour, light }), [size, colour, light]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh position={[position.x, position.y, position.z]} geometry={geometry}>
      <meshBasicMaterial vertexColors />
    </mesh>
  );
};

type FrameProps = { artwork: HungArtwork; frame: RealisticLook["frame"]; light: Light };

// Spec 007b FR-006, FR-010: four bars around the artwork, as deep as the frame, and the soft shadow they cast on the
// wall below them; neither answers a click.
const Frame = ({ artwork: { center, normal, width, height }, frame, light }: FrameProps) => {
  const { border, depth, colour, shadow } = frame;
  const outerWidth = width + 2 * border;
  const outerHeight = height + 2 * border;
  const bars = useMemo(
    () => [
      { x: 0, y: (height + border) / 2, size: { width: outerWidth, height: border, depth } },
      { x: 0, y: -(height + border) / 2, size: { width: outerWidth, height: border, depth } },
      { x: -(width + border) / 2, y: 0, size: { width: border, height, depth } },
      { x: (width + border) / 2, y: 0, size: { width: border, height, depth } },
    ],
    [width, height, border, depth, outerWidth],
  );
  const uniforms = useMemo(
    () => ({
      halfSize: { value: new Vector2(outerWidth / 2, outerHeight / 2) },
      spread: { value: shadow.spread },
      strength: { value: shadow.strength },
    }),
    [outerWidth, outerHeight, shadow.spread, shadow.strength],
  );
  return (
    <group position={[center.x, center.y, center.z]} quaternion={turnedToFace(normal)}>
      {bars.map(({ x, y, size }) => (
        <FrameBar key={`${x},${y}`} position={{ x, y, z: depth / 2 }} size={size} colour={colour} light={light} />
      ))}
      <mesh position={[0, -shadow.drop, SHADOW_GAP]}>
        <planeGeometry args={[outerWidth + 2 * shadow.spread, outerHeight + 2 * shadow.spread]} />
        <shaderMaterial
          vertexShader={SHADOW_VERTEX}
          fragmentShader={SHADOW_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

type FittingProps = { position: Point3 };

// A light fitting above a place: its housing, and its lens, which glows (FR-005). No click handler (FR-010).
const Fitting = ({ position }: FittingProps) => (
  <group position={[position.x, position.y, position.z]}>
    <mesh>
      <cylinderGeometry args={[FITTING.radius, FITTING.radius, FITTING.height]} />
      <meshBasicMaterial color={FITTING.housing} />
    </mesh>
    <mesh
      position={[0, -FITTING.height / 2 - 0.001, 0]}
      quaternion={turnedToFace({ x: 0, y: -1, z: 0 })}
      onUpdate={(lens) => lens.layers.enable(GLOW_LAYER)}
    >
      <circleGeometry args={[FITTING.lensRadius]} />
      <meshBasicMaterial color={FITTING.lens} toneMapped={false} />
    </mesh>
  </group>
);

type GlowProps = { glow: RealisticLook["glow"] };

// Spec 007b FR-005, FR-007, plan.md "Drawing order", "Glow": takes over the canvas's drawing. It draws the room, then the
// fittings' lenses alone, at half size, through a bloom into a picture of their glow, and adds that picture to the
// screen everywhere except on the pixels an artwork wrote (the stencil), so no artwork's pixel changes.
const Glow = ({ glow }: GlowProps) => {
  const gl = useThree((state) => state.gl);
  const size = useThree((state) => state.size);
  const pixelRatio = useThree((state) => state.viewport.dpr);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  const drawing = useMemo(() => {
    const { width, height } = halfSizeOf(size, pixelRatio);
    const composer = new EffectComposer(gl, new WebGLRenderTarget(width, height, { type: HalfFloatType }));
    composer.renderToScreen = false;
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new Vector2(width, height), glow.strength, glow.radius, glow.threshold));
    const material = new MeshBasicMaterial({
      map: composer.readBuffer.texture,
      // Added as it is: the glow's picture has no meaningful alpha.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      stencilWrite: true,
      stencilWriteMask: 0,
      stencilRef: ARTWORK_STENCIL,
      stencilFunc: NotEqualStencilFunc,
    });
    const overlay = new Scene().add(new Mesh(new PlaneGeometry(2, 2), material));
    return { composer, material, overlay, overlayCamera: new OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }, [gl, scene, camera, size.width, size.height, pixelRatio, glow]);

  useEffect(
    () => () => {
      drawing.composer.passes.forEach((pass) => pass.dispose());
      drawing.composer.dispose();
      drawing.material.dispose();
      drawing.overlay.traverse((object) => {
        if (object instanceof Mesh) object.geometry.dispose();
      });
    },
    [drawing],
  );

  useFrame(() => {
    gl.render(scene, camera);
    const layers = camera.layers.mask;
    camera.layers.set(GLOW_LAYER);
    drawing.composer.render();
    camera.layers.mask = layers;
    gl.setRenderTarget(null);
    gl.autoClear = false;
    gl.render(drawing.overlay, drawing.overlayCamera);
    gl.autoClear = true;
  }, 1);

  return null;
};

type RealisticRoomProps = {
  template: GalleryTemplate;
  look: RealisticLook;
  roomLook: RoomLook;
  artworks: readonly HungArtwork[];
  textures: RoomTextures;
  isShown: boolean;
  onOneOffWork: () => void;
};

// Spec 007b FR-005, FR-006, FR-010: a realistic room: its surfaces with their light, a frame and its shadow around each
// artwork, a fitting above each place; in the full look also the floor's reflection and the fittings' glow, which the
// lighter look drops (FR-016; without the glow the canvas draws the scene itself). FR-011, FR-012: once the room is
// shown (`isShown`), its environment map follows, and in the full look its sharp surfaces. FR-017: `onOneOffWork` is
// called in each frame that does work of its own besides drawing (the environment map made, sharp surfaces first drawn),
// from a frame callback that runs after the camera rig's, which is mounted first, so the time up to the next frame can
// be left out of the frame rate. It decides nothing about the exhibition; the artworks themselves are drawn by the
// canvas.
export const RealisticRoom = ({
  template,
  look,
  roomLook,
  artworks,
  textures,
  isShown,
  onOneOffWork,
}: RealisticRoomProps) => {
  const isFull = roomLook === RoomLook.Full;
  const { surfaces } = roomFilesOf(template);
  const sharp = useSharpTextures({ files: surfaces, isWanted: isShown && isFull, onOneOffWork });
  const environmentMap = useRoomEnvironment(isShown, onOneOffWork);
  const environment = { texture: environmentMap, intensity: look.environmentIntensity };
  return (
    <>
      <Surfaces
        template={template}
        look={look}
        textures={withSharpTextures(textures, surfaces, sharp)}
        environment={environment}
        isReflecting={isFull}
      />
      {artworks.map((artwork) => (
        <Frame key={artwork.artworkId} artwork={artwork} frame={look.frame} light={template.light} />
      ))}
      {look.spotlights.map(({ slotId, position }) => (
        <Fitting key={slotId} position={position} />
      ))}
      {isFull && <Glow glow={look.glow} />}
    </>
  );
};
