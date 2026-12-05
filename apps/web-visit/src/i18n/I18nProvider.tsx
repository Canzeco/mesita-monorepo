"use client";

// The waiter page's language (MESITA-5845), mounted once by the root layout
// with the server's reading of the browser's language. There is no setting:
// the page has no account.

import { useState, type ReactNode } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { createWaiterI18n } from "./config";
import type { WaiterLanguage } from "./languages";

export function I18nProvider({ language, children }: { language: WaiterLanguage; children: ReactNode }) {
  const [i18n] = useState(() => createWaiterI18n(language));
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}

/** The catalogs' `t` in the waiter's language: `const t = useT(); t("guest.title")`. */
export function useT() {
  return useTranslation().t;
}
