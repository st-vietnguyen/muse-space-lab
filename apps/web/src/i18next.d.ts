import type en from "./locales/en.json";

// A key that is not in locales/en.json is a compile error in `t(...)`.
declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: typeof en };
  }
}
