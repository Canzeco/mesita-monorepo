import i18n from "i18next";
import en from "./locales/en.json";

// SAY (MESITA-5821): the catalog sentence for code outside a component — a
// lib's refusal line, a toast built in a handler — in the language the shell
// set on the shared instance (GuestLanguageProvider switches it). Before
// i18next starts (the server, a unit test) it reads en.json itself, so the
// English stays in one place: the catalog.

type Vars = Record<string, string | number>;

function english(key: string): string | undefined {
  let node: unknown = en;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

function fill(text: string, vars?: Vars): string {
  return vars ? text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text;
}

/** The language say() reads (English before i18next starts), for words that
 *  come from place-profile's own catalog (MESITA-5923). */
export function sayLocale(): string {
  return i18n.isInitialized ? i18n.language : "en";
}

/** The sentence at `key`, with `vars` filled in; the key itself when the
 *  catalog has no such sentence. */
export function say(key: string, vars?: Vars): string {
  if (i18n.isInitialized) return i18n.t(key, vars ?? {}) as string;
  // English's two plural forms, as i18next picks them.
  const count = vars?.count;
  const plural = typeof count === "number" ? english(`${key}_${count === 1 ? "one" : "other"}`) : undefined;
  const text = plural ?? english(key);
  return text === undefined ? key : fill(text, vars);
}

/** A code-to-sentence map whose sentences live in the catalog under `ns`:
 *  `map.card_declined` reads `${ns}.card_declined` in the language of the
 *  moment it is read. A code the catalog lacks reads undefined, as a plain
 *  map's missing key does, so `MAP[code] ?? fallback` keeps working. */
export function sayMap(ns: string, codes: readonly string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const code of codes) {
    Object.defineProperty(map, code, { enumerable: true, get: () => say(`${ns}.${code}`) });
  }
  return map;
}

/** Is there a sentence at `key`? */
export function canSay(key: string): boolean {
  return english(key) !== undefined;
}
