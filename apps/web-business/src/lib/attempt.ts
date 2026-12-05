import { CONSOLE_CATALOGS } from "@/i18n/catalogs";
import { isConsoleLanguage } from "@/i18n/languages";

/** The "no answer" sentence in the console's active language (MESITA-5832).
 *  attempt() is a plain function with no `t`, and its callers show `error`
 *  as given, so it reads the language I18nProvider writes on <html lang>.
 *  Off the browser, or with any other tag, it is English. */
function noAnswerSentence(): string {
  const tag = typeof document === "undefined" ? "en" : document.documentElement.lang;
  const lang = isConsoleLanguage(tag) ? tag : "en";
  const errors = CONSOLE_CATALOGS[lang].errors as { noAnswer?: string } | undefined;
  return errors?.noAnswer ?? (CONSOLE_CATALOGS.en.errors as { noAnswer: string }).noAnswer;
}

/** A server action that never reached the server (offline, or a deploy landed
 *  under an open tab) rejects instead of answering, which left its screen busy
 *  for good (MESITA-4900). This answers it as a normal failure. It says
 *  nothing about whether the server acted: `code: null` is that "no answer"
 *  (credit-lines.ts keeps the request_id on it). */
export function attempt<T>(call: Promise<T>): Promise<T | { ok: false; error: string; code: null }> {
  return call.catch((e: unknown) => {
    console.error("[business] server action did not answer:", e);
    return { ok: false as const, error: noAnswerSentence(), code: null };
  });
}
