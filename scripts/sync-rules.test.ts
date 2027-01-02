// sync-rules.test.ts — the gate that guards the gates.
//
// scripts/sync-rules.ts enforces the two Rules §0 laws (markdown
// allowlist, word budgets) plus the generated-file contract. A gate that
// silently stops biting still reports green, so every branch is exercised
// here — including the negative cases that prove a violation is actually
// rejected.
//
// Run: deno task test:rules   (CI: .github/workflows/rules.yml)

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";
import { parse as parseYaml } from "@std/yaml";

import {
  budgetsFor,
  buildAllowedFiles,
  CARD_BUDGETS,
  cardBudgetCheck,
  ceilingFor,
  CHAT_INSTRUCTIONS_WORD_BUDGET,
  REDEYE_WORD_BUDGET,
  countWords,
  DEFAULT_PACKAGE_WORD_BUDGET,
  DEFAULT_SKILL_WORD_BUDGET,
  END,
  findForbiddenAssets,
  findMarkerSpan,
  bootSection,
  DOC_FILE_WORD_BUDGET,
  DOC_OVERSIZE,
  docBudgetFor,
  DOCS_DOMAINS,
  docsShapeProblems,
  isDiagramFile,
  isFutureFile,
  isThesisFile,
  isDocsFile,
  findStrayMarkdown,
  FORBIDDEN_ASSET_EXTS,
  caseInsensitiveGlob,
  FORBIDDEN_ASSET_GLOBS,
  forbiddenAssetMessage,
  groupSkillDocs,
  isToolingCard,
  MD_ALLOW_DIRS,
  hasExt,
  MD_SCAN_EXTS,
  MD_SCAN_GLOBS,
  missingBootMessage,
  quickstartFrom,
  QUICKSTART_TITLE,
  RULES_BUDGETS,
  missingTestMessage,
  namedTestProblems,
  namedTests,
  resolvesTo,
  overBudgetMessage,
  parseLsFiles,
  QUICKSTART_WORD_BUDGET,
  rootTail,
  SKILL_BUDGETS,
  skillBudgetCheck,
  skillNameOf,
  SKILLS_DIR,
  START,
  TARGETS,
  unbudgetedCardMessage,
  type Target,
} from "./sync-rules.ts";

const repoRoot = dirname(dirname(fromFileUrl(import.meta.url)));

const pkg = (label: string, budget?: number): Target => ({
  label,
  dir: `${repoRoot}/${label}`,
  quickstart: false,
  budget,
});
const root = (): Target => ({ label: "root", dir: repoRoot, quickstart: true });

// ── countWords — one tokenizer, or two budgets measure different things ──────

Deno.test("countWords collapses every whitespace run", () => {
  assertEquals(countWords("one two three"), 3);
  assertEquals(countWords("  one \n\n two \t three  "), 3);
  assertEquals(countWords(""), 0);
  assertEquals(countWords("   \n  "), 0);
});

Deno.test("countWords counts markdown punctuation as part of its word", () => {
  // Budgets are a proxy for reading cost, not a lexer — `**bold**` is one word.
  assertEquals(countWords("**bold** `code` — dash"), 4);
});

// ── findMarkerSpan — ambiguity must fail, never guess ────────────────────────

const withBlock = (body: string) => `head\n${START}\n${body}\n${END}\ntail`;

Deno.test("findMarkerSpan locates exactly one well-formed block", () => {
  const span = findMarkerSpan(withBlock("x"));
  assert(span !== null);
  assert(span.start < span.end);
});

Deno.test("findMarkerSpan rejects every ambiguous shape", () => {
  assertEquals(findMarkerSpan("no markers at all"), null, "missing both");
  assertEquals(findMarkerSpan(`only ${START} here`), null, "missing END");
  assertEquals(findMarkerSpan(`only ${END} here`), null, "missing START");
  assertEquals(findMarkerSpan(`${END}\n${START}`), null, "END before START");
  assertEquals(findMarkerSpan(`${START}\n${START}\n${END}`), null, "duplicate START");
  assertEquals(findMarkerSpan(`${START}\n${END}\n${END}`), null, "duplicate END");
});

// ── rootTail — the hand-written half of the root file ────────────────────────

Deno.test("rootTail returns only what follows the END marker", () => {
  assertEquals(rootTail(withBlock("generated body")), "\ntail");
});

Deno.test("rootTail falls back to the whole file when markers are unusable", () => {
  // A package file has no markers; budgeting its whole body is the correct
  // fallback, not a crash.
  assertEquals(rootTail("plain package rules"), "plain package rules");
});

// ── Word budgets ─────────────────────────────────────────────────────────────

Deno.test("budgetsFor measures a package file whole, against the default ceiling", () => {
  const [b] = budgetsFor(pkg("apps/web-admin"), "word ".repeat(10));
  assertEquals(b.words, 10);
  assertEquals(b.budget, DEFAULT_PACKAGE_WORD_BUDGET);
  assertEquals(b.over, false);
});

Deno.test("budgetsFor flags an over-budget package file", () => {
  const [b] = budgetsFor(pkg("apps/web-admin"), "word ".repeat(DEFAULT_PACKAGE_WORD_BUDGET + 1));
  assertEquals(b.over, true);
});

Deno.test("budgetsFor is inclusive at the limit — exactly at budget passes", () => {
  const [b] = budgetsFor(pkg("apps/web-admin"), "word ".repeat(DEFAULT_PACKAGE_WORD_BUDGET));
  assertEquals(b.words, DEFAULT_PACKAGE_WORD_BUDGET);
  assertEquals(b.over, false);
});

Deno.test("an explicit ceiling overrides the default, in both directions", () => {
  const text = "word ".repeat(600);
  assertEquals(budgetsFor(pkg("apps/web-admin", 600), text)[0].over, false, "at its own ceiling");
  assertEquals(budgetsFor(pkg("apps/web-admin"), text)[0].over, true, "same text, default ceiling");
  // A ceiling can also be TIGHTER than the default — nothing assumes it only relaxes.
  assertEquals(budgetsFor(pkg("apps/web-admin", 100), "word ".repeat(150))[0].over, true);
});

Deno.test("budgetsFor measures the ROOT by its tail only, ignoring the generated block", () => {
  // The block is generated from the canonical source and carries the quickstart
  // budget; counting it twice would make the root permanently over.
  const bloatedBlock = "word ".repeat(DEFAULT_PACKAGE_WORD_BUDGET * 2);
  const [b] = budgetsFor(root(), withBlock(bloatedBlock));
  assertEquals(b.over, false, "generated block must not count against the tail budget");
  assertStringIncludes(b.label, "tail");
});

Deno.test("budgetsFor flags an over-budget ROOT tail", () => {
  const text = `${START}\nsmall\n${END}\n` + "word ".repeat(DEFAULT_PACKAGE_WORD_BUDGET + 1);
  const [b] = budgetsFor(root(), text);
  assertEquals(b.over, true);
});

Deno.test("every ceiling above the default belongs to a file that needs it", async () => {
  // Guards the ratchet: a raised ceiling with no file near it is a budget that
  // was bumped speculatively, which is the accretion this gate exists to stop.
  // A ceiling below the default is always allowed: tighter never needs a reason.
  for (const target of TARGETS) {
    if (target.budget === undefined || target.budget <= DEFAULT_PACKAGE_WORD_BUDGET) continue;
    const text = await Deno.readTextFile(join(target.dir, "CLAUDE.md"));
    const [b] = budgetsFor(target, text);
    assert(
      b.words > DEFAULT_PACKAGE_WORD_BUDGET,
      `${target.label} carries a ceiling of ${target.budget} above the default ${DEFAULT_PACKAGE_WORD_BUDGET} but is only ${b.words} words; drop the override`,
    );
  }
});

Deno.test("ceilingFor gives 10% headroom, never less than 20 words, in whole words", () => {
  assertEquals(ceilingFor(100), 120, "+20 beats +10%");
  assertEquals(ceilingFor(200), 220, "the two meet at 200, with no float rounding up to 221");
  assertEquals(ceilingFor(300), 330);
  assertEquals(ceilingFor(301), 332, "a fractional tenth rounds up");
});

Deno.test("overBudgetMessage names the file, the count and both fixes", () => {
  const msg = overBudgetMessage({ label: "apps/web-admin/CLAUDE.md", words: 211, budget: 200, over: true });
  assertEquals(msg, "apps/web-admin/CLAUDE.md: 211/200 words; cut, or raise its row in sync-rules.ts with a reason");
});

// ── Skill budgets — the surface `.claude/` used to hide from the ruler ───────

Deno.test("parseLsFiles reads the mode and path off `git ls-files -s`", () => {
  const files = parseLsFiles(
    "100644 62a2a8b 0\t.claude/skills/doctor/SKILL.md\n" +
      "120000 b8677c6 0\t.claude/skills/gstack-ship/SKILL.md\n" +
      "\n",
  );
  assertEquals(files, [
    { mode: "100644", path: ".claude/skills/doctor/SKILL.md" },
    { mode: "120000", path: ".claude/skills/gstack-ship/SKILL.md" },
  ]);
});

Deno.test("skillNameOf names only files INSIDE a skill directory", () => {
  assertEquals(skillNameOf(`${SKILLS_DIR}doctor/SKILL.md`), "doctor");
  assertEquals(skillNameOf(`${SKILLS_DIR}doctor/references/queries.md`), "doctor");
  assertEquals(skillNameOf(`${SKILLS_DIR}loose.md`), null, "not in a skill dir");
  assertEquals(skillNameOf(".claude/settings.json"), null);
  assertEquals(skillNameOf("apps/web-admin/CLAUDE.md"), null);
});

Deno.test("groupSkillDocs budgets the whole skill DIRECTORY, not just SKILL.md", () => {
  // Otherwise the cure for an over-budget SKILL.md is to move half of it into a
  // sibling file — the same words, one more file, and the gate reports green.
  const grouped = groupSkillDocs([
    { mode: "100644", path: `${SKILLS_DIR}doctor/SKILL.md` },
    { mode: "100644", path: `${SKILLS_DIR}doctor/reference.md` },
    { mode: "100644", path: `${SKILLS_DIR}other/SKILL.md` },
  ]);
  assertEquals(grouped.get("doctor"), [
    `${SKILLS_DIR}doctor/SKILL.md`,
    `${SKILLS_DIR}doctor/reference.md`,
  ]);
  assertEquals(grouped.get("other")?.length, 1);
});

Deno.test("groupSkillDocs skips symlinks — gstack skills live in another repo", () => {
  // ~/.claude/gstack is a separate checkout symlinked in. Budgeting it would
  // measure files this repo neither owns nor can rewrite.
  const grouped = groupSkillDocs([
    { mode: "120000", path: `${SKILLS_DIR}ship/SKILL.md` },
    { mode: "100644", path: `${SKILLS_DIR}doctor/SKILL.md` },
  ]);
  assertEquals([...grouped.keys()], ["doctor"]);
});

Deno.test("skillBudgetCheck defaults, overrides, and is inclusive at the limit", () => {
  const overrides = { "big-skill": 3000 };
  assertEquals(skillBudgetCheck("fresh-skill", DEFAULT_SKILL_WORD_BUDGET).over, false);
  assertEquals(skillBudgetCheck("fresh-skill", DEFAULT_SKILL_WORD_BUDGET + 1).over, true);
  assertEquals(skillBudgetCheck("big-skill", 3000, overrides).over, false, "at its own ceiling");
  assertEquals(skillBudgetCheck("big-skill", 3001, overrides).over, true);
  assertEquals(skillBudgetCheck("doctor", 1).label, `${SKILLS_DIR}doctor/`);
});

/** Every skill this repo owns → its total tracked-markdown word count. */
async function shippedSkills(): Promise<Map<string, number>> {
  const root = join(repoRoot, ".claude", "skills");
  const totals = new Map<string, number>();
  for await (const entry of Deno.readDir(root)) {
    // readDir does not follow symlinks: a symlinked-in gstack skill is neither
    // isDirectory nor isFile, so it drops out here exactly as mode 120000 does.
    if (!entry.isDirectory) continue;
    totals.set(entry.name, await wordsUnder(join(root, entry.name)));
  }
  return totals;
}

async function wordsUnder(dir: string): Promise<number> {
  let words = 0;
  for await (const entry of Deno.readDir(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory) words += await wordsUnder(path);
    else if (entry.isFile && hasExt(entry.name, MD_SCAN_EXTS)) {
      words += countWords(await Deno.readTextFile(path));
    }
  }
  return words;
}

Deno.test("every explicit skill ceiling is justified by a skill that needs it", async () => {
  const shipped = await shippedSkills();
  for (const [name, ceiling] of Object.entries(SKILL_BUDGETS)) {
    const words = shipped.get(name);
    assert(words !== undefined, `SKILL_BUDGETS names "${name}", which this repo does not ship`);
    assert(
      words > DEFAULT_SKILL_WORD_BUDGET,
      `${name} carries an explicit ceiling of ${ceiling} but is only ${words} words — drop the override`,
    );
  }
});

Deno.test("every shipped skill is within budget", async () => {
  const shipped = await shippedSkills();
  assert(shipped.size > 0, "no project-local skill found — the budget would be measuring nothing");
  for (const [name, words] of shipped) {
    const b = skillBudgetCheck(name, words);
    assert(!b.over, overBudgetMessage(b));
  }
});

// ── Tooling cards — every allowlisted markdown file owes a ceiling ───────────

Deno.test("isToolingCard is every root tooling dir's markdown, except a skill's", () => {
  assertEquals(isToolingCard(".github/README.md"), true);
  assertEquals(isToolingCard(".github/PULL_REQUEST_TEMPLATE.md"), true);
  assertEquals(isToolingCard(".cursor/rules/autonomy.mdc"), false, "Cursor is no longer an allowlisted tooling dir");
  assertEquals(isToolingCard(".claude/notes.md"), true);
  assertEquals(isToolingCard(`${SKILLS_DIR}doctor/SKILL.md`), false, "skills are budgeted per directory");
  assertEquals(isToolingCard(".github/workflows/rules.yml"), false);
  assertEquals(isToolingCard("apps/web-admin/.github/README.md"), false);
  assertEquals(isToolingCard("README.md"), false);
});

Deno.test("cardBudgetCheck uses the named ceiling and trips one word over", () => {
  assertEquals(cardBudgetCheck(".github/README.md", 150).over, false);
  assertEquals(cardBudgetCheck(".github/README.md", 151).over, true);
  assertEquals(cardBudgetCheck(".github/SECURITY.md", 100).over, false);
  assertEquals(cardBudgetCheck(".github/PULL_REQUEST_TEMPLATE.md", 61).over, true);
  assertEquals(cardBudgetCheck(".github/UNKNOWN.md", 1).over, true);
  assertEquals(cardBudgetCheck(".github/UNKNOWN.md", 1).budget, 0);
});

Deno.test("unbudgetedCardMessage names the file and the table", () => {
  const msg = unbudgetedCardMessage(".claude/notes.md");
  assertEquals(msg, ".claude/notes.md: no budget; add its CARD_BUDGETS row in sync-rules.ts (ceilingFor its words) and its Markdowns row");
});

Deno.test("every CARD_BUDGETS path is a shipped tooling card within its ceiling", async () => {
  for (const [path, budget] of Object.entries(CARD_BUDGETS)) {
    assert(isToolingCard(path), `${path} is not a tooling card; its row belongs elsewhere`);
    const text = await Deno.readTextFile(join(repoRoot, path));
    const words = countWords(text);
    assert(
      words <= budget,
      overBudgetMessage({ label: path, words, budget, over: true }),
    );
  }
});

// ── Allowlist ────────────────────────────────────────────────────────────────

const ALLOWED = buildAllowedFiles(TARGETS, repoRoot);

Deno.test("buildAllowedFiles covers the quickstart source and every CLAUDE.md, and no AGENTS.md", () => {
  for (const path of Object.keys(RULES_BUDGETS)) assert(ALLOWED.has(path), `${path} missing from allowlist`);
  assert(ALLOWED.has("rules/chat-instructions.md"));
  assert(ALLOWED.has("rules/redeye.md"));
  assert(!ALLOWED.has("rules/notes.md"), "rules/ is allowlisted by name, not wholesale");
  assert(ALLOWED.has("CLAUDE.md"));
  assert(!ALLOWED.has("AGENTS.md"), "Claude Code is the only agent: no AGENTS.md twin (MESITA-6758)");
  for (const { dir } of TARGETS) {
    if (dir === repoRoot) continue;
    const rel = dir.slice(repoRoot.length + 1);
    assert(ALLOWED.has(`${rel}/CLAUDE.md`), `${rel}/CLAUDE.md missing from allowlist`);
    assert(!ALLOWED.has(`${rel}/AGENTS.md`), `${rel}/AGENTS.md is allowlisted`);
  }
});

Deno.test("findStrayMarkdown passes the CLAUDE.md cards and root tooling dirs", () => {
  const clean = [
    "CLAUDE.md",
    "rules/README.md",
    "supabase/CLAUDE.md",
    ".claude/skills/doctor/SKILL.md",
    ".github/workflows/rules.yml.md",
  ];
  assertEquals(findStrayMarkdown(clean, ALLOWED), []);
});

Deno.test("findStrayMarkdown rejects AGENTS.md and the retired Cursor and Codex dirs (MESITA-6758)", () => {
  const strays = ["AGENTS.md", "apps/mobile/AGENTS.md", ".cursor/notes.md", ".codex/config.md"];
  assertEquals(findStrayMarkdown(strays, ALLOWED), strays);
});

Deno.test("docs/ holds one folder per listed domain, one file per topic, nothing deeper", () => {
  for (const ok of ["docs/README.md", "docs/credits/README.md", "docs/credits/stripe-connect.md", "docs/enrichment/ladder.md"]) {
    assert(isDocsFile(ok), ok);
    assertEquals(findStrayMarkdown([ok], ALLOWED), [], ok);
  }
  for (const bad of ["docs/notes.md", "docs/payments/README.md", "docs/credits/sub/pay.md", "docs/credits/Pay.md", "docs/credits/pay v2.md", "docs/credits/pay.mdx", "apps/web-admin/docs/credits/pay.md"]) {
    assert(!isDocsFile(bad), bad);
    assertEquals(findStrayMarkdown([bad], ALLOWED), [bad], bad);
  }
  const all = ["docs/README.md", ...DOCS_DOMAINS.map((d) => `docs/${d}/README.md`)];
  assertEquals(docsShapeProblems(all), []);
  assertEquals(docsShapeProblems(all.filter((p) => p !== "docs/places/README.md")).length, 1);
});

Deno.test("docs/diagrams/ holds the listed lifecycles only, nothing deeper", () => {
  assert(isDiagramFile("docs/diagrams/place.md"));
  assertEquals(findStrayMarkdown(["docs/diagrams/place.md"], ALLOWED), []);
  for (const bad of ["docs/diagrams/notes.md", "docs/diagrams/sub/place.md", "diagrams/place.md", "apps/mobile/diagrams/place.md"]) {
    assertEquals(findStrayMarkdown([bad], ALLOWED), [bad], bad);
  }
});

Deno.test("docs/future/ holds the listed systems only, nothing deeper", () => {
  assert(isFutureFile("docs/future/events.md"));
  assert(isThesisFile("thesis/thesis.md") && isThesisFile("thesis/pitch.md"));
  assert(isThesisFile("thesis/go-to-market.md") && isThesisFile("thesis/bids.md") && isThesisFile("thesis/magnetic-customers.md") && isThesisFile("thesis/customers-tomorrow.md") && isThesisFile("thesis/prepayments.md"));
  assert(!isThesisFile("thesis/notes.md") && !isThesisFile("thesis/a/thesis.md"));
  assertEquals(findStrayMarkdown(["docs/future/events.md"], ALLOWED), []);
  for (const bad of ["docs/future/notes.md", "docs/future/orders.md", "docs/future/sub/events.md", "future/events.md", "apps/mobile/future/events.md"]) {
    assertEquals(findStrayMarkdown([bad], ALLOWED), [bad], bad);
  }
});

Deno.test("the shipped Docs tree has every index and every file under the ceiling", async () => {
  const tracked: string[] = [];
  const walk = async (rel: string) => {
    for await (const e of Deno.readDir(join(repoRoot, rel))) {
      if (e.isDirectory) await walk(`${rel}/${e.name}`);
      else tracked.push(`${rel}/${e.name}`);
    }
  };
  await walk("docs");
  assertEquals(docsShapeProblems(tracked), []);
  // docs/diagrams/ and docs/future/ live inside docs/ but are their own families, not domains;
  // a diagram's drawings are .mmd beside its page.
  for (const path of tracked.filter((f) => !/^docs\/diagrams\/[a-z-]+\.mmd$/.test(f))) {
    assert(isDocsFile(path) || isDiagramFile(path) || isFutureFile(path), `${path} is not docs/<domain>/<topic>.md`);
    const words = countWords(await Deno.readTextFile(join(repoRoot, path)));
    assert(words <= docBudgetFor(path), `${path}: ${words}/${docBudgetFor(path)} words`);
  }
  // An oversize row is a debt on a real file that is still over the ceiling: a row left behind
  // after its file was split or deleted would quietly license the next oversize file of that name.
  for (const [path, budget] of Object.entries(DOC_OVERSIZE)) {
    assert(tracked.includes(path), `DOC_OVERSIZE names ${path}, which is gone: delete the row`);
    assert(budget > DOC_FILE_WORD_BUDGET, `${path}: a row at or under the ceiling is no row`);
    const words = countWords(await Deno.readTextFile(join(repoRoot, path)));
    assert(words > DOC_FILE_WORD_BUDGET, `${path} is ${words} words, under the ceiling: delete its DOC_OVERSIZE row`);
  }
});

Deno.test("findStrayMarkdown rejects knowledge markdown anywhere in the tree", () => {
  const strays = findStrayMarkdown(
    ["README.md", "docs/architecture.md", "apps/web-admin/DESIGN.md", "TODOS.md"],
    ALLOWED,
  );
  assertEquals(strays.length, 4);
});

Deno.test("findStrayMarkdown rejects a NESTED tooling dir", () => {
  // Root-anchored on purpose: a card parked in apps/<app>/.claude/ escapes the
  // allowlist and the budgets.
  const strays = findStrayMarkdown(["apps/web-admin/.claude/notes.md"], ALLOWED);
  assertEquals(strays.length, 1);
});

Deno.test("findStrayMarkdown treats a package CLAUDE.md of an unregistered package as a stray", () => {
  // Adding a package without a TARGETS entry must fail loudly rather than leave
  // its instruction files ungenerated and unbudgeted.
  const strays = findStrayMarkdown(["apps/web-newthing/CLAUDE.md"], ALLOWED);
  assertEquals(strays, ["apps/web-newthing/CLAUDE.md"]);
});

// ── The cross-file coupling that YAML cannot import ──────────────────────────

Deno.test("MD_SCAN_GLOBS scans every markdown spelling", () => {
  assert(MD_SCAN_GLOBS.includes("*.[mM][dD]"));
  assert(MD_SCAN_GLOBS.includes("*.[mM][dD][xX]"));
  assert(MD_SCAN_GLOBS.includes("*.[mM][aA][rR][kK][dD][oO][wW][nN]"));
});

Deno.test("every scanned extension also triggers rules.yml on push, and pull_request stays unfiltered", async () => {
  // An extension scanned here but absent from the `push` filter is worse than
  // not scanning it: the workflow never fires, so the gate reports green because
  // it never ran. This test is the only thing holding the two files together.
  // Both scan sets are covered: the markdown allowlist and the forbidden assets
  // run off the same `git ls-files` machinery and need the same trigger.
  //
  // `pull_request` is deliberately unfiltered (MESITA-1576): a required check
  // a path filter skips shows as Expected and blocks the PR forever, so every
  // PR triggers this workflow and its `changes` job decides whether there's
  // anything to check. That trivially covers every glob on the PR side — only
  // `push` still filters by path, so only push needs each glob spelled out.
  const yml = await Deno.readTextFile(join(repoRoot, ".github", "workflows", "rules.yml"));
  assert(
    /pull_request:\s*\{\}/.test(yml),
    "rules.yml's pull_request trigger must stay unfiltered (MESITA-1576) — a path filter here means the required check never reports on an out-of-scope PR",
  );
  for (const glob of [...MD_SCAN_GLOBS, ...FORBIDDEN_ASSET_GLOBS]) {
    assert(
      yml.includes(`"**/${glob}"`),
      `rules.yml must list "**/${glob}" under push paths`,
    );
  }
});

Deno.test("MD_ALLOW_DIRS entries are root-anchored directory prefixes", () => {
  for (const d of MD_ALLOW_DIRS) {
    assert(d.endsWith("/"), `${d} must end with / so it cannot prefix-match a sibling file`);
    assert(!d.startsWith("/"), `${d} must be repo-relative`);
  }
});

// ── Forbidden assets (MESITA-1077) ───────────────────────────────────────────

Deno.test("FORBIDDEN_ASSET_GLOBS matches every case of every extension", () => {
  // git pathspecs and GitHub path filters are both case-sensitive, and the
  // likeliest arrival of a HEIC is an iPhone export named IMG_1234.HEIC.
  for (const ext of FORBIDDEN_ASSET_EXTS) {
    assert(FORBIDDEN_ASSET_GLOBS.includes(caseInsensitiveGlob(ext)), `${ext} missing`);
  }
  assertEquals(caseInsensitiveGlob(".md"), "*.[mM][dD]");
});

Deno.test("findForbiddenAssets catches every vulnerable format, in any case", () => {
  const tracked = [
    "assets/brand/icon.icns",
    "apps/web-admin/public/hero.JXL",
    "assets/shot.heif",
    "apps/web-admin/public/IMG_0042.HEIC",
  ];
  assertEquals(findForbiddenAssets(tracked), tracked);
});

Deno.test("findForbiddenAssets passes the formats the repo actually ships", () => {
  assertEquals(
    findForbiddenAssets([
      "assets/brand/logo.svg",
      "apps/web-admin/public/og.png",
      "assets/deck.pdf",
      // Substring, not suffix: a directory named after the format is not one.
      "assets/heic-conversions/README.png",
    ]),
    [],
  );
});

Deno.test("the forbidden-asset message names the file and the issue", () => {
  const msg = forbiddenAssetMessage("assets/brand/icon.icns");
  assertStringIncludes(msg, "assets/brand/icon.icns");
  assertStringIncludes(msg, "MESITA-1077");
});

// ── The live repo must satisfy its own gates ─────────────────────────────────

// ── §0 — read out of rules/README.md, never copied by hand ──────────────────

Deno.test("bootSection reads exactly one `## 0. Boot` section and refuses none, two or an empty one", () => {
  assertEquals(bootSection("# Rules\n\nintro\n\n## 0. Boot\n\nthe law\n\nmore\n\n## 1. Protocol\n\nnot boot"), "the law\n\nmore");
  assertEquals(bootSection("## 0. Boot\nlast section, no heading after"), "last section, no heading after");
  assertEquals(bootSection("# Rules\n\n## 1. Protocol\n"), null);
  assertEquals(bootSection("## 0. Boot\na\n## 0. Boot\nb"), null, "two sections say nothing");
  assertEquals(bootSection("## 0. Boot\n\n## 1. Protocol"), null, "an empty §0 boots nobody");
  assertEquals(quickstartFrom("## 0. Boot\nthe law\n## 1. x"), `${QUICKSTART_TITLE}\n\nthe law`);
  assertEquals(quickstartFrom("no boot"), null);
  assertStringIncludes(missingBootMessage(), "NO BOOT SECTION");
});

Deno.test("the shipped §0 is within budget and is what the root CLAUDE.md carries", async () => {
  const canonical = quickstartFrom(await Deno.readTextFile(join(repoRoot, "rules", "README.md")));
  assert(canonical !== null, missingBootMessage());
  const words = countWords(canonical);
  assert(words <= QUICKSTART_WORD_BUDGET, `rules/README.md §0 is ${words} words > ${QUICKSTART_WORD_BUDGET}`);
  const root = await Deno.readTextFile(join(repoRoot, "CLAUDE.md"));
  assertStringIncludes(root, `${START}\n${canonical}\n${END}`);
});

Deno.test("every file of the law is within its budget", async () => {
  for (const [path, budget] of Object.entries(RULES_BUDGETS)) {
    const words = countWords(await Deno.readTextFile(join(repoRoot, path)));
    assert(words <= budget, overBudgetMessage({ label: path, words, budget, over: true }));
  }
});

Deno.test("the shipped chat boot card is within budget", async () => {
  const card = await Deno.readTextFile(join(repoRoot, "rules", "chat-instructions.md"));
  const words = countWords(card);
  assert(
    words <= CHAT_INSTRUCTIONS_WORD_BUDGET,
    `rules/chat-instructions.md is ${words} words > ${CHAT_INSTRUCTIONS_WORD_BUDGET}`,
  );
});

Deno.test("the shipped Redeye protocol is within budget", async () => {
  const card = await Deno.readTextFile(join(repoRoot, "rules", "redeye.md"));
  const words = countWords(card);
  assert(
    words <= REDEYE_WORD_BUDGET,
    `rules/redeye.md is ${words} words > ${REDEYE_WORD_BUDGET}`,
  );
});

// The protocol is the half of Redeye no gate can enforce, and the two clauses a drifting rewrite
// would soften first are the two that cost an agent nothing to ignore: asking, and stopping. A
// card that no longer forbids either still passes every other check here, so both are pinned.
Deno.test("the Redeye protocol still prohibits asking and still refuses to stop", async () => {
  const card = await Deno.readTextFile(join(repoRoot, "rules", "redeye.md"));
  assertStringIncludes(card, "Asking is prohibited");
  assertStringIncludes(card, "Never stop");
  assertStringIncludes(card, "decision:");
  assertStringIncludes(card, "needs-human");
  // The bypass is the whole point, and the claim surviving it is the whole safety.
  assertStringIncludes(card, "preflight.sh");
});

Deno.test("every shipped CLAUDE.md is within budget", async () => {
  for (const target of TARGETS) {
    const text = await Deno.readTextFile(join(target.dir, "CLAUDE.md"));
    for (const b of budgetsFor(target, text)) {
      assert(!b.over, overBudgetMessage(b));
    }
  }
});

Deno.test("no package CLAUDE.md carries the quickstart markers", async () => {
  for (const { label, dir, quickstart } of TARGETS) {
    if (quickstart) continue;
    const text = await Deno.readTextFile(join(dir, "CLAUDE.md"));
    assert(
      !text.includes("RULES-QUICKSTART:"),
      `${label}/CLAUDE.md carries quickstart markers — the block lives at the root only`,
    );
  }
});

// ── CI workflows: one gating pattern, and the required checks exist ─────────
//
// Every workflow runs on every PR (`pull_request: {}`) and a `changes` job's
// path filter decides which checks have anything to do. A gated check whose
// paths did not change is SKIPPED, and GitHub counts a SKIPPED required check
// as passing, so the PR merges. Two halves keep a broken `changes` job from
// passing a PR by skipping its checks: `!cancelled()` replaces the default
// `success()`, which skips every gated job the moment `changes` fails, and the
// gate compares against 'false': a filter that never ran leaves its output
// empty, and empty runs the check. The checks below pin both halves, and that
// .github/required-checks.json (what the ruleset requires) names real jobs.

type WorkflowJob = {
  name?: string;
  needs?: string | string[];
  if?: unknown;
  outputs?: Record<string, unknown>;
  steps?: { id?: string; uses?: string }[];
};
type Workflow = { file: string; on: Record<string, unknown>; jobs: Record<string, WorkflowJob> };

const GATE_IF = /^\$\{\{ !cancelled\(\) && needs\.changes\.outputs\.([A-Za-z0-9_-]+) != 'false' \}\}$/;
const GATE_IF_SHAPE = "${{ !cancelled() && needs.changes.outputs.<output> != 'false' }}";
// The raw filter output, or 'true' for every event but a PR. Never a comparison:
// `steps.filter.outputs.x == 'true'` turns a filter that never ran into 'false'.
const CHANGES_OUTPUT =
  /^\$\{\{ (?:github\.event_name != 'pull_request' && 'true' \|\| )?steps\.filter\.outputs\.([A-Za-z0-9_-]+) \}\}$/;
const CHANGES_OUTPUT_SHAPE =
  "${{ steps.filter.outputs.<filter> }}, or ${{ github.event_name != 'pull_request' && 'true' || steps.filter.outputs.<filter> }}";

function parseWorkflow(file: string, text: string): Workflow {
  const doc = (parseYaml(text) ?? {}) as Record<string, unknown>;
  const on = doc.on;
  return {
    file,
    on: typeof on === "string"
      ? { [on]: null }
      : Array.isArray(on)
      ? Object.fromEntries(on.map((event) => [String(event), null]))
      : ((on ?? {}) as Record<string, unknown>),
    jobs: (doc.jobs ?? {}) as Record<string, WorkflowJob>,
  };
}

async function readWorkflows(): Promise<Workflow[]> {
  const dir = join(repoRoot, ".github", "workflows");
  const workflows: Workflow[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (!entry.isFile || !/\.ya?ml$/.test(entry.name)) continue;
    workflows.push(parseWorkflow(`.github/workflows/${entry.name}`, await Deno.readTextFile(join(dir, entry.name))));
  }
  return workflows.sort((a, b) => a.file.localeCompare(b.file));
}

async function readRequiredChecks(): Promise<unknown> {
  return JSON.parse(await Deno.readTextFile(join(repoRoot, ".github", "required-checks.json")));
}

const checkName = (id: string, job: WorkflowJob) => job.name ?? id;
const needsOf = (job: WorkflowJob) => (job.needs === undefined ? [] : [job.needs].flat());

function gateProblems(workflows: Workflow[]): string[] {
  const problems: string[] = [];
  for (const w of workflows) {
    const outputs = Object.keys(w.jobs.changes?.outputs ?? {});
    for (const [id, job] of Object.entries(w.jobs)) {
      const needs = needsOf(job);
      if (!needs.includes("changes")) continue;
      const at = `${w.file} › ${id}`;
      if (needs.length !== 1) {
        problems.push(`${at}: needs ${needs.join(", ")}; a gated job needs \`changes\` alone — !cancelled() would run it past any other failed need`);
      }
      const gate = typeof job.if === "string" ? GATE_IF.exec(job.if) : null;
      if (!gate) {
        problems.push(`${at}: expected if: ${GATE_IF_SHAPE}, actual: ${job.if === undefined ? "(none)" : String(job.if)}`);
      } else if (!outputs.includes(gate[1])) {
        problems.push(`${at}: needs.changes.outputs.${gate[1]} is not an output of its changes job (outputs: ${outputs.join(", ") || "none"})`);
      }
    }
  }
  return problems;
}

function changesOutputProblems(workflows: Workflow[]): string[] {
  const problems: string[] = [];
  for (const w of workflows) {
    const changes = w.jobs.changes;
    if (!changes) continue;
    const steps = changes.steps ?? [];
    const filter = steps.findIndex((step) => step.id === "filter");
    if (filter === -1 || !steps[filter].uses?.startsWith("dorny/paths-filter@")) {
      problems.push(`${w.file} › changes: expected a dorny/paths-filter step with id: filter, actual: none`);
    } else if (filter !== steps.length - 1) {
      problems.push(`${w.file} › changes: expected the filter step last, actual: step ${filter + 1} of ${steps.length} — a later step can fail after the filter wrote 'false', and the gate skips`);
    }
    for (const [name, value] of Object.entries(changes.outputs ?? {})) {
      if (!CHANGES_OUTPUT.test(String(value))) {
        problems.push(`${w.file} › changes.outputs.${name}: expected ${CHANGES_OUTPUT_SHAPE}, actual: ${String(value)}`);
      }
    }
  }
  return problems;
}

function pullRequestFilterProblems(workflows: Workflow[]): string[] {
  const problems: string[] = [];
  for (const w of workflows) {
    if (!w.jobs.changes) continue;
    const pr = w.on.pull_request;
    const unfiltered = pr === null || (typeof pr === "object" && pr !== undefined && Object.keys(pr).length === 0);
    if (!("pull_request" in w.on) || !unfiltered) {
      problems.push(`${w.file}: expected on.pull_request: {} (the changes job does the filtering, so every check reports), actual: ${"pull_request" in w.on ? JSON.stringify(pr) : "no pull_request trigger"}`);
    }
  }
  return problems;
}

function requiredCheckProblems(workflows: Workflow[], required: unknown): string[] {
  if (!Array.isArray(required) || required.length === 0 || !required.every((n) => typeof n === "string" && n !== "")) {
    return [`.github/required-checks.json: expected a non-empty JSON array of check names, actual: ${JSON.stringify(required)}`];
  }
  const producers = new Map<string, string[]>();
  for (const w of workflows) {
    for (const [id, job] of Object.entries(w.jobs)) {
      const name = checkName(id, job);
      producers.set(name, [...(producers.get(name) ?? []), `${w.file} › ${id}`]);
    }
  }
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const name of required as string[]) {
    if (seen.has(name)) problems.push(`.github/required-checks.json: "${name}" is listed twice`);
    seen.add(name);
    const by = producers.get(name) ?? [];
    if (by.length === 0) {
      problems.push(`.github/required-checks.json: "${name}" is no job's name — a required check nothing reports blocks every PR as Expected`);
    } else if (by.length > 1) {
      problems.push(`.github/required-checks.json: "${name}" is the name of ${by.length} jobs (${by.join(", ")}) — one required name, one job`);
    }
  }
  return problems;
}

function unrequiredJobProblems(workflows: Workflow[], required: string[]): string[] {
  const problems: string[] = [];
  for (const w of workflows) {
    if (!("pull_request" in w.on) && !("pull_request_target" in w.on)) continue;
    for (const [id, job] of Object.entries(w.jobs)) {
      if (id === "changes") continue;
      const name = checkName(id, job);
      if (!required.includes(name)) {
        problems.push(`${w.file} › ${id}: "${name}" runs on every PR but is not in .github/required-checks.json — require it, or delete the job`);
      }
    }
  }
  return problems;
}

Deno.test("every job that needs `changes` is gated by the one pattern", async () => {
  const problems = gateProblems(await readWorkflows());
  assertEquals(problems, [], `\n${problems.join("\n")}`);
});

Deno.test("every `changes` output is its filter's raw output, so a filter that never ran runs the gate", async () => {
  const problems = changesOutputProblems(await readWorkflows());
  assertEquals(problems, [], `\n${problems.join("\n")}`);
});

Deno.test("a workflow with a `changes` job runs on every pull request", async () => {
  const problems = pullRequestFilterProblems(await readWorkflows());
  assertEquals(problems, [], `\n${problems.join("\n")}`);
});

Deno.test(".github/required-checks.json names each required check once, and exactly one job reports it", async () => {
  const problems = requiredCheckProblems(await readWorkflows(), await readRequiredChecks());
  assertEquals(problems, [], `\n${problems.join("\n")}`);
});

Deno.test("every job that runs on a pull request is a required check, or a `changes` job", async () => {
  const required = await readRequiredChecks();
  assert(Array.isArray(required), ".github/required-checks.json must be a JSON array");
  const problems = unrequiredJobProblems(await readWorkflows(), required as string[]);
  assertEquals(problems, [], `\n${problems.join("\n")}`);
});

Deno.test("the CI checks bite: each old shape is rejected", () => {
  const bad = parseWorkflow(
    "bad.yml",
    `
on:
  pull_request:
    paths: ["x/**"]
jobs:
  changes:
    outputs:
      changed: \${{ github.event_name != 'pull_request' || steps.filter.outputs.x == 'true' }}
    steps:
      - uses: dorny/paths-filter@0e4a8c6effa4802afeda77dc8d303f8176d7dfad
        id: filter
      - run: echo after the filter
  check:
    name: x check
    needs: changes
    if: needs.changes.outputs.changed == 'true'
  build:
    name: x build
    needs: [changes, check]
    if: \${{ !cancelled() && needs.changes.outputs.missing != 'false' }}
`,
  );
  const gates = gateProblems([bad]);
  assertEquals(gates.length, 3, gates.join("\n"));
  assertStringIncludes(gates.join("\n"), "expected if: ${{ !cancelled() && needs.changes.outputs.<output> != 'false' }}, actual: needs.changes.outputs.changed == 'true'");
  assertStringIncludes(gates.join("\n"), "needs changes, check");
  assertStringIncludes(gates.join("\n"), "needs.changes.outputs.missing is not an output");
  const outputs = changesOutputProblems([bad]);
  assertEquals(outputs.length, 2, outputs.join("\n"));
  assertStringIncludes(outputs.join("\n"), "expected the filter step last");
  assertStringIncludes(outputs.join("\n"), "changes.outputs.changed");
  assertEquals(pullRequestFilterProblems([bad]).length, 1);
  assertEquals(requiredCheckProblems([bad], ["x check", "x check", "nobody"]).length, 2);
  assertEquals(requiredCheckProblems([bad, { ...bad, file: "copy.yml" }], ["x check"]).length, 1);
  assertEquals(requiredCheckProblems([bad], "x check").length, 1);
  assertEquals(unrequiredJobProblems([bad], ["x check"]), [`bad.yml › build: "x build" runs on every PR but is not in .github/required-checks.json — require it, or delete the job`]);
});

Deno.test("the CI checks pass the canonical shape", () => {
  const good = parseWorkflow(
    "good.yml",
    `
on:
  push:
    branches: [main]
  pull_request: {}
jobs:
  changes:
    outputs:
      x: \${{ github.event_name != 'pull_request' && 'true' || steps.filter.outputs.x }}
      y: \${{ steps.filter.outputs.y }}
    steps:
      - uses: actions/checkout@v4
      - uses: dorny/paths-filter@0e4a8c6effa4802afeda77dc8d303f8176d7dfad
        id: filter
  check:
    name: x check
    needs: changes
    if: \${{ !cancelled() && needs.changes.outputs.x != 'false' }}
`,
  );
  assertEquals(gateProblems([good]), []);
  assertEquals(changesOutputProblems([good]), []);
  assertEquals(pullRequestFilterProblems([good]), []);
  assertEquals(requiredCheckProblems([good], ["x check"]), []);
  assertEquals(unrequiredJobProblems([good], ["x check"]), []);
});

// ── Cards: every named test exists (MESITA-2600) ─────────────────────────────

const TRACKED = [
  "apps/web-admin/src/app/actions.test.ts",
  "apps/web-admin/src/components/Sidebar.test.ts",
  "supabase/supabase/functions/_shared/guards/ef-caller-acl.test.ts",
  "apps/web-admin/src/app/(app)/places/[id]/page.test.tsx",
];

Deno.test("namedTests takes the whole backticked span, brackets and parens included", () => {
  const card = "Pinned by `actions.test.ts`, `components/Sidebar.test.ts` and `apps/web-admin/src/app/(app)/places/[id]/page.test.tsx`; `src/lib/__tests__/` is a dir.";
  assertEquals(namedTests(card), [
    "actions.test.ts",
    "components/Sidebar.test.ts",
    "apps/web-admin/src/app/(app)/places/[id]/page.test.tsx",
  ]);
});

Deno.test("a bare basename resolves against any directory", () => {
  assert(resolvesTo("actions.test.ts", TRACKED));
});

Deno.test("a partial path resolves only on a segment boundary", () => {
  assert(resolvesTo("components/Sidebar.test.ts", TRACKED));
  assert(!resolvesTo("bar.test.ts", ["src/sidebar.test.ts"]));
});

Deno.test("a cross-package path resolves", () => {
  assert(resolvesTo("supabase/supabase/functions/_shared/guards/ef-caller-acl.test.ts", TRACKED));
  assert(resolvesTo("_shared/guards/ef-caller-acl.test.ts", TRACKED));
});

Deno.test("a path with (app) and [id] resolves", () => {
  assert(resolvesTo("app/(app)/places/[id]/page.test.tsx", TRACKED));
});

Deno.test("a card naming a missing test fails with the drop-the-name message", () => {
  const cards = new Map([["apps/web-admin/CLAUDE.md", "Kept by `actions.test.ts`; once pinned by `social-v1.test.ts`."]]);
  const problems = namedTestProblems(cards, TRACKED);
  assertEquals(problems, [missingTestMessage("apps/web-admin/CLAUDE.md", "social-v1.test.ts")]);
  assertStringIncludes(problems[0]!, "drop the name, keep the rule");
});

