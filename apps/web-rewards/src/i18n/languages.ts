// THE CARD PAGE'S LANGUAGES: English and Spanish (Mexico), English the base.
// The language is the browser's, read from the request's Accept-Language, so
// the first paint and every sentence after it agree. There is no setting.
//
// Buttons and product names stay English in every language
// (docs/languages/glossary.md); what explains is translated.

export const LANGUAGES = ["en", "es-MX"] as const;
export type Language = (typeof LANGUAGES)[number];

/** The browser's first language that has a catalog, else English. */
export function languageOf(acceptLanguage: string | null | undefined): Language {
  const tags = (acceptLanguage ?? "")
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { base: tag.trim().split(/[-_]/)[0], weight: Number.isFinite(weight) ? weight : 0, i };
    })
    .filter((t) => t.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i);
  const first = tags.find((t) => t.base === "es" || t.base === "en");
  return first?.base === "es" ? "es-MX" : "en";
}
