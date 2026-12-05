// WHICH LANGUAGE THE PHONE APP READS IN (MESITA-5827, the phone's twin of the
// web's MESITA-5734; Pato, 2026-12-04, Genesis L2 point 19: "The first
// language follows the device; the setting overrides it").
//
//   1. The guest's saved choice, consumers.locale (MESITA-5707).
//   2. Else the phone's first language that has a catalog, in the order the
//      phone's settings list them (expo-localization's getLocales): en-* is
//      English, es-* is es-MX, pt-* is pt-BR. A phone in French that also
//      lists Spanish reads Spanish.
//   3. Else English, also the fallback for any key a catalog lacks.
//
// Only while the `guest_language` flag is on; off, every guest reads English.

/** The catalogs, in the order Settings lists them: the codes
 *  consumers.locale holds. */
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
  return typeof value === "string" && (APP_LANGUAGES as readonly string[]).includes(value);
}

/** The first of the phone's language tags that has a catalog, else English. */
export function deviceLanguage(tags: readonly (string | null | undefined)[]): AppLanguage {
  for (const tag of tags) {
    const base = (tag ?? "").trim().toLowerCase().split(/[-_]/)[0];
    if (base === "en") return "en";
    if (base === "es") return "es-MX";
    if (base === "pt") return "pt-BR";
  }
  return "en";
}

/** The language the app reads in, from the flag, the saved choice and the phone's. */
export function activeLanguage({ enabled, saved, device }: { enabled: boolean; saved: unknown; device: AppLanguage }): AppLanguage {
  if (!enabled) return "en";
  if (isAppLanguage(saved)) return saved;
  return device;
}
