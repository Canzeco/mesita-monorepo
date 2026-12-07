// THE SYSTEM (MESITA-5825): the Consumer App's choice, i18next +
// react-i18next (the web guest app's, deleted by MESITA-6289), with the console's
// own instance and its own three catalogs (./catalogs.ts, one folder per
// namespace since MESITA-5898). English is the fallback, so a key
// a catalog has not got yet reads in English.
//
// One instance per I18nProvider, never a module-wide one: the server renders
// many owners' pages at once, and a shared instance switched for one would
// switch it for all. Resources are inline and init is synchronous, so the
// first paint is already in the right language.

import { createInstance, type i18n as I18n } from "i18next";
import { initReactI18next } from "react-i18next";
import type { ConsoleLanguage } from "./languages";
import { CONSOLE_CATALOGS } from "./catalogs";

export function createConsoleI18n(lng: ConsoleLanguage): I18n {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    resources: {
      en: { translation: CONSOLE_CATALOGS.en },
      "es-MX": { translation: CONSOLE_CATALOGS["es-MX"] },
      "pt-BR": { translation: CONSOLE_CATALOGS["pt-BR"] },
    },
    lng,
    fallbackLng: "en",
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}
