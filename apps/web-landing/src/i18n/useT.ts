"use client";

import "./config";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useGuestLanguage } from "./GuestLanguageProvider";

/** The hook a component calls instead of writing the English word in
 *  place (MESITA-5148): `const t = useT(); t("guest.nav.home")`. Importing
 *  "./config" here guarantees i18next is initialized before any component
 *  reads it.
 *
 *  The strings are asked for in the visitor's language by name
 *  (MESITA-5899): the server render and the first paint already read it,
 *  with no English frame before an effect switches. */
export function useT() {
  const { active } = useGuestLanguage();
  const options = useMemo(() => ({ lng: active }), [active]);
  const { t } = useTranslation(undefined, options);
  return t;
}

/** The active language ("en", "es-MX", "pt-BR"), for dates and numbers. */
export function useLocale(): string {
  return useGuestLanguage().active;
}
