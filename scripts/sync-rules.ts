#!/usr/bin/env -S deno run --allow-read --allow-write
// sync-rules.ts — regenerate the agent-instruction files across the monorepo
// from ONE canonical source (§0 of rules/README.md), and enforce the two
// laws that keep them from rotting (Rules §0): the markdown
// allowlist and the word budgets. It also carries one repo-wide file-extension
// guard that shares the same `git ls-files` machinery: FORBIDDEN_ASSET_EXTS
// (MESITA-1077).
//
// CONTRACT (monorepo form — 2026-07-11 / MESITA-456 + MESITA-462):
//   Root CLAUDE.md    = generated quickstart block (between the markers below)
//                       + hand-written "## This repo …" tail below the END marker.
//   Package CLAUDE.md = hand-written package rules ONLY. The quickstart lives at
//                       the root; the markers are FORBIDDEN in package files.
//   Claude Code is the only coding agent (MESITA-6758), so there is no AGENTS.md twin.
//
// SOURCE OF TRUTH: rules/README.md. Its "## 0. Boot" section is §0, the text
// the root CLAUDE.md's generated block carries (MESITA-6285: the law moved from
// Notion into rules/, so there is no hand mirror and no stamp). After editing
// it, run (from repo root):
//     deno task sync-rules
// Pass --check to verify without writing (STRICT: drift, missing files, markers
// in package files, strays, or over-budget files exit 1). Pass --only <label> to
// target one entry.
//
// Worktree conflicts on these files: regenerate (run this script), never hand-merge.
// Adding a package = one TARGETS entry.
//
// Pure helpers are exported and the entrypoint is guarded by `import.meta.main`
// so scripts/sync-rules.test.ts can exercise every gate without running a sync.

import { dirname, fromFileUrl, join } from "@std/path";

export const START =
  "<!-- RULES-QUICKSTART:START (generated — do not hand-edit; run: deno task sync-rules) -->";
export const END = "<!-- RULES-QUICKSTART:END -->";

// ── Word budgets (KADLC — docs are rewritten, not amended) ──────────────────
// Instruction files die of accretion: each session appends a clause and agents
// replicate the mutations at machine speed. The budget is the forcing function:
// over it, the fix is a from-scratch rewrite (present law only, no history),
// never another appended parenthetical.
//
// The root file is measured as TWO budgets, not one. Its quickstart block is
// generated from the canonical source and carries the quickstart budget; its
// hand-written tail is package-local content and carries the package budget.
// Budgeting only the block would leave the tail as the one unmetered surface
// in the tree, which is exactly where accretion would migrate next.
//
// Ceilings are PER FILE (see TARGETS), not one number. The surfaces differ in
// size: a single ceiling loose enough for supabase hands web-landing ~200
// words of headroom, which stops forcing anything there.
//
// Every ceiling is ceilingFor(words) of its file at its last from-scratch
// rewrite: 10% headroom, never less than 20 words. A one-line fix fits; the
// next appended paragraph trips the gate instead of sliding under it. Raising
// one is a visible line in a table here with its reason in a comment; a budget
// nobody sees being raised is not a budget.
export function ceilingFor(words: number): number {
  return Math.max(Math.ceil((words * 11) / 10), words + 20);
}

export const QUICKSTART_WORD_BUDGET = 700;
export const DEFAULT_PACKAGE_WORD_BUDGET = 220;

// ── Chat boot card budget (MESITA-1762) ─────────────────────────────────────
// rules/chat-instructions.md is pasted verbatim into a chat project's
// Instructions box (claude.ai, Claude desktop Chat/Cowork, ChatGPT). It is a
// redundant copy on purpose: the box has no diff and no check, this file has
// both. It carries pointers, the claim line and the door — never knowledge.
// 250 → 270 (Pato, 2026-12-12, MESITA-6790): no new Chrome window, on the Never line.
export const CHAT_INSTRUCTIONS_WORD_BUDGET = 270;

// ── Redeye protocol budget (MESITA-1989) ───────────────────────────────────
// rules/redeye.md is mode 6: the half of Redeye no file can enforce. An
// agent is handed it by `deno task redeye`, or by the SessionStart hook in a
// cloud clone, and obeys it. It is the autonomy law — asking is prohibited, the queue is the unit
// of work, the claim survives the bypass — and nothing else. It runs longer
// than the chat card because it carries two things that
// card does not: a loop, and a platform axis — local or cloud. It
// stays shorter than the quickstart because it states no product fact: every
// line an agent could instead read in Rules, Docs or a CLAUDE.md belongs there,
// and a line that drifts from them is worse than a line that is missing.
// 500 → 750 (Pato, 2026-12-08, MESITA-6445): the loop grew from one agent taking the top issue to
// a conductor that reads the queue, checks it, builds the tree and hands issues to builders.
// 750 → 900 (Pato, 2026-12-08, MESITA-6452): three builders at once, so the card also carries the
// merge line and the conditions that stop it.
export const REDEYE_WORD_BUDGET = 900;

// ── Tooling cards (Markdowns) ───────────────────────────────────────────────
// The tooling dirs are allowlisted wholesale (MD_ALLOW_DIRS), and an allowed
// file nobody measures grows unseen. So every markdown file in them owes a row
// here, except a skill's, which its directory's skill budget measures. The
// allowlist decides what may exist; these ceilings decide how big each card
// may get. An unlisted card fails until it gets a row.
export const CARD_BUDGETS: Record<string, number> = {
  ".github/README.md": 150,
  ".github/SECURITY.md": 100,
  ".github/CONTRIBUTING.md": 100,
  ".github/PULL_REQUEST_TEMPLATE.md": 60,
};

/** A markdown file in a tooling dir that is not part of a skill: it owes a CARD_BUDGETS row. */
export function isToolingCard(path: string): boolean {
  return MD_ALLOW_DIRS.some((d) => path.startsWith(d)) && hasExt(path, MD_SCAN_EXTS) &&
    skillNameOf(path) === null;
}

export function cardBudgetCheck(path: string, words: number): BudgetCheck {
  const budget = CARD_BUDGETS[path];
  if (budget === undefined) {
    return { label: path, words, budget: 0, over: true };
  }
  return { label: path, words, budget, over: words > budget };
}

export function unbudgetedCardMessage(path: string): string {
  return `${path}: no budget; add its CARD_BUDGETS row in sync-rules.ts ` +
    `(ceilingFor its words) and its Markdowns row`;
}

// ── Skill budgets (Rules §0) ────────────────────────────────────────────────
// `.claude/` is allowlisted wholesale (MD_ALLOW_DIRS below), so without this a
// skill would be the one markdown file the budget law cannot reach. A docs
// folder growing back under a different name is still a docs folder.
//
// A skill is a PROCEDURE, not law: ordered steps, queries, thresholds, report
// shapes. It legitimately runs longer than a package CLAUDE.md, so it gets its
// own default rather than being crushed into a card's.
//
// The budget is per SKILL DIRECTORY, summed over every tracked markdown file in
// it. Budgeting SKILL.md alone would make the cure for an over-budget skill
// "move half of it into a sibling reference.md" — accretion plus one more file.
export const DEFAULT_SKILL_WORD_BUDGET = 1500;

// Explicit ceilings, same rule as TARGETS: keyed by skill name, each naming why
// it needs one. Raising a number here is a visible line in the diff, which is
// the whole point — a budget nobody sees being raised is not a budget.
export const SKILL_BUDGETS: Record<string, number> = {};

/** The one tokenizer, so every budget is measured the same way. */
export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// ── §0, read out of rules/README.md (MESITA-6285) ───────────────────────────
// The constitution is one file; its "## 0. Boot" section is the boot text every
// agent gets. The block the root CLAUDE.md carries is that section under the
// quickstart title, so there is one text and nothing to copy by hand. The
// section runs from its heading to the next "## " heading. A README with no
// such section, or two, is ambiguous and fails rather than guess.
export const QUICKSTART_TITLE = "# Mesita — agent quickstart (you're ~90% correct after this)";
export const BOOT_HEADING = "## 0. Boot";

/** The body of the one "## 0. Boot" section, trimmed; null when there is none or more than one. */
export function bootSection(text: string): string | null {
  const lines = text.split("\n");
  const starts = lines.flatMap((l, i) => (l.trim() === BOOT_HEADING ? [i] : []));
  if (starts.length !== 1) return null;
  const from = starts[0] + 1;
  const next = lines.findIndex((l, i) => i >= from && l.startsWith("## "));
  const body = lines.slice(from, next === -1 ? lines.length : next).join("\n").trim();
  return body.length > 0 ? body : null;
}

/** The text between the root CLAUDE.md's markers: the title, then §0. */
export function quickstartFrom(readme: string): string | null {
  const boot = bootSection(readme);
  return boot === null ? null : `${QUICKSTART_TITLE}\n\n${boot}`;
}

export function missingBootMessage(): string {
  return `NO BOOT SECTION: rules/README.md needs exactly one "${BOOT_HEADING}" section, ended by the next "## " heading — ` +
    "it is §0, the text the root CLAUDE.md is generated from — restore the heading and rerun (Rules §0).";
}

// ── The law's own budgets (rules/markdowns.md) ──────────────────────────────
// rules/ is allowlisted by name (buildAllowedFiles), and an allowed file nobody
// measures grows unseen. Each row is ceilingFor() of the file at the 2026-12-07
// move out of Notion (MESITA-6285). The two cards in rules/ keep their own
// constants above.
export const RULES_BUDGETS: Record<string, number> = {
  // Raised from 1982 (MESITA-7685): the Lego principle is a new §2 constraint Pato asked for.
  "rules/README.md": 2053,
  "rules/lifecycle.md": 2371,
  // Raised from 886 (MESITA-7227): the Future family, docs/future/, is a new row and a new law line.
  "rules/markdowns.md": 1027,
};

// ── Docs: the knowledge, in docs/ (MESITA-6286) ─────────────────────────────
// Docs moved out of Notion into docs/. The shape is the law (rules/lifecycle.md,
// KADLC): folder = domain, file = topic, nothing deeper. Pato owns the list of
// domains, so a new folder is a visible row here; there is one folder per system
// (MESITA-6674), and the list grows when a new system appears. Every domain has a README.md,
// its index. Files stay small on purpose: dozens of PRs merge a day and each
// rewrites the Docs it touched, so two PRs must rarely meet in one file. Over
// the ceiling the cure is a split by topic, never a raised number.
export const DOCS_DOMAINS = [
  "admins",
  "bids",
  "brand",
  "business-app",
  "chat-agent",
  "closure",
  "consumers",
  "creation",
  "credit-lines",
  "credits",
  "design",
  "discovery",
  "disputes-and-refunds",
  "edition",
  "enrichment",
  "events",
  "families",
  "functions",
  "gifts",
  "guest-web",
  "languages",
  "links",
  "managers",
  "map",
  "mobile-app",
  "notifications",
  "offers",
  "operations",
  "pay-bill",
  "places",
  "premier",
  "pricing",
  "realtime",
  "reservations",
  "rewards",
  "search",
  "sign-in",
  "social",
  "stripe-connect",
  "tickets",
  "updation",
  "verifications",
  "vocabulary",
  "voice-agent",
  "vouchers",
];
export const DOC_FILE_WORD_BUDGET = 2000;

// The files that arrived from Notion over the ceiling (2026-12-07, MESITA-6286): the move was
// word for word, and a page with no sub-headings cannot be split without rewriting it. Each row
// is ceilingFor() of the file as it arrived and is a debt: split the file by topic and delete
// the row. A row is never raised and never added.
export const DOC_OVERSIZE: Record<string, number> = {};

/** The ceiling one docs/ file owes. */
export function docBudgetFor(path: string): number {
  return DOC_OVERSIZE[path] ?? DOC_FILE_WORD_BUDGET;
}
const DOC_FILE_RE = /^docs\/([a-z0-9-]+)\/([a-z0-9][a-z0-9-]*|README)\.md$/;

/** `docs/README.md`, or `docs/<domain>/<topic>.md` for a listed domain: lower-case kebab names, one level deep. */
export function isDocsFile(path: string): boolean {
  if (path === "docs/README.md") return true;
  const m = path.match(DOC_FILE_RE);
  return m !== null && DOCS_DOMAINS.includes(m[1]);
}

/** What the tracked docs/ files owe beyond their names: every listed domain has its README.md index. */
export function docsShapeProblems(tracked: string[]): string[] {
  const have = new Set(tracked);
  const problems: string[] = [];
  if (!have.has("docs/README.md")) problems.push("docs/README.md: missing; it is the index of the domains");
  for (const d of DOCS_DOMAINS) {
    if (!have.has(`docs/${d}/README.md`)) problems.push(`docs/${d}/README.md: missing; every domain folder has its index`);
  }
  return problems;
}

export function overDocBudgetMessage(path: string, words: number): string {
  return `${path}: ${words}/${docBudgetFor(path)} words; split it by topic into smaller files in the same folder (rules/lifecycle.md, KADLC)`;
}

// ── Diagrams: one lifecycle per file, in docs/diagrams/ (MESITA-7098) ───────
// Pato's list (2026-12-15); inside docs/ since 2026-12-18 (Pato), not a domain. A new lifecycle is
// a visible row here; each file owes the Docs' ceiling.
export const DIAGRAMS = ["README", "bid", "commerce-account", "memo", "money", "place", "refund", "reservation", "visit", "voucher"];

/** `docs/diagrams/<name>.md` for a listed name, nothing deeper. */
export function isDiagramFile(path: string): boolean {
  const m = path.match(/^docs\/diagrams\/([A-Za-z-]+)\.md$/);
  return m !== null && DIAGRAMS.includes(m[1]);
}

// ── Future: one system per file, in docs/future/ (MESITA-7227) ──────────────
// The systems Mesita may build or bring back, none offered today (Pato,
// 2026-12-17); inside docs/ since 2026-12-18 (Pato), not a domain. A new one is a visible row here; one that ships, or is dropped,
// loses its row and its file. Each file owes the Docs' ceiling.
export const FUTURE = [
  "README",
  "billing",
  "business-api-and-pos",
  "business-console",
  "business-phone-app",
  "credit-requests",
  "discovery-unsold-credit",
  "email-migration",
  "empty-tables",
  "events",
  "express-website",
  "go-add",
  "go-gifts",
  "go-premier",
  "go-reservations",
  "go-vouchers",
  "google-business-profile",
  "google-cutoff",
  "guest-calls",
  "loyalty-cards",
  "mcp-connector",
  "memo-chat",
  "mesita-go",
  "mesita-line",
  "mesita-one",
  "mesita-stories",
  "organizations",
  "place-modules",
  "portuguese",
  "special-vouchers",
];

/** `docs/future/<name>.md` for a listed name, nothing deeper. */
export function isFutureFile(path: string): boolean {
  const m = path.match(/^docs\/future\/([A-Za-z-]+)\.md$/);
  return m !== null && FUTURE.includes(m[1]);
}

// ── Thesis: what Mesita tells investors, in thesis/ (MESITA-7645) ───────────
// Beside docs/, not inside it (Pato, 2026-12-21): the thesis and the pitch are
// drafts for investors, not how Mesita works. A new file is a visible row here;
// each owes the Docs' ceiling.
// thesis.md is the one mesita.ai prints; the other five are the theses Pato
// plans to publish after it (MESITA-8143).
export const THESIS = ["bids", "customers-tomorrow", "go-to-market", "magnetic-customers", "pitch", "prepayments", "thesis"];

/** `thesis/<name>.md` for a listed name, nothing deeper. */
export function isThesisFile(path: string): boolean {
  const m = path.match(/^thesis\/([a-z-]+)\.md$/);
  return m !== null && THESIS.includes(m[1]);
}

// ── Markdown allowlist (Rules §0) ───────────────────────────────────────────
// Markdown in the repo is allowlisted (rules/markdowns.md): knowledge lives in
// docs/ (isDocsFile above), task/commit context lives in Linear, code
// explanation lives in code comments. The ONLY tracked files allowed are the
// CLAUDE.md cards, the law in rules/ (RULES_BUDGETS), the two cards beside it
// (rules/chat-instructions.md, MESITA-1762; rules/redeye.md, MESITA-1989), the
// Docs tree, the diagrams (isDiagramFile), the future systems (isFutureFile), the thesis (isThesisFile), and agent tooling config. Anything else fails CI.
//
// KEEP IN SYNC with the `paths:` filters in .github/workflows/rules.yml — YAML
// cannot import from TS, so the extension set is stated in both places. An
// extension scanned here but missing there is worse than not scanning it: the
// workflow never fires, so the gate looks green because it never ran.
export const MD_SCAN_EXTS = [".md", ".mdx", ".markdown"];

/** `.md` -> `*.[mM][dD]`: the one spelling a case-sensitive git pathspec and a GitHub
 *  path filter both match in every case, so `Notes.Md` cannot slip past either. */
export function caseInsensitiveGlob(ext: string): string {
  return "*" + ext.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
}

export const MD_SCAN_GLOBS = MD_SCAN_EXTS.map(caseInsensitiveGlob);

/** Whether a path's extension, lower-cased, is one of `exts`. */
export function hasExt(path: string, exts: string[]): boolean {
  const lower = path.toLowerCase();
  return exts.some((e) => lower.endsWith(e));
}

// Root-anchored ON PURPOSE. A nested tooling dir (e.g. apps/<app>/.claude/)
// is a second rule-layering mechanism outside the allowlist and the budgets.
// Package rules belong in that package's CLAUDE.md.
//
// Allowlisted ≠ unmeasured: a skill owes its directory's word budget
// (SKILL_BUDGETS above), every other file here a CARD_BUDGETS row. The
// allowlist decides what may exist, the budget decides how big it may get.
export const MD_ALLOW_DIRS = [".claude/", ".github/"];

// ── Forbidden asset extensions (MESITA-1077) ───────────────────────────────
// `image-size` carries four high-severity advisories with NO patched release
// (2.0.2 is latest; the advisories cover `<= 2.0.2`). It is transitive through
// metro — build-time only, never in a shipped binary — and both advisories are
// infinite loops in the ICNS parser and the JXL/HEIF parsers specifically. The
// alerts were dismissed as `not_used` on exactly one premise: the repo ships no
// asset in any of those formats. That premise was a sentence in a dismissal;
// this list makes it a check. Add one such asset and the build the advisory
// describes becomes reachable, with nothing left to notice — a dismissed alert
// never reopens on its own.
//
// Matched case-insensitively: an iPhone export is `IMG_1234.HEIC`, so a
// lowercase-only gate would miss the single likeliest way one arrives.
export const FORBIDDEN_ASSET_EXTS = [".icns", ".jxl", ".heif", ".heic"];

// Same KEEP IN SYNC contract as MD_SCAN_GLOBS: every glob here must appear in
// the `paths:` filters of .github/workflows/rules.yml under BOTH events, or the
// workflow never fires on the file it exists to reject. Upper case is spelled
// out as character classes because both git pathspecs and GitHub path filters are
// case-sensitive. The scan itself lists every tracked file once and filters by
// lower-cased extension in TypeScript, so a mixed-case name is caught too.
export const FORBIDDEN_ASSET_GLOBS = FORBIDDEN_ASSET_EXTS.map(caseInsensitiveGlob);

/** Tracked paths whose extension is one the unpatched parsers choke on. */
export function findForbiddenAssets(tracked: string[]): string[] {
  return tracked.filter((f) => {
    const lower = f.toLowerCase();
    return FORBIDDEN_ASSET_EXTS.some((ext) => lower.endsWith(ext));
  });
}

export function forbiddenAssetMessage(path: string): string {
  return `FORBIDDEN ASSET: ${path} — ${FORBIDDEN_ASSET_EXTS.join("/")} are the formats ` +
    `image-size's unpatched advisories parse into an infinite loop (MESITA-1077). ` +
    `The Dependabot dismissal holds only while the repo ships none: convert it to ` +
    `png/svg/jpg, or reopen the alerts before landing this.`;
}

const repoRoot = dirname(dirname(fromFileUrl(import.meta.url)));

export type Target = { label: string; dir: string; quickstart: boolean; budget?: number };

// `budget` omitted = DEFAULT_PACKAGE_WORD_BUDGET, the ceiling a new package's
// card starts from. A card is law only: the rules an agent needs before its
// first edit. A test a card names must exist (namedTestProblems); the MVP test
// rule lives in the root tail (MESITA-2600). Product description lives in Notion Docs. Every row below is
// ceilingFor() of the 2026-10-18 rewrite (MESITA-2394); one above the default
// names why.
export const TARGETS: Target[] = [
  // 220 → 250 (Pato, 2026-12-12, MESITA-6790): the Browser line, one Chrome window per agent.
  { label: "root", dir: repoRoot, quickstart: true, budget: 250 },
  { label: "apps/web-admin", dir: join(repoRoot, "apps", "web-admin"), quickstart: false, budget: 205 },
  { label: "apps/web-landing", dir: join(repoRoot, "apps", "web-landing"), quickstart: false, budget: 104 },
  // ceilingFor(166): the one-surface line (Rules §2, MESITA-7226).
  { label: "apps/web-business", dir: join(repoRoot, "apps", "web-business"), quickstart: false, budget: 186 },
  { label: "apps/web-service", dir: join(repoRoot, "apps", "web-service"), quickstart: false, budget: 60 },
  { label: "apps/web-rewards", dir: join(repoRoot, "apps", "web-rewards"), quickstart: false, budget: 80 },
  { label: "apps/web-go", dir: join(repoRoot, "apps", "web-go"), quickstart: false, budget: 80 },
  // The phone app: the layer rule, the commands, the nevers (MESITA-4930);
  // ceilingFor(242) since the Business app was deprecated (Rules §2, MESITA-7226).
  // 267 → 280 (MESITA-8138): the card gained its Web line, Mesita in a browser.
  { label: "apps/mobile", dir: join(repoRoot, "apps", "mobile"), quickstart: false, budget: 280 },
  // The deploy path, the ACL and the RLS rules no test pins.
  { label: "supabase", dir: join(repoRoot, "supabase"), quickstart: false, budget: 351 },
  // The place screen's package: its generated copies and what feeds them.
  { label: "packages/place-profile", dir: join(repoRoot, "packages", "place-profile"), quickstart: false },
  // The Enricher's Render workflow.
  { label: "render", dir: join(repoRoot, "render"), quickstart: false },
  // The reservation agents' generated mirror (MESITA-3972).
  { label: "elevenlabs", dir: join(repoRoot, "elevenlabs"), quickstart: false, budget: 200 },
];

/** Repo-relative paths every tracked markdown file is checked against. */
export function buildAllowedFiles(targets: Target[], root: string): Set<string> {
  return new Set<string>([
    ...Object.keys(RULES_BUDGETS),
    "rules/chat-instructions.md",
    "rules/redeye.md",
    ...targets.flatMap(({ dir }) => {
      const rel = dir === root ? "" : dir.slice(root.length + 1) + "/";
      return [`${rel}CLAUDE.md`];
    }),
  ]);
}

export function findStrayMarkdown(tracked: string[], allowed: Set<string>): string[] {
  return tracked.filter((f) =>
    !allowed.has(f) && !isDocsFile(f) && !isDiagramFile(f) && !isFutureFile(f) && !isThesisFile(f) && !MD_ALLOW_DIRS.some((d) => f.startsWith(d))
  );
}

export type MarkerSpan = { start: number; end: number };

/**
 * Locate the generated quickstart block. Exactly one START must precede exactly
 * one END; anything else is ambiguous and must fail rather than guess which
 * span to overwrite.
 */
export function findMarkerSpan(text: string): MarkerSpan | null {
  const s = text.indexOf(START);
  const e = text.indexOf(END);
  if (s === -1 || e === -1 || s > e) return null;
  if (text.indexOf(START, s + 1) !== -1) return null;
  if (text.indexOf(END, e + END.length) !== -1) return null;
  return { start: s, end: e };
}

/** The root file's hand-written tail: everything below the END marker. */
export function rootTail(text: string): string {
  const span = findMarkerSpan(text);
  return span === null ? text : text.slice(span.end + END.length);
}

// ── Cards: every test a card names must exist ──────────────────────────────
// A card that points at a deleted test sends the next agent hunting for a file
// that is gone. Names come in three shapes: a bare basename (`actions.test.ts`),
// a partial path (`components/Sidebar.test.ts`) and a full path across packages;
// real paths carry `(app)` and `[id]`, so the whole backticked span is the name.
const NAMED_TEST = /`([^`\n]+?\.test\.tsx?)`/g;

/** Every backticked `….test.ts(x)` span in a card, in order, deduplicated. */
export function namedTests(text: string): string[] {
  return [...new Set([...text.matchAll(NAMED_TEST)].map((m) => m[1]!.replace(/^\.\//, "")))];
}

/** A name resolves when a tracked path is it, or ends with `/` + it. */
export function resolvesTo(name: string, tracked: string[]): boolean {
  return tracked.some((p) => p === name || p.endsWith(`/${name}`));
}

export function missingTestMessage(card: string, name: string): string {
  return `${card}: names ${name}, which does not exist; drop the name, keep the rule`;
}

export function namedTestProblems(cards: Map<string, string>, tracked: string[]): string[] {
  const problems: string[] = [];
  for (const [card, text] of cards) {
    for (const name of namedTests(text)) {
      if (!resolvesTo(name, tracked)) problems.push(missingTestMessage(card, name));
    }
  }
  return problems;
}

export type BudgetCheck = { label: string; words: number; budget: number; over: boolean };

/**
 * Every budget a single CLAUDE.md owes. Package files owe one; the root owes
 * two — the generated block and the hand-written tail are separate surfaces
 * with separate cures.
 */
export function budgetsFor(target: Target, text: string): BudgetCheck[] {
  const budget = target.budget ?? DEFAULT_PACKAGE_WORD_BUDGET;
  const measured = target.quickstart ? rootTail(text) : text;
  const label = target.quickstart ? "CLAUDE.md tail" : `${target.label}/CLAUDE.md`;
  const words = countWords(measured);
  return [{ label, words, budget, over: words > budget }];
}

// ── Skills: which files a skill budget measures ─────────────────────────────
// Project-local skills ONLY. gstack ships its skills as symlinks from a
// separate repo (~/.claude/gstack); measuring those would budget files this
// repo does not own and cannot rewrite. Two filters keep them out: the file
// must be TRACKED here, and it must be a regular blob (git mode 100644/100755),
// never a symlink (120000).
export const SKILLS_DIR = ".claude/skills/";

export type LsFile = { mode: string; path: string };

/** Parse `git ls-files -s` output: `<mode> <sha> <stage>\t<path>`. */
export function parseLsFiles(stdout: string): LsFile[] {
  return stdout.split("\n").flatMap((line) => {
    const tab = line.indexOf("\t");
    if (tab === -1) return [];
    const mode = line.slice(0, line.indexOf(" "));
    const path = line.slice(tab + 1);
    return path ? [{ mode, path }] : [];
  });
}

/** `.claude/skills/<name>/<anything>.md` → `<name>`; anything else → null. */
export function skillNameOf(path: string): string | null {
  if (!path.startsWith(SKILLS_DIR)) return null;
  const [name, ...rest] = path.slice(SKILLS_DIR.length).split("/");
  return name && rest.length > 0 ? name : null;
}

/** Group a skill's tracked markdown under its name — one budget per skill. */
export function groupSkillDocs(files: LsFile[]): Map<string, string[]> {
  const bySkill = new Map<string, string[]>();
  for (const { mode, path } of files) {
    if (mode === "120000") continue; // symlinked in from another repo
    const name = skillNameOf(path);
    if (name === null) continue;
    const paths = bySkill.get(name);
    if (paths) paths.push(path);
    else bySkill.set(name, [path]);
  }
  for (const paths of bySkill.values()) paths.sort();
  return bySkill;
}

export function skillBudgetCheck(name: string, words: number, budgets: Record<string, number> = SKILL_BUDGETS): BudgetCheck {
  const budget = budgets[name] ?? DEFAULT_SKILL_WORD_BUDGET;
  return { label: `${SKILLS_DIR}${name}/`, words, budget, over: words > budget };
}

export function overBudgetMessage({ label, words, budget }: BudgetCheck): string {
  return `${label}: ${words}/${budget} words; cut, or raise its row in sync-rules.ts with a reason`;
}

async function main(): Promise<void> {
  const rawArgs = [...Deno.args];
  const check = rawArgs.includes("--check");
  const onlyIdx = rawArgs.indexOf("--only");
  const only = onlyIdx === -1 ? undefined : rawArgs[onlyIdx + 1];

  const targets = only ? TARGETS.filter((t) => t.label === only) : TARGETS;
  if (only && targets.length === 0) {
    console.error(`unknown --only label: ${only}`);
    Deno.exit(1);
  }

  const canonical = quickstartFrom(await Deno.readTextFile(join(repoRoot, "rules", "README.md")));
  if (canonical === null) {
    console.error(missingBootMessage());
    Deno.exit(1);
  }
  const block = `${START}\n${canonical}\n${END}`;

  let updated = 0, drifted = 0, failed = 0;
  const cards = new Map<string, string>();

  async function reconcile(path: string, next: string, label: string): Promise<void> {
    let current: string | null;
    try {
      current = await Deno.readTextFile(path);
    } catch {
      current = null;
    }
    if (current === next) return;
    drifted++;
    if (check) {
      console.error(`OUT OF SYNC: ${label}`);
      return;
    }
    await Deno.writeTextFile(path, next);
    updated++;
    console.log(`updated: ${label}`);
  }

  for (const target of targets) {
    const { label, dir, quickstart } = target;
    const claudePath = join(dir, "CLAUDE.md");
    let text: string;
    try {
      text = await Deno.readTextFile(claudePath);
    } catch {
      console.error(`MISSING: ${label}/CLAUDE.md`);
      failed++;
      continue;
    }
    let nextClaude: string;
    if (quickstart) {
      const span = findMarkerSpan(text);
      if (span === null) {
        console.error(`BAD MARKERS (need exactly one START before one END): ${label}/CLAUDE.md`);
        failed++;
        continue;
      }
      nextClaude = text.slice(0, span.start) + block + text.slice(span.end + END.length);
    } else {
      if (text.includes("RULES-QUICKSTART:")) {
        console.error(
          `QUICKSTART MARKERS IN PACKAGE FILE (the block lives at the root only): ${label}/CLAUDE.md`,
        );
        failed++;
        continue;
      }
      nextClaude = text;
    }
    await reconcile(claudePath, nextClaude, `${label}/CLAUDE.md`);

    cards.set(`${label}/CLAUDE.md`, nextClaude);

    // Budget the file we just wrote, not the one we read.
    for (const b of budgetsFor(target, nextClaude)) {
      if (b.over) {
        console.error(overBudgetMessage(b));
        failed++;
      }
    }
  }

  const quickstartWords = countWords(canonical);
  if (quickstartWords > QUICKSTART_WORD_BUDGET) {
    console.error(
      overBudgetMessage({
        label: "rules/README.md §0",
        words: quickstartWords,
        budget: QUICKSTART_WORD_BUDGET,
        over: true,
      }),
    );
    failed++;
  }

  const chatWords = countWords(
    await Deno.readTextFile(join(repoRoot, "rules", "chat-instructions.md")),
  );
  if (chatWords > CHAT_INSTRUCTIONS_WORD_BUDGET) {
    console.error(
      overBudgetMessage({
        label: "rules/chat-instructions.md",
        words: chatWords,
        budget: CHAT_INSTRUCTIONS_WORD_BUDGET,
        over: true,
      }),
    );
    failed++;
  }

  const redeyeWords = countWords(
    await Deno.readTextFile(join(repoRoot, "rules", "redeye.md")),
  );
  if (redeyeWords > REDEYE_WORD_BUDGET) {
    console.error(
      overBudgetMessage({
        label: "rules/redeye.md",
        words: redeyeWords,
        budget: REDEYE_WORD_BUDGET,
        over: true,
      }),
    );
    failed++;
  }

  for (const [path, budget] of Object.entries(RULES_BUDGETS)) {
    let words: number;
    try {
      words = countWords(await Deno.readTextFile(join(repoRoot, path)));
    } catch {
      console.error(`MISSING: ${path}`);
      failed++;
      continue;
    }
    if (words > budget) {
      console.error(overBudgetMessage({ label: path, words, budget, over: true }));
      failed++;
    }
  }

  try {
    const ls = new Deno.Command("git", {
      // `-s` so the skill budgets can tell a real file from a symlink.
      args: ["ls-files", "-s"],
      cwd: repoRoot,
      stdout: "piped",
      stderr: "piped",
    });
    const out = await ls.output();
    if (out.success) {
      const files = parseLsFiles(new TextDecoder().decode(out.stdout))
        .filter(({ path }) => hasExt(path, MD_SCAN_EXTS));
      const tracked = files.map(({ path }) => path);

      // Skills are allowlisted but not exempt: measured per directory.
      for (const [name, paths] of groupSkillDocs(files)) {
        let words = 0;
        for (const p of paths) words += countWords(await Deno.readTextFile(join(repoRoot, p)));
        const b = skillBudgetCheck(name, words);
        if (b.over) {
          console.error(overBudgetMessage(b));
          failed++;
        }
      }

      // Every other file in a tooling dir owes its own row.
      for (const path of tracked.filter(isToolingCard)) {
        if (!(path in CARD_BUDGETS)) {
          console.error(unbudgetedCardMessage(path));
          failed++;
          continue;
        }
        const words = countWords(await Deno.readTextFile(join(repoRoot, path)));
        const b = cardBudgetCheck(path, words);
        if (b.over) {
          console.error(overBudgetMessage(b));
          failed++;
        }
      }

      for (const problem of docsShapeProblems(tracked)) {
        console.error(problem);
        failed++;
      }
      for (const path of tracked.filter((f) => isDocsFile(f) || isDiagramFile(f) || isFutureFile(f) || isThesisFile(f))) {
        const words = countWords(await Deno.readTextFile(join(repoRoot, path)));
        if (words > docBudgetFor(path)) {
          console.error(overDocBudgetMessage(path, words));
          failed++;
        }
      }

      const strays = findStrayMarkdown(tracked, buildAllowedFiles(TARGETS, repoRoot));
      for (const f of strays) {
        console.error(
          `STRAY MARKDOWN: ${f} — markdown in the repo is allowlisted (rules/markdowns.md). ` +
            `Knowledge → docs/<domain>/<topic>.md, a listed domain, lower-case kebab name, one level deep; ` +
            `a system not offered today → docs/future/<name>.md, a listed name; ` +
            `the investor thesis or pitch → thesis/<name>.md, a listed name; ` +
            `task context → Linear; code notes → code comments; ` +
            `package rules → that package's CLAUDE.md; law → rules/ (Rules §0).`,
        );
      }
      failed += strays.length;
    } else {
      console.error("markdown allowlist: `git ls-files` failed — check skipped (not a git checkout?)");
      if (check) failed++;
    }
  } catch (err) {
    console.error(`markdown allowlist: could not run git (${err}) — check skipped`);
    if (check) failed++;
  }

  try {
    const ls = new Deno.Command("git", { args: ["ls-files"], cwd: repoRoot, stdout: "piped", stderr: "piped" });
    const out = await ls.output();
    if (out.success) {
      const tracked = new TextDecoder().decode(out.stdout).split("\n").filter(Boolean);
      const missing = namedTestProblems(cards, tracked);
      for (const m of missing) console.error(m);
      failed += missing.length;
    } else {
      console.error("named tests: `git ls-files` failed — check skipped (not a git checkout?)");
      if (check) failed++;
    }
  } catch (err) {
    console.error(`named tests: could not run git (${err}) — check skipped`);
    if (check) failed++;
  }

  // Its own filter on the tracked list: the stray-markdown filter would otherwise see an
  // .icns and reject it with a message about knowledge docs, the wrong instruction.
  try {
    const ls = new Deno.Command("git", {
      args: ["ls-files"],
      cwd: repoRoot,
      stdout: "piped",
      stderr: "piped",
    });
    const out = await ls.output();
    if (out.success) {
      const tracked = new TextDecoder().decode(out.stdout).split("\n").filter(Boolean);
      // Re-filtered in TS, not trusted from the pathspec: the extension list is
      // the law, the globs are only how git is asked.
      const forbidden = findForbiddenAssets(tracked);
      for (const f of forbidden) console.error(forbiddenAssetMessage(f));
      failed += forbidden.length;
    } else {
      console.error("forbidden assets: `git ls-files` failed — check skipped (not a git checkout?)");
      if (check) failed++;
    }
  } catch (err) {
    console.error(`forbidden assets: could not run git (${err}) — check skipped`);
    if (check) failed++;
  }

  console.log(`\nsync-rules: ${updated} updated, ${drifted} drifted, ${failed} failed.`);
  if (failed > 0 || (check && drifted > 0)) {
    Deno.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
