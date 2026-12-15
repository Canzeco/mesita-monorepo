// check-glossary.ts — the words that stay in English stay in English in every
// language (MESITA-5704; Pato, 2026-12-04, Genesis L2).
//
//   deno task check-glossary
//
// Mesita reads in Spanglish by design: navigation, buttons and product names
// are the same English word in every language, and only explanations and
// longer text are translated. The words are assets/i18n/glossary.json's
// `terms`, plus every status label of the ticket catalog
// (packages/place-profile/src/lib/ticket-catalog.ts), read from it here so a
// status added there is covered with no edit to the glossary.
//
// THE CATALOGS. Every `locales/` directory under apps/*/src (or apps/*/*/src) and
// packages/*/src, or folder inside one (a namespace's own, MESITA-5898), that
// holds an en.json: en.json is English and every other
// .json beside it is one language. And place-profile's flat map
// (packages/place-profile/src/i18n/catalog.ts). And the server's push
// sentences (supabase/supabase/functions/_shared/notifications/push-text.ts,
// MESITA-5826). A new app's catalog, or a new language's file, is checked the
// day it is added.
//
// THE RULES, for every non-English catalog:
//   1. A glossary term that appears in a key's English value appears, letter
//      for letter, in the translated value.
//   2. It has every key English has, and no key English lacks. i18next's
//      plural suffixes (_one, _other, _many ...) are set aside first: Spanish
//      and Portuguese have a plural form English has not.
//
// A TERM APPEARS when it stands as a whole word in the same capitals: "Pay"
// is in "Pay Bill" and not in "Prepay" or in "you pay at the table". So a
// sentence that only uses the everyday word in lower case is free to be
// translated.
//
// AN EXCEPTION is one line of the glossary's `exceptions`: the file, the key,
// the term and the reason. One that no longer excuses anything fails, so the
// list never outlives its cause.

import { dirname, fromFileUrl, join, relative } from "@std/path";
import { TICKET_CATALOG } from "../packages/place-profile/src/lib/ticket-catalog.ts";
import { PLACE_PROFILE_CATALOGS } from "../packages/place-profile/src/i18n/catalog.ts";
import { PUSH_TEXT } from "../supabase/supabase/functions/_shared/notifications/push-text.ts";

export const GLOSSARY_FILE = "assets/i18n/glossary.json";
const TICKET_CATALOG_FILE = "packages/place-profile/src/lib/ticket-catalog.ts";
const PLACE_PROFILE_CATALOG_FILE = "packages/place-profile/src/i18n/catalog.ts";
const PUSH_TEXT_FILE = "supabase/supabase/functions/_shared/notifications/push-text.ts";

/** Where a `locales/` directory may live. */
const CATALOG_ROOTS = ["apps", "packages"] as const;

export type Exception = { file: string; key: string; term: string; reason: string };

export type Glossary = { terms: string[]; ticketStatusLabels?: string; exceptions: Exception[] };

/** One language of one catalog: where it is read from, and its keys. */
export type Catalog = { file: string; entries: Record<string, string> };

/** English and its translations, from one place. */
export type CatalogSet = { en: Catalog; others: Catalog[] };

/** Every status label of the ticket catalog, once each. */
export function ticketStatusLabels(
  catalog: Record<string, readonly { label: string }[]> = TICKET_CATALOG,
): string[] {
  return [...new Set(Object.values(catalog).flatMap((rows) => rows.map((r) => r.label)))];
}

/** The glossary's own terms and the ticket status labels, once each. */
export function allTerms(glossary: Glossary, statusLabels: string[] = ticketStatusLabels()): string[] {
  return [...new Set([...glossary.terms, ...statusLabels])];
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Does the term stand in the text as a whole word, in the same capitals? */
export function hasTerm(text: string, term: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, "u").test(text);
}

/** A nested i18next catalog as dotted keys. A value that is not text is kept
 *  as its JSON, so its key still counts. */
export function flatten(value: unknown, prefix = ""): Record<string, string> {
  if (value === null || typeof value !== "object") {
    return { [prefix]: typeof value === "string" ? value : JSON.stringify(value) };
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    Object.assign(out, flatten(v, prefix ? `${prefix}.${k}` : k));
  }
  return out;
}

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

/** A key without i18next's plural suffix. */
function baseKey(key: string): string {
  return key.replace(PLURAL_SUFFIX, "");
}

/** The English text a translated key answers to: the same key, or for a
 *  plural form English has not, English's `_other`. */
function englishFor(en: Record<string, string>, key: string): string | undefined {
  return en[key] ?? en[`${baseKey(key)}_other`];
}

/** Everything wrong with these catalogs, one line each; empty when clean. */
export function glossaryProblems(sets: CatalogSet[], glossary: Glossary, terms: string[] = allTerms(glossary)): string[] {
  const problems: string[] = [];
  const used = new Set<Exception>();
  const excused = (file: string, key: string, term: string) => {
    const hit = glossary.exceptions.find((e) => e.file === file && e.key === key && e.term === term);
    if (hit) used.add(hit);
    return hit !== undefined;
  };

  for (const e of glossary.exceptions) {
    if (!e.file || !e.key || !e.term || !e.reason?.trim()) {
      problems.push(`${GLOSSARY_FILE}: an exception needs a file, a key, a term and a reason, actual: ${JSON.stringify(e)}`);
    }
  }
  for (const term of glossary.terms) {
    if (typeof term !== "string" || term.trim() !== term || term === "") {
      problems.push(`${GLOSSARY_FILE}: a term is text with no space around it, actual: ${JSON.stringify(term)}`);
    }
  }
  const twice = glossary.terms.filter((t, i) => glossary.terms.indexOf(t) !== i);
  for (const term of new Set(twice)) problems.push(`${GLOSSARY_FILE}: "${term}" is listed twice`);

  for (const { en, others } of sets) {
    const enBases = new Set(Object.keys(en.entries).map(baseKey));
    for (const other of others) {
      const bases = new Set(Object.keys(other.entries).map(baseKey));
      for (const key of enBases) {
        if (!bases.has(key)) problems.push(`${other.file}: key "${key}" is missing; ${en.file} has it`);
      }
      // Every language has an `_other` form, so a plural English has with one
      // must keep it in the translation.
      for (const key of Object.keys(en.entries)) {
        if (key.endsWith("_other") && bases.has(baseKey(key)) && !(key in other.entries)) {
          problems.push(`${other.file}: key "${key}" is missing; ${en.file} has it`);
        }
      }
      for (const key of bases) {
        if (!enBases.has(key)) problems.push(`${other.file}: key "${key}" is extra; ${en.file} has no such key`);
      }
      for (const [key, translated] of Object.entries(other.entries)) {
        const english = englishFor(en.entries, key);
        if (english === undefined) continue;
        for (const term of terms) {
          if (!hasTerm(english, term) || hasTerm(translated, term)) continue;
          if (excused(other.file, key, term)) continue;
          problems.push(
            `${other.file}: key "${key}": "${term}" stays in English; English reads ${JSON.stringify(english)}, the translation reads ${JSON.stringify(translated)}`,
          );
        }
      }
    }
  }

  for (const e of glossary.exceptions) {
    if (!used.has(e) && e.file && e.key && e.term) {
      problems.push(`${GLOSSARY_FILE}: the exception for "${e.term}" at ${e.file} key "${e.key}" excuses nothing; delete it`);
    }
  }
  return problems;
}

/** A `locales/` directory, or a folder inside one: the Business Console keeps
 *  one folder per namespace, locales/<namespace>/en.json (MESITA-5898). */
function inLocales(dir: string): boolean {
  return /\/locales(\/|$)/.test(dir.replaceAll("\\", "/"));
}

/** Every `locales/` directory, or folder inside one, with an en.json under
 *  the catalog roots. */
export async function jsonCatalogSets(repoRoot: string): Promise<CatalogSet[]> {
  const sets: CatalogSet[] = [];
  const skip = new Set(["node_modules", ".next", ".expo", "dist", "build", "generated"]);
  async function walk(dir: string): Promise<void> {
    const entries: Deno.DirEntry[] = [];
    for await (const e of Deno.readDir(dir)) entries.push(e);
    if (inLocales(dir) && entries.some((e) => e.isFile && e.name === "en.json")) {
      const read = async (name: string): Promise<Catalog> => ({
        file: relative(repoRoot, join(dir, name)),
        entries: flatten(JSON.parse(await Deno.readTextFile(join(dir, name)))),
      });
      const names = entries.filter((e) => e.isFile && e.name.endsWith(".json") && e.name !== "en.json")
        .map((e) => e.name).sort();
      sets.push({ en: await read("en.json"), others: await Promise.all(names.map(read)) });
    }
    for (const e of entries) {
      if (e.isDirectory && !skip.has(e.name) && !e.name.startsWith(".")) await walk(join(dir, e.name));
    }
  }
  for (const root of CATALOG_ROOTS) {
    for await (const pkg of Deno.readDir(join(repoRoot, root))) {
      if (!pkg.isDirectory) continue;
      // A package's src, and each of its workspace packages' src: apps/mobile
      // is shared/, consumer/ and business/ (MESITA-6935).
      const srcs = [join(repoRoot, root, pkg.name, "src")];
      for await (const sub of Deno.readDir(join(repoRoot, root, pkg.name))) {
        if (sub.isDirectory && !skip.has(sub.name) && !sub.name.startsWith(".") && sub.name !== "src") {
          srcs.push(join(repoRoot, root, pkg.name, sub.name, "src"));
        }
      }
      for (const src of srcs) {
        try {
          await walk(src);
        } catch (err) {
          if (!(err instanceof Deno.errors.NotFound)) throw err;
        }
      }
    }
  }
  return sets.sort((a, b) => a.en.file.localeCompare(b.en.file));
}

/** A flat per-locale map as a CatalogSet, each locale named after its file. */
function localeSet(file: string, catalogs: Readonly<Record<string, Readonly<Record<string, string>>>>): CatalogSet {
  const at = (locale: string) => `${file} (${locale})`;
  return {
    en: { file: at("en"), entries: { ...catalogs.en } },
    others: Object.keys(catalogs).filter((l) => l !== "en").sort()
      .map((l) => ({ file: at(l), entries: { ...catalogs[l] } })),
  };
}

/** place-profile's flat map, one catalog per locale. */
export function placeProfileSet(
  catalogs: Readonly<Record<string, Readonly<Record<string, string>>>> = PLACE_PROFILE_CATALOGS,
): CatalogSet {
  return localeSet(PLACE_PROFILE_CATALOG_FILE, catalogs);
}

/** The server's push sentences, one catalog per locale (MESITA-5826). */
export function pushTextSet(
  catalogs: Readonly<Record<string, Readonly<Record<string, string>>>> = PUSH_TEXT,
): CatalogSet {
  return localeSet(PUSH_TEXT_FILE, catalogs);
}

export async function readGlossary(repoRoot: string): Promise<Glossary> {
  const raw = JSON.parse(await Deno.readTextFile(join(repoRoot, GLOSSARY_FILE)));
  if (!Array.isArray(raw?.terms) || !Array.isArray(raw?.exceptions)) {
    throw new Error(`${GLOSSARY_FILE}: expected { "terms": [...], "exceptions": [...] }`);
  }
  if (raw.ticketStatusLabels !== TICKET_CATALOG_FILE) {
    throw new Error(`${GLOSSARY_FILE}: "ticketStatusLabels" names where the status labels are read from: ${TICKET_CATALOG_FILE}`);
  }
  return raw;
}

if (import.meta.main) {
  const repoRoot = join(dirname(fromFileUrl(import.meta.url)), "..");
  const glossary = await readGlossary(repoRoot);
  const sets = [...await jsonCatalogSets(repoRoot), placeProfileSet(), pushTextSet()];
  const problems = glossaryProblems(sets, glossary);
  if (problems.length) {
    console.error(`check-glossary: ${problems.length} problem(s)\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error(
      `\nA word of ${GLOSSARY_FILE} (or a ticket status label) is the same English word in every language.\n` +
        `Put the English word back in the translation, or add an exception with its reason to the glossary.`,
    );
    Deno.exit(1);
  }
  const languages = sets.reduce((n, s) => n + s.others.length, 0);
  console.log(`check-glossary: ok, ${allTerms(glossary).length} terms held in ${languages} translated catalog(s)`);
}
