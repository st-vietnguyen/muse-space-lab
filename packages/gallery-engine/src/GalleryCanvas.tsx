import { type GalleryTemplate, type HungArtwork, overviewPose, type Point3 } from "@musespace/gallery-layout";
import { Canvas, useThree } from "@react-three/fiber";
import { memo, useEffect, useState } from "react";
import { Quaternion, type Texture, TextureLoader, Vector3 } from "three";

import { GalleryStatus } from "./enums/index.js";

export type GalleryArtwork = HungArtwork & { imageUrl: string };

type LoadedTextures = { artworks: readonly GalleryArtwork[]; byArtworkId: ReadonlyMap<string, Texture> };

// How far an artwork hangs in front of its wall, in metres, so that the two never draw into each other.
const WALL_GAP = 0.01;
// A room's light intensity counts 1 as the light that shows a surface facing it in the surface's own colour; Three.js
// divides diffuse light by π.
const LIGHT_UNIT = Math.PI;
// A plane faces along +z before it is turned.
const PLANE_FACING = new Vector3(0, 0, 1);

const turnedToFace = ({ x, y, z }: Point3): Quaternion =>
  new Quaternion().setFromUnitVectors(PLANE_FACING, new Vector3(x, y, z));

// Spec 006 FR-015: every gallery image is loaded before the room is shown; one failure fails the room. The textures
// are disposed when the artworks change or the view leaves the page: React Three Fiber does not dispose them.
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
        onStatusChange(GalleryStatus.Ready);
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

type ArtworkProps = { artwork: GalleryArtwork; texture: Texture | undefined };

// Spec 006 FR-013: unlit and without tone mapping, so the image's own colours reach the screen.
const Artwork = ({ artwork: { center, normal, width, height }, texture }: ArtworkProps) => (
  <mesh
    position={[center.x + normal.x * WALL_GAP, center.y + normal.y * WALL_GAP, center.z + normal.z * WALL_GAP]}
    quaternion={turnedToFace(normal)}
  >
    <planeGeometry args={[width, height]} />
    <meshBasicMaterial map={texture} toneMapped={false} />
  </mesh>
);

type OverviewCameraProps = { template: GalleryTemplate };

// Spec 006 FR-008, FR-020: the camera takes the overview's pose for the view's shape, again after every resize.
const OverviewCamera = ({ template }: OverviewCameraProps) => {
  const camera = useThree((state) => state.camera);
  const aspect = useThree((state) => state.size.width / state.size.height);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    const { position, target } = overviewPose(template, aspect);
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(target.x, target.y, target.z);
    invalidate();
  }, [camera, aspect, template, invalidate]);

  return null;
};

type GalleryCanvasProps = {
  template: GalleryTemplate;
  artworks: readonly GalleryArtwork[];
  onStatusChange: (status: GalleryStatus) => void;
};

// Spec 006 FR-013, FR-021, FR-022: draws the room and the artworks it is given, and only when something changes.
// It decides nothing about the exhibition and has no text of its own: the page names it. Kept from the page's other
// renders, because a render of the scene asks for a frame.
export const GalleryCanvas = memo(({ template, artworks, onStatusChange }: GalleryCanvasProps) => {
  const textures = useGalleryTextures(artworks, onStatusChange);

  if (textures === null) return null;
  return (
    // Measured again only when its size changes: a scroll of the page would otherwise ask for frames.
    <Canvas frameloop="demand" resize={{ scroll: false }} camera={{ fov: template.camera.verticalFovDegrees }}>
      <OverviewCamera template={template} />
      <Room template={template} />
      {artworks.map((artwork) => (
        <Artwork key={artwork.artworkId} artwork={artwork} texture={textures.get(artwork.artworkId)} />
      ))}
    </Canvas>
  );
});
