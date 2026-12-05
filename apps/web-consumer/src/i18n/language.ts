// WHICH LANGUAGE THE APP READS IN (MESITA-5734; Pato, 2026-12-04, Genesis L2
// point 19: "three languages: English, Spanish and Brazilian Portuguese;
// English is the base. The first language follows the device; the setting
// overrides it").
//
//   1. The guest's saved choice, consumers.locale (MESITA-5707), when there
//      is one.
//   2. Else the browser's first language that has a catalog: en-* is
//      English, es-* is es-MX, pt-* is pt-BR. A French browser that also
//      lists Spanish reads Spanish; one that lists nothing we have reads
//      English.
//   3. Else English, which is also the fallback for any key a catalog lacks.
//
// All of it only while the feature flag `guest_language` is on; off, every
// guest reads English, as before.

/** The catalogs, in the order Settings lists them. The codes are the ones
 *  consumers.locale holds (GUEST_LOCALES on the server). */
export const APP_LANGUAGES = ["en", "es-MX", "pt-BR"] as const;

export type AppLanguage = (typeof APP_LANGUAGES)[number];

/** Each language's name in its own language, so a guest who cannot read the
 *  current one still finds theirs. */
export const LANGUAGE_NAMES: Readonly<Record<AppLanguage, string>> = {
  en: "English",
  "es-MX": "Español",
  "pt-BR": "Português (Brasil)",
};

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
export function acceptLanguage(header: string | null | undefined): AppLanguage | null {
  if (!header) return null;
  const tags = header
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
  return tags.length ? deviceLanguage(tags) : null;
}

/** A locale's catalog family for words kept outside the catalogs (a
 *  server's { en, es, pt } line, a card's own words): es-* reads Spanish,
 *  pt-* Portuguese, anything else English (MESITA-5899). */
export function wordsLanguage(locale: string | null | undefined): "en" | "es" | "pt" {
  const base = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return base === "es" ? "es" : base === "pt" ? "pt" : "en";
}

/** The language the app reads in, from the flag, the saved choice and the
 *  device (null before the browser has been asked). */
export function activeLanguage({
  enabled,
  saved,
  device,
}: {
  enabled: boolean;
  saved: unknown;
  device: AppLanguage | null;
}): AppLanguage {
  if (!enabled) return "en";
  if (isAppLanguage(saved)) return saved;
  return device ?? "en";
}
