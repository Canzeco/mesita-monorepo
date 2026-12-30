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

/** Money, days and the server's own lines, in the page's language. */
export function useWords() {
  const language = useTranslation().i18n.language as Language;
  return {
    usd: (cents: number) => `US$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`,
    /** The day at the place, so the server and the browser say the same one. */
    day: (iso: string, timeZone: string | null) =>
      new Date(iso).toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric", timeZone: timeZone ?? "America/Mexico_City" }),
    pick: (line: Record<Language, string> | null) => line?.[language] ?? null,
  };
}
