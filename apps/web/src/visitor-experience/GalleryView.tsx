import type { Snapshot } from "@musespace/contracts";
import { canUseWebGl, GalleryCanvas, GalleryStatus } from "@musespace/gallery-engine";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { sceneOf } from "./snapshot.js";

const STATUS_KEYS = {
  [GalleryStatus.Loading]: "gallery.loading",
  [GalleryStatus.Ready]: "gallery.wholeRoom",
  [GalleryStatus.Failed]: "gallery.cannotBeShown",
} as const satisfies Record<GalleryStatus, string>;

type GalleryViewProps = {
  snapshot: Snapshot;
};

// Spec 006 FR-013, FR-015: the exhibition's room, or a message instead of it while it loads or when it cannot be
// drawn.
export const GalleryView = ({ snapshot }: GalleryViewProps) => {
  const { t } = useTranslation();
  const [isWebGlUsable] = useState(canUseWebGl);
  const [engineStatus, setEngineStatus] = useState(GalleryStatus.Loading);
  // Kept from render to render: the canvas loads its images again when it is given other artworks.
  const scene = useMemo(() => sceneOf(snapshot), [snapshot]);
  const status = scene !== null && isWebGlUsable ? engineStatus : GalleryStatus.Failed;

  return (
    <section className="gallery" aria-label={t("gallery.name")}>
      {scene !== null && status !== GalleryStatus.Failed ? (
        <div className="gallery-stage">
          <GalleryCanvas template={scene.template} artworks={scene.artworks} onStatusChange={setEngineStatus} />
        </div>
      ) : null}
      <p role="status">{t(STATUS_KEYS[status])}</p>
    </section>
  );
};
