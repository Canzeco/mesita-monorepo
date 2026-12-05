// THE SYSTEM (MESITA-5825): the Consumer App's choice, i18next +
// react-i18next (apps/web-consumer/src/i18n/config.ts), with the console's
// own instance and its own three catalogs. English is the fallback, so a key
// a catalog has not got yet reads in English.
//
// One instance per I18nProvider, never a module-wide one: the server renders
// many owners' pages at once, and a shared instance switched for one would
// switch it for all. Resources are inline and init is synchronous, so the
// first paint is already in the right language.

import { createInstance, type i18n as I18n } from "i18next";
import { initReactI18next } from "react-i18next";
import type { ConsoleLanguage } from "./languages";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import ptBR from "./locales/pt-BR.json";

export function createConsoleI18n(lng: ConsoleLanguage): I18n {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    resources: {
      en: { translation: en },
      "es-MX": { translation: esMX },
      "pt-BR": { translation: ptBR },
    },
    lng,
    fallbackLng: "en",
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}
