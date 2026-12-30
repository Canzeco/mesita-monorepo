"use client";

import { type ReactNode, useState } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import type { AppTexts } from "@mesita/place-profile/lib/app-texts";
import { createI18n } from "./config";
import type { Language } from "./languages";
import { goTexts } from "./texts";

export function I18nProvider({ language, texts, children }: { language: Language; texts: AppTexts; children: ReactNode }) {
  const [i18n] = useState(() => {
    goTexts.show(texts);
    return createI18n(language);
  });
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}

export function useT() {
  return useTranslation().t;
}
