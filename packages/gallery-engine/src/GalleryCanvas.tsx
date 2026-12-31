import {
  artworkPose,
  type GalleryTemplate,
  type HungArtwork,
  overviewPose,
  type Point3,
  type Pose,
  type RealisticLook,
} from "@musespace/gallery-layout";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AlwaysStencilFunc, type Camera, ReplaceStencilOp, type Texture } from "three";

import { directionOf, MOVE_MS, poseDuring } from "./camera-move.js";
import { GalleryStatus, RoomLook } from "./enums/index.js";
import { endRun, newFrameWatch, type WatchedFrame, watchFrames } from "./frame-rate-watch.js";
import { newKeptTextures } from "./kept-textures.js";
import { ARTWORK_STENCIL, loadRoomTextures, RealisticRoom, type RoomTextures } from "./realistic-room.js";
import { roomFilesOf } from "./rooms/index.js";
import { turnedToFace } from "./turned-to-face.js";

export type GalleryArtwork = HungArtwork & { imageUrl: string };

// A realistic room's look and its loaded files.
type RealisticTextures = { look: RealisticLook; textures: RoomTextures };

type GalleryTextures = { byArtworkId: ReadonlyMap<string, Texture>; room: RealisticTextures | null };

type LoadedTextures = GalleryTextures & { artworks: readonly GalleryArtwork[]; template: GalleryTemplate };

// A move under way: the pose it started from and the time of its first frame (`null` until that frame).
type CameraMove = { from: Pose; startedAt: number | null };

type ViewedPoseInput = {
  template: GalleryTemplate;
  artworks: readonly GalleryArtwork[];
  viewedArtworkId: string | null;
  aspect: number;
};

// How far an artwork hangs in front of its wall, in metres, so that the two never draw into each other.
const WALL_GAP = 0.01;
// In a realistic room the artworks are drawn after everything else.
const OVER_ROOM_ORDER = 1;
// A realistic room's glow needs a stencil buffer; minimal@1 keeps the canvas it has (spec 007b FR-003).
const REALISTIC_CANVAS = { stencil: true } as const;
// A room's light intensity counts 1 as the light that shows a surface facing it in the surface's own colour; Three.js
// divides diffuse light by π.
const LIGHT_UNIT = Math.PI;
// Spec 007b plan.md "Engine props": the room's frame rate is reported at most once in this many milliseconds.
const FRAME_RATE_REPORT_MS = 1000;
// Spec 006 FR-007, FR-008: the pose that shows the viewed artwork, or the whole room, for the view's shape.
const viewedPose = ({ template, artworks, viewedArtworkId, aspect }: ViewedPoseInput): Pose => {
  const viewed = artworks.find(({ artworkId }) => artworkId === viewedArtworkId);
  return viewed === undefined ? overviewPose(template, aspect) : artworkPose(template, viewed, aspect);
};

// Puts the camera in a pose and gives that pose back, as the one the camera now has.
const placeCamera = (camera: Camera, pose: Pose): Pose => {
  camera.position.set(pose.position.x, pose.position.y, pose.position.z);
  camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
  return pose;
};

// Spec 006 FR-015: every gallery image is loaded before the room is shown; one failure fails the room. Spec 007b
// FR-011, FR-013: a realistic room's base pictures and lightmaps load with them, on the same terms; its sharp pictures
// load after the first view, in the room itself. `Ready` is reported by the camera rig, once the room is in the canvas.
// The textures are disposed when the artworks or the room change or the view leaves the page: React Three Fiber does
// not dispose them.
const useGalleryTextures = (
  template: GalleryTemplate,
  artworks: readonly GalleryArtwork[],
  onStatusChange: (status: GalleryStatus) => void,
): GalleryTextures | null => {
  const [loaded, setLoaded] = useState<LoadedTextures | null>(null);

  useEffect(() => {
    // A texture that arrives after a failure or a clean-up is not kept.
    const { load, release, isReleased } = newKeptTextures();
    const loadArtwork = async ({ artworkId, imageUrl }: GalleryArtwork): Promise<[string, Texture]> => [
      artworkId,
      await load(imageUrl),
    ];
    const loadRoom = async (look: RealisticLook | undefined): Promise<RealisticTextures | null> =>
      look === undefined ? null : { look, textures: await loadRoomTextures(roomFilesOf(template), load) };
    onStatusChange(GalleryStatus.Loading);
    Promise.all([Promise.all(artworks.map(loadArtwork)), loadRoom(template.realism)]).then(
      ([entries, room]) => {
        if (isReleased()) return;
        setLoaded({ artworks, template, byArtworkId: new Map(entries), room });
      },
      () => {
        if (isReleased()) return;
        release();
        onStatusChange(GalleryStatus.Failed);
      },
    );
    return release;
  }, [template, artworks, onStatusChange]);

  return loaded?.artworks === artworks && loaded.template === template ? loaded : null;
};

type FrameRateWatchInput = { onFrameRate: ((framesPerSecond: number) => void) | undefined; onSlow: () => void };

type FrameRateWatch = { watchFrame: (frame: WatchedFrame) => void; endWatchRun: () => void };

// Spec 007b FR-017, FR-018, FR-021, plan.md "The frame-rate watch": `watchFrame` feeds the watch each frame drawn for a
// move, calls `onSlow` once, when the watch first finds the room slow, and reports its frame rate to `onFrameRate`, when
// given, at most once in FRAME_RATE_REPORT_MS. Only drawn frames reach it, so nothing is counted or reported while the
// room rests. `endWatchRun` ends the watch's run, so the time up to the next frame is not counted: the room calls it
// after its one-off work, and it is called whenever the page is hidden or shown, since the browser draws no frame for a
// hidden page (edge case "The page is hidden…"). Kept from render to render.
const useFrameRateWatch = ({ onFrameRate, onSlow }: FrameRateWatchInput): FrameRateWatch => {
  const watch = useRef(newFrameWatch());
  const reportedAt = useRef<number | null>(null);
  const endWatchRun = useCallback(() => {
    watch.current = endRun(watch.current);
  }, []);

  useEffect(() => {
    document.addEventListener("visibilitychange", endWatchRun);
    return () => document.removeEventListener("visibilitychange", endWatchRun);
  }, [endWatchRun]);

  const watchFrame = (frame: WatchedFrame) => {
    const wasSlow = watch.current.isSlow;
    watch.current = watchFrames(watch.current, frame);
    if (watch.current.isSlow && !wasSlow) onSlow();
    if (onFrameRate === undefined) return;
    reportedAt.current ??= frame.now;
    if (frame.now - reportedAt.current < FRAME_RATE_REPORT_MS) return;
    reportedAt.current = frame.now;
    onFrameRate(watch.current.framesPerSecond);
  };
  return { watchFrame, endWatchRun };
};

type SurfaceProps = { center: Point3; normal: Point3; width: number; height: number; colour: string };

const Surface = ({ center, normal, width, height, colour }: SurfaceProps) => (
  <mesh position={[center.x, center.y, center.z]} quaternion={turnedToFace(normal)}>
    <planeGeometry args={[width, height]} />
    <meshLambertMaterial color={colour} />
  </mesh>
);

type RoomProps = { template: GalleryTemplate };

// Walls, floor and ceiling, lit; the front stays open.
const Room = ({ template: { room, surfaces, light } }: RoomProps) => {
  const { width, depth, height } = room;
  return (
    <>
      <hemisphereLight color={light.sky} groundColor={light.ground} intensity={light.intensity * LIGHT_UNIT} />
      <Surface
        center={{ x: 0, y: height / 2, z: -depth / 2 }}
        normal={{ x: 0, y: 0, z: 1 }}
        width={width}
        height={height}
        colour={surfaces.wall}
      />
      <Surface
        center={{ x: -width / 2, y: height / 2, z: 0 }}
        normal={{ x: 1, y: 0, z: 0 }}
        width={depth}
        height={height}
        colour={surfaces.wall}
      />
      <Surface
        center={{ x: width / 2, y: height / 2, z: 0 }}
        normal={{ x: -1, y: 0, z: 0 }}
        width={depth}
        height={height}
        colour={surfaces.wall}
      />
      <Surface
        center={{ x: 0, y: 0, z: 0 }}
        normal={{ x: 0, y: 1, z: 0 }}
        width={width}
        height={depth}
        colour={surfaces.floor}
      />
      <Surface
        center={{ x: 0, y: height, z: 0 }}
        normal={{ x: 0, y: -1, z: 0 }}
        width={width}
        height={depth}
        colour={surfaces.ceiling}
      />
    </>
  );
};

type ArtworkProps = {
  artwork: GalleryArtwork;
  texture: Texture | undefined;
  isOverRoom: boolean;
  onSelect: (artworkId: string) => void;
};

// Spec 006 FR-013: unlit and without tone mapping, so the image's own colours reach the screen. FR-016: a click on it
// is reported; the room's surfaces have no handler, so a click on them reports nothing. Spec 007b FR-006, FR-007: in a
// realistic room (`isOverRoom`) it is drawn last and over everything of the room, so neither its frame's depth nor a
// shadow covers any of it, and it marks its pixels in the stencil, which the glow leaves alone.
const Artwork = ({
  artwork: { artworkId, center, normal, width, height },
  texture,
  isOverRoom,
  onSelect,
}: ArtworkProps) => (
  <mesh
    position={[center.x + normal.x * WALL_GAP, center.y + normal.y * WALL_GAP, center.z + normal.z * WALL_GAP]}
    quaternion={turnedToFace(normal)}
    renderOrder={isOverRoom ? OVER_ROOM_ORDER : 0}
    onClick={() => onSelect(artworkId)}
  >
    <planeGeometry args={[width, height]} />
    <meshBasicMaterial
      map={texture}
      toneMapped={false}
      transparent={isOverRoom}
      depthTest={!isOverRoom}
      stencilWrite={isOverRoom}
      stencilRef={ARTWORK_STENCIL}
      stencilFunc={AlwaysStencilFunc}
      stencilZPass={ReplaceStencilOp}
    />
  </mesh>
);

type CameraRigProps = {
  template: GalleryTemplate;
  artworks: readonly GalleryArtwork[];
  viewedArtworkId: string | null;
  isReducedMotion: boolean;
  onMovingChange: (isMoving: boolean) => void;
  onShown: () => void;
  onMoveFrame: ((frame: WatchedFrame) => void) | undefined;
};

// Spec 006 FR-018, FR-020, FR-021: a new view starts a move of MOVE_MS from the pose the camera has, also in the middle
// of another move. Each frame of a move takes the goal's pose for the view's shape at that frame and asks for the next
// frame, until the move ends; the time is read from the clock, no timer runs. At rest the camera takes the pose for the
// view's shape again after a resize, and no frame is asked for. Spec 007 FR-018: with Reduced Motion a new view is a
// cut instead: the camera takes the goal's pose at once and no move is reported; a move that runs when Reduced Motion
// comes on goes on to its end.
const CameraRig = ({
  template,
  artworks,
  viewedArtworkId,
  isReducedMotion,
  onMovingChange,
  onShown,
  onMoveFrame,
}: CameraRigProps) => {
  const camera = useThree((state) => state.camera);
  const aspect = useThree((state) => state.size.width / state.size.height);
  const invalidate = useThree((state) => state.invalidate);
  // The pose for the view at mount, worked out once: the camera is put in it at mount, before any new view can start a
  // move from it.
  const [mountPose] = useState(() => viewedPose({ template, artworks, viewedArtworkId, aspect }));
  // The pose the camera has.
  const pose = useRef(mountPose);
  const move = useRef<CameraMove | null>(null);
  const shownArtworkId = useRef(viewedArtworkId);
  // Whether the frame before was drawn for a move under way: a move that starts during another goes on its run.
  const isInRun = useRef(false);

  useFrame(({ size }) => {
    const running = move.current;
    if (running === null) return;
    const now = performance.now();
    onMoveFrame?.({ now, isFirstOfRun: !isInRun.current });
    isInRun.current = true;
    running.startedAt ??= now;
    const elapsed = now - running.startedAt;
    const frameAspect = size.width / size.height;
    const goal = viewedPose({ template, artworks, viewedArtworkId, aspect: frameAspect });
    const through = directionOf(overviewPose(template, frameAspect));
    pose.current = placeCamera(camera, poseDuring({ from: running.from, to: goal, elapsedMs: elapsed, through }));
    if (elapsed < MOVE_MS) {
      invalidate();
      return;
    }
    move.current = null;
    isInRun.current = false;
    onMovingChange(false);
  });

  // Runs before the effect below, so that a new view is reached by a move, never by a jump; with Reduced Motion it
  // ends any move, and the effect below puts the camera in the goal's pose.
  useEffect(() => {
    if (viewedArtworkId === shownArtworkId.current) return;
    shownArtworkId.current = viewedArtworkId;
    if (isReducedMotion) {
      if (move.current !== null) {
        move.current = null;
        isInRun.current = false;
        onMovingChange(false);
      }
      return;
    }
    move.current = { from: pose.current, startedAt: null };
    onMovingChange(true);
    invalidate();
  }, [viewedArtworkId, isReducedMotion, onMovingChange, invalidate]);

  useEffect(() => {
    if (move.current !== null) return;
    pose.current = placeCamera(camera, viewedPose({ template, artworks, viewedArtworkId, aspect }));
    invalidate();
  }, [camera, aspect, template, artworks, viewedArtworkId, invalidate]);

  // The room is shown once the camera has its first pose: React Three Fiber mounts the canvas's contents only after the
  // canvas has measured itself.
  useEffect(() => {
    onShown();
  }, [onShown]);

  return null;
};

// `artworks` and the callbacks keep their identity from render to render. When `artworks` or `onStatusChange` changes,
// the images load again and "Loading" is reported until they have; when another callback changes, the canvas renders
// again and asks for a frame. Spec 007 FR-006: while `isPaused` the canvas draws nothing, also after a resize; it draws
// again, for the view's shape then, as soon as it is no longer paused. Spec 007b FR-021, plan.md "Engine props": a
// realistic room is drawn in `fixedLook` when given, and reports its look to `onLookChange` and, when given, its frame
// rate to `onFrameRate`; for minimal@1 `fixedLook` is ignored, no callback is called and no watch runs. FR-015–FR-018:
// without `fixedLook` the room starts in `initialLook`, read when the canvas mounts (the page gives the full look at a
// visit's start and the look the room last reported when the view is shown again), and switches once to the lighter
// look when its frame rate is slow, inside the mounted canvas, so the camera, its move and the artworks' textures stay
// as they are.
type GalleryCanvasProps = {
  template: GalleryTemplate;
  artworks: readonly GalleryArtwork[];
  viewedArtworkId: string | null; // null = the whole room
  isReducedMotion: boolean;
  isPaused: boolean;
  fixedLook: RoomLook | null;
  initialLook: RoomLook;
  onSelect: (artworkId: string) => void;
  onMovingChange: (isMoving: boolean) => void;
  onStatusChange: (status: GalleryStatus) => void;
  onLookChange: (look: RoomLook) => void;
  onFrameRate?: (framesPerSecond: number) => void;
};

// Spec 006 FR-013, FR-021, FR-022: draws the room and the artworks it is given, shows the view it is told to, reports
// clicks on artworks and whether the camera moves, and draws only when something changes. It decides nothing about
// the exhibition and has no text of its own: the page names it.
const GalleryScene = ({
  template,
  artworks,
  viewedArtworkId,
  isReducedMotion,
  isPaused,
  fixedLook,
  initialLook,
  onSelect,
  onMovingChange,
  onStatusChange,
  onLookChange,
  onFrameRate,
}: GalleryCanvasProps) => {
  const textures = useGalleryTextures(template, artworks, onStatusChange);
  // Spec 007b FR-015, FR-018: the look the room starts in until it is found slow, then the lighter look for the rest of
  // the visit.
  const [measuredLook, setMeasuredLook] = useState(initialLook);
  const { watchFrame, endWatchRun } = useFrameRateWatch({
    onFrameRate,
    onSlow: () => setMeasuredLook(RoomLook.Lighter),
  });
  const isRealistic = textures !== null && textures.room !== null;
  // A look fixed by the page wins over the measured one, so the switch does not apply (FR-021).
  const look = fixedLook ?? measuredLook;
  // Spec 007b FR-011, FR-012: the textures the room was shown with; what may follow the first view waits for it.
  const [shownTextures, setShownTextures] = useState<GalleryTextures | null>(null);
  const isShown = textures !== null && shownTextures === textures;
  // Kept from render to render: the camera rig reports `Ready` again whenever this changes.
  const handleShown = useCallback(() => {
    setShownTextures(textures);
    onStatusChange(GalleryStatus.Ready);
  }, [textures, onStatusChange]);

  useEffect(() => {
    if (isRealistic) onLookChange(look);
  }, [isRealistic, look, onLookChange]);

  if (textures === null) return null;
  return (
    // Measured again only when its size changes: a scroll of the page would otherwise ask for frames.
    <Canvas
      frameloop={isPaused ? "never" : "demand"}
      resize={{ scroll: false }}
      camera={{ fov: template.camera.verticalFovDegrees }}
      gl={textures.room === null ? undefined : REALISTIC_CANVAS}
    >
      <CameraRig
        template={template}
        artworks={artworks}
        viewedArtworkId={viewedArtworkId}
        isReducedMotion={isReducedMotion}
        onMovingChange={onMovingChange}
        onShown={handleShown}
        onMoveFrame={isRealistic ? watchFrame : undefined}
      />
      {textures.room === null ? (
        <Room template={template} />
      ) : (
        <RealisticRoom
          template={template}
          artworks={artworks}
          roomLook={look}
          isShown={isShown}
          onOneOffWork={endWatchRun}
          {...textures.room}
        />
      )}
      {artworks.map((artwork) => (
        <Artwork
          key={artwork.artworkId}
          artwork={artwork}
          texture={textures.byArtworkId.get(artwork.artworkId)}
          isOverRoom={textures.room !== null}
          onSelect={onSelect}
        />
      ))}
    </Canvas>
  );
};

// Kept from the page's other renders, because a render of the scene asks for a frame.
export const GalleryCanvas = memo(GalleryScene);
