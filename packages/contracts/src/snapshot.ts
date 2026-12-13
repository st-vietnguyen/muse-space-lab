// Snapshot format, version 1 (spec 004, plan "Snapshot format"; spec 006 adds the room). Types only: the check lives in apps/web.
export type Snapshot<TStory = unknown> = {
  snapshotVersion: 1;
  // Spec 007 FR-023: the description is optional.
  exhibition: { title: string; lang: string; description?: string };
  // The gallery template the artworks hang in.
  template: { id: string; version: number };
  artworks: {
    id: string;
    title: string;
    // The template's slot the artwork hangs in.
    slotId: string;
    // The story-size image.
    image: { url: string; width: number; height: number };
    // The image the room and the list show; long edge at most 2048 px.
    galleryImage: { url: string; width: number; height: number };
    story?: TStory;
  }[];
  assets: Record<string, { url: string }>;
};
