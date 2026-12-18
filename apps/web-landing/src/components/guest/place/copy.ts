"use client";

import { useT } from "@/i18n/useT";
import en from "@/i18n/locales/en.json";

// THE PLACE SCREENS' OWN WORDS on the web (MESITA-6437): the catalogs'
// `place.page` group (MESITA-7427), so an admin can change them.

export type PlaceCopyKey = keyof typeof en.place.page;
export type PlaceCopy = (key: PlaceCopyKey, values?: Readonly<Record<string, string>>) => string;

/** The place screens' words in the visitor's language. */
export function usePlaceCopy(): PlaceCopy {
  const t = useT();
  return (key, values) => t(`place.page.${key}`, values ?? {});
}
