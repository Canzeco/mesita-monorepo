"use client";

import { PlainCard } from "@/components/place-manage/SettingsRows";
import { ACCOUNT_LINE } from "./AccountCard";
import { pillClass } from "@/lib/ui-classes";
import { useLanguage, useT } from "@/i18n/useT";
import { CONSOLE_LANGUAGES, LANGUAGE_NAMES } from "@/i18n/languages";
import { cn } from "@/lib/utils";

// The console's language (MESITA-5825), under Settings on
// Account and nowhere else (MESITA-7535). Two buttons,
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

/** Account › Settings (Pato, 2026-12-20, MESITA-7535): its one line today is
 *  Language, so the section hides with it. */
export function AccountSettings() {
  const t = useT();
  const { enabled } = useLanguage();
  if (!enabled) return null;
  return (
    <PlainCard outside title={t("profile.label.settings")}>
      <div className={cn(ACCOUNT_LINE, "flex-wrap")}>
        <div className="min-w-0 flex-[1_1_14rem]">
          <p className="text-[0.9375rem] font-semibold">{t("language.title")}</p>
          <p className="text-muted-foreground">{t("language.about")}</p>
        </div>
        <LanguageSwitch />
      </div>
    </PlainCard>
  );
}
