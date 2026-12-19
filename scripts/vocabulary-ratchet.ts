// Vocabulary ratchet (docs/vocabulary/banned.md) — banned tokens in human-facing strings and cards.
// Run via deno task test:rules (vocabulary-ratchet.test.ts).
//
// The Edge Functions are scanned like the apps (MESITA-2414): their strings
// reach screens — a probe's impact line, the prompt meta, error text — and
// an EF string wins over the console's own copy when both exist.

import { join, relative } from "@std/path";

type Violation = { file: string; line: number; token: string; excerpt: string };

/** Hosts that no longer exist: a string naming one is a dead link. */
const DELETED_HOSTS = [
  "check.mesita.ai",
  "validate.mesita.ai",
] as const;

/** Apps that no longer exist, by their slug. */
const DELETED_SLUGS = [
  "web-validate",
  "mobile-business",
] as const;

/** Every tree whose strings are scanned. rules.yml must trigger on each (the test checks). */
export const SCAN_ROOTS = [
  "apps/web-admin/src",
  "apps/web-landing/src",
  "apps/web-business/src",
  "apps/web-service/src",
  "apps/mobile/shared/src",
  "apps/mobile/consumer/src",
  "apps/mobile/business/src",
  "packages/place-profile/src",
  "supabase/supabase/functions",
] as const;

/** The package boot cards scanPackageCards reads for the retired venue lesson. */
const CARD_PATHS = [
  "apps/web-admin/CLAUDE.md",
  "apps/web-landing/CLAUDE.md",
  "apps/web-business/CLAUDE.md",
  "apps/web-service/CLAUDE.md",
  "apps/mobile/CLAUDE.md",
  "supabase/CLAUDE.md",
] as const;

const SKIP_FILE = /\.(test|spec)\.(ts|tsx)$/;
const RATCHET_SELF = /vocabulary-ratchet/;

/** Blank out line and block comments without touching string contents (approximate).
 *  Comment characters become spaces and newlines stay, so an index into the
 *  result is an index into the source and a violation reports its real line. */
export function stripComments(source: string): string {
  let out = "";
  let i = 0;
  const n = source.length;
  const blankTo = (end: number) => {
    for (; i < end; i++) out += source[i] === "\n" ? "\n" : " ";
  };
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      const eol = source.indexOf("\n", i);
      blankTo(eol === -1 ? n : eol);
      continue;
    }
    if (ch === "/" && next === "*") {
      const close = source.indexOf("*/", i + 2);
      blankTo(close === -1 ? n : close + 2);
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        if (source[i] === "\\") {
          out += source[i++];
          if (i < n) out += source[i++];
          continue;
        }
        out += source[i];
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function lineNumberAt(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

/** The static text of every template literal: what lies outside its `${...}` holes, each
 *  part with the index of its first character. A hole may hold braces and nested templates. */
function templateTextParts(stripped: string): { text: string; index: number }[] {
  const parts: { text: string; index: number }[] = [];
  const n = stripped.length;
  let i = 0;
  // Skip a quoted string or a nested template inside a hole, so its backtick or brace
  // cannot end the hole early.
  const skipQuoted = (at: number): number => {
    const quote = stripped[at];
    let j = at + 1;
    while (j < n && stripped[j] !== quote) j += stripped[j] === "\\" ? 2 : 1;
    return j + 1;
  };
  const skipHole = (at: number): number => {
    let depth = 1;
    let j = at;
    while (j < n && depth > 0) {
      const c = stripped[j];
      if (c === '"' || c === "'") j = skipQuoted(j);
      else if (c === "`") j = readTemplate(j, false);
      else {
        if (c === "{") depth++;
        else if (c === "}") depth--;
        j++;
      }
    }
    return j;
  };
  // Reads the template starting at `at` (a backtick); returns the index after it.
  const readTemplate = (at: number, collect: boolean): number => {
    let j = at + 1;
    let start = j;
    const flush = (end: number) => {
      const text = stripped.slice(start, end);
      if (collect && text.trim().length > 0) parts.push({ text, index: start });
    };
    while (j < n) {
      const c = stripped[j];
      if (c === "\\") j += 2;
      else if (c === "`") {
        flush(j);
        return j + 1;
      } else if (c === "$" && stripped[j + 1] === "{") {
        flush(j);
        j = skipHole(j + 2);
        start = j;
      } else j++;
    }
    return n;
  };
  while (i < n) {
    const c = stripped[i];
    if (c === '"' || c === "'") i = skipQuoted(i);
    else if (c === "`") i = readTemplate(i, true);
    else i++;
  }
  return parts;
}

/** Quoted string literals and plain JSX text (no `{expr}`). */
export function extractHumanStrings(source: string): { text: string; index: number }[] {
  const stripped = stripComments(source);
  const hits: { text: string; index: number }[] = [];
  for (const re of [
    /"(?:\\.|[^"\\])*"/g,
    /'(?:\\.|[^'\\])*'/g,
  ]) {
    for (const m of stripped.matchAll(re)) {
      const text = m[0].slice(1, -1);
      if (text.includes("${")) continue;
      if (text.startsWith("@/") || text.startsWith("./") || text.startsWith("../")) {
        continue;
      }
      if (text.length > 0) hits.push({ text, index: m.index ?? 0 });
    }
  }
  hits.push(...templateTextParts(stripped));
  for (const m of stripped.matchAll(/>([^<{]+)</g)) {
    const text = m[1].trim();
    if (text.length > 0 && /[A-Za-z]/.test(text)) {
      hits.push({ text, index: m.index ?? 0 });
    }
  }
  return hits;
}

/** The string values of a JSON file (keys are names, not words), with their raw index. */
function extractJsonStrings(source: string): { text: string; index: number }[] {
  const hits: { text: string; index: number }[] = [];
  for (const m of source.matchAll(/"(?:\\.|[^"\\])*"/g)) {
    const after = source.slice((m.index ?? 0) + m[0].length).match(/^\s*(.)/);
    if (after?.[1] === ":") continue;
    const text = m[0].slice(1, -1);
    if (text.length > 0) hits.push({ text, index: m.index ?? 0 });
  }
  return hits;
}

/** A banned token inside an allowed form: CrenupPage, CRENUP_*, family membership, lowercase intake. */
function isCarvedOut(token: string, text: string): boolean {
  switch (token) {
    case "Crenup":
      return /\bCrenupPage\b/.test(text) ||
        /\bCRENUP_/.test(text);
    case "membership":
      return /\bfamily membership\b/i.test(text);
    case "Intake":
      // The word only counts as banned when it is capitalised; a lowercase "intake" is plain English.
      return /\bintake\b/.test(text);
    default:
      return false;
  }
}

function checkLiteral(
  file: string,
  source: string,
  text: string,
  index: number,
  token: string,
  re: RegExp,
): Violation | null {
  if (!re.test(text)) return null;
  if (isCarvedOut(token, text)) return null;
  const line = lineNumberAt(source, index);
  const excerpt = text.length > 80 ? `${text.slice(0, 77)}...` : text;
  return { file, line, token, excerpt };
}

/** Files whose strings are Crenup identifiers (enricher and filter config), not words a person reads. */
function isCrenupIdentifierPath(relPath: string): boolean {
  return /crenup/i.test(relPath) ||
    relPath.includes("enricher-config/") ||
    relPath.includes("filters-config/catalog.ts");
}

/** Mesita Business, where an owner's places sit under an organization
 *  (MESITA-7443): its console, its phone catalogs, the copy of every app's
 *  texts (each app's own files are scanned), its Edge Functions, and the one
 *  list that names the table. */
function isOrganizationPath(relPath: string): boolean {
  return relPath.startsWith("apps/web-business/") ||
    relPath.startsWith("apps/mobile/business/src/generated/business/i18n/") ||
    relPath.startsWith("apps/web-admin/src/app/(app)/organizations/") ||
    /^apps\/web-admin\/src\/(components\/Sidebar\.tsx|lib\/business-url\.ts|app\/\(app\)\/page-faqs\.tsx)$/.test(relPath) ||
    /functions\/(business-|admin-organizations-list\/|_shared\/(business\/|admin\/organizations-list\.ts|texts\/catalogs\.ts|edition\/check\.ts|consumers\/delete-history-free\.ts))/.test(relPath);
}

function scanFile(repoRoot: string, relPath: string): Violation[] {
  if (SKIP_FILE.test(relPath) || RATCHET_SELF.test(relPath)) return [];
  const abs = join(repoRoot, relPath);
  let source: string;
  try {
    source = Deno.readTextFileSync(abs);
  } catch {
    return [];
  }
  return scanSource(relPath, source);
}

/** Every banned token in one scanned file's human-facing strings. */
export function scanSource(relPath: string, source: string): Violation[] {
  const strings = relPath.endsWith(".json") ? extractJsonStrings(source) : extractHumanStrings(source);
  return scanStrings(relPath, source, strings);
}

function scanStrings(
  relPath: string,
  source: string,
  strings: { text: string; index: number }[],
): Violation[] {
  const violations: Violation[] = [];

  const pushIf = (token: string, re: RegExp, text: string, index: number) => {
    const v = checkLiteral(relPath, source, text, index, token, re);
    if (v) violations.push(v);
  };

  for (const { text, index } of strings) {
    for (const gone of [...DELETED_HOSTS, ...DELETED_SLUGS]) {
      if (text.includes(gone)) {
        violations.push({
          file: relPath,
          line: lineNumberAt(source, index),
          token: gone,
          excerpt: text.slice(0, 80),
        });
      }
    }
    pushIf("venue", /\bvenue\b/i, text, index);
    pushIf("Ojo", /\bOjo\b/, text, index);
    pushIf("Business plans", /Business plans/i, text, index);
    if (!isCrenupIdentifierPath(relPath)) {
      pushIf("Crenup", /\bCrenup\b/, text, index);
    }
    pushIf("business console", /business console/i, text, index);
    if (!isOrganizationPath(relPath)) pushIf("organization", /\borganization(s)?\b/i, text, index);
    pushIf("guest account", /guest account/i, text, index);
    pushIf("member code", /member code/i, text, index);
    pushIf("ambiance", /\bambiance\b/i, text, index);
    // Second Stage words (docs/vocabulary/banned.md): a family's members are the one allowed membership.
    // "promo" left the list with MESITA-3323 (Pato, 2026-11-06: the place
    // screen's fourth tab is Promos, "maybe Promos is the best"); it had
    // been banned with the discount product (MESITA-3299).
    pushIf("membership", /\bmemberships?\b/i, text, index);
    pushIf("Agent X", /Agent X/i, text, index);
    pushIf("Agent Y", /Agent Y/i, text, index);
    pushIf("Intaker", /\bIntaker\b/, text, index);
    pushIf("Intake", /\bIntake\b/, text, index);
    pushIf("manager", /\bmanager\b/i, text, index);
  }
  return violations;
}

/** Every .ts, .tsx and .json file under `dir`, node_modules and .next left out. */
async function walkScannedFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      out.push(...(await walkScannedFiles(path)));
    } else if (/\.(ts|tsx|json)$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

/** A package CLAUDE.md that still teaches venue → place / business. */
export function scanPackageCards(repoRoot: string): Violation[] {
  const violations: Violation[] = [];
  for (const rel of CARD_PATHS) {
    const abs = join(repoRoot, rel);
    let text: string;
    try {
      text = Deno.readTextFileSync(abs);
    } catch {
      continue;
    }
    if (/venue.*\bplace\s*\/\s*business\b/i.test(text) ||
      /use\s+["']place["']\s*\/\s*["']business["']/i.test(text)) {
      violations.push({
        file: rel,
        line: 1,
        token: "venue→business",
        excerpt: "CLAUDE.md teaches venue → place / business",
      });
    }
  }
  return violations;
}

/** Every violation in the cards and the SCAN_ROOTS; a root missing from a partial checkout is skipped. */
export async function scanVocabulary(repoRoot: string): Promise<Violation[]> {
  const violations: Violation[] = [...scanPackageCards(repoRoot)];
  for (const root of SCAN_ROOTS) {
    const absRoot = join(repoRoot, root);
    try {
      const files = await walkScannedFiles(absRoot);
      for (const abs of files) {
        const rel = relative(repoRoot, abs);
        violations.push(...scanFile(repoRoot, rel));
      }
    } catch {
      // missing package root in partial checkouts
    }
  }
  return violations;
}
