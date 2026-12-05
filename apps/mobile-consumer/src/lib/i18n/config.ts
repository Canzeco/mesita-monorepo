// THE SYSTEM (MESITA-5148: "pick a translation library, add an es-MX
// catalog, and start with these two labels"). i18next + react-i18next: the
// same isomorphic choice as apps/web-consumer's src/i18n/config.ts, since
// neither Next.js nor Expo/React Native needs a framework-specific i18n
// package for it. This app keeps its own instance and its own catalog
// files — nothing crosses the network boundary between the two apps.
//
// THREE CATALOGS (MESITA-5827): en, es-MX and pt-BR. The instance starts in
// English, the base and the fallback for a missing key. While the
// `guest_language` flag is on, the settings feature's useFollowLanguage
// (mounted once by the root layout) switches it to the guest's language
// (./language.ts): the saved choice, else the phone's, else English.

import i18n, { use as registerI18nextPlugin, init as initI18next } from "i18next";
import { initReactI18next } from "react-i18next";
import { APP_LANGUAGES } from "./language";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import ptBR from "./locales/pt-BR.json";

if (!i18n.isInitialized) {
  // The named exports (not `i18n.use`/`i18n.init`, which eslint-plugin-import
  // misreads as the wrong import, and `use` alone trips react-hooks/rules-of-hooks
  // by name) register the plugin on, then initialize, this same default instance.
  registerI18nextPlugin(initReactI18next);
  void initI18next({
    resources: {
      en: { translation: en },
      "es-MX": { translation: esMX },
      "pt-BR": { translation: ptBR },
    },
    lng: "en",
    fallbackLng: "en",
    supportedLngs: [...APP_LANGUAGES],
    interpolation: { escapeValue: false },
  });
}

export default i18n;
