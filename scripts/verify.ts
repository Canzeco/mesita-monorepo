#!/usr/bin/env -S deno run --allow-read --allow-write=.gstack/tmp --allow-run
// verify.ts — the local verify step: the checks CI requires, for the packages a
// change touches, run with each package's own tools (MESITA-5664).
//
// gstack's /verify reads two declarations and runs both through this file:
//   root CLAUDE.md   `gstack:verify: deno task verify checks`
//   .gstack/pregate.json   "runner": "deno task verify tests {files}"
//
//   deno task verify checks [--base <ref>] [--all]
//       Every lane whose CI path filter matches a file touched against the
//       merge base with origin/main (committed, staged, unstaged, untracked)
//       runs its steps. A clean checkout of main touches nothing and is green.
//   deno task verify tests <file>...
//       Each test file runs under the runner of the package that owns it. No
//       runner is guessed: a file no lane owns fails by name.
//
// A lane mirrors one required check (.github/required-checks.json). Its path
// filter is READ from the workflow that owns the check, never copied here, so
// the two cannot drift. What needs a service this machine does not have (the
// local Postgres stack for pgTAP, `next build`, the Expo export) stays in CI
// and is named as left to CI when the change touches it. Also CI's alone: the
// supabase job's PR-diff steps (a folder for every declared function,
// contract-drops, migration-versions) and the phone's `expo install --check`.

import { join } from "@std/path";
import { globToRegExp } from "@std/path/posix";
import { parse } from "@std/yaml";

export type Step = { cwd: string; cmd: string[] };
export type Lane = {
  /** The required check this lane mirrors. */
  name: string;
  /** The workflow file and the paths-filter key that decide when the check runs. */
  workflow: string;
  filter: string;
  /** What runs, in order; the first failure ends the lane. */
  steps: Step[];
  /** The directory whose test files this lane owns, and how one of them runs. */
  tests?: { root: string; cwd: string; cmd: string[]; files: "args" | "whole" };
  /** Set when nothing runs here: why the check stays in CI. */
  ci?: string;
};

const pnpmInstall = (dir: string): Step => ({ cwd: dir, cmd: ["pnpm", "install", "--frozen-lockfile"] });
const pnpm = (dir: string, ...scripts: string[]): Step[] => scripts.map((s) => ({ cwd: dir, cmd: ["pnpm", "run", s] }));
const task = (...names: string[]): Step[] => names.map((n) => ({ cwd: ".", cmd: ["deno", "task", n] }));

function web(app: string): Lane {
  const dir = `apps/${app}`;
  return {
    name: `${app} · lint · typecheck · test`,
    workflow: "web.yml",
    filter: app,
    steps: [pnpmInstall(dir), ...pnpm(dir, "lint", "typecheck", "test")],
    tests: { root: `${dir}/`, cwd: dir, cmd: ["pnpm", "run", "test"], files: "args" },
  };
}

const FUNCTIONS = "supabase/supabase/functions";
const DENO_LINT = ["deno", "lint", "--rules-exclude=no-unversioned-import,no-import-prefix"];

export const LANES: Lane[] = [
  ...["web-admin", "web-consumer", "web-landing", "web-business", "web-visit"].map(web),
  {
    // Its configs resolve React and Next from apps/web-consumer/node_modules.
    name: "place-profile · typecheck · test",
    workflow: "web.yml",
    filter: "place-profile",
    steps: [pnpmInstall("apps/web-consumer"), pnpmInstall("packages/place-profile"), ...pnpm("packages/place-profile", "typecheck", "test")],
    tests: { root: "packages/place-profile/", cwd: "packages/place-profile", cmd: ["pnpm", "run", "test"], files: "args" },
  },
  {
    name: "mobile · lint · typecheck · test",
    workflow: "mobile.yml",
    filter: "mobile",
    steps: [pnpmInstall("apps/mobile-consumer"), ...pnpm("apps/mobile-consumer", "lint", "typecheck", "test")],
    // Its test script chains two runners, so a file argument would reach the wrong one.
    tests: { root: "apps/mobile-consumer/", cwd: "apps/mobile-consumer", cmd: ["pnpm", "run", "test"], files: "whole" },
  },
  {
    name: "deno lint · test",
    workflow: "supabase.yml",
    filter: "supabase",
    steps: [{ cwd: FUNCTIONS, cmd: DENO_LINT }, { cwd: FUNCTIONS, cmd: ["deno", "test", "--allow-all"] }],
    tests: { root: `${FUNCTIONS}/`, cwd: FUNCTIONS, cmd: ["deno", "test", "--allow-all"], files: "args" },
  },
  { name: "deno check", workflow: "supabase.yml", filter: "supabase", steps: [{ cwd: "supabase", cmd: ["deno", "check", "."] }] },
  {
    name: "pgTAP · schema invariants",
    workflow: "supabase.yml",
    filter: "schema",
    steps: [],
    tests: { root: "supabase/supabase/tests/", cwd: ".", cmd: [], files: "whole" },
    ci: "it needs the local Postgres stack",
  },
  {
    name: "render · test",
    workflow: "render.yml",
    filter: "render",
    steps: [{ cwd: "render", cmd: ["npm", "ci"] }, { cwd: "render", cmd: ["npm", "test"] }],
    tests: { root: "render/", cwd: "render", cmd: ["npm", "test"], files: "whole" },
  },
  {
    name: "instruction files in sync",
    workflow: "rules.yml",
    filter: "rules",
    steps: task("test:rules", "test:worktree", "test:redeye", "sync-rules:check"),
    // Each suite under scripts/ runs with its own permissions, declared in deno.json.
    tests: { root: "scripts/", cwd: ".", cmd: ["deno", "task", "test:scripts"], files: "whole" },
  },
  { name: "brand assets in sync", workflow: "brand.yml", filter: "brand", steps: task("sync-brand:check", "sync-brand:raster:check", "test:brand", "sync-brand:mobile:check") },
  { name: "shared modules in sync", workflow: "shared.yml", filter: "shared", steps: task("sync-shared:check") },
];

/** Test files no required check runs: named, never run under a guessed runner. */
export const UNCHECKED: Record<string, string> = { "prototypes/": "no required check runs the prototypes" };

/** The globs of one `dorny/paths-filter` key in a workflow's text. */
export function filterGlobs(workflowText: string, filter: string): string[] {
  const doc = parse(workflowText) as { jobs?: Record<string, { steps?: Array<{ with?: { filters?: unknown } }> }> };
  for (const job of Object.values(doc.jobs ?? {})) {
    for (const step of job.steps ?? []) {
      if (typeof step.with?.filters !== "string") continue;
      const globs = (parse(step.with.filters) as Record<string, unknown>)[filter];
      if (Array.isArray(globs)) return globs.filter((g): g is string => typeof g === "string");
    }
  }
  throw new Error(`no paths-filter "${filter}" in the workflow`);
}

/** Whether a repo-relative path matches a paths-filter glob (`**` crosses directories, a dotfile matches). */
export function matches(glob: string, path: string): boolean {
  return globToRegExp(glob, { extended: true, globstar: true }).test(path);
}

/** The lanes a set of touched paths owes; `globsOf` reads a lane's filter. */
export function lanesFor(touched: readonly string[], globsOf: (lane: Lane) => string[], lanes: readonly Lane[] = LANES): Lane[] {
  return lanes.filter((lane) => {
    const globs = globsOf(lane);
    return touched.some((path) => globs.some((glob) => matches(glob, path)));
  });
}

export type Routed = { groups: Array<{ lane: Lane; files: string[] }>; unchecked: Array<{ file: string; why: string }>; unowned: string[] };

/** Each test file under the lane that owns it; the longest root wins, so a test tree inside a package keeps its own lane. */
export function route(files: readonly string[], lanes: readonly Lane[] = LANES): Routed {
  const owners = lanes.filter((l) => l.tests).sort((a, b) => b.tests!.root.length - a.tests!.root.length);
  const out: Routed = { groups: [], unchecked: [], unowned: [] };
  for (const file of files) {
    const lane = owners.find((l) => file.startsWith(l.tests!.root));
    const skipped = Object.entries(UNCHECKED).find(([root]) => file.startsWith(root));
    if (lane?.ci) out.unchecked.push({ file, why: `left to CI (${lane.name}): ${lane.ci}` });
    else if (lane) (out.groups.find((g) => g.lane === lane) ?? out.groups[out.groups.push({ lane, files: [] }) - 1]).files.push(file);
    else if (skipped) out.unchecked.push({ file, why: skipped[1] });
    else out.unowned.push(file);
  }
  return out;
}

// ── Running ─────────────────────────────────────────────────────────────────

const root = join(import.meta.dirname!, "..");
/** Where `checks` writes each step's output; gitignored with the rest of .gstack/. */
const LOGS = ".gstack/tmp/verify";
const say = (line: string) => console.log(line);

async function git(...args: string[]): Promise<{ ok: boolean; out: string }> {
  const r = await new Deno.Command("git", { args, cwd: root, stdout: "piped", stderr: "null" }).output();
  return { ok: r.success, out: new TextDecoder().decode(r.stdout).trim() };
}

/** Paths that differ from the merge base with `base`: committed, staged, unstaged and untracked. */
async function touchedAgainst(base: string): Promise<string[]> {
  const mergeBase = await git("merge-base", "HEAD", base);
  if (!mergeBase.ok) throw new Error(`no merge base with ${base}; fetch it, or pass --base <ref>`);
  const diff = await git("diff", "--name-only", "--no-renames", mergeBase.out);
  const untracked = await git("ls-files", "--others", "--exclude-standard");
  return [...new Set([...diff.out.split("\n"), ...untracked.out.split("\n")].filter(Boolean))].sort();
}

/** Run one step; false when it fails or its tool is missing. Output is streamed, or written to `log` when one is given. */
async function run(step: Step, log?: string): Promise<boolean> {
  say(`${log ? "" : "\n"}$ (cd ${step.cwd} && ${step.cmd.join(" ")})`);
  const to = log ? "piped" : "inherit";
  try {
    const child = new Deno.Command(step.cmd[0], { args: step.cmd.slice(1), cwd: join(root, step.cwd), stdin: "null", stdout: to, stderr: to });
    const r = await child.output();
    if (log) await Deno.writeFile(log, new Uint8Array([...r.stdout, ...r.stderr]));
    return r.success;
  } catch (error) {
    const line = `${step.cmd[0]}: ${error instanceof Error ? error.message : error}`;
    if (log) await Deno.writeTextFile(log, line + "\n");
    else say(line);
    return false;
  }
}

const globsOf = (lane: Lane) => filterGlobs(Deno.readTextFileSync(join(root, ".github", "workflows", lane.workflow)), lane.filter);

async function checks(args: string[]): Promise<number> {
  const baseAt = args.indexOf("--base");
  const base = baseAt >= 0 ? args[baseAt + 1] : "origin/main";
  const touched = args.includes("--all") ? null : await touchedAgainst(base);
  const lanes = touched ? lanesFor(touched, globsOf) : LANES;
  if (!lanes.length) {
    say(`verify: ${touched!.length} file(s) touched against ${base}, none in a check's scope; nothing to run`);
    return 0;
  }
  // A step's output goes to a log, not to stdout: gstack reads a word such as
  // "quota" or "rate limit" anywhere in a failed check's output as a machine
  // failure, and a test or file named that way would hide a real red.
  await Deno.mkdir(join(root, LOGS), { recursive: true });
  const failed: string[] = [];
  for (const lane of lanes) {
    if (lane.ci) { say(`== ${lane.name}: left to CI, ${lane.ci}`); continue; }
    say(`== ${lane.name}`);
    for (const [i, step] of lane.steps.entries()) {
      const log = `${LOGS}/${lane.name.replace(/[^a-z0-9]+/gi, "-")}.${i + 1}.log`;
      if (await run(step, join(root, log))) continue;
      failed.push(`${lane.name}: (cd ${step.cwd} && ${step.cmd.join(" ")})\n  log: ${log}`);
      break;
    }
  }
  say("");
  for (const lane of lanes) if (!lane.ci && !failed.some((f) => f.startsWith(`${lane.name}:`))) say(`PASS ${lane.name}`);
  for (const f of failed) say(`FAIL ${f}`);
  return failed.length ? 1 : 0;
}

async function tests(files: string[]): Promise<number> {
  const { groups, unchecked, unowned } = route(files);
  for (const u of unchecked) say(`not run: ${u.file}, ${u.why}`);
  const failures = unowned.map((file) => `${file}: no lane in scripts/verify.ts owns this test file, so no runner is guessed; add its lane`);
  let passed = 0;
  let failed = unowned.length;
  for (const { lane, files: owned } of groups) {
    const t = lane.tests!;
    const args = t.files === "args" ? owned.map((f) => f.slice(t.root.length)) : [];
    say(`\n== ${lane.name}: ${owned.length} test file(s)${t.files === "whole" ? ", run as the whole suite" : ""}`);
    // The lane's install steps come first, so a fresh worktree runs the tests instead of failing on a missing tool.
    const install = lane.steps.filter((s) => ["install", "ci"].includes(s.cmd[1]));
    let ok = true;
    for (const step of [...install, { cwd: t.cwd, cmd: [...t.cmd, ...args] }]) if (ok) ok = await run(step);
    if (ok) passed += owned.length;
    else { failed += owned.length; failures.push(`${lane.name}: (cd ${t.cwd} && ${t.cmd.join(" ")})`); }
  }
  // Last, so a later lane's output cannot bury which package is red.
  say("");
  for (const f of failures) say(`FAIL ${f}`);
  // gstack reads this line as the run's count; the unit is a test file.
  say(`verify: ${failed} failed, ${passed} passed`);
  return failed ? 1 : 0;
}

if (import.meta.main) {
  const [mode, ...rest] = Deno.args;
  if (mode === "checks") Deno.exit(await checks(rest));
  if (mode === "tests") Deno.exit(await tests(rest));
  console.error("usage: deno task verify checks [--base <ref>] [--all] | deno task verify tests <file>...");
  Deno.exit(64);
}
