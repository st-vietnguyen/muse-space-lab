import type { Snapshot } from "@musespace/contracts";
import { type PropsWithChildren, useRef } from "react";
import { useTranslation } from "react-i18next";

import { useFocusWhen } from "./useFocusWhen.js";

type ArtworkGridProps = PropsWithChildren<{
  artworks: Snapshot["artworks"];
  shouldTakeFocus: boolean;
  onStartStory: (artworkId: string) => void;
}>;

// Spec 007 FR-012, FR-016: the grid view, a region that lists every artwork in the snapshot's order with its gallery
// image (spec 006 FR-014: the story-size image waits for the story), its title and, when it has a story, Start Story.
// `children` are the page's own controls, in a row before the list. With `shouldTakeFocus` the region takes the keyboard
// focus: FR-013, when it is shown in place of a failed room that had it; FR-021, once the intro is gone.
export const ArtworkGrid = ({ artworks, shouldTakeFocus, onStartStory, children }: ArtworkGridProps) => {
  const { t } = useTranslation();
  const regionRef = useRef<HTMLElement>(null);
  useFocusWhen(regionRef, shouldTakeFocus);

  return (
    <section ref={regionRef} aria-label={t("grid.regionLabel")} tabIndex={-1}>
      {children}
      {artworks.length > 0 ? (
        <ul className="artwork-list">
          {artworks.map((artwork) => (
            <li className="artwork" key={artwork.id}>
              <h2>{artwork.title}</h2>
              <img
                src={artwork.galleryImage.url}
                alt={artwork.title}
                width={artwork.galleryImage.width}
                height={artwork.galleryImage.height}
              />
              {artwork.story ? (
                <button type="button" onClick={() => onStartStory(artwork.id)}>
                  {t("exhibition.startStory")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("grid.empty")}</p>
      )}
    </section>
  );
};
