import { StudioView } from "../enums/index.js";

/** The creator area's addresses (spec 009, spec 010, spec 011 and spec 012, "Assumptions"). */
export const STUDIO_PATH = "/studio";
export const NEW_EXHIBITION_PATH = `${STUDIO_PATH}/new`;
export const IMAGES_PATH = `${STUDIO_PATH}/images`;
export const AUDIO_PATH = `${STUDIO_PATH}/audio`;
const EXHIBITIONS_PATH = `${STUDIO_PATH}/exhibitions`;

// An editor's address holds a UUID in lower case, as the server gives an exhibition's id (FR-008); any other id is no
// creator page.
const EXHIBITION_PATH = new RegExp(
  `^${EXHIBITIONS_PATH}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$`,
);

/** The views whose address holds nothing but the view. */
type PlainStudioView = Exclude<StudioView, StudioView.Exhibition>;

const VIEWS_BY_PATH = new Map<string, PlainStudioView>([
  [STUDIO_PATH, StudioView.Dashboard],
  [NEW_EXHIBITION_PATH, StudioView.NewExhibition],
  [IMAGES_PATH, StudioView.Images],
  [AUDIO_PATH, StudioView.Audio],
]);

/** A view of the creator area, with the exhibition's id for its editor. */
export type StudioAddress = { view: PlainStudioView } | { view: StudioView.Exhibition; exhibitionId: string };

/** The view `pathname` shows, each at exactly its address; undefined for an address that is no creator page. */
export const studioViewOf = (pathname: string): StudioAddress | undefined => {
  const view = VIEWS_BY_PATH.get(pathname);
  if (view !== undefined) return { view };
  const exhibitionId = EXHIBITION_PATH.exec(pathname)?.[1];
  return exhibitionId === undefined ? undefined : { view: StudioView.Exhibition, exhibitionId };
};

/** The address of the editor of the exhibition `id`. */
export const exhibitionPathOf = (id: string) => `${EXHIBITIONS_PATH}/${id}`;
