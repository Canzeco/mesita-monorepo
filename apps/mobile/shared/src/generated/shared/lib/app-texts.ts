// THE TEXTS THE BACKEND SERVES (MESITA-7422, docs/languages/backend-texts.md):
// what every app does with the answer of consumer-texts-get or
// business-texts-get. An app carries its catalogs, so it always has words; the
// answer only changes some of them. Here: which ones, and how to show them
// (`liveTexts`), and how a server keeps the last answer so a slow backend never
// holds a page (`textsKeeper`).

import { PLACE_PROFILE_CATALOGS } from "../i18n/catalog";

export type TextLanguage = "en" | "es-MX";
/** Flat texts, `pay.payBill` → the sentence. */
type FlatTexts = Readonly<Record<string, string>>;
export type AppTexts = Readonly<Record<TextLanguage, FlatTexts>>;

const LANGUAGES: readonly TextLanguage[] = ["en", "es-MX"];
export const NO_TEXTS: AppTexts = { en: {}, "es-MX": {} };

/** A catalog file, nested by section, as flat texts. */
function flatTexts(tree: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof tree !== "object" || tree === null) return out;
  for (const [name, value] of Object.entries(tree)) {
    if (typeof value === "string") out[prefix + name] = value;
    else Object.assign(out, flatTexts(value, `${prefix}${name}.`));
  }
  return out;
}

/** The parts the code fills or draws: `{{name}}`, `{name}`, `<b>`. */
const slots = (text: string) => [...new Set(text.match(/\{\{[^{}]*\}\}|\{[^{}]*\}|<\/?\w+\s*\/?>/g) ?? [])].sort().join();

const own = (texts: FlatTexts, key: string): string | undefined => (Object.hasOwn(texts, key) ? texts[key] : undefined);

/** The app's own text of a key: its language's, else English's, else English's
 *  `_other` for a plural form English has not. */
function bundled(bundle: AppTexts, language: TextLanguage, key: string): string | undefined {
  return own(bundle[language], key) ?? own(bundle.en, key) ?? own(bundle.en, key.replace(/_(zero|one|two|few|many)$/, "_other"));
}

/** The served texts this build can show and does not already say: a key it has,
 *  a text that is not blank and fills the same slots. Anything else keeps the
 *  app's own sentence, so nobody reads a blank, a raw key or a raw slot. */
function changedTexts(bundle: AppTexts, served: unknown): AppTexts {
  const out: Record<TextLanguage, Record<string, string>> = { en: {}, "es-MX": {} };
  if (typeof served !== "object" || served === null) return out;
  for (const language of LANGUAGES) {
    const texts = (served as Record<string, unknown>)[language];
    if (typeof texts !== "object" || texts === null) continue;
    for (const [key, value] of Object.entries(texts)) {
      if (typeof value !== "string" || !value.trim() || value === own(bundle[language], key)) continue;
      const base = bundled(bundle, language, key);
      if (base !== undefined && slots(base) === slots(value)) out[language][key] = value;
    }
  }
  return out;
}

type Tree = { [name: string]: unknown };

function write(tree: Tree, key: string, text: string): void {
  const path = key.split(".");
  const name = path.pop() as string;
  let node = tree;
  for (const part of path) node = (node[part] ??= {}) as Tree;
  node[name] = text;
}

/** An app's catalogs, with the backend's texts written into them. Everything
 *  that reads the catalogs (i18next, a plain lookup, a hook) then says the new
 *  words with no change of its own. One set for the process: the texts are the
 *  same for everybody. Call it once, at module load, before anything shows. */
export function liveTexts(catalogs: Readonly<Record<TextLanguage, object>>): {
  /** The served texts worth sending to the page. */
  changed: (served: unknown) => AppTexts;
  /** Shows these from here on, and the app's own sentence again where a change
   *  was undone. The same ones again cost nothing. */
  show: (texts: AppTexts) => void;
} {
  const bundle: AppTexts = { en: flatTexts(catalogs.en), "es-MX": flatTexts(catalogs["es-MX"]) };
  let shown = NO_TEXTS;
  return {
    changed: (served) => changedTexts(bundle, served),
    show: (texts) => {
      if (texts === shown) return;
      for (const language of LANGUAGES) {
        const tree = catalogs[language] as Tree;
        for (const key of Object.keys(shown[language])) {
          const base = bundled(bundle, language, key);
          if (!Object.hasOwn(texts[language], key) && base !== undefined) write(tree, key, base);
        }
        for (const [key, text] of Object.entries(texts[language])) write(tree, key, text);
      }
      shown = texts;
    },
  };
}

/** The place screen's catalog, which every app draws. */
export const placeTexts = liveTexts(PLACE_PROFILE_CATALOGS);

/** How long a server shows one answer before it asks again: a text saved in
 *  Admin is on the page within this, at the next load. */
const FRESH_MS = 30_000;
/** How long after a failure before it asks again. */
const RETRY_MS = 5_000;
/** The longest a page waits for texts; then it shows the ones it has. */
const WAIT_MS = 1_500;

/** The last answer, kept in this server's memory (the texts are the same for
 *  everybody). Every caller in the same moment shares one request. `empty`
 *  until a first answer comes. */
export function textsKeeper<T>(load: (signal: AbortSignal) => Promise<T>, empty: T, now: () => number = Date.now): () => Promise<T> {
  let kept = empty;
  let askAt = 0;
  let asking: Promise<T> | null = null;
  return () => {
    if (asking) return asking;
    if (now() < askAt) return Promise.resolve(kept);
    asking = load(AbortSignal.timeout(WAIT_MS))
      .then(
        (answer) => {
          kept = answer;
          askAt = now() + FRESH_MS;
        },
        (error: unknown) => {
          console.error("[texts] showing the texts it has:", error instanceof Error ? error.message : String(error), (error as { context?: unknown } | null)?.context ?? "");
          askAt = now() + RETRY_MS;
        },
      )
      .then(() => {
        asking = null;
        return kept;
      });
    return asking;
  };
}
