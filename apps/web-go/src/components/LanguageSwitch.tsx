"use client";

import { useT } from "@/i18n/I18nProvider";
import type { Language } from "@/i18n/languages";

const NAMES: Record<Language, string> = { en: "English", "es-MX": "Español" };

/** Loads this same address in the other language; proxy.ts keeps the choice.
 *  What follows the # (a pass, a key) stays out of the server's sight. */
export function LanguageSwitch({ language }: { language: Language }) {
  const t = useT();
  const other: Language = language === "en" ? "es-MX" : "en";
  const change = () => {
    const url = new URL(window.location.href);
    url.searchParams.set("lang", other === "en" ? "en" : "es");
    // `replace` to the same path with a hash would only move the hash.
    url.hash = "";
    window.location.replace(url);
  };
  return (
    <button type="button" className="quiet" lang={other} aria-label={`${t("language.label")}: ${NAMES[other]}`} onClick={change}>
      {NAMES[other]}
    </button>
  );
}
