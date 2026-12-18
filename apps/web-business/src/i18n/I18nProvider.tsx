"use client";

// The console's language (MESITA-5825, MESITA-5898).
//
// Two places mount it, and only these two:
//   - the (console) layout, with the server's answer (./server.ts): the first
//     paint is already in the right language, and a new answer (a
//     router.refresh, the flag turned off, another browser's choice) moves
//     the console to it with no reload;
//   - PublicI18n, around the landing and /auth/*, with no answer: those
//     routes stay static, so they paint English and then read the choice
//     saved on this browser.
// The Language row on Account changes it at once through `choose`.
//
// The place screen preview (packages/place-profile) is given the same
// language through its own provider.

import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { PlaceProfileI18nProvider } from "@mesita/place-profile";
import { createConsoleI18n } from "./config";
import {
  choiceFromCookieHeader,
  type ConsoleLanguage,
  type ConsoleLanguageAnswer,
  LANGUAGE_COOKIE,
  LANGUAGE_COOKIE_MAX_AGE,
  placeProfileLocale,
} from "./languages";
import { readWordsWith } from "./word";
import { showTexts, type ConsoleTexts } from "./texts";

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

const ENGLISH: ConsoleLanguageAnswer = { enabled: false, language: "en", choice: null, browser: "en" };

/** The answer as one string, so a new one is noticed by value. */
const answerKey = (a: ConsoleLanguageAnswer) => `${a.enabled}|${a.language}|${a.choice ?? ""}|${a.browser}`;

export function I18nProvider({ answer, texts, children }: { answer: ConsoleLanguageAnswer; texts: ConsoleTexts; children: ReactNode }) {
  // What an admin changed (MESITA-7424), before any child reads a word, on the
  // server and in the browser alike.
  showTexts(texts);
  const [i18n] = useState(() => createConsoleI18n(answer.language));
  // The same words for a list or a lib function, which cannot call useT().
  readWordsWith(i18n.t);
  const [state, setState] = useState(answer);
  const [seen, setSeen] = useState(() => answerKey(answer));

  // A new answer from the server wins over what this page holds: the flag
  // turned off reads English, a choice saved elsewhere reads that choice.
  // Adjusted while rendering (React's "storing information from previous
  // renders"); the catalogs follow in the effect below, which re-renders
  // every useT() reader through react-i18next.
  const key = answerKey(answer);
  if (key !== seen) {
    setSeen(key);
    setState(answer);
  }

  const { enabled, language, choice } = state;

  useEffect(() => {
    if (i18n.language !== language) void i18n.changeLanguage(language);
    document.documentElement.lang = language;
  }, [i18n, language]);

  const choose = useCallback(
    (next: ConsoleLanguage | null) => {
      if (!enabled) return;
      saveChoice(next);
      // "Browser language" is the server's reading of this browser's
      // Accept-Language, the same one the next page load paints.
      setState((s) => ({ ...s, choice: next, language: next ?? s.browser }));
    },
    [enabled],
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

/** The landing's and /auth/*'s provider (MESITA-5898): static routes have no
 *  server answer, so they start in English and then take the choice saved
 *  on this browser, which Account's row writes only while the flag is on. A
 *  browser with no saved choice stays English. */
export function PublicI18n({ texts, children }: { texts: ConsoleTexts; children: ReactNode }) {
  const [answer, setAnswer] = useState(ENGLISH);
  useEffect(() => {
    const saved = choiceFromCookieHeader(document.cookie);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the cookie exists only in the browser; a static page cannot read it while rendering
    if (saved) setAnswer({ enabled: true, language: saved, choice: saved, browser: "en" });
  }, []);
  return <I18nProvider answer={answer} texts={texts}>{children}</I18nProvider>;
}
