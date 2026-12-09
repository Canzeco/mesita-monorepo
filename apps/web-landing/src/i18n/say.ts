import i18n from "i18next";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import ptBR from "./locales/pt-BR.json";

// SAY (MESITA-5821; imported for the guest web by MESITA-6435): the catalog
// sentence for code outside a component — a lib's refusal line, a server
// page's words — in the language the shell set on the shared instance
// (GuestLanguageProvider switches it). Before
// i18next starts (the server, a unit test) it reads the catalog files itself,
// so the words stay in one place: the catalogs.
//
// ONE LANGUAGE FROM THE FIRST FRAME (MESITA-5937): the shared instance only
// follows the guest after the shell's layout effect, so a line said while a
// screen renders (the server HTML, the hydration frame) would read English
// beside a useT() string already in the guest's language. A line said during
// render names its language: `say(key, vars, lng)`, with `lng` from
// useLocale(), or the useSay() hook (./useT.ts). Handlers and toasts, which
// run after the switch, keep the two-argument form.

type Vars = Record<string, string | number>;
type Tree = Record<string, unknown>;

const CATALOGS: Record<string, Tree> = { en, "es-MX": esMX, "pt-BR": ptBR };

function lookup(catalog: Tree | undefined, key: string): string | undefined {
  let node: unknown = catalog;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Tree)[part];
  }
  return typeof node === "string" ? node : undefined;
}

function fill(text: string, vars?: Vars): string {
  return vars ? text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text;
}

/** The sentence in `lng` read from the files, as i18next would pick it: the
 *  plural form the language's rules name, else `_other`, else the bare key;
 *  English for anything the language lacks. */
function fromFiles(key: string, vars: Vars | undefined, lng: string): string | undefined {
  const count = vars?.count;
  for (const lang of lng === "en" ? ["en"] : [lng, "en"]) {
    const catalog = CATALOGS[lang];
    if (!catalog) continue;
    if (typeof count === "number") {
      const form = new Intl.PluralRules(lang).select(count);
      const plural = lookup(catalog, `${key}_${form}`) ?? lookup(catalog, `${key}_other`);
      if (plural !== undefined) return plural;
    }
    const text = lookup(catalog, key);
    if (text !== undefined) return text;
  }
  return undefined;
}

/** The language say() reads: `lng` when the caller names one, else the
 *  shared instance's (English before i18next starts), for words that come
 *  from place-profile's own catalog (MESITA-5923). */
export function sayLocale(lng?: string): string {
  if (lng) return lng;
  return i18n.isInitialized ? i18n.language : "en";
}

/** The sentence at `key`, with `vars` filled in, in `lng` when given (a line
 *  said during render, MESITA-5937), else in the shared instance's language;
 *  the key itself when the catalog has no such sentence. */
export function say(key: string, vars?: Vars, lng?: string): string {
  if (i18n.isInitialized) return i18n.t(key, lng ? { ...vars, lng } : (vars ?? {})) as string;
  const text = fromFiles(key, vars, lng ?? "en");
  return text === undefined ? key : fill(text, vars);
}

/** A code-to-sentence map whose sentences live in the catalog under `ns`:
 *  `map.card_declined` reads `${ns}.card_declined` in the language of the
 *  moment it is read. A code the catalog lacks reads undefined, as a plain
 *  map's missing key does, so `MAP[code] ?? fallback` keeps working. For a
 *  line shown while a screen renders, read `sayCode(ns, code, lng)`. */
export function sayMap(ns: string, codes: readonly string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const code of codes) {
    Object.defineProperty(map, code, { enumerable: true, get: () => say(`${ns}.${code}`) });
  }
  return map;
}

/** One code of a sayMap namespace in `lng`; undefined when the catalog has
 *  no sentence for it, as the map's missing key reads. */
export function sayCode(ns: string, code: string | null | undefined, lng?: string): string | undefined {
  if (!code || !canSay(`${ns}.${code}`)) return undefined;
  return say(`${ns}.${code}`, undefined, lng);
}

/** Is there a sentence at `key`? */
export function canSay(key: string): boolean {
  return lookup(en, key) !== undefined;
}
