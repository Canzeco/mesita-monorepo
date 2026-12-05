import { cache } from "react";
import { cookies, headers } from "next/headers";
import { flagOn } from "@/lib/identity";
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
  if (!hasSession(jar.getAll().map((c) => c.name))) return ENGLISH;
  if (!(await flagOn("business_language"))) return ENGLISH;
  const choice = readChoice(jar.get(LANGUAGE_COOKIE)?.value);
  const language = choice ?? browserLanguage(acceptLanguageTags((await headers()).get("accept-language")));
  return { enabled: true, language, choice };
});
