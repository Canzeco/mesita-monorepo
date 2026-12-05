"use client";

import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { LanguageContext, type LanguageState } from "./I18nProvider";

/** The hook a component calls instead of writing the English sentence in
 *  place (MESITA-5825): `const t = useT(); t("account.about")`. It reads the
 *  instance I18nProvider set up in the root layout. Menus, buttons and
 *  product names stay English literals and never come from here. */
export function useT() {
  const { t } = useTranslation();
  return t;
}

/** The active language, the saved choice, the flag and `choose`. */
export function useLanguage(): LanguageState {
  return useContext(LanguageContext);
}
