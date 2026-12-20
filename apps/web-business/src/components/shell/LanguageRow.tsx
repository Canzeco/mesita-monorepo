"use client";

import { SettingsRow } from "@/components/place-manage/SettingsRows";
import { ACCOUNT_LINE } from "./AccountCard";
import { pillClass } from "./PerformanceTabs";
import { useLanguage, useT } from "@/i18n/useT";
import { CONSOLE_LANGUAGES, LANGUAGE_NAMES } from "@/i18n/languages";
import { cn } from "@/lib/utils";

// The console's language (MESITA-5825), one control in two places: a line of
// Account's first card and a row of Organization › Settings. Two buttons,
// English and Español, the one in use dark (Pato, 2026-12-19, MESITA-7471,
// design A; it was a select with "Browser language" first). Until a pick the
// console follows the browser; a pick switches it at once and is kept in a
// cookie on this browser. Hidden while `business_language` is off.
function LanguageSwitch() {
  const t = useT();
  const { language, choose } = useLanguage();
  return (
    <div role="group" aria-label={t("language.title")} className="bg-muted flex w-fit shrink-0 gap-0.5 rounded-full p-1">
      {CONSOLE_LANGUAGES.map((l) => (
        <button key={l} type="button" aria-pressed={l === language} onClick={() => choose(l)} className={cn(pillClass(l === language), "h-9")}>
          {LANGUAGE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}

/** Account's Language line. */
export function LanguageLine() {
  const t = useT();
  const { enabled } = useLanguage();
  if (!enabled) return null;
  return (
    <li className={ACCOUNT_LINE}>
      <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold">{t("language.title")}</span>
      <LanguageSwitch />
    </li>
  );
}

/** Organization › Settings' Language row. */
export function LanguageRow() {
  const t = useT();
  const { enabled } = useLanguage();
  if (!enabled) return null;
  return (
    <SettingsRow label={t("language.title")}>
      <LanguageSwitch />
      <p className="text-muted-foreground mt-2 text-[0.8125rem]">{t("language.about")}</p>
    </SettingsRow>
  );
}
