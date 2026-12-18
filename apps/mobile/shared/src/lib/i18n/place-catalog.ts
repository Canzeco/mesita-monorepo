import { PLACE_PROFILE_CATALOGS, type PlaceProfileCatalogKey, type PlaceProfileLocale } from "@/generated/shared/i18n/catalog";
import type { AppTexts } from "@/generated/shared/lib/app-texts";

import i18n from "./config";
import { servedPlaceTexts } from "./served-texts";
import { useLocale } from "./useT";

/** The place screen's words (MESITA-5833): the same catalog the web's place
 *  screen reads (packages/place-profile, copied here by sync-shared), so the
 *  phone and the web say one sentence in each language. `{name}` holes are
 *  filled from `values`; a language it lacks reads English. `served` is what an
 *  admin changed (./served-texts.ts): passed in, so the compiled screens see it
 *  change. */
function placeWords(served: AppTexts, locale: string, key: PlaceProfileCatalogKey, values: Record<string, string | number> = {}): string {
  const catalog = PLACE_PROFILE_CATALOGS[locale as PlaceProfileLocale] ?? PLACE_PROFILE_CATALOGS.en;
  const words = served[locale as PlaceProfileLocale]?.[key] ?? catalog[key];
  return words.replace(/\{(\w+)\}/g, (hole, name: string) => (name in values ? String(values[name]) : hole));
}

/** The hook form: `const pt = usePlaceT(); pt("noReviewsTitle")`. */
export function usePlaceT() {
  const locale = useLocale();
  const served = servedPlaceTexts();
  return (key: PlaceProfileCatalogKey, values?: Record<string, string | number>) => placeWords(served, locale, key, values);
}

/** For code outside a component (a list's labels), in the app's language now. */
export function placeWord(key: PlaceProfileCatalogKey, values?: Record<string, string | number>): string {
  return placeWords(servedPlaceTexts(), i18n.language, key, values);
}
