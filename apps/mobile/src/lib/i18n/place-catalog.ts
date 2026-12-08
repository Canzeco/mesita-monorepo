import { PLACE_PROFILE_CATALOGS, type PlaceProfileCatalogKey, type PlaceProfileLocale } from "@/generated/shared/i18n/catalog";

import { useLocale } from "./useT";

/** The place screen's words (MESITA-5833): the same catalog the web's place
 *  screen reads (packages/place-profile, copied here by sync-shared), so the
 *  phone and the web say one sentence in each language. `{name}` holes are
 *  filled from `values`; a language it lacks reads English. */
export function placeWords(locale: string, key: PlaceProfileCatalogKey, values: Record<string, string | number> = {}): string {
  const catalog = PLACE_PROFILE_CATALOGS[locale as PlaceProfileLocale] ?? PLACE_PROFILE_CATALOGS.en;
  return catalog[key].replace(/\{(\w+)\}/g, (hole, name: string) => (name in values ? String(values[name]) : hole));
}

/** The hook form: `const pt = usePlaceT(); pt("noReviewsTitle")`. */
export function usePlaceT() {
  const locale = useLocale();
  return (key: PlaceProfileCatalogKey, values?: Record<string, string | number>) => placeWords(locale, key, values);
}
