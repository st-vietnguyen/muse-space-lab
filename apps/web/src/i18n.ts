import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en.json" with { type: "json" };

// Every text of the app itself (spec 004 FR-025, OQ-22): one language today, read from locales/. Initialised at once
// from the imported file: no language detection, no loading over the network, nothing to wait for.
void i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: "en",
  fallbackLng: "en",
  initAsync: false,
  // React escapes what it renders; escaping again would show "&amp;" for "&".
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
});

export default i18n;
