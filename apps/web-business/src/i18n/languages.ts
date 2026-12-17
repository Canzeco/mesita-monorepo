// THE CONSOLE'S LANGUAGES (MESITA-5825; spec L2). Plain functions, no React
// and no Next API. The server decides (./server.ts, from the cookie and
// Accept-Language) and the browser only follows its answer: "Browser
// language" is the server's reading of Accept-Language, never
// navigator.languages, so the first paint and a later switch agree
// (MESITA-5898).
//
// The active language is the owner's saved choice, else the browser's first
// language that has a catalog (es-* is es-MX, en-* is en), else
// English. Portuguese, gone since MESITA-7237, reads English wherever it is
// still said: a browser's list, or a cookie that holds pt-BR. Behind the
// `business_language` flag: off, it is English for everyone and the choice is
// never read.
//
// WHERE THE CHOICE LIVES: a cookie on the console's own domain. A console
// account is an auth user with place_members rows and no profile row to hold
// a setting; a cookie is read on the server for html lang and the first
// paint, and survives sign-out and the next sign-in on the same browser.

import type { PlaceProfileLocale } from "@mesita/place-profile";

export const CONSOLE_LANGUAGES = ["en", "es-MX"] as const;

export type ConsoleLanguage = (typeof CONSOLE_LANGUAGES)[number];

/** The server's answer for one request (./server.ts), handed to the
 *  console's I18nProvider. */
export type ConsoleLanguageAnswer = {
  enabled: boolean;
  /** The active language. */
  language: ConsoleLanguage;
  /** The owner's saved choice; null is "Browser language". */
  choice: ConsoleLanguage | null;
  /** What "Browser language" reads, from this request's Accept-Language: the
   *  one answer for it, so the Language row switching back to Browser
   *  language lands on the language the server would paint. */
  browser: ConsoleLanguage;
};

/** The cookie that holds the owner's choice. Absent means "Browser language". */
export const LANGUAGE_COOKIE = "mesita_business_lang";

/** A year: the choice outlives any session. */
export const LANGUAGE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Each language as it calls itself, the way the Language row lists it. */
export const LANGUAGE_NAMES: Readonly<Record<ConsoleLanguage, string>> = {
  en: "English",
  "es-MX": "Español",
};

/** Whether a value is one of the console's languages (MESITA-5898: the one
 *  guard, so no caller casts). */
export function isConsoleLanguage(value: unknown): value is ConsoleLanguage {
  return CONSOLE_LANGUAGES.some((lang) => lang === value);
}

/** The saved choice, or null for none (or anything that is not a language). */
export function readChoice(value: string | null | undefined): ConsoleLanguage | null {
  if (value === "pt-BR") return "en"; // A choice saved before MESITA-7237.
  return isConsoleLanguage(value) ? value : null;
}

/** The saved choice in a `document.cookie` string, or null. */
export function choiceFromCookieHeader(cookie: string): ConsoleLanguage | null {
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === LANGUAGE_COOKIE) return readChoice(rest.join("="));
  }
  return null;
}

/** The catalog one browser language tag maps to, or null when none does. */
function languageFromTag(tag: string): ConsoleLanguage | null {
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "es") return "es-MX";
  if (base === "en" || base === "pt") return "en";
  return null;
}

/** The browser's first language that has a catalog, else English. */
export function browserLanguage(tags: readonly string[]): ConsoleLanguage {
  for (const tag of tags) {
    const lang = languageFromTag(tag);
    if (lang) return lang;
  }
  return "en";
}

/** An Accept-Language header's tags, highest q first (ties keep their order). */
export function acceptLanguageTags(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { tag: tag.trim(), weight: Number.isFinite(weight) ? weight : 0, i };
    })
    .filter((t) => t.tag && t.tag !== "*" && t.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i)
    .map((t) => t.tag);
}

/** The place screen's own catalog for a console language: place-profile
 *  carries the same two (en, es-MX), so the preview
 *  reads the console's language (MESITA-5898). */
export function placeProfileLocale(lang: ConsoleLanguage): PlaceProfileLocale {
  return lang;
}
