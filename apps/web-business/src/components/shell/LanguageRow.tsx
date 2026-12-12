"use client";

import { SettingsRow } from "@/components/place-manage/SettingsRows";
import { PillSelect } from "./PerformanceTabs";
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
    <SettingsRow label={t("language.title")}>
      <PillSelect
        label={t("language.title")}
        className="max-w-64"
        value={choice ?? BROWSER}
        options={[[BROWSER, t("language.browser")], ...CONSOLE_LANGUAGES.map((l): [string, string] => [l, LANGUAGE_NAMES[l]])]}
        // "browser" is no language, so readChoice answers null: Browser
        // language (MESITA-5898: the guard, no cast).
        onPick={(v) => choose(readChoice(v))}
      />
      <p className="text-muted-foreground mt-2 text-[0.8125rem]">{t("language.about")}</p>
    </SettingsRow>
  );
}
