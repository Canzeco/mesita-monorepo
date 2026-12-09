// WHICH LANGUAGE THE GUEST WEB READS IN (MESITA-6435, imported from the old
// guest web's i18n/language.ts, MESITA-5734). The web has no account, so no
// saved choice and no picker: the device decides.
//
//   1. On the server, the request's Accept-Language.
//   2. In the browser, its first language that has a catalog: en-* is
//      English, es-* is es-MX, pt-* is pt-BR. A French browser that also
//      lists Spanish reads Spanish; one that lists nothing we have reads
//      English.
//   3. Else English, which is also the fallback for any key a catalog lacks.

/** The catalogs. The codes are the ones the phone app and consumers.locale
 *  use. */
export const APP_LANGUAGES = ["en", "es-MX", "pt-BR"] as const;

export type AppLanguage = (typeof APP_LANGUAGES)[number];

export function isAppLanguage(value: unknown): value is AppLanguage {
  return (
    typeof value === "string" &&
    (APP_LANGUAGES as readonly string[]).includes(value)
  );
}

/** The first of the browser's languages that has a catalog, else English. */
export function deviceLanguage(languages: readonly string[]): AppLanguage {
  for (const tag of languages) {
    const base = tag.trim().toLowerCase().split(/[-_]/)[0];
    if (base === "en") return "en";
    if (base === "es") return "es-MX";
    if (base === "pt") return "pt-BR";
  }
  return "en";
}

/** The request's Accept-Language as the browser's language list (q-values
 *  ordered), for the server render; null when the header is absent. */
export function acceptLanguage(
  header: string | null | undefined,
): AppLanguage | null {
  if (!header) return null;
  const tags = header
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return {
        tag: tag.trim(),
        weight: Number.isFinite(weight) ? weight : 0,
        i,
      };
    })
    .filter((t) => t.tag && t.tag !== "*" && t.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i)
    .map((t) => t.tag);
  return tags.length ? deviceLanguage(tags) : null;
}

/** A locale's catalog family for words kept outside the catalogs (a
 *  server's { en, es, pt } line): es-* reads Spanish, pt-* Portuguese,
 *  anything else English (MESITA-5899). */
export function wordsLanguage(
  locale: string | null | undefined,
): "en" | "es" | "pt" {
  const base = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return base === "es" ? "es" : base === "pt" ? "pt" : "en";
}
