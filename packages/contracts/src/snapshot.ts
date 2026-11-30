// Snapshot format, version 1 (spec 004, plan "Snapshot format"). Types only: the check lives in apps/web.
export type Snapshot<TStory = unknown> = {
  snapshotVersion: 1;
  exhibition: { title: string; lang: string };
  artworks: {
    id: string;
    title: string;
    image: { url: string; width: number; height: number };
    story?: TStory;
  }[];
  assets: Record<string, { url: string }>;
};
