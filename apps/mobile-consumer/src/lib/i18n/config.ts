// THE SYSTEM (MESITA-5148: "pick a translation library, add an es-MX
// catalog, and start with these two labels"). i18next + react-i18next: the
// same isomorphic choice as apps/web-consumer's src/i18n/config.ts, since
// neither Next.js nor Expo/React Native needs a framework-specific i18n
// package for it. This app keeps its own instance and its own catalog
// files — nothing crosses the network boundary between the two apps.
//
// `lng: "en"` is the active default and stays the default (Pato has only
// asked for the capability, not a switch): every string below renders in
// English exactly as it did before this file existed, for every guest,
// until a locale switch is its own, later change.

import i18n, { use as registerI18nextPlugin, init as initI18next } from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";

if (!i18n.isInitialized) {
  // The named exports (not `i18n.use`/`i18n.init`, which eslint-plugin-import
  // misreads as the wrong import, and `use` alone trips react-hooks/rules-of-hooks
  // by name) register the plugin on, then initialize, this same default instance.
  registerI18nextPlugin(initReactI18next);
  void initI18next({
    resources: {
      en: { translation: en },
      "es-MX": { translation: esMX },
    },
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
}

export default i18n;
