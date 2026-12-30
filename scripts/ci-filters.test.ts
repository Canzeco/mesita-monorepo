// A package's CI check runs when a file it reads from outside its own folder
// changes. #7220 changed supabase/supabase/functions/_shared/wallet/checkout-copy.ts,
// a web-business test imports it, the web-business check was SKIPPED because its
// filter listed only the app's folder, and main went red unseen (MESITA-7664).
//
// This test scans each package for paths that climb out of it ("../../x" in an
// import or a string, and join(__dirname, "..", "x") chains) and fails when a
// target that exists in the repo is not covered by the package's `changes`
// filter and by its workflow's push paths.
//
// It reads the files rules.yml watches (each package's src tree), so the scan and
// the trigger cannot drift. A root held in a variable, join(root, "supabase/x"),
// is not followed.
//
// Run: deno task test:rules   (CI: .github/workflows/rules.yml)

import { assertEquals } from "@std/assert";
import { dirname, fromFileUrl, globToRegExp, join, normalize, relative } from "@std/path";
import { parse as parseYaml } from "@std/yaml";

const repoRoot = dirname(dirname(fromFileUrl(import.meta.url)));

/** Each `changes` filter key, the workflow that holds it and the package it guards. */
const LANES: { workflow: string; filter: string; root: string }[] = [
  { workflow: "web.yml", filter: "web-admin", root: "apps/web-admin" },
  { workflow: "web.yml", filter: "web-landing", root: "apps/web-landing" },
  { workflow: "web.yml", filter: "web-business", root: "apps/web-business" },
  { workflow: "web.yml", filter: "web-service", root: "apps/web-service" },
  { workflow: "web.yml", filter: "web-rewards", root: "apps/web-rewards" },
  { workflow: "web.yml", filter: "web-go", root: "apps/web-go" },
  { workflow: "web.yml", filter: "place-profile", root: "packages/place-profile" },
  { workflow: "mobile.yml", filter: "mobile", root: "apps/mobile" },
  { workflow: "render.yml", filter: "render", root: "render" },
];

const SKIP_DIRS = new Set(["node_modules", ".next", ".expo", ".vercel", "ios", "android", "dist", "build", "coverage"]);
const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|css)$/;

/** A quoted path that starts by climbing: "../x", '../../x/y'. */
const CLIMBING_LITERAL = /["'`]((?:\.\.\/)+[A-Za-z0-9_@()[\].\/-]*)["'`]/g;
/** join(...) / resolve(...) and its argument list, up to the closing parenthesis on the same statement. */
const JOIN_CALL = /\b(?:join|resolve)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g;
const QUOTED = /["'`]([^"'`]*)["'`]/g;

/**
 * The repo paths `source` (the text of `file`, repo-relative) names outside `root`: a climbing
 * literal, or a join/resolve call whose quoted segments climb. Paths are repo-relative and
 * normalized; one that leaves the repo is dropped.
 */
export function outsidePaths(root: string, file: string, source: string): string[] {
  const from = dirname(file);
  const found = new Set<string>();
  const add = (climb: string) => {
    const target = normalize(join(from, climb)).replace(/\/$/, "");
    if (target.startsWith("..") || target === "." || target === "") return;
    if (target === root || target.startsWith(root + "/")) return;
    found.add(target);
  };
  for (const m of source.matchAll(CLIMBING_LITERAL)) add(m[1]);
  for (const call of source.matchAll(JOIN_CALL)) {
    const segments = [...call[1].matchAll(QUOTED)].map((q) => q[1]);
    if (segments.length > 1 && /^\.\.(\/\.\.)*$/.test(segments[0])) add(segments.join("/"));
  }
  return [...found].sort();
}

/** True when `target` (a file, a module named without its extension, or a folder) is covered by one of `globs`. */
export function covered(target: string, globs: string[], isDir: boolean): boolean {
  const res = globs.map((g) => globToRegExp(g, { extended: true, globstar: true }));
  const probes = isDir ? [`${target}/x`] : [target];
  return probes.some((p) => res.some((re) => re.test(p)));
}

/** The file or folder a named path means: itself, or the module with an extension added. */
function resolveTarget(target: string): { path: string; isDir: boolean } | null {
  for (const candidate of [target, `${target}.ts`, `${target}.tsx`, `${target}.json`]) {
    try {
      const stat = Deno.statSync(join(repoRoot, candidate));
      return { path: candidate, isDir: stat.isDirectory };
    } catch {
      // not this spelling
    }
  }
  return null;
}

function* sources(dir: string): Generator<string> {
  for (const entry of Deno.readDirSync(join(repoRoot, dir))) {
    if (entry.isDirectory) {
      if (!SKIP_DIRS.has(entry.name)) yield* sources(join(dir, entry.name));
    } else if (SOURCE.test(entry.name)) {
      yield join(dir, entry.name);
    }
  }
}

function workflowGlobs(workflow: string): { push: string[]; filters: Record<string, string[]> } {
  const doc = parseYaml(Deno.readTextFileSync(join(repoRoot, ".github", "workflows", workflow))) as {
    on: { push: { paths: string[] } };
    jobs: { changes: { steps: { id?: string; with?: { filters?: string } }[] } };
  };
  const raw = doc.jobs.changes.steps.find((s) => s.id === "filter")?.with?.filters;
  if (!raw) throw new Error(`${workflow}: the changes job has no step with id "filter" and a filters block`);
  return { push: doc.on.push.paths, filters: parseYaml(raw) as Record<string, string[]> };
}

Deno.test("outsidePaths reads a climbing import, a climbing string and a join chain", () => {
  const source = [
    'import { a } from "../../../../supabase/supabase/functions/_shared/wallet/checkout-copy";',
    'import b from "./near";',
    'const c = join(__dirname, "..", "..", "..", "..", "supabase", "supabase", "functions", "_shared", "places", "place-state.ts");',
    'const d = join(__dirname, "..", "app", "page.tsx");',
    'const e = resolve(here, "../../../../assets/i18n/glossary.json");',
    'const f = join(__dirname, "../../../..", "supabase", "supabase", "functions", "_shared", "core", "flags.ts");',
  ].join("\n");
  assertEquals(outsidePaths("apps/web-business", "apps/web-business/src/lib/x.test.ts", source), [
    "assets/i18n/glossary.json",
    "supabase/supabase/functions/_shared/core/flags.ts",
    "supabase/supabase/functions/_shared/places/place-state.ts",
    "supabase/supabase/functions/_shared/wallet/checkout-copy",
  ]);
});

Deno.test("covered matches a file, a module named without its extension and a folder", () => {
  const globs = ["apps/web-business/**", "supabase/supabase/functions/_shared/**"];
  assertEquals(covered("supabase/supabase/functions/_shared/wallet/checkout-copy.ts", globs, false), true);
  assertEquals(covered("supabase/supabase/functions/_shared", globs, true), true);
  assertEquals(covered("supabase/supabase/functions/consumer-pay/index.ts", globs, false), false);
  assertEquals(covered("assets/i18n/glossary.json", globs, false), false);
});

Deno.test("every file a package reads from outside its folder is in its CI filter and its push paths", () => {
  const missing: string[] = [];
  const watched = workflowGlobs("rules.yml").filters.rules;
  for (const lane of LANES) {
    const { push, filters } = workflowGlobs(lane.workflow);
    const globs = filters[lane.filter];
    if (!globs) throw new Error(`${lane.workflow}: no "${lane.filter}" filter; update LANES in scripts/ci-filters.test.ts`);
    for (const file of sources(lane.root)) {
      // Only files whose change runs this test: a gap in a file rules.yml does not watch would
      // merge unseen and turn the check red for the next PR.
      if (!covered(file, watched, false)) continue;
      for (const named of outsidePaths(lane.root, file, Deno.readTextFileSync(join(repoRoot, file)))) {
        const target = resolveTarget(named);
        if (!target) continue; // not a repo path: a URL fragment, a route, a path inside a fixture
        for (const [where, list] of [[`the "${lane.filter}" filter`, globs], ["on.push.paths", push]] as const) {
          if (!covered(target.path, list, target.isDir)) {
            missing.push(`${relative(repoRoot, join(repoRoot, file))} reads ${target.path}, which ${where} of .github/workflows/${lane.workflow} does not list`);
          }
        }
      }
    }
  }
  assertEquals(
    missing,
    [],
    "CI FILTER GAP: a change to the outside file would skip this package's check — add the path (or a glob over it) to the workflow's push paths and to the package's filter (MESITA-7664)",
  );
});
