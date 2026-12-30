// GO'S LANGUAGES: English and Spanish (Mexico), English the base. A link may
// name one (`?lang=es`, also what the switch at the foot does); proxy.ts keeps
// that choice in a cookie. With none, the browser's language decides, read on
// the server, so the first paint and every sentence after it agree.

export const LANGUAGES = ["en", "es-MX"] as const;
export type Language = (typeof LANGUAGES)[number];

/** The header proxy.ts sets for the page, and the cookie it keeps. */
export const LANGUAGE_HEADER = "x-go-language";
export const LANGUAGE_COOKIE = "go_language";

/** The catalog a tag reads in, or null when no catalog has it. */
export function languageFromTag(tag: string | null | undefined): Language | null {
  const base = (tag ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return base === "es" ? "es-MX" : base === "en" ? "en" : null;
}

/** The browser's first language that has a catalog, else English. */
export function languageOf(acceptLanguage: string | null | undefined): Language {
  const tags = (acceptLanguage ?? "")
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.split(";");
      const q = params.map((p) => p.trim().toLowerCase()).find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { language: languageFromTag(tag), weight: Number.isFinite(weight) ? weight : 0, i };
    })
    .filter((t) => t.language && t.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i);
  return tags[0]?.language ?? "en";
}
