"use client";

// THE LOOKUP (MESITA-5148). English is the default: a host app that never
// wraps its tree in PlaceProfileI18nProvider renders every string below in
// English. A host that wraps it passes the guest's language ("es-MX" or
// "pt-BR"; web-consumer's GuestLanguageProvider, MESITA-5734) and gets that
// catalog instead, with no change to this package's component props.

import { createContext, useContext, type ReactNode } from "react";
import { PLACE_PROFILE_CATALOGS, type PlaceProfileCatalogKey, type PlaceProfileLocale } from "./catalog";

export type { PlaceProfileCatalogKey, PlaceProfileLocale } from "./catalog";
export { PLACE_PROFILE_CATALOGS } from "./catalog";

const PlaceProfileLocaleContext = createContext<PlaceProfileLocale>("en");

export function PlaceProfileI18nProvider({ locale, children }: { locale: PlaceProfileLocale; children: ReactNode }) {
  return <PlaceProfileLocaleContext.Provider value={locale}>{children}</PlaceProfileLocaleContext.Provider>;
}

/** The active locale itself, for words that come from the server in both
 *  languages (the checkout's legal lines, MESITA-5655). */
export function usePlaceProfileLocale(): PlaceProfileLocale {
  return useContext(PlaceProfileLocaleContext);
}

/** The hook every component in this package calls instead of writing the
 *  English word in place: `t("pay")` reads the active locale's catalog,
 *  falling back to English for a key a locale hasn't got yet. A sentence
 *  with amounts names them in braces and the caller hands them over:
 *  `t("payGet", { pay: "MX$100", get: "MX$110" })` (MESITA-5650). */
export function usePlaceProfileT(): (key: PlaceProfileCatalogKey, values?: Readonly<Record<string, string>>) => string {
  const locale = useContext(PlaceProfileLocaleContext);
  return (key, values) => {
    const words = PLACE_PROFILE_CATALOGS[locale][key] ?? PLACE_PROFILE_CATALOGS.en[key];
    return values ? words.replace(/\{(\w+)\}/g, (slot, name: string) => values[name] ?? slot) : words;
  };
}
