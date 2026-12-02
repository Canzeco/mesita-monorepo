// THE SYSTEM (MESITA-5148: "pick a translation library, add an es-MX
// catalog, and start with these two labels"). i18next + react-i18next:
// isomorphic (no Next-only API), so the same choice also runs unchanged in
// apps/mobile-consumer's Expo app — each app keeps its own small instance
// and its own catalog files, since nothing here is served across the
// network boundary between them.
//
// `lng: "en"` is the active default and stays the default (Pato has only
// asked for the capability, not a switch): every string below renders in
// English exactly as it did before this file existed, for every guest,
// until a locale switch is its own, later change.
"use client";

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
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
