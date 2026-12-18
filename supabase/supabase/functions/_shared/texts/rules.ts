// What a text must keep to be saved, or drafted by the model (MESITA-7421):
// its slots and tags, its currency, and the words that stay English in every
// language (assets/i18n/glossary.json and the ticket statuses).

import { TICKET_CATALOG } from "../tickets/catalog.ts";
import { GLOSSARY_EXCEPTIONS, GLOSSARY_TERMS } from "./catalogs.ts";

export const TEXT_MAX = 2000;

/** The words no translation changes. */
export const ENGLISH_WORDS: readonly string[] = [
  ...new Set([...GLOSSARY_TERMS, ...Object.values(TICKET_CATALOG).flatMap((rows) => rows.map((r) => r.label))]),
];

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The whole word, in the same capitals (scripts/check-glossary.ts hasTerm). */
export function hasTerm(text: string, term: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, "u").test(text);
}

/** The parts the code fills or draws: `{{name}}`, `{name}`, `<b>`, `</b>`. */
export function slots(text: string): string[] {
  return [...new Set(text.match(/\{\{[^{}]*\}\}|\{[^{}]*\}|<\/?\w+\s*\/?>/g) ?? [])].sort();
}

/** The same slots, so the code fills every one and shows none raw. */
export function slotsFit(text: string, base: string): boolean {
  return slots(text).join() === slots(base).join() && !text.includes("$t(");
}

/** Why this text cannot stand in for `base` (the repo's own text of the cell,
 *  or the English one), or null. `english` is given for a translation. */
export function textProblem(
  t: { app: string; key: string; value: string; base: string; english?: string },
): string | null {
  if (!t.value.trim()) return "is empty";
  if (t.value.length > TEXT_MAX) return `is over ${TEXT_MAX} characters`;
  if (t.value.includes("$t(")) return "cannot hold $t(";
  if (slots(t.value).join() !== slots(t.base).join()) {
    const want = slots(t.base);
    return want.length ? `must keep ${want.join(" ")} as written, and no other` : "cannot hold a { } slot or a tag";
  }
  for (const currency of ["MX$", "US$"]) {
    if (t.base.includes(currency) && !t.value.includes(currency)) return `must keep ${currency}`;
  }
  if (t.english === undefined) return null;
  for (const term of ENGLISH_WORDS) {
    if (!hasTerm(t.english, term) || hasTerm(t.value, term)) continue;
    if (GLOSSARY_EXCEPTIONS.some((e) => e.app === t.app && e.key === t.key && e.term === term)) continue;
    return `must keep "${term}" in English`;
  }
  return null;
}
