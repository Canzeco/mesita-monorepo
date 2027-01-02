// check-ds.mjs — THE GUARD (docs/design/design-system.md): mesita.ai draws with
// the design system's tokens only. It reads every string under src/ and
// refuses a colour, a text size, a weight, a letter spacing, a corner, a
// shadow or a space that is not one of the system's. Part of `pnpm lint`.
//
//   pnpm check-ds           prints each one with its line, and fails
//   pnpm check-ds --count   prints the totals
//
// To add a value, add it to assets/design-system/build.py, never here.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const app = dirname(dirname(fileURLToPath(import.meta.url)));

/** What a file may hold that the system does not, and why. */
const ALLOWED = {
  // Written by a script from the brand or the tokens.
  "src/generated/design-system.ts": ["colour"],
  "src/app/apple-icon.tsx": ["colour"],
  "src/app/favicon.ico/route.tsx": ["colour"],
  // National flags: each country's own colours.
  "src/components/guest/search/CountryFlag.tsx": ["colour"],
  // A drawn phone and laptop: their shape is the device's. Their colours are
  // the system's `device-*`.
  "src/components/guest/pitch/PhoneFrame.tsx": ["corner", "shadow"],
  "src/components/guest/mesita/Computer.tsx": ["corner", "shadow"],
};

const PALETTE =
  "(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}|white|black";
/** Padding, margin and gap steps in px. Past 32 a page's own white space
 *  takes any Tailwind step, never a raw px. */
const STEPS = new Set([0, 1, 2, 4, 8, 12, 16, 20, 24, 32]);

const COLOUR_VALUE =
  /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?|oklch|oklab)\([^)]*\)/g;
const COLOUR_CLASS = new RegExp(
  `^(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|from|via|to|fill|stroke|divide|outline|decoration|caret|accent|placeholder|shadow)-(?:${PALETTE})(?:/.*)?$`,
);
const VARIANTS =
  /^(?:[a-z0-9@[\]&_:>*.()="'\-/~+#%,]+?:)+(?=[-a-z!])/i;

function px(value) {
  const raw = /^\[(-?[\d.]+)(px|rem)\]$/.exec(value);
  if (raw) return Math.abs(Number(raw[1]) * (raw[2] === "rem" ? 16 : 1));
  if (value === "px") return 1;
  return /^[\d.]+$/.test(value) ? Number(value) * 4 : null;
}

/** The kind of a class the system does not have, or null. */
function offSystem(c) {
  if (COLOUR_CLASS.test(c)) return "colour";
  if (/^text-(?:\[[\d.]|\[(?:clamp|calc|min|max)\(|(?:xs|sm|base|lg|xl|\dxl)(?:\/|$))/.test(c))
    return "text size";
  if (/^leading-\[/.test(c)) return "line height";
  if (/^font-(?:thin|extralight|light|medium|extrabold|black|\[\d)/.test(c)) return "weight";
  if (/^tracking-(?!normal$)/.test(c)) return "letter spacing";
  const corner = /^rounded(?:-(?:[trblse]|[trbl][trbl]|[se][se]))?(?:-(.+))?$/.exec(c);
  if (corner && !/^(?:ds-|full$|none$|inherit$|\(--ds-)/.test(corner[1] ?? "")) return "corner";
  const shadow = /^(?:drop-)?shadow(?:-(.+))?$/.exec(c);
  if (shadow && !/^(?:ds-|none$|\(--ds-)/.test(shadow[1] ?? "")) return "shadow";
  const space = /^-?(?:[pm][xytrblse]?|gap(?:-[xy])?|space-[xy])-(.+)$/.exec(c);
  if (space) {
    const v = px(space[1]);
    if (v !== null && (v <= 32 ? !STEPS.has(v) : space[1].startsWith("["))) return "space";
  }
  return null;
}

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "__tests__") yield* sources(path);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) yield path;
  }
}

const found = [];
for (const path of sources(join(app, "src"))) {
  const file = relative(app, path);
  const allowed = ALLOWED[file] ?? [];
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  const note = (node, kind, what) => {
    if (allowed.includes(kind)) return;
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    found.push({ file, line: line + 1, kind, what });
  };
  const visit = (node) => {
    const words =
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node);
    if (words && !ts.isImportDeclaration(node.parent)) {
      for (const [value] of node.text.matchAll(COLOUR_VALUE)) note(node, "colour", value);
      for (const word of node.text.split(/\s+/)) {
        const kind = offSystem(word.replace(VARIANTS, "").replace(/^!|!$/g, ""));
        if (kind) note(node, kind, word);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

// The theme: outside the generated block, globals.css names tokens and holds
// no value of its own.
const css = readFileSync(join(app, "src/app/globals.css"), "utf8");
const blank = (text) => text.replace(/[^\n]/g, "");
const theme = css
  .replace(/^.*DESIGN-SYSTEM:(?:BEGIN|START)[\s\S]*?DESIGN-SYSTEM:END.*$/m, blank)
  .replace(/^.*BRAND-TOKENS:(?:BEGIN|START)[\s\S]*?BRAND-TOKENS:END.*$/m, blank)
  .replace(/\/\*[\s\S]*?\*\//g, blank);
theme.split("\n").forEach((text, i) => {
  for (const [value] of text.matchAll(COLOUR_VALUE))
    found.push({ file: "src/app/globals.css", line: i + 1, kind: "colour", what: value });
  const raw = /(?:font-size|--text-[\w-]+|border-radius|--radius[\w-]*|box-shadow|--shadow[\w-]*)\s*:\s*[^;]*\d(?:px|rem)/.exec(text);
  if (raw) found.push({ file: "src/app/globals.css", line: i + 1, kind: "raw size", what: raw[0] });
});

if (process.argv.includes("--count")) {
  const kinds = Object.groupBy(found, (f) => f.kind);
  for (const [kind, list] of Object.entries(kinds)) console.log(`${list.length}\t${kind}`);
  console.log(`${found.length}\ttotal`);
  process.exit(0);
}
if (found.length > 0) {
  for (const { file, line, kind, what } of found) console.error(`${file}:${line}  ${kind}  ${what}`);
  console.error(
    `\ncheck-ds: ${found.length} value(s) the design system does not have. Use a ds- token (docs/design/design-system.md); a missing one goes into assets/design-system/build.py first.`,
  );
  process.exit(1);
}
console.log("check-ds: every look value is the design system's");
