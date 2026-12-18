"use client";

import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { LanguageContext, type LanguageState } from "./I18nProvider";

/** The hook a component calls instead of writing the English sentence in
 *  place (MESITA-5825): `const t = useT(); t("account.about")`. It reads the
 *  instance I18nProvider set up. Menus, buttons and product names come from
 *  here too, each page's `label` group (MESITA-7426): the same English word in
 *  both languages. Code outside a component reads ./word.ts. */
export function useT() {
  const { t } = useTranslation();
  return t;
}

/** The active language, the saved choice, the flag and `choose`. */
export function useLanguage(): LanguageState {
  return useContext(LanguageContext);
}
