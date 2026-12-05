"use client";

import { Card } from "@/components/shell/Page";
import { useLanguage, useT } from "@/i18n/useT";
import { CONSOLE_LANGUAGES, LANGUAGE_NAMES, readChoice } from "@/i18n/languages";

const BROWSER = "browser";

// Account's Language row (MESITA-5825): Browser language, English, Español,
// Português (Brasil). A pick switches the console at once and is kept in a
// cookie on this browser. Hidden while `business_language` is off.
export function LanguageRow() {
  const t = useT();
  const { enabled, choice, choose } = useLanguage();
  if (!enabled) return null;
  return (
    <Card className="flex flex-col gap-3">
      <div>
        <label htmlFor="console-language" className="font-semibold">
          {t("language.title")}
        </label>
        <p className="text-muted-foreground text-sm">{t("language.about")}</p>
      </div>
      <select
        id="console-language"
        className="border-border bg-card h-10 w-full max-w-xs rounded-lg border px-3 text-sm"
        value={choice ?? BROWSER}
        // "browser" is no language, so readChoice answers null: Browser
        // language (MESITA-5898: the guard, no cast).
        onChange={(e) => choose(readChoice(e.target.value))}
      >
        <option value={BROWSER}>{t("language.browser")}</option>
        {CONSOLE_LANGUAGES.map((lang) => (
          <option key={lang} value={lang} lang={lang}>
            {LANGUAGE_NAMES[lang]}
          </option>
        ))}
      </select>
    </Card>
  );
}
