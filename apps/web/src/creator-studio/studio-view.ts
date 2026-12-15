import { StudioView } from "../enums/index.js";

/** The creator area's addresses (spec 009 and spec 010, "Assumptions"). */
export const STUDIO_PATH = "/studio";
export const NEW_EXHIBITION_PATH = `${STUDIO_PATH}/new`;
const EXHIBITIONS_PATH = `${STUDIO_PATH}/exhibitions`;

// An editor's address holds a UUID in lower case, as the server gives an exhibition's id (FR-008); any other id is no
// creator page.
const EXHIBITION_PATH = new RegExp(
  `^${EXHIBITIONS_PATH}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$`,
);

const VIEWS_BY_PATH = new Map<string, StudioView.Dashboard | StudioView.NewExhibition>([
  [STUDIO_PATH, StudioView.Dashboard],
  [NEW_EXHIBITION_PATH, StudioView.NewExhibition],
]);

/** A view of the creator area, with the exhibition's id for its editor. */
export type StudioAddress =
  { view: StudioView.Dashboard | StudioView.NewExhibition } | { view: StudioView.Exhibition; exhibitionId: string };

/** The view `pathname` shows, each at exactly its address; undefined for an address that is no creator page. */
export const studioViewOf = (pathname: string): StudioAddress | undefined => {
  const view = VIEWS_BY_PATH.get(pathname);
  if (view !== undefined) return { view };
  const exhibitionId = EXHIBITION_PATH.exec(pathname)?.[1];
  return exhibitionId === undefined ? undefined : { view: StudioView.Exhibition, exhibitionId };
};

/** The address of the editor of the exhibition `id`. */
export const exhibitionPathOf = (id: string) => `${EXHIBITIONS_PATH}/${id}`;
