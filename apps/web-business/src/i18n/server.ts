import { cache } from "react";
import { cookies, headers } from "next/headers";
import type { TFunction } from "i18next";
import { flagOn } from "@/lib/identity";
import { createConsoleI18n } from "./config";
import { consoleTexts } from "./server-texts";
import { readWordsWith } from "./word";
import { acceptLanguageTags, browserLanguage, type ConsoleLanguageAnswer, LANGUAGE_COOKIE, readChoice } from "./languages";

// Read only under the (console) layout and its pages (MESITA-5898): it reads
// cookies and asks business-identity-get for the flag, so a public route
// that called it would render on every request. The landing and /auth/*
// read the saved choice in the browser instead (PublicI18n).

/** The request's language (MESITA-5825), once per request: English unless
 *  the server says `business_language` is on; then the saved choice, else
 *  the browser's first language with a catalog, else English. */
export const getConsoleLanguage = cache(async (): Promise<ConsoleLanguageAnswer> => {
  const [jar, head, on] = await Promise.all([cookies(), headers(), flagOn("business_language")]);
  const browser = browserLanguage(acceptLanguageTags(head.get("accept-language")));
  if (!on) return { enabled: false, language: "en", choice: null, browser };
  const choice = readChoice(jar.get(LANGUAGE_COOKIE)?.value);
  return { enabled: true, language: choice ?? browser, choice, browser };
});

/** The catalogs' `t` for a server component (MESITA-5769), in the request's
 *  language: the same catalogs the client provider reads, so a server page
 *  and its client children say the same sentence. */
export const getServerT = cache(async (): Promise<TFunction> => {
  const [{ language }] = await Promise.all([getConsoleLanguage(), consoleTexts()]);
  const { t } = createConsoleI18n(language);
  readWordsWith(t);
  return t;
});
