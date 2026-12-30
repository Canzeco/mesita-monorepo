// UNREAD WORDS (MESITA-7807). Every key of the phone catalogs (en.json,
// es-MX.json) is read by non-test source, or `pnpm lint` fails. A key is read
// when:
//   1. a string in the source is the key, without its plural ending; or
//   2. a template with a fixed head matches it, one step of the key per hole:
//      `bids.size.${size}` reads bids.size.small; or
//   3. a template in FAMILIES lists it.
// A template with no fixed head (`${key}.title`) never counts. A template is
// TOO WIDE when more than half of the keys it matches are already read by
// name: it sits in a group it does not own (`pay.${key}`), so it proves
// nothing about the rest. It counts only through FAMILIES, by exact key. So
// does a key built in two steps. Reading one more key of a small family by
// name can make its template too wide; the repair is one FAMILIES entry.
// Not caught: a dead key inside a family neither too wide nor listed
// (bookings.note.*, upgrade.refused.*); a listed key nothing builds any more
// while its template is still in the file; a dead phone key whose name a
// Business word shares. A key joined with + is not seen: write a template.

import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const FEATURES = "shared/src/features";

/** What a template builds, when the source alone does not show it. A listed
 *  template reads these keys of `group` and no others. */
const FAMILIES = [
  {
    template: "pay.${}",
    files: [`${FEATURES}/pay/use-bill-offer.ts`, `${FEATURES}/pay/screens/buy-screen.tsx`],
    group: "pay",
    keys: ["dailyLimit", "dailyLimitToday", "dailyLimitTomorrow", "dailyLimitOn"],
  },
  {
    template: "me.plan.${}",
    files: [`${FEATURES}/settings/screens/plan-screen.tsx`],
    group: "me.plan",
    keys: ["renews", "ends", "wontRenew"],
  },
  {
    template: "me.guarantor.debt.${}",
    files: [`${FEATURES}/settings/components/guarantor-debt.tsx`],
    group: "me.guarantor.debt",
    keys: ["review", "ask", "returned", "collection"],
  },
  {
    template: "tickets.empty.${}",
    files: [`${FEATURES}/wallet/components/place-tickets-panel.tsx`],
    group: "tickets.empty",
    keys: ["vouchers", "visits", "gifts", "bids"],
  },
  // Not too wide: listed so that a key nobody lists is reported.
  {
    template: "bookings.event.${}",
    files: [`${FEATURES}/reservations/notes.ts`],
    group: "bookings.event",
    keys: [
      "asked", "askedMove", "called", "call", "callAgain", "calling", "theyAnswer", "saidYes", "saidNo", "table",
      "youCancelled", "placeCancelled", "cancelled", "noAnswer", "noTable", "noCall", "nobodyBooks", "timeCame",
    ],
  },
  // Built in two steps: note() puts `bookings.note.` before it.
  {
    template: "end.${}",
    files: [`${FEATURES}/reservations/notes.ts`],
    group: "bookings.note.end",
    keys: [
      "no_number", "test_no_phone", "closed", "our_side", "out_of_time", "no_answer", "nobody_books",
      "wrong_number", "unread", "offer_unanswered", "offer_gone",
    ],
  },
];

/** Each finding, and how to repair it. */
const REPAIR = {
  "UNUSED KEY":
    "Delete it from both files, then run deno task sync-shared from the repo root.\nOnly if code builds it from parts: build it with a template (`a.${b}`, not +), then add it to FAMILIES in lint/check-keys.mjs with the file that builds it.",
  "KEY TOO WIDE": "Write the key whole, or list the exact keys it builds in FAMILIES in lint/check-keys.mjs.",
  "STALE FAMILY": "Take it out of FAMILIES in lint/check-keys.mjs.",
};

const lineOf = (source, node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

/** Every key of `catalogs` → where each catalog holds it. A plural's ending
 *  goes only beside its `_other`: `too_many` alone is no plural. */
function catalogKeys(root, catalogs) {
  const keys = new Map();
  for (const path of catalogs) {
    const json = ts.parseJsonText(path, readFileSync(join(root, path), "utf8"));
    const walk = (group, prefix) => {
      const names = new Set(group.properties.map((p) => p.name.text));
      for (const { name, initializer } of group.properties) {
        if (ts.isObjectLiteralExpression(initializer)) {
          walk(initializer, `${prefix}${name.text}.`);
          continue;
        }
        const single = name.text.replace(/_(zero|one|two|few|many|other)$/, "");
        const key = prefix + (names.has(`${single}_other`) ? single : name.text);
        const at = `${basename(path)}:${lineOf(json, name)}`;
        keys.set(key, [...(keys.get(key) ?? []), at]);
      }
    };
    walk(json.statements[0].expression, "");
  }
  return keys;
}

/** Every string and every template of the non-test source under `folders`. */
function sourceTexts(root, folders) {
  const strings = new Set();
  const templates = [];
  for (const folder of folders) {
    for (const entry of readdirSync(join(root, folder), { recursive: true }).sort()) {
      if (!/\.tsx?$/.test(entry) || /\.test\.tsx?$/.test(entry)) continue;
      const file = `${folder}/${entry}`;
      const source = ts.createSourceFile(file, readFileSync(join(root, file), "utf8"), ts.ScriptTarget.Latest);
      const visit = (node) => {
        if (ts.isStringLiteralLike(node)) strings.add(node.text);
        if (ts.isTemplateExpression(node)) {
          const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
          templates.push({ file, line: lineOf(source, node), parts, text: parts.join("${}") });
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
  }
  return { strings, templates };
}

/** What is wrong with the `catalogs` under `root`, read by the source under `folders`. */
function keyProblems(root, catalogs, folders, families) {
  const problems = [];
  const keys = catalogKeys(root, catalogs);
  const { strings, templates } = sourceTexts(root, folders);
  const named = new Set([...keys.keys()].filter((key) => strings.has(key)));
  const built = new Set();

  for (const { file, line, parts, text } of templates) {
    if (parts[0] === "" || families.some((f) => f.template === text && f.files.includes(file))) continue;
    const shape = new RegExp(`^${parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^.]+")}$`);
    const matched = [...keys.keys()].filter((key) => shape.test(key));
    if (matched.filter((key) => named.has(key)).length * 2 > matched.length) {
      problems.push(`KEY TOO WIDE: ${file}:${line} ${text}`);
    } else matched.forEach((key) => built.add(key));
  }
  for (const { template, files, group, keys: names } of families) {
    for (const file of files) {
      if (templates.some((t) => t.file === file && t.text === template)) continue;
      problems.push(`STALE FAMILY: ${file} no longer has ${template}`);
    }
    for (const key of names.map((name) => `${group}.${name}`)) {
      if (keys.has(key)) built.add(key);
      else problems.push(`STALE FAMILY: ${template} lists ${key}, which is in no catalog`);
    }
  }
  for (const [key, at] of keys) {
    if (!named.has(key) && !built.has(key)) problems.push(`UNUSED KEY: ${key} (${at.join(", ")})`);
  }
  return problems;
}

const app = dirname(dirname(fileURLToPath(import.meta.url)));

// The fixture breaks the rule in every way; each must be refused, and nothing else.
const WRONG = [
  "KEY TOO WIDE: src/wide.ts:2 pay.${}",
  "STALE FAMILY: pay.${} lists pay.gone, which is in no catalog",
  "STALE FAMILY: src/reads.ts no longer has left.${}",
  "UNUSED KEY: pay.dead (en.json:6, es-MX.json:6)",
  "UNUSED KEY: dead (en.json:10, es-MX.json:11)",
  "UNUSED KEY: too_many (en.json:13, es-MX.json:15)",
  "UNUSED KEY: size.deep.er (en.json:9, es-MX.json:9)",
  "UNUSED KEY: tested (en.json:15, es-MX.json:17)",
  "UNUSED KEY: headless.title (en.json:16, es-MX.json:18)",
];
const refused = keyProblems(join(app, "lint/fixture-keys"), ["en.json", "es-MX.json"], ["src"], [
  { template: "pay.${}", files: ["src/reads.ts"], group: "pay", keys: ["limitToday", "gone"] },
  { template: "left.${}", files: ["src/reads.ts"], group: "size", keys: ["small"] },
]);
const broken = [
  ...WRONG.filter((want) => !refused.includes(want)).map((want) => `expected ${want}, got nothing`),
  ...refused.filter((got) => !WRONG.includes(got)).map((got) => `expected nothing, got ${got}`),
];
if (broken.length > 0) {
  console.error(broken.map((what) => `CHECK BROKEN: ${what}. Fix lint/check-keys.mjs, not the app.`).join("\n\n"));
  process.exit(1);
}

const LOCALES = "shared/src/lib/i18n/locales";
const catalogs = [`${LOCALES}/en.json`, `${LOCALES}/es-MX.json`];
const failures = keyProblems(app, catalogs, ["shared/src", "consumer/src", "business/src", "wallet/src"], FAMILIES);
if (failures.length > 0) {
  console.error(failures.map((failure) => `${failure}\n${REPAIR[failure.split(":")[0]]}`).join("\n\n"));
  process.exit(1);
}
console.log(`catalog keys: every one is read; ${WRONG.length} wrong fixtures refused, as designed`);
