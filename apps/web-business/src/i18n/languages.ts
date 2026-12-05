// THE CONSOLE'S LANGUAGES (MESITA-5825; spec L2). Plain functions, no React
// and no Next API, so the server (html lang, the first paint) and the
// browser (the Language row) decide the same way.
//
// The active language is the owner's saved choice, else the browser's first
// language that has a catalog (es-* is es-MX, pt-* is pt-BR, en-* is en),
// else English. Behind the `business_language` flag: off, it is English for
// everyone and the choice is never read.
//
// WHERE THE CHOICE LIVES: a cookie on the console's own domain. A console
// account is an auth user with place_members rows and no profile row to hold
// a setting; a cookie is read on the server for html lang and the first
// paint, and survives sign-out and the next sign-in on the same browser.

export const CONSOLE_LANGUAGES = ["en", "es-MX", "pt-BR"] as const;

export type ConsoleLanguage = (typeof CONSOLE_LANGUAGES)[number];

/** The cookie that holds the owner's choice. Absent means "Browser language". */
export const LANGUAGE_COOKIE = "mesita_business_lang";

/** A year: the choice outlives any session. */
export const LANGUAGE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Each language as it calls itself, the way the Language row lists it. */
export const LANGUAGE_NAMES: Readonly<Record<ConsoleLanguage, string>> = {
  en: "English",
  "es-MX": "Español",
  "pt-BR": "Português (Brasil)",
};

/** The saved choice, or null for none (or anything that is not a language). */
export function readChoice(value: string | null | undefined): ConsoleLanguage | null {
  return (CONSOLE_LANGUAGES as readonly string[]).includes(value ?? "") ? (value as ConsoleLanguage) : null;
}

/** The catalog one browser language tag maps to, or null when none does. */
export function languageFromTag(tag: string): ConsoleLanguage | null {
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "es") return "es-MX";
  if (base === "pt") return "pt-BR";
  if (base === "en") return "en";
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
 *  carries en and es-MX, so Portuguese reads its English until it has one. */
export function placeProfileLocale(lang: ConsoleLanguage): "en" | "es-MX" {
  return lang === "es-MX" ? "es-MX" : "en";
}
