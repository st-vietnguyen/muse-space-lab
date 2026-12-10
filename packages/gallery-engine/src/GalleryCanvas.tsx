import {
  artworkPose,
  type GalleryTemplate,
  type HungArtwork,
  overviewPose,
  type Point3,
  type Pose,
} from "@musespace/gallery-layout";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { memo, useEffect, useRef, useState } from "react";
import { type Camera, Quaternion, type Texture, TextureLoader, Vector3 } from "three";

import { directionOf, MOVE_MS, poseDuring } from "./camera-move.js";
import { GalleryStatus } from "./enums/index.js";

export type GalleryArtwork = HungArtwork & { imageUrl: string };

type LoadedTextures = { artworks: readonly GalleryArtwork[]; byArtworkId: ReadonlyMap<string, Texture> };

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
// A room's light intensity counts 1 as the light that shows a surface facing it in the surface's own colour; Three.js
// divides diffuse light by π.
const LIGHT_UNIT = Math.PI;
// A plane faces along +z before it is turned.
const PLANE_FACING = new Vector3(0, 0, 1);

const turnedToFace = ({ x, y, z }: Point3): Quaternion =>
  new Quaternion().setFromUnitVectors(PLANE_FACING, new Vector3(x, y, z));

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

// Spec 006 FR-015: every gallery image is loaded before the room is shown; one failure fails the room. `Ready` is
// reported by the camera rig, once the room is in the canvas. The textures are disposed when the artworks change or
// the view leaves the page: React Three Fiber does not dispose them.
const useGalleryTextures = (
  artworks: readonly GalleryArtwork[],
  onStatusChange: (status: GalleryStatus) => void,
): ReadonlyMap<string, Texture> | null => {
  const [loaded, setLoaded] = useState<LoadedTextures | null>(null);

  useEffect(() => {
    const loader = new TextureLoader();
    const textures: Texture[] = [];
    let isActive = true;
    const release = () => {
      isActive = false;
      textures.splice(0).forEach((texture) => texture.dispose());
    };
    const load = async ({ artworkId, imageUrl }: GalleryArtwork): Promise<[string, Texture]> => {
      const texture = await loader.loadAsync(imageUrl);
      // A texture that arrives after a failure or a clean-up is not kept.
      if (isActive) textures.push(texture);
      else texture.dispose();
      return [artworkId, texture];
    };
    onStatusChange(GalleryStatus.Loading);
    Promise.all(artworks.map(load)).then(
      (entries) => {
        if (!isActive) return;
        setLoaded({ artworks, byArtworkId: new Map(entries) });
      },
      () => {
        if (!isActive) return;
        release();
        onStatusChange(GalleryStatus.Failed);
      },
    );
    return release;
  }, [artworks, onStatusChange]);

  return loaded?.artworks === artworks ? loaded.byArtworkId : null;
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

type ArtworkProps = { artwork: GalleryArtwork; texture: Texture | undefined; onSelect: (artworkId: string) => void };

// Spec 006 FR-013: unlit and without tone mapping, so the image's own colours reach the screen. FR-016: a click on it
// is reported; the room's surfaces have no handler, so a click on them reports nothing.
const Artwork = ({ artwork: { artworkId, center, normal, width, height }, texture, onSelect }: ArtworkProps) => (
  <mesh
    position={[center.x + normal.x * WALL_GAP, center.y + normal.y * WALL_GAP, center.z + normal.z * WALL_GAP]}
    quaternion={turnedToFace(normal)}
    onClick={() => onSelect(artworkId)}
  >
    <planeGeometry args={[width, height]} />
    <meshBasicMaterial map={texture} toneMapped={false} />
  </mesh>
);

type CameraRigProps = {
  template: GalleryTemplate;
  artworks: readonly GalleryArtwork[];
  viewedArtworkId: string | null;
  isMotionReduced: boolean;
  onMovingChange: (isMoving: boolean) => void;
  onStatusChange: (status: GalleryStatus) => void;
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
  isMotionReduced,
  onMovingChange,
  onStatusChange,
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

  useFrame(({ size }) => {
    const running = move.current;
    if (running === null) return;
    const now = performance.now();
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
    onMovingChange(false);
  });

  // Runs before the effect below, so that a new view is reached by a move, never by a jump; with Reduced Motion it
  // ends any move, and the effect below puts the camera in the goal's pose.
  useEffect(() => {
    if (viewedArtworkId === shownArtworkId.current) return;
    shownArtworkId.current = viewedArtworkId;
    if (isMotionReduced) {
      if (move.current !== null) {
        move.current = null;
        onMovingChange(false);
      }
      return;
    }
    move.current = { from: pose.current, startedAt: null };
    onMovingChange(true);
    invalidate();
  }, [viewedArtworkId, isMotionReduced, onMovingChange, invalidate]);

  useEffect(() => {
    if (move.current !== null) return;
    pose.current = placeCamera(camera, viewedPose({ template, artworks, viewedArtworkId, aspect }));
    invalidate();
  }, [camera, aspect, template, artworks, viewedArtworkId, invalidate]);

  // The room is shown once the camera has its first pose: React Three Fiber mounts the canvas's contents only after the
  // canvas has measured itself.
  useEffect(() => {
    onStatusChange(GalleryStatus.Ready);
  }, [onStatusChange]);

  return null;
};

// `artworks` and the callbacks keep their identity from render to render. When `artworks` or `onStatusChange` changes,
// the images load again and "Loading" is reported until they have; when another callback changes, the canvas renders
// again and asks for a frame. Spec 007 FR-006: while `isPaused` the canvas draws nothing, also after a resize; it draws
// again, for the view's shape then, as soon as it is no longer paused.
type GalleryCanvasProps = {
  template: GalleryTemplate;
  artworks: readonly GalleryArtwork[];
  viewedArtworkId: string | null; // null = the whole room
  isMotionReduced: boolean;
  isPaused: boolean;
  onSelect: (artworkId: string) => void;
  onMovingChange: (isMoving: boolean) => void;
  onStatusChange: (status: GalleryStatus) => void;
};

// Spec 006 FR-013, FR-021, FR-022: draws the room and the artworks it is given, shows the view it is told to, reports
// clicks on artworks and whether the camera moves, and draws only when something changes. It decides nothing about
// the exhibition and has no text of its own: the page names it.
const GalleryScene = ({
  template,
  artworks,
  viewedArtworkId,
  isMotionReduced,
  isPaused,
  onSelect,
  onMovingChange,
  onStatusChange,
}: GalleryCanvasProps) => {
  const textures = useGalleryTextures(artworks, onStatusChange);

  if (textures === null) return null;
  return (
    // Measured again only when its size changes: a scroll of the page would otherwise ask for frames.
    <Canvas
      frameloop={isPaused ? "never" : "demand"}
      resize={{ scroll: false }}
      camera={{ fov: template.camera.verticalFovDegrees }}
    >
      <CameraRig
        template={template}
        artworks={artworks}
        viewedArtworkId={viewedArtworkId}
        isMotionReduced={isMotionReduced}
        onMovingChange={onMovingChange}
        onStatusChange={onStatusChange}
      />
      <Room template={template} />
      {artworks.map((artwork) => (
        <Artwork
          key={artwork.artworkId}
          artwork={artwork}
          texture={textures.get(artwork.artworkId)}
          onSelect={onSelect}
        />
      ))}
    </Canvas>
  );
};

// Kept from the page's other renders, because a render of the scene asks for a frame.
export const GalleryCanvas = memo(GalleryScene);
