"use client";

// The console's language for every page under the root layout (MESITA-5825).
// The server decides the first language (./server.ts) and hands it here, so
// the first paint and html lang agree; the Language row on Account changes
// it at once through `choose`, with no reload.
//
// The place screen preview (packages/place-profile) is given the same
// language through its own provider.

import { createContext, useCallback, useMemo, useState, type ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { PlaceProfileI18nProvider } from "@mesita/place-profile";
import { createConsoleI18n } from "./config";
import {
  browserLanguage,
  type ConsoleLanguage,
  LANGUAGE_COOKIE,
  LANGUAGE_COOKIE_MAX_AGE,
  placeProfileLocale,
} from "./languages";

export type LanguageState = {
  /** The `business_language` flag, as the server answered. Off, the console
   *  is English and the Language row is hidden. */
  enabled: boolean;
  /** The active language. */
  language: ConsoleLanguage;
  /** The owner's saved choice; null is "Browser language". */
  choice: ConsoleLanguage | null;
  /** Save a choice (null: follow the browser) and switch to it at once. */
  choose: (choice: ConsoleLanguage | null) => void;
};

export const LanguageContext = createContext<LanguageState>({
  enabled: false,
  language: "en",
  choice: null,
  choose: () => {},
});

/** Writes or clears the choice cookie on the console's own domain. */
function saveChoice(choice: ConsoleLanguage | null) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = choice
    ? `${LANGUAGE_COOKIE}=${choice}; Path=/; Max-Age=${LANGUAGE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
    : `${LANGUAGE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

export function I18nProvider({
  enabled,
  language: first,
  choice: firstChoice,
  children,
}: {
  enabled: boolean;
  language: ConsoleLanguage;
  choice: ConsoleLanguage | null;
  children: ReactNode;
}) {
  const [i18n] = useState(() => createConsoleI18n(enabled ? first : "en"));
  const [language, setLanguage] = useState<ConsoleLanguage>(enabled ? first : "en");
  const [choice, setChoice] = useState<ConsoleLanguage | null>(enabled ? firstChoice : null);

  const choose = useCallback(
    (next: ConsoleLanguage | null) => {
      if (!enabled) return;
      saveChoice(next);
      const lang = next ?? browserLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]);
      setChoice(next);
      setLanguage(lang);
      void i18n.changeLanguage(lang);
      document.documentElement.lang = lang;
    },
    [enabled, i18n],
  );

  const value = useMemo(() => ({ enabled, language, choice, choose }), [enabled, language, choice, choose]);

  return (
    <LanguageContext.Provider value={value}>
      <I18nextProvider i18n={i18n}>
        <PlaceProfileI18nProvider locale={placeProfileLocale(language)}>{children}</PlaceProfileI18nProvider>
      </I18nextProvider>
    </LanguageContext.Provider>
  );
}
