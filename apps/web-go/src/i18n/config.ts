import { createInstance, type i18n as I18n } from "i18next";
import { initReactI18next } from "react-i18next";
import type { Language } from "./languages";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";

export const GO_CATALOGS = { en, "es-MX": esMX } as const;

// One instance per page, never a shared one: the server draws many people's
// pages at once. Init is synchronous, so the first paint has its words.
export function createI18n(lng: Language): I18n {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    resources: { en: { translation: GO_CATALOGS.en }, "es-MX": { translation: GO_CATALOGS["es-MX"] } },
    lng,
    fallbackLng: "en",
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}
