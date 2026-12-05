import { cache } from "react";
import { cookies, headers } from "next/headers";
import type { TFunction } from "i18next";
import { flagOn } from "@/lib/identity";
import { createConsoleI18n } from "./config";
import { acceptLanguageTags, browserLanguage, type ConsoleLanguage, LANGUAGE_COOKIE, readChoice } from "./languages";

export type ConsoleLanguageAnswer = {
  enabled: boolean;
  language: ConsoleLanguage;
  choice: ConsoleLanguage | null;
};

const ENGLISH: ConsoleLanguageAnswer = { enabled: false, language: "en", choice: null };

/** Whether this request carries a Supabase session cookie at all. Without
 *  one there is no identity to ask for the flag, so the page is English
 *  with no Edge Function call (the landing, the auth routes). */
function hasSession(names: string[]): boolean {
  return names.some((n) => n.startsWith("sb-") && n.includes("-auth-token"));
}

/** The request's language (MESITA-5825), once per request: English unless
 *  the server says `business_language` is on; then the saved choice, else
 *  the browser's first language with a catalog, else English. */
export const getConsoleLanguage = cache(async (): Promise<ConsoleLanguageAnswer> => {
  const jar = await cookies();
  if (!hasSession(jar.getAll().map((c) => c.name))) {
    // Signed out (the sign-in page, MESITA-5769): there is no identity to
    // ask for the flag, but a choice saved on this browser was saved while
    // the flag was on (Account's row only writes it then), so it still holds
    // after a sign-out. No cookie, English.
    const saved = readChoice(jar.get(LANGUAGE_COOKIE)?.value);
    return saved ? { enabled: true, language: saved, choice: saved } : ENGLISH;
  }
  if (!(await flagOn("business_language"))) return ENGLISH;
  const choice = readChoice(jar.get(LANGUAGE_COOKIE)?.value);
  const language = choice ?? browserLanguage(acceptLanguageTags((await headers()).get("accept-language")));
  return { enabled: true, language, choice };
});

/** The catalogs' `t` for a server component (MESITA-5769), in the request's
 *  language: the same catalogs the client provider reads, so a server page
 *  and its client children say the same sentence. */
export const getServerT = cache(async (): Promise<TFunction> => {
  const { language } = await getConsoleLanguage();
  return createConsoleI18n(language).t;
});
