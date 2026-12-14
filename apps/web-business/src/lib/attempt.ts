import { CONSOLE_CATALOGS } from "@/i18n/catalogs";
import { isConsoleLanguage } from "@/i18n/languages";

/** The "no answer" sentence in the console's active language (MESITA-5832).
 *  attempt() is a plain function with no `t`, and its callers show `error`
 *  as given, so it reads the language I18nProvider writes on <html lang>.
 *  Off the browser, or with any other tag, it is English. */
function errorSentence(key: string): string {
  const tag = typeof document === "undefined" ? "en" : document.documentElement.lang;
  const lang = isConsoleLanguage(tag) ? tag : "en";
  const errors = CONSOLE_CATALOGS[lang].errors as Record<string, string> | undefined;
  return errors?.[key] ?? (CONSOLE_CATALOGS.en.errors as Record<string, string>)[key];
}

const noAnswerSentence = () => errorSentence("noAnswer");

/** The Edition checks' refusals (MESITA-6908), by the server's code: a photo
 *  or a text a safety check refused, or could not check. */
const EDITION_REFUSALS: Record<string, string> = {
  photo_refused: "photoRefused",
  photo_check_unavailable: "photoCheckUnavailable",
  text_refused: "textRefused",
  text_check_unavailable: "textCheckUnavailable",
};

/** An Edition refusal says its line in the console's language; every other
 *  answer passes as it came. */
function inConsoleLanguage<T>(answer: T): T {
  const a = answer as { ok?: unknown; code?: unknown } | null;
  if (!a || a.ok !== false || typeof a.code !== "string" || !Object.hasOwn(EDITION_REFUSALS, a.code)) return answer;
  return { ...answer, error: errorSentence(EDITION_REFUSALS[a.code]) };
}

/** A server action that never reached the server (offline, or a deploy landed
 *  under an open tab) rejects instead of answering, which left its screen busy
 *  for good (MESITA-4900). This answers it as a normal failure. It says
 *  nothing about whether the server acted: `code: null` is that "no answer"
 *  (credit-lines.ts keeps the request_id on it). */
export function attempt<T>(call: Promise<T>): Promise<T | { ok: false; error: string; code: null }> {
  return call.then(inConsoleLanguage).catch((e: unknown) => {
    console.error("[business] server action did not answer:", e);
    return { ok: false as const, error: noAnswerSentence(), code: null };
  });
}
