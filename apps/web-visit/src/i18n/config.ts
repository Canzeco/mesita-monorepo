// THE SYSTEM (MESITA-5845): the Business Console's choice (MESITA-5825),
// i18next + react-i18next, with the waiter page's own instance and its three
// catalogs (./locales). English is the fallback, so a key a catalog has not
// got reads in English, never as the key's name.
//
// One instance per provider, never a module-wide one: the server renders
// many waiters' pages at once, and a shared instance switched for one would
// switch it for all. Resources are inline and init is synchronous, so the
// first paint is already in the right language.

import { createInstance, type i18n as I18n, type TFunction } from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import ptBR from "./locales/pt-BR.json";
import type { WaiterLanguage } from "./languages";

export const WAITER_CATALOGS = { en, "es-MX": esMX, "pt-BR": ptBR } as const;

export function createWaiterI18n(lng: WaiterLanguage): I18n {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    resources: {
      en: { translation: WAITER_CATALOGS.en },
      "es-MX": { translation: WAITER_CATALOGS["es-MX"] },
      "pt-BR": { translation: WAITER_CATALOGS["pt-BR"] },
    },
    lng,
    fallbackLng: "en",
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}

/** The English catalog's `t`, for a plain function that builds a sentence:
 *  it takes the caller's `t` (useT() in a component) and defaults to this
 *  one, so a test or a caller with no language reads the same catalog. */
export const EN_T: TFunction = createWaiterI18n("en").t;
