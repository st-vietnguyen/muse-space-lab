import { findTemplate, type GalleryTemplate } from "../../packages/gallery-layout/src/index.js";

// The room minimal@1, for tests that need it to exist.
export function minimal(): GalleryTemplate {
  const template = findTemplate("minimal", 1);
  if (template === undefined) throw new Error("The room minimal@1 is missing");
  return template;
}
