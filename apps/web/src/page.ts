import { AppPage } from "./enums/index.js";
import { isTimingCheckPath } from "./timing-check/route.js";

/** The addresses of the sign-in page and the creator area (spec 009, "Assumptions"). */
export const SIGN_IN_PATH = "/sign-in";
export const STUDIO_PATH = "/studio";

// Each page at exactly its address; every address that is not one of the website's own pages stays with the visitor
// pages (plan, "The website").
const PAGES_BY_PATH = new Map([
  [SIGN_IN_PATH, AppPage.SignIn],
  [STUDIO_PATH, AppPage.Studio],
]);

export const pageOf = (pathname: string): AppPage =>
  isTimingCheckPath(pathname) ? AppPage.TimingCheck : (PAGES_BY_PATH.get(pathname) ?? AppPage.Visitor);
