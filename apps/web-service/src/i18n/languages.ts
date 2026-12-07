// THE WAITER PAGE'S LANGUAGES (MESITA-5845; Genesis L2). English, Spanish
// (Mexico) and Portuguese (Brazil), English the base. Plain functions, no
// React and no Next API.
//
// The language follows the browser and nothing else: the page has no
// account, so there is no setting. The server reads it from the request's
// Accept-Language (the layout), so the first paint, html lang and every
// sentence after it agree. The browser's first language that has a catalog
// wins (es-* is es-MX, pt-* is pt-BR, en-* is en); none, English.
//
// Only explanations and longer text are translated: buttons, the step bar,
// the product names and the ticket statuses stay English in every language
// (assets/i18n/glossary.json, held by deno task check-glossary).

export const WAITER_LANGUAGES = ["en", "es-MX", "pt-BR"] as const;

export type WaiterLanguage = (typeof WAITER_LANGUAGES)[number];

/** The catalog one browser language tag maps to, or null when none does. */
export function languageFromTag(tag: string): WaiterLanguage | null {
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "es") return "es-MX";
  if (base === "pt") return "pt-BR";
  if (base === "en") return "en";
  return null;
}

/** The browser's first language that has a catalog, else English. */
export function browserLanguage(tags: readonly string[]): WaiterLanguage {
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
