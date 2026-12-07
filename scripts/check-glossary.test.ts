// Tests for scripts/check-glossary.ts (MESITA-5704).
//
// Run: deno task test:rules   (CI: .github/workflows/rules.yml)

import { assert, assertEquals } from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";
import {
  allTerms,
  type CatalogSet,
  flatten,
  type Glossary,
  GLOSSARY_FILE,
  glossaryProblems,
  hasTerm,
  jsonCatalogSets,
  placeProfileSet,
  pushTextSet,
  readGlossary,
  ticketStatusLabels,
} from "./check-glossary.ts";
import { TICKET_CATALOG } from "../packages/place-profile/src/lib/ticket-catalog.ts";

const repoRoot = join(dirname(fromFileUrl(import.meta.url)), "..");

const glossary = (over: Partial<Glossary> = {}): Glossary => ({
  terms: ["Pay", "Credits", "Buy Credits", "Pay Bill"],
  exceptions: [],
  ...over,
});

const set = (en: unknown, es: unknown): CatalogSet => ({
  en: { file: "app/locales/en.json", entries: flatten(en) },
  others: [{ file: "app/locales/es-MX.json", entries: flatten(es) }],
});

Deno.test("a translated \"Buy Credits\" fails, and the line names the file, the key and the term", () => {
  const problems = glossaryProblems(
    [set({ wallet: { buy: "Buy Credits" } }, { wallet: { buy: "Comprar créditos" } })],
    glossary(),
  );
  assert(
    problems.some((p) => p.startsWith(`app/locales/es-MX.json: key "wallet.buy": "Buy Credits" stays in English`)),
    problems.join("\n"),
  );
});

Deno.test("a sentence around the English word passes", () => {
  assertEquals(
    glossaryProblems(
      [set({ hint: "Pay Bill: use {{amount}} at the table" }, { hint: "Pay Bill: usa {{amount}} en la mesa" })],
      glossary(),
    ),
    [],
  );
});

Deno.test("a term is a whole word in the same capitals", () => {
  assert(hasTerm("Pay Bill", "Pay"));
  assert(!hasTerm("Prepay", "Pay"));
  assert(!hasTerm("you pay at the table", "Pay"));
  assert(!hasTerm("Payment sent", "Pay"));
  assert(hasTerm("(Sold out)", "Sold out"));
  // The everyday word in lower case is free to be translated.
  assertEquals(glossaryProblems([set({ a: "You pay at the table" }, { a: "Pagas en la mesa" })], glossary()), []);
});

Deno.test("a missing key and an extra key in a translation both fail", () => {
  const problems = glossaryProblems([set({ a: "One", b: "Two" }, { a: "Uno", c: "Tres" })], glossary());
  assertEquals(problems, [
    `app/locales/es-MX.json: key "b" is missing; app/locales/en.json has it`,
    `app/locales/es-MX.json: key "c" is extra; app/locales/en.json has no such key`,
  ]);
});

Deno.test("a plural form English has not is no extra key, and is held to English's _other", () => {
  const en = { n_one: "{{count}} Credits", n_other: "{{count}} Credits" };
  assertEquals(
    glossaryProblems([set(en, { n_one: "{{count}} Credits", n_many: "{{count}} Credits", n_other: "{{count}} Credits" })], glossary()),
    [],
  );
  const problems = glossaryProblems(
    [set(en, { n_one: "{{count}} Credits", n_many: "{{count}} créditos", n_other: "{{count}} Credits" })],
    glossary(),
  );
  assertEquals(problems.length, 1);
  assert(problems[0].includes(`key "n_many": "Credits"`));
});

Deno.test("a translation that drops English's _other plural fails", () => {
  const en = { n_one: "{{count}} seat", n_other: "{{count}} seats" };
  assertEquals(glossaryProblems([set(en, { n_one: "{{count}} lugar" })], glossary()), [
    `app/locales/es-MX.json: key "n_other" is missing; app/locales/en.json has it`,
  ]);
});

Deno.test("an exception excuses its one line, needs a reason, and fails once it excuses nothing", () => {
  const sets = [set({ a: "Pay with a card" }, { a: "Paga con tarjeta" })];
  const exception = { file: "app/locales/es-MX.json", key: "a", term: "Pay", reason: "a verb in a sentence, not the tab" };
  assertEquals(glossaryProblems(sets, glossary()).length, 1);
  assertEquals(glossaryProblems(sets, glossary({ exceptions: [exception] })), []);
  assert(
    glossaryProblems(sets, glossary({ exceptions: [{ ...exception, reason: " " }] }))
      .some((p) => p.includes("needs a file, a key, a term and a reason")),
  );
  const stale = glossaryProblems([set({ a: "Pay" }, { a: "Pay" })], glossary({ exceptions: [exception] }));
  assertEquals(stale.length, 1);
  assert(stale[0].includes("excuses nothing"));
});

Deno.test("a status label added to the ticket catalog is a term with no edit to the glossary", () => {
  const withNew = { ...TICKET_CATALOG, gift: [...TICKET_CATALOG.gift, { label: "Regifted" }] };
  const terms = allTerms(glossary(), ticketStatusLabels(withNew));
  assert(terms.includes("Regifted"));
  const problems = glossaryProblems([set({ s: "Regifted" }, { s: "Regalado de nuevo" })], glossary(), terms);
  assertEquals(problems.length, 1);
  assert(problems[0].includes(`"Regifted" stays in English`));
});

Deno.test("every status label of today's ticket catalog is a term", async () => {
  const terms = allTerms(await readGlossary(repoRoot));
  for (const rows of Object.values(TICKET_CATALOG)) {
    for (const row of rows) assert(terms.includes(row.label), `${row.label} is not a term`);
  }
});

Deno.test("the repo's catalogs are found, and they hold the glossary", async () => {
  const found = await jsonCatalogSets(repoRoot);
  const files = found.map((s) => s.en.file);
  // A catalog the walk no longer finds is a catalog nothing checks.
  assert(files.includes("apps/web-consumer/src/i18n/locales/en.json"), files.join(", "));
  assert(files.includes("apps/mobile-consumer/src/lib/i18n/locales/en.json"), files.join(", "));
  // The Business Console's catalogs are one folder per namespace (MESITA-5898).
  assert(files.includes("apps/web-business/src/i18n/locales/account/en.json"), files.join(", "));
  // The waiter page's catalogs (MESITA-5845).
  assert(files.includes("apps/web-service/src/i18n/locales/en.json"), files.join(", "));
  for (const s of found) assert(s.others.length > 0, `${s.en.file} has no translation beside it`);
  assert(placeProfileSet().others.length > 0);
  // The server's push sentences (MESITA-5826) are checked beside the apps'.
  assertEquals(pushTextSet().others.map((c) => c.file), [
    "supabase/supabase/functions/_shared/notifications/push-text.ts (es-MX)",
    "supabase/supabase/functions/_shared/notifications/push-text.ts (pt-BR)",
  ]);
  assertEquals(
    glossaryProblems([...found, placeProfileSet(), pushTextSet()], await readGlossary(repoRoot)),
    [],
  );
});

Deno.test("rules.yml runs on the glossary, on push and in the changes filter", async () => {
  // A glossary edit the workflow does not trigger on is never checked.
  const yml = await Deno.readTextFile(join(repoRoot, ".github", "workflows", "rules.yml"));
  const [triggers, jobs] = yml.split(/^jobs:$/m);
  const dir = `${dirname(GLOSSARY_FILE)}/**`;
  assert(triggers.includes(`"${dir}"`), `rules.yml push paths miss ${dir}`);
  assert(jobs.includes(`'${dir}'`), `rules.yml's changes filter misses ${dir}`);
  assert(jobs.includes("deno task check-glossary"), "rules.yml does not run deno task check-glossary");
});
