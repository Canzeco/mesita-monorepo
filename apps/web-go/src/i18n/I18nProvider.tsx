"use client";

import { type ReactNode, useState } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { createI18n } from "./config";
import type { Language } from "./languages";

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  const [i18n] = useState(() => createI18n(language));
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}

export function useT() {
  return useTranslation().t;
}
