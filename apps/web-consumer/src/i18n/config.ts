// THE SYSTEM (MESITA-5148: "pick a translation library, add an es-MX
// catalog, and start with these two labels"). i18next + react-i18next:
// isomorphic (no Next-only API), so the same choice also runs unchanged in
// apps/mobile-consumer's Expo app — each app keeps its own small instance
// and its own catalog files, since nothing here is served across the
// network boundary between them.
//
// THREE CATALOGS (MESITA-5734): en, es-MX and pt-BR. Every instance starts
// in English, the base and the fallback for a missing key, and the server
// render stays English (this instance is shared by every request there).
// In the browser the shell's GuestLanguageProvider switches it to the
// guest's language (./language.ts) while the `guest_language` flag is on.
"use client";

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { APP_LANGUAGES } from "./language";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import ptBR from "./locales/pt-BR.json";

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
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
