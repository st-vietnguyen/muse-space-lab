import { studioViewOf } from "./creator-studio/studio-view.js";
import { AppPage } from "./enums/index.js";
import { isTimingCheckPath } from "./timing-check/route.js";

export { STUDIO_PATH } from "./creator-studio/studio-view.js";

/** The address of the sign-in page (spec 009, "Assumptions"). */
export const SIGN_IN_PATH = "/sign-in";

// Each page at exactly its address: the creator area at its views' (spec 010, "Assumptions"); every address that is not
// one of the website's own pages stays with the visitor pages (plan, "The website").
export const pageOf = (pathname: string): AppPage => {
  if (isTimingCheckPath(pathname)) return AppPage.TimingCheck;
  if (pathname === SIGN_IN_PATH) return AppPage.SignIn;
  return studioViewOf(pathname) === undefined ? AppPage.Visitor : AppPage.Studio;
};
