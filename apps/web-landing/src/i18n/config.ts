// THE SYSTEM (MESITA-5148), imported from the old guest web (MESITA-6435).
// i18next + react-i18next, the same choice as apps/mobile; each app keeps its
// own small instance and its own catalog files.
//
// TWO CATALOGS (MESITA-5734): en and es-MX. The instance starts in
// English, the base and the fallback for a missing key. The guest web's
// GuestLanguageProvider asks for the visitor's language by name (useT), so
// the server render is already in it.
"use client";

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { APP_LANGUAGES } from "./language";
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
    supportedLngs: [...APP_LANGUAGES],
    interpolation: { escapeValue: false },
    // Outside production, say so when a key is missing or names an object
    // instead of a string (MESITA-7797): six card names once shipped as raw
    // keys with typecheck, lint and tests all green. Production is unchanged.
    ...(process.env.NODE_ENV === "production"
      ? {}
      : {
          saveMissing: true,
          missingKeyHandler: (
            _lngs: readonly string[],
            _ns: string,
            key: string,
          ) => console.warn(`[i18n] missing key: ${key}`),
          returnedObjectHandler: (key: string) => {
            console.warn(`[i18n] key is an object, not a string: ${key}`);
            return key;
          },
        }),
  });
}

export default i18n;
