// The business console's language, as a request body's `lang` names it
// (MESITA-5955; kept apart from the credit questionnaire, which MESITA-7407
// removed). Stripe's pages and the server's own sentences read in it.

export type ConsoleLanguage = "en" | "es-MX";

/** The body's `lang`, read: Spanish for "es" and any "es-*", else English
 *  (an older console sends none, or pt-BR). */
export function consoleLanguage(raw: unknown): ConsoleLanguage {
  if (typeof raw !== "string") return "en";
  const tag = raw.trim().toLowerCase();
  return tag === "es" || tag.startsWith("es-") ? "es-MX" : "en";
}
