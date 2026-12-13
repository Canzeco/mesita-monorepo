// scripts/pipeline-audit.ts — the weekly pipeline sweep (MESITA-2391): the checks no PR can run.
//
//   deno task pipeline-audit                     audit origin/main; a markdown report on stdout
//   deno task pipeline-audit --ef-deploy <sha>   did every function <sha> changed redeploy after it?
//   deno task pipeline-audit --public            the CI run: the repo is public, so the offer-numbers
//                                                and welcome-gift details leave the report and go to
//                                                one Low Linear issue (LINEAR_API_KEY), never the log
//
// Every PR already runs the static gates: scripts/sync-rules.test.ts pins the one gating pattern,
// that each name in .github/required-checks.json is exactly one job, and that every PR job is
// required; sync-rules:check enforces the word budgets. What no PR can see is the live state
// those gates assume, so that is all this script reads:
//
//   required checks   the main-protection ruleset vs .github/required-checks.json
//   merged PRs        the last 5 merges: each passed every required check it owed
//   workflows         red on main, or red on half of the last 20 human PR runs; supabase CI, the
//                     only place pgTAP always runs, with no finished run on main for a day (MESITA-5656)
//   edge functions    cloud slugs vs folders on main; the last functions merge redeployed
//   bot PRs           Dependabot PRs open over 7 days (re-land the month's set under one issue)
//   membership        cloud catalog_membership: not empty, enabled, one row per allowed Google type and no other (MESITA-4576),
//                     each type's switch equal to the category gate's answer (MESITA-2974)
//   offer numbers     cloud cashback_defaults (the package) vs the landing's OFFER_NUMBERS
//                     (MESITA-5134): an Admin save the landing did not follow
//   welcome gift      a number to watch, never a finding (MESITA-5139): how many Welcome
//                     purchases had their credit sent onward as a gift within 7 days, and
//                     to how many distinct receivers
//   vercel deploys    each Vercel project's newest main commit its ignore step builds has a READY
//                     production deployment, that commit's or a later one's (MESITA-5959). With no
//                     VERCEL_TOKEN it is SKIPPED, never failed: Pato declined that repo secret
//                     (MESITA-5820), and the weekly Doctor reads Vercel deploys instead (MESITA-6821)
//
// Exit 0: no finding outside scripts/pipeline-audit.accepted.json. Exit 1: an unaccepted
// finding, or a check that could not run. Exit 2: bad usage. A check skipped by decision (no
// VERCEL_TOKEN) is a named SKIPPED line, not a failure. A check whose call fails reports
// `unknown` with the endpoint, the HTTP status and the permission it needs, and fails the sweep:
// it never reports pass. .github/workflows/pipeline-audit.yml runs it every Monday, and
// `deno task boot` prints the age and result of the last run.
//
// The accepted file maps a finding code to { "reason": "...", "until": "YYYY-MM-DD" }. Past
// `until` the entry no longer accepts and is itself a finding; so is an entry whose finding no
// longer fires (delete it). A PA-UNKNOWN code cannot be accepted.

import { dirname, fromFileUrl, join } from "@std/path";
import { GOOGLE_TYPE_SUPER } from "../supabase/supabase/functions/_shared/integrations/google/google-type-super.ts";
import { familiesForGoogleType } from "../supabase/supabase/functions/_shared/discovery/sourcing.ts";
import { OFFER_NUMBERS } from "../apps/web-landing/src/lib/offer-numbers.ts";
import { linearIssue } from "./deploy-watch.ts";

const repoRoot = dirname(dirname(fromFileUrl(import.meta.url)));

export const REPO = "Canzeco/mesita-monorepo";
export const SUPABASE_PROJECT = "yjalywfzdelacdzccpgb";
export const FUNCTIONS_PATH = "supabase/supabase/functions";
export const MAIN = "origin/main";
export const ACCEPTED_FILE = "scripts/pipeline-audit.accepted.json";
/** The sweep's own workflow: its last run is boot's line, not one of its findings. */
export const SELF = "pipeline-audit.yml";
/** checkMerged walks every merge of the last week: the audit runs weekly, so none goes unread. */
export const MERGED_DAYS = 7;
/** A merge costs about three GitHub calls and the workflow token allows 1,000 an hour a repo, so the
 *  walk reads the newest merges first and stops here with a note rather than going blind on a 403. */
export const MAX_MERGES = 150;
export const PR_RUNS = 20;
export const MIN_PR_RUNS = 4;
export const BOT_PR_DAYS = 7;
/** The workflows a clock starts on main every night: a day with no finished run there is a finding. */
export const NIGHTLY = ["supabase.yml"];
/** supabase-deploy deletes a retired function 3 days after its folder leaves main, and runs daily: a day of slack. */
export const RETIRED_EF_DAYS = 4;
/** Retired slugs kept deployed on purpose; supabase/scripts/cleanup-retired-efs.sh never deletes them. */
export const KEEP_PATH = "supabase/scripts/retired-efs-keep.txt";
/** The Supabase integration deploys within minutes of a push to main; younger merges are not judged. */
export const DEPLOY_GRACE_MS = 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
const RULESET = `repos/${REPO}/rules/branches/main`;
const PASSING = new Set(["success", "skipped", "neutral"]);
const DECISIVE = new Set(["success", "failure", "timed_out", "startup_failure"]);
const RED = new Set(["failure", "timed_out", "startup_failure"]);

// What each check needs, printed when it could not run. Metadata is readable by any token.
const NEEDS = {
  ruleset: "metadata: read",
  runs: "actions: read",
  pulls: "pull-requests: read",
  checks: "checks: read",
  contents: "contents: read",
  functions: "SUPABASE_ACCESS_TOKEN, or `supabase login` locally",
  membership: "SUPABASE_ACCESS_TOKEN and a linked project (supabase/supabase/.temp/project-ref), or `supabase link` locally",
  git: "a full clone of origin/main (actions/checkout fetch-depth: 0)",
  vercel: "a VERCEL_TOKEN that reads team canzeco's deployments (`export VERCEL_TOKEN=...` locally; unset, the check is skipped)",
};

// ── Types ───────────────────────────────────────────────────────────────────

export type Exec = { code: number; stdout: string; stderr: string };
export type Got = { ok: true; data: unknown } | { ok: false; status: number | null; message: string };

/** Everything the sweep reads, so the tests can drive every check from recorded responses. */
export type Io = {
  github: (path: string) => Promise<Got>;
  functions: () => Promise<Got>;
  /** One read-only SQL query against the linked cloud project (Management API). */
  sql: (query: string) => Promise<Got>;
  git: (args: string[]) => Promise<Exec>;
  /** One GET against api.vercel.com, path without the leading slash; null when no VERCEL_TOKEN is set. */
  vercel: ((path: string) => Promise<Got>) | null;
  now: Date;
};

export type Finding = { code: string; detail: string };
export type Unknown = { endpoint: string; status: number | null; permission: string; message: string };
export type CheckId = "required-checks" | "merged-prs" | "workflows" | "edge-functions" | "bot-prs" | "catalog-membership" | "offer-numbers" | "welcome-gift" | "search-path" | "vercel-deploys";
/** skipped: why a check did not run by decision (never an outage); it neither passes nor fails the sweep. */
export type CheckResult = { check: CheckId; findings: Finding[]; notes: string[]; unknown?: Unknown; skipped?: string };

export type Accepted = Record<string, { reason: string; until: string }>;
export type Row = { status: "fail" | "accepted" | "unknown"; code: string; detail: string };
export type Report = { head: string; rows: Row[]; notes: string[]; checks: CheckResult[]; failed: number };

type Run = { conclusion: string | null; event: string; created_at: string; html_url: string; actor?: { type?: string } };
type Pull = { number: number; title?: string; created_at: string; merge_commit_sha?: string | null; head: { sha: string }; user?: { login?: string; type?: string } };
type CheckRun = { id: number; name: string; status: string; conclusion: string | null; app?: { slug?: string } };
export type CloudFunction = { slug: string; version: number; updatedAt: number };

/** The code prefix each check owns; an accepted code outside it is invalid. */
export const CHECK_OF: Record<string, CheckId> = {
  "PA-MISSING-CHECK": "required-checks",
  "PA-NOT-ENFORCED": "required-checks",
  "PA-MERGED-WITHOUT": "merged-prs",
  "PA-NO-PR": "merged-prs",
  "PA-RED-MAIN": "workflows",
  "PA-RED-PR": "workflows",
  "PA-STALE-MAIN": "workflows",
  "PA-EF-DRIFT": "edge-functions",
  "PA-BOT-PR": "bot-prs",
  "PA-MEMBERSHIP-DRIFT": "catalog-membership",
  "PA-OFFER-DRIFT": "offer-numbers",
  "PA-SEARCH-PATH": "search-path",
  "PA-VERCEL-DRIFT": "vercel-deploys",
};

// ── Reading ─────────────────────────────────────────────────────────────────

/** A call that failed: the check reports `unknown` instead of a verdict. */
class Blind extends Error {
  constructor(readonly unknown: Unknown) {
    super(unknown.message);
  }
}

async function gh(io: Io, path: string, permission: string): Promise<unknown> {
  const got = await io.github(path);
  if (!got.ok) throw new Blind({ endpoint: `GET /${path}`, status: got.status, permission, message: got.message });
  return got.data;
}

async function git(io: Io, args: string[]): Promise<string> {
  const r = await io.git(args);
  if (r.code !== 0) {
    throw new Blind({ endpoint: `git ${args.join(" ")}`, status: null, permission: NEEDS.git, message: firstLine(r.stderr) });
  }
  return r.stdout;
}

function firstLine(text: string): string {
  return text.trim().split("\n")[0]?.trim() || "(no message)";
}

/** The Supabase CLI's own error, not the noise around it: config WARN lines, Go stack frames,
 *  progress and update notices. A failed `db query` once surfaced only a WARN (MESITA-2781). */
export function cliError(stderr: string): string {
  const noise = /^(WARN:|Initialising |A new version|We recommend|Try rerunning)|:\d+ \(0x[0-9a-f]+\)$/;
  const meaningful = stderr.split("\n").map((l) => l.trim()).filter((l) => l && !noise.test(l));
  return meaningful.join(" ") || firstLine(stderr);
}

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const days = (ms: number) => Math.floor(ms / DAY_MS);

/** The names the ruleset requires, read from the rules the API says apply to main. */
export function rulesetChecks(rules: unknown): string[] {
  if (!Array.isArray(rules)) throw new Error(`${RULESET} did not return a list of rules`);
  return rules
    .filter((r) => r?.type === "required_status_checks")
    .flatMap((r) => (r.parameters?.required_status_checks ?? []) as { context: string }[])
    .map((c) => c.context);
}

export function parseRequired(text: string, where: string): string[] {
  const list = JSON.parse(text);
  if (!Array.isArray(list) || !list.every((n) => typeof n === "string")) {
    throw new Error(`${where} is not a JSON list of check names`);
  }
  return list;
}

/**
 * .github/required-checks.json on a PR's own branch; null when the branch declared none. A merged
 * branch's head is not in a clone, so this reads the contents API. The names hold `·`, so the
 * base64 is decoded as UTF-8, not as one character per byte.
 */
async function requiredAtHead(io: Io, sha: string): Promise<string[] | null> {
  const path = `repos/${REPO}/contents/.github/required-checks.json?ref=${sha}`;
  const got = await io.github(path);
  if (!got.ok && got.status === 404) return null;
  if (!got.ok) throw new Blind({ endpoint: `GET /${path}`, status: got.status, permission: NEEDS.contents, message: got.message });
  const content = (got.data as { content?: unknown } | null)?.content;
  if (typeof content !== "string") throw new Error(`${path} returned no file content`);
  const bytes = Uint8Array.from(atob(content.replace(/\s/g, "")), (c) => c.charCodeAt(0));
  return parseRequired(new TextDecoder().decode(bytes), `.github/required-checks.json at ${sha.slice(0, 7)}`);
}

/** Every check run on a commit, past the 100 a page holds. */
async function checkRunsOf(io: Io, sha: string): Promise<CheckRun[]> {
  const runs: CheckRun[] = [];
  for (let page = 1; page <= 5; page++) {
    const data = await gh(io, `repos/${REPO}/commits/${sha}/check-runs?per_page=100&page=${page}`, NEEDS.checks) as { total_count: number; check_runs: CheckRun[] };
    runs.push(...data.check_runs);
    if (runs.length >= data.total_count || data.check_runs.length === 0) break;
  }
  return runs;
}

export function parseFunctions(data: unknown): CloudFunction[] {
  if (!Array.isArray(data)) throw new Error("the functions list is not a JSON list");
  return data.map((f) => {
    const updatedAt = typeof f.updated_at === "number" ? f.updated_at : Date.parse(f.updated_at);
    if (typeof f.slug !== "string" || Number.isNaN(updatedAt)) throw new Error(`unreadable function entry: ${JSON.stringify(f).slice(0, 120)}`);
    return { slug: f.slug, version: Number(f.version), updatedAt };
  });
}

async function cloudFunctions(io: Io): Promise<CloudFunction[]> {
  const got = await io.functions();
  if (!got.ok) {
    throw new Blind({ endpoint: `supabase functions list --project-ref ${SUPABASE_PROJECT}`, status: got.status, permission: NEEDS.functions, message: got.message });
  }
  return parseFunctions(got.data);
}

/** The keep list as main has it, read like the cleanup script reads it: the text before any #. None on main = none kept. */
async function keptSlugs(io: Io): Promise<Set<string>> {
  const r = await io.git(["show", `${MAIN}:${KEEP_PATH}`]);
  if (r.code !== 0) return new Set();
  return new Set(lines(r.stdout).map((l) => l.replace(/#.*/, "").trim().split(/\s+/)[0]).filter(Boolean));
}

async function functionFolders(io: Io): Promise<string[]> {
  const folders = lines(await git(io, ["ls-tree", "-d", "--name-only", `${MAIN}:${FUNCTIONS_PATH}`])).filter((f) => f !== "_shared");
  if (folders.length === 0) throw new Error(`${MAIN} has no folders under ${FUNCTIONS_PATH}`);
  return folders;
}

// The Supabase integration redeploys a function only when its bundle changes (MESITA-2388's
// R2.0: a function importing supabase-js for types only kept its version through merges that
// redeployed all the others). So "the functions a commit changed" means the functions whose
// bundle holds a file it changed: index.ts and every file it reaches through runtime relative
// imports. `import type` and `export type` are erased before bundling; jsr:/npm: specifiers are
// not repo files. A line the pattern misreads only ever adds a file, never drops one.
const IMPORT_RE = /^\s*(?:import|export)\s+(type\s+)?[^;]*?\sfrom\s+["'](\.{1,2}\/[^"']+)["']|^\s*import\s+["'](\.{1,2}\/[^"']+)["']/gm;

export function runtimeImports(source: string): string[] {
  const specs: string[] = [];
  for (const m of source.matchAll(IMPORT_RE)) if (!m[1]) specs.push(m[2] ?? m[3]);
  return specs;
}

/** Every repo file a function's bundle holds, read through `read` (null: no such file). */
export async function bundleOf(entry: string, read: (path: string) => Promise<string | null>): Promise<Set<string>> {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length > 0) {
    const path = stack.pop()!;
    if (seen.has(path)) continue;
    seen.add(path);
    const source = await read(path);
    if (source !== null) for (const spec of runtimeImports(source)) stack.push(join(dirname(path), spec));
  }
  return seen;
}

/** The functions whose bundle a commit changed, read as of that commit. */
export async function changedFunctions(io: Io, sha: string, folders: string[]): Promise<{ time: number; slugs: string[] }> {
  const time = Number((await git(io, ["show", "-s", "--format=%ct", sha])).trim()) * 1000;
  const changed = new Set(lines(await git(io, ["diff-tree", "--no-commit-id", "--name-only", "-r", sha, "--", FUNCTIONS_PATH])));
  if (changed.size === 0) return { time, slugs: [] };
  const files = new Map<string, Promise<string | null>>();
  const read = (path: string) => {
    if (!files.has(path)) files.set(path, fileAt(io, sha, path));
    return files.get(path)!;
  };
  const slugs: string[] = [];
  for (const slug of folders) {
    const bundle = await bundleOf(`${FUNCTIONS_PATH}/${slug}/index.ts`, read);
    if ([...bundle].some((p) => changed.has(p))) slugs.push(slug);
  }
  return { time, slugs };
}

async function fileAt(io: Io, rev: string, path: string): Promise<string | null> {
  const r = await io.git(["show", `${rev}:${path}`]);
  if (r.code === 0) return r.stdout;
  if (/does not exist|exists on disk, but not in/.test(r.stderr)) return null;
  throw new Blind({ endpoint: `git show ${rev.slice(0, 7)}:${path}`, status: null, permission: NEEDS.git, message: firstLine(r.stderr) });
}

// ── The checks ──────────────────────────────────────────────────────────────

/** What the ruleset enforces vs what the repo declares. sync-rules.test.ts pins the declared list to the jobs. */
async function checkRequired(io: Io): Promise<Omit<CheckResult, "check">> {
  const enforced = rulesetChecks(await gh(io, RULESET, NEEDS.ruleset));
  const declared = parseRequired(await git(io, ["show", `${MAIN}:.github/required-checks.json`]), ".github/required-checks.json");
  const findings: Finding[] = [];
  for (const name of enforced.filter((n) => !declared.includes(n))) {
    findings.push({ code: `PA-MISSING-CHECK:${name}`, detail: "the ruleset requires it, but .github/required-checks.json does not list it, so no PR job reports it and every PR waits on it: drop it from the ruleset or add the job" });
  }
  for (const name of declared.filter((n) => !enforced.includes(n))) {
    findings.push({ code: `PA-NOT-ENFORCED:${name}`, detail: "listed in .github/required-checks.json, but the main-protection ruleset does not require it, so a red run still merges: add it to the ruleset" });
  }
  return { findings, notes: [] };
}

/**
 * Each merge of the last week passed every required check it owed. A name is owed when the ruleset
 * requires it now AND the PR's own branch declared it in .github/required-checks.json. A branch
 * cut before a check existed never ran its job, even when it merged after main declared it, so a
 * check added later never fails an older PR. A name is judged by its newest run that was not
 * cancelled; only when every run of it was cancelled does the cancel count. A miss means a bypass,
 * or a check renamed under the ruleset.
 */
async function checkMerged(io: Io): Promise<Omit<CheckResult, "check">> {
  const enforced = rulesetChecks(await gh(io, RULESET, NEEDS.ruleset));
  const findings: Finding[] = [];
  const misses = new Map<string, string[]>();
  const merges = lines(await git(io, ["log", "--first-parent", `--since=${MERGED_DAYS}.days.ago`, "--format=%H", MAIN]));
  const notes = merges.length > MAX_MERGES ? [`merged-prs read the newest ${MAX_MERGES} of ${merges.length} merges of the last ${MERGED_DAYS} days: the GitHub rate limit bounds one run`] : [];
  for (const sha of merges.slice(0, MAX_MERGES)) {
    const pulls = await gh(io, `repos/${REPO}/commits/${sha}/pulls`, NEEDS.pulls) as Pull[];
    const pr = pulls.find((p) => p.merge_commit_sha === sha);
    if (!pr) {
      findings.push({ code: `PA-NO-PR:${sha.slice(0, 7)}`, detail: `${sha.slice(0, 7)} is on main without a merged PR (I-2: main moves only by squash PR)` });
      continue;
    }
    const declared = await requiredAtHead(io, pr.head.sha);
    const owed = enforced.filter((n) => declared?.includes(n));
    if (owed.length === 0) continue;
    const runs = (await checkRunsOf(io, pr.head.sha)).filter((r) => r.app?.slug === "github-actions");
    for (const name of owed) {
      // Opening a PR and marking it ready fires each workflow twice, and the concurrency group
      // cancels one of the two. A cancelled run is judged only when no run of that name finished
      // otherwise (MESITA-6411): a cancelled duplicate beside a passing run is not a miss, and a
      // later failure still beats an earlier pass.
      const named = runs.filter((r) => r.name === name);
      const finished = named.filter((r) => r.conclusion !== "cancelled");
      const latest = (finished.length > 0 ? finished : named).sort((a, b) => b.id - a.id)[0];
      const verdict = !latest ? "missing" : PASSING.has(latest.conclusion ?? "") ? null : latest.conclusion ?? latest.status;
      if (verdict) misses.set(name, [...(misses.get(name) ?? []), `#${pr.number} ${verdict}`]);
    }
  }
  for (const [name, prs] of misses) {
    findings.push({ code: `PA-MERGED-WITHOUT:${name}`, detail: `merged without this required check passing: ${prs.join(", ")}` });
  }
  return { findings, notes };
}

/**
 * Red on main is red. On PRs, a failure is often the PR's own bug, so a workflow is flagged only
 * when half its recent human runs failed. Bot runs are left out: Dependabot fails the closes
 * check by design, and its PRs are the bot-prs check's business. A nightly workflow must also
 * have finished on main within a day: a cancelled run proves nothing, and a wave of merges once
 * cancelled every one (MESITA-5656).
 */
async function checkWorkflows(io: Io): Promise<Omit<CheckResult, "check">> {
  const files = lines(await git(io, ["ls-tree", "--name-only", `${MAIN}:.github/workflows`]))
    .filter((f) => /\.ya?ml$/.test(f) && f !== SELF);
  const findings: Finding[] = [];
  const notes: string[] = [];
  for (const file of files) {
    const stem = file.replace(/\.ya?ml$/, "");
    const onMain = await gh(io, `repos/${REPO}/actions/workflows/${file}/runs?branch=main&status=completed&per_page=100`, NEEDS.runs) as { workflow_runs: Run[] };
    const last = onMain.workflow_runs.find((r) => r.event !== "pull_request" && DECISIVE.has(r.conclusion ?? ""));
    if (last && RED.has(last.conclusion!)) {
      findings.push({ code: `PA-RED-MAIN:${stem}`, detail: `its last run on main, ${last.created_at.slice(0, 10)}, ended ${last.conclusion}: ${last.html_url}` });
    }
    if (NIGHTLY.includes(file) && (!last || io.now.getTime() - Date.parse(last.created_at) > DAY_MS)) {
      const seen = last ? `the newest started ${last.created_at}: ${last.html_url}` : `none in its last ${onMain.workflow_runs.length} runs there`;
      findings.push({ code: `PA-STALE-MAIN:${stem}`, detail: `no run on main finished (passed or failed, not cancelled) in the last day; ${seen}` });
    }
    const onPrs = await gh(io, `repos/${REPO}/actions/workflows/${file}/runs?event=pull_request&status=completed&per_page=100`, NEEDS.runs) as { workflow_runs: Run[] };
    const human = onPrs.workflow_runs.filter((r) => r.actor?.type !== "Bot" && DECISIVE.has(r.conclusion ?? "")).slice(0, PR_RUNS);
    const red = human.filter((r) => RED.has(r.conclusion!));
    if (human.length >= MIN_PR_RUNS && red.length * 2 >= human.length) {
      findings.push({ code: `PA-RED-PR:${stem}`, detail: `${red.length} of its last ${human.length} PR runs failed (bot runs left out); latest: ${red[0].html_url}` });
    } else if (human.length < MIN_PR_RUNS && human.length > 0) {
      notes.push(`${stem}: ${human.length} human PR run(s), too few to judge`);
    }
  }
  return { findings, notes };
}

/** Cloud == repo (I-5): every folder deployed, every deployed slug a folder, the last merge live. */
async function checkFunctions(io: Io): Promise<Omit<CheckResult, "check">> {
  const cloud = await cloudFunctions(io);
  const folders = await functionFolders(io);
  const now = io.now.getTime();
  const keep = await keptSlugs(io);
  const findings: Finding[] = [];
  const notes: string[] = [];
  for (const fn of cloud.filter((f) => !folders.includes(f.slug))) {
    if (keep.has(fn.slug)) {
      notes.push(`${fn.slug}: retired, kept deployed by ${KEEP_PATH}`);
      continue;
    }
    const deleted = (await git(io, ["log", "-1", "--no-renames", "--diff-filter=D", "--format=%ct", MAIN, "--", `${FUNCTIONS_PATH}/${fn.slug}`])).trim();
    if (!deleted) {
      findings.push({ code: `PA-EF-DRIFT:${fn.slug}`, detail: `deployed, but ${MAIN} never had its folder: it was deployed outside a merge` });
      continue;
    }
    const age = now - Number(deleted) * 1000;
    if (age > RETIRED_EF_DAYS * DAY_MS) {
      findings.push({ code: `PA-EF-DRIFT:${fn.slug}`, detail: `still deployed ${days(age)} days after its folder left main; supabase-deploy's cleanup deletes after 3 days and runs daily, so read its runs` });
    } else {
      notes.push(`${fn.slug}: folder left main ${days(age)} day(s) ago; the cleanup deletes it after 3`);
    }
  }
  for (const slug of folders.filter((s) => !cloud.some((f) => f.slug === s))) {
    const added = Number((await git(io, ["log", "-1", "--format=%ct", MAIN, "--", `${FUNCTIONS_PATH}/${slug}`])).trim()) * 1000;
    if (now - added < DEPLOY_GRACE_MS) notes.push(`${slug}: merged under an hour ago, not judged yet`);
    else findings.push({ code: `PA-EF-DRIFT:${slug}`, detail: `a folder on main that is not deployed: the integration deploys only functions declared in supabase/supabase/config.toml` });
  }
  // The newest merge that changed a function's bundle (test files change none) must be live.
  const recent = lines(await git(io, ["log", "-10", "--format=%H", MAIN, "--", FUNCTIONS_PATH, `:(exclude,glob)${FUNCTIONS_PATH}/**/*.test.ts`]));
  for (const sha of recent) {
    const deploy = await deployRows(io, sha, cloud, folders);
    if (deploy.rows.length === 0) continue;
    if (now - deploy.time < DEPLOY_GRACE_MS) {
      notes.push(`the last functions merge, ${sha.slice(0, 7)}, is under an hour old; its deploy is not judged yet`);
    }
    for (const row of deploy.rows.filter((r) => r.deployed === false && now - deploy.time >= DEPLOY_GRACE_MS)) {
      findings.push({ code: `PA-EF-DRIFT:${row.slug}`, detail: `version ${row.version} updated ${new Date(row.updatedAt!).toISOString()}, before ${sha.slice(0, 7)} changed its bundle: that merge never reached the cloud` });
    }
    return { findings, notes };
  }
  notes.push("none of the last 10 functions merges changed a function's bundle");
  return { findings, notes };
}

async function checkBots(io: Io): Promise<Omit<CheckResult, "check">> {
  const open = await gh(io, `repos/${REPO}/pulls?state=open&per_page=100`, NEEDS.pulls) as Pull[];
  const findings: Finding[] = [];
  for (const pr of open.filter((p) => p.user?.type === "Bot")) {
    const age = io.now.getTime() - Date.parse(pr.created_at);
    if (age > BOT_PR_DAYS * DAY_MS) {
      findings.push({ code: `PA-BOT-PR:${pr.number}`, detail: `${pr.user?.login} PR open ${days(age)} days: ${pr.title ?? ""}. Re-land the month's set under one Linear issue, then close it` });
    }
  }
  return { findings, notes: [] };
}

// ── --ef-deploy ─────────────────────────────────────────────────────────────

export type DeployRow = { slug: string; version: number | null; updatedAt: number | null; deployed: boolean | null };

/** Each function a commit changed, its cloud version, and whether that version is newer than the commit. */
export async function deployRows(io: Io, sha: string, cloud: CloudFunction[], folders: string[]): Promise<{ time: number; rows: DeployRow[] }> {
  const { time, slugs } = await changedFunctions(io, sha, folders);
  const rows = slugs.map((slug): DeployRow => {
    const fn = cloud.find((f) => f.slug === slug);
    // A folder not deployed at all is the folder check's finding, not a lagging deploy.
    return fn ? { slug, version: fn.version, updatedAt: fn.updatedAt, deployed: fn.updatedAt >= time } : { slug, version: null, updatedAt: null, deployed: null };
  });
  return { time, rows };
}

export async function efDeploy(io: Io, sha: string): Promise<{ lines: string[]; ok: boolean }> {
  try {
    const cloud = await cloudFunctions(io);
    const { time, rows } = await deployRows(io, sha, cloud, await functionFolders(io));
    const out = [`functions changed by ${sha.slice(0, 7)} (merged ${new Date(time).toISOString()}): ${rows.length}`];
    for (const r of rows) {
      const state = r.deployed === null ? "NOT DEPLOYED" : r.deployed ? "redeployed after the merge" : "NOT redeployed since the merge";
      out.push(`  ${r.slug}: version ${r.version ?? "-"}, updated ${r.updatedAt ? new Date(r.updatedAt).toISOString() : "-"}, ${state}`);
    }
    return { lines: out, ok: rows.every((r) => r.deployed === true) };
  } catch (e) {
    return { lines: [`unknown: ${describeUnknown(asUnknown(e))}`], ok: false };
  }
}

// ── Judging ─────────────────────────────────────────────────────────────────

function asUnknown(e: unknown): Unknown {
  if (e instanceof Blind) return e.unknown;
  return { endpoint: "(reading the response)", status: null, permission: "-", message: e instanceof Error ? e.message : String(e) };
}

export function describeUnknown(u: Unknown): string {
  return `${u.endpoint} → ${u.status === null ? "no HTTP status" : `HTTP ${u.status}`}; needs ${u.permission}; ${u.message}`;
}

// ── catalog_membership (MESITA-2766, MESITA-2933) ───────────────────────────

/** The read the membership check runs against the cloud. */
export const MEMBERSHIP_SQL = "select slug, enabled from public.catalog_membership order by slug";

export function parseMembership(data: unknown): Map<string, boolean> {
  if (!Array.isArray(data)) throw new Error("the catalog_membership query did not return a JSON list");
  const rows = new Map<string, boolean>();
  for (const r of data) {
    if (typeof r?.slug !== "string" || typeof r?.enabled !== "boolean") {
      throw new Error(`unreadable catalog_membership row: ${JSON.stringify(r).slice(0, 120)}`);
    }
    rows.set(r.slug, r.enabled);
  }
  return rows;
}

// catalog_membership is the allow-list (MESITA-4576, Pato 2026-11-21: "clean db. i don't want
// not allowed sht"): one row per Google type Mesita allows, and no row for any other. A place
// whose main Google category has no row gets no families. An admin Reset once emptied the
// table and the cloud refused most restaurant Creates while CI, rebuilt from migrations,
// stayed green (MESITA-2759). Create reads the table while Search reads the category gate
// (map-engine.ts), so the two must give every type the same answer (MESITA-2974): the check
// flags an empty table, a table with nothing enabled, an allowed type with no row, a row
// switched off, and a row for a type the gate refuses.
async function checkMembership(io: Io): Promise<Omit<CheckResult, "check">> {
  const got = await io.sql(MEMBERSHIP_SQL);
  if (!got.ok) {
    throw new Blind({ endpoint: `supabase db query --linked "${MEMBERSHIP_SQL}"`, status: got.status, permission: NEEDS.membership, message: got.message });
  }
  const cloud = parseMembership(got.data);
  const admits = (t: string) => familiesForGoogleType(t).length > 0;
  const allowed = Object.keys(GOOGLE_TYPE_SUPER).filter(admits).sort();
  if (cloud.size === 0) {
    return {
      findings: [{ code: "PA-MEMBERSHIP-DRIFT:empty", detail: `the cloud table is empty (the code map allows ${allowed.length} Google types), so every Google category reads as not allowed and every new place is refused: reseed it from the types _shared/places/catalog-families.ts admits` }],
      notes: [],
    };
  }
  const findings: Finding[] = [];
  const few = (xs: string[]) => `${xs.slice(0, 5).join(", ")}${xs.length > 5 ? ` and ${xs.length - 5} more` : ""}`;
  const enabled = [...cloud.values()].filter(Boolean).length;
  if (enabled === 0) {
    findings.push({ code: "PA-MEMBERSHIP-DRIFT:none-enabled", detail: `none of the ${cloud.size} cloud rows is enabled, so every new place is refused: the allow-list holds only enabled rows` });
  }
  const missing = allowed.filter((t) => !cloud.has(t));
  if (missing.length > 0) {
    findings.push({ code: "PA-MEMBERSHIP-DRIFT:count", detail: `the cloud has ${cloud.size} rows, the code map allows ${allowed.length} Google types; missing ${few(missing)}: a catalog change merged without its seed, or the seed never reached the cloud` });
  }
  if (enabled > 0) {
    const offAdmitted = allowed.filter((t) => cloud.get(t) === false);
    const notAllowed = [...cloud.keys()].filter((t) => !admits(t)).sort();
    if (offAdmitted.length > 0 || notAllowed.length > 0) {
      const parts: string[] = [];
      if (offAdmitted.length > 0) parts.push(`switched off but the gate admits ${few(offAdmitted)}`);
      if (notAllowed.length > 0) parts.push(`in the table but the gate refuses ${few(notAllowed)}`);
      findings.push({ code: "PA-MEMBERSHIP-DRIFT:gate", detail: `${parts.join("; ")}: Search shows a place Create refuses, or Create mints one Search hides — move the type in _shared/places/catalog-families.ts and insert or delete its catalog_membership row in the same migration PR` });
    }
  }
  return { findings, notes: [] };
}

// ── The package vs the landing (MESITA-5134) ────────────────────────────────

/** The read the offer-numbers check runs against the cloud. */
export const OFFERS_SQL =
  "select returning_bps, welcome_bonus_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps, (voucher_base_cents->>'mxn')::numeric / 100 as base_mxn, welcome_price_mult, small_price_mult, medium_price_mult, big_price_mult from public.cashback_defaults where id";

/** The landing constant's key for each cashback_defaults column the landing
 *  prints. returning_bps (Cashback) is not printed: Cashback is off in the
 *  MVP (MESITA-5145), so the live row's rate is no promise. */
export const OFFER_COLUMNS: Record<string, keyof typeof OFFER_NUMBERS> = {
  welcome_bonus_bps: "welcomeBonusBps",
  small_bonus_bps: "smallBonusBps",
  medium_bonus_bps: "mediumBonusBps",
  big_bonus_bps: "bigBonusBps",
  // The voucher prices the landing prints (MESITA-6129): the peso base and the four multipliers.
  base_mxn: "baseMxn",
  welcome_price_mult: "welcomeMult",
  small_price_mult: "smallMult",
  medium_price_mult: "mediumMult",
  big_price_mult: "bigMult",
};

// One package for every place lives in the cashback_defaults row, which Admin › Offers saves
// for every place at once; the landing prints the same four voucher bonuses and prices from OFFER_NUMBERS
// (apps/web-landing/src/lib/offer-numbers.ts), and its own test pins them to the seed only.
// A save the landing did not follow is a promise the product no longer keeps.
export async function checkOfferNumbers(io: Io, landing: Record<string, number> = OFFER_NUMBERS): Promise<Omit<CheckResult, "check">> {
  const got = await io.sql(OFFERS_SQL);
  if (!got.ok) {
    throw new Blind({ endpoint: `supabase db query --linked "${OFFERS_SQL}"`, status: got.status, permission: NEEDS.membership, message: got.message });
  }
  if (!Array.isArray(got.data)) throw new Error("the cashback_defaults query did not return a JSON list");
  const row = got.data[0] as Record<string, unknown> | undefined;
  if (!row) {
    return { findings: [{ code: "PA-OFFER-DRIFT:missing", detail: "the cloud has no cashback_defaults row: every reader falls back to the code's numbers; restore the row from the seed" }], notes: [] };
  }
  const off = Object.entries(OFFER_COLUMNS)
    .filter(([col, key]) => Number(row[col]) !== landing[key])
    .map(([col, key]) => `${col} ${String(row[col])} vs ${key} ${landing[key]}`);
  if (off.length === 0) return { findings: [], notes: [] };
  return {
    findings: [{ code: "PA-OFFER-DRIFT:landing", detail: `the live package and the landing disagree (${off.join("; ")}): update apps/web-landing/src/lib/offer-numbers.ts and the seed, or undo the Admin save from cashback_defaults_history` }],
    notes: [],
  };
}

// ── Welcome credit gifted onward (MESITA-5139) ──────────────────────────────

/** A Welcome purchase older than this is no longer read. */
export const WELCOME_GIFT_LOOKBACK_DAYS = 30;
/** A gift sent within this many days of the purchase counts as "onward". */
export const WELCOME_GIFT_WINDOW_DAYS = 7;

/** The read the welcome-gift check runs against the cloud: every gift a
 *  live, paid Welcome buyer's own (sender_id, place_id, livemode) sent, any
 *  time — the window and the status are judged in TS so the test suite can
 *  drive every case from plain rows, the way parseMembership does. */
export const WELCOME_GIFT_SQL = `select wp.id as purchase_id, wp.paid_at, wg.created_at as gift_at, wg.status, wg.recipient_id
  from public.wallet_purchases wp
  join public.wallet_gifts wg
    on wg.sender_id = wp.consumer_id
   and wg.place_id = wp.place_id
   and wg.livemode = wp.livemode
 where wp.voucher = 'voucher_welcome'
   and wp.status = 'paid'
   and wp.livemode
   and wp.paid_at >= now() - interval '${WELCOME_GIFT_LOOKBACK_DAYS} days'`;

export type WelcomeGiftRow = { purchase_id: string; paid_at: string; gift_at: string; status: string; recipient_id: string | null };

export function parseWelcomeGiftRows(data: unknown): WelcomeGiftRow[] {
  if (!Array.isArray(data)) throw new Error("the welcome-gift query did not return a JSON list");
  return data.map((r) => {
    if (typeof r?.purchase_id !== "string" || typeof r?.paid_at !== "string" || typeof r?.gift_at !== "string" || typeof r?.status !== "string") {
      throw new Error(`unreadable welcome-gift row: ${JSON.stringify(r).slice(0, 120)}`);
    }
    return { purchase_id: r.purchase_id, paid_at: r.paid_at, gift_at: r.gift_at, status: r.status, recipient_id: typeof r.recipient_id === "string" ? r.recipient_id : null };
  });
}

export type WelcomeGiftStats = { purchases: number; receivers: number };

/**
 * Of every gift a Welcome buyer's own sender_id/place_id sent (any time),
 * how many distinct purchases had at least one sent onward — open or
 * claimed, within WELCOME_GIFT_WINDOW_DAYS of paid_at — and to how many
 * distinct receivers. A receiver only exists once a gift is claimed, so an
 * open gift counts the purchase but not a receiver; taken_back and a gift
 * outside the window count neither. This is a number to watch (MESITA-5139:
 * "watch the numbers first; build no block until the numbers say so"),
 * never a finding.
 */
export function welcomeGiftStats(rows: WelcomeGiftRow[]): WelcomeGiftStats {
  const windowMs = WELCOME_GIFT_WINDOW_DAYS * DAY_MS;
  const purchases = new Set<string>();
  const receivers = new Set<string>();
  for (const r of rows) {
    if (r.status !== "open" && r.status !== "claimed") continue;
    const delta = Date.parse(r.gift_at) - Date.parse(r.paid_at);
    if (delta < 0 || delta > windowMs) continue;
    purchases.add(r.purchase_id);
    if (r.recipient_id) receivers.add(r.recipient_id);
  }
  return { purchases: purchases.size, receivers: receivers.size };
}

async function checkWelcomeGift(io: Io): Promise<Omit<CheckResult, "check">> {
  const got = await io.sql(WELCOME_GIFT_SQL);
  if (!got.ok) {
    throw new Blind({ endpoint: `supabase db query --linked "${WELCOME_GIFT_SQL.replace(/\s+/g, " ").trim()}"`, status: got.status, permission: NEEDS.membership, message: got.message });
  }
  const { purchases, receivers } = welcomeGiftStats(parseWelcomeGiftRows(got.data));
  return {
    findings: [],
    notes: [`${purchases} Welcome purchase(s) in the last ${WELCOME_GIFT_LOOKBACK_DAYS} days had their credit gifted onward within ${WELCOME_GIFT_WINDOW_DAYS} days, to ${receivers} distinct receiver(s): watch this, no block yet (MESITA-5139)`],
  };
}

// ── SECURITY DEFINER search_path (MESITA-6202) ─────────────────────────────

/** Every SECURITY DEFINER function of ours (public and internal, not an
 *  extension's) with the search_path it pins, or null for none. */
export const SEARCH_PATH_SQL =
  "select p.oid::regprocedure::text as fn, (select substr(c, 13) from unnest(p.proconfig) c where c like 'search_path=%') as search_path from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prosecdef and n.nspname in ('public', 'internal') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1";

/** Whether a pinned search_path reads pg_catalog first and pg_temp last, the
 *  one form a SECURITY DEFINER function may carry: without pg_temp listed
 *  Postgres searches it first for relations. Schemas between them are kept
 *  (storage, auth, vault, extensions). Pure. */
export function searchPathOk(value: string | null): boolean {
  if (value === null) return false;
  const parts = value.split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
  return parts.length >= 2 && parts[0] === "pg_catalog" && parts[parts.length - 1] === "pg_temp";
}

async function checkSearchPath(io: Io): Promise<Omit<CheckResult, "check">> {
  const got = await io.sql(SEARCH_PATH_SQL);
  if (!got.ok) {
    throw new Blind({ endpoint: `supabase db query --linked "${SEARCH_PATH_SQL}"`, status: got.status, permission: NEEDS.membership, message: got.message });
  }
  if (!Array.isArray(got.data)) throw new Error("the search_path query did not return a JSON list");
  const bad = got.data
    .map((r) => r as Record<string, unknown>)
    .filter((r) => !searchPathOk(typeof r.search_path === "string" ? r.search_path : null))
    .map((r) => String(r.fn));
  if (bad.length === 0) return { findings: [], notes: [] };
  const few = `${bad.slice(0, 5).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}`;
  return {
    findings: [{ code: "PA-SEARCH-PATH:form", detail: `${bad.length} SECURITY DEFINER function(s) do not pin search_path = pg_catalog, public, pg_temp (pg_catalog first, pg_temp last): ${few}: write set search_path = pg_catalog, public, pg_temp in the function, or ALTER FUNCTION ... SET search_path` }],
    notes: [],
  };
}

// ── Vercel production deploys (MESITA-5959) ─────────────────────────────────

export const VERCEL_API = "https://api.vercel.com";
export const VERCEL_TEAM = "canzeco";
/** Each Vercel project and the app folder whose vercel.json holds its ignore step. */
export const VERCEL_PROJECTS: Record<string, string> = {
  "mesita-web-admin": "apps/web-admin",
  "mesita-web-business": "apps/web-business",
  "mesita-web-landing": "apps/web-landing",
  "mesita-web-service": "apps/web-service",
};
/** How many of a project's newest READY production deployments are searched for the commit. */
export const VERCEL_READY = 20;

/** The one ignore step every app's vercel.json carries, around its own path list (MESITA-5971). */
export const IGNORE_STEP = {
  head: '[ -n "$VERCEL_GIT_PREVIOUS_SHA" ] && git cat-file -e "$VERCEL_GIT_PREVIOUS_SHA^{commit}" && git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- ',
  tail: " || exit 1",
};

/**
 * The repo paths a project's ignore step diffs, read from its vercel.json: Vercel builds a push to
 * main unless `git diff --quiet $VERCEL_GIT_PREVIOUS_SHA HEAD -- <paths>` sees no change since the
 * last deployed commit (no or unknown previous SHA builds), so these are the paths whose newest
 * commit must be live. Any other command is unknown, never a guess.
 */
export function ignorePaths(vercelJson: string, appDir: string): string[] {
  const cmd = (JSON.parse(vercelJson) as { ignoreCommand?: unknown } | null)?.ignoreCommand;
  const text = typeof cmd === "string" ? cmd.trim() : "";
  const list = text.startsWith(IGNORE_STEP.head) && text.endsWith(IGNORE_STEP.tail)
    ? text.slice(IGNORE_STEP.head.length, text.length - IGNORE_STEP.tail.length).trim()
    : "";
  const m = /^[^\s|&;$`"'<>]+(?:\s+[^\s|&;$`"'<>]+)*$/.exec(list);
  if (!m) {
    throw new Error(`${appDir}/vercel.json: ignoreCommand ${JSON.stringify(cmd)} is not '${IGNORE_STEP.head}<paths>${IGNORE_STEP.tail}', so which commits Vercel builds cannot be read`);
  }
  return m[0].split(/\s+/).map((p) => {
    const path = join(appDir, p).replace(/\/+$/, "");
    if (path.startsWith("..") || path === ".") throw new Error(`${appDir}/vercel.json: ignore path ${p} leaves the repo`);
    return path;
  });
}

export type VercelDeploy = { uid: string; sha: string | null; state: string; created: number };

/** The deployments list (GET /v7/deployments): `readyState` or `state`, `uid` or `id`. */
export function parseDeployments(data: unknown): VercelDeploy[] {
  const list = (data as { deployments?: unknown } | null)?.deployments;
  if (!Array.isArray(list)) throw new Error("the Vercel answer holds no deployments list");
  return list.map((d) => {
    const state = d?.readyState ?? d?.state;
    const uid = d?.uid ?? d?.id;
    if (typeof uid !== "string" || typeof state !== "string") throw new Error(`unreadable Vercel deployment: ${JSON.stringify(d).slice(0, 120)}`);
    const sha = d?.meta?.githubCommitSha;
    return { uid, sha: typeof sha === "string" ? sha : null, state, created: Number(d?.created ?? d?.createdAt ?? 0) };
  });
}

async function vercelDeploys(io: Io, project: string, filter: string): Promise<VercelDeploy[]> {
  const path = `v7/deployments?projectId=${project}&target=production&${filter}&slug=${VERCEL_TEAM}`;
  const got = await io.vercel!(path);
  if (!got.ok) throw new Blind({ endpoint: `GET ${VERCEL_API}/${path}`, status: got.status, permission: NEEDS.vercel, message: got.message });
  return parseDeployments(got.data).sort((a, b) => b.created - a.created);
}

/**
 * Vercel builds only main (no PR previews), and each project's ignore step cancels a push that
 * left its app untouched. So the newest main commit that touched a project's ignore paths must
 * have a READY production deployment, its own or a later main commit's (a redeploy). A merge
 * under an hour old is not judged. A build that failed, or a push Vercel never built, is a
 * PA-VERCEL-DRIFT finding with the commit and its deployment's state.
 */
/** Why vercel-deploys does not run without a token (MESITA-6821). */
export const VERCEL_SKIPPED = "SKIPPED (no VERCEL_TOKEN, Pato 2026-12-11, MESITA-5820); the weekly Doctor checks Vercel deploys through the Vercel connector";

async function checkVercel(io: Io): Promise<Omit<CheckResult, "check">> {
  if (!io.vercel) return { findings: [], notes: [], skipped: VERCEL_SKIPPED };
  const findings: Finding[] = [];
  const notes: string[] = [];
  for (const [project, dir] of Object.entries(VERCEL_PROJECTS)) {
    const paths = ignorePaths(await git(io, ["show", `${MAIN}:${dir}/vercel.json`]), dir);
    const [sha, ct] = (await git(io, ["log", "-1", "--format=%H %ct", MAIN, "--", ...paths])).trim().split(" ");
    if (!sha) throw new Error(`${MAIN} has no commit touching ${paths.join(" ")}`);
    const short = sha.slice(0, 7);
    const since = new Set([sha, ...lines(await git(io, ["rev-list", `${sha}..${MAIN}`]))]);
    const ready = (await vercelDeploys(io, project, `state=READY&limit=${VERCEL_READY}`)).find((d) => d.sha !== null && since.has(d.sha));
    if (ready) {
      notes.push(`${project}: ${short} is live, ${ready.uid} READY${ready.sha === sha ? "" : ` (built at the later ${ready.sha!.slice(0, 7)})`}`);
      continue;
    }
    if (io.now.getTime() - Number(ct) * 1000 < DEPLOY_GRACE_MS) {
      notes.push(`${project}: ${short} merged under an hour ago; its deploy is not judged yet`);
      continue;
    }
    const own = (await vercelDeploys(io, project, `sha=${sha}&limit=20`))[0];
    const state = own ? `its production deployment ${own.uid} is ${own.state}` : "Vercel has no production deployment for it";
    findings.push({
      code: `PA-VERCEL-DRIFT:${project}`,
      detail: `${short}, the newest main commit its ignore step builds (${paths.join(", ")}), is not live: ${state}, and no later main commit has a READY one. Read that deployment's build log in Vercel, fix, and merge or redeploy`,
    });
  }
  return { findings, notes };
}

/** The live Vercel reader; null with no token (unset or empty), so vercel-deploys is skipped, not failed. */
export function vercelReader(token: string | undefined, fetchFn: typeof fetch = fetch): ((path: string) => Promise<Got>) | null {
  if (!token) return null;
  return async (path) => {
    try {
      const res = await fetchFn(`${VERCEL_API}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
      const text = await res.text();
      if (!res.ok) {
        let message = firstLine(text);
        try {
          message = JSON.parse(text)?.error?.message ?? message;
        } catch { /* not JSON: keep the first line */ }
        return { ok: false, status: res.status, message };
      }
      return { ok: true, data: JSON.parse(text) };
    } catch (e) {
      return { ok: false, status: null, message: e instanceof Error ? e.message : String(e) };
    }
  };
}

const CHECKS: [CheckId, (io: Io) => Promise<Omit<CheckResult, "check">>][] = [
  ["required-checks", checkRequired],
  ["merged-prs", checkMerged],
  ["workflows", checkWorkflows],
  ["edge-functions", checkFunctions],
  ["bot-prs", checkBots],
  ["catalog-membership", checkMembership],
  ["offer-numbers", (io) => checkOfferNumbers(io)],
  ["welcome-gift", checkWelcomeGift],
  ["search-path", checkSearchPath],
  ["vercel-deploys", checkVercel],
];

/** Read the accepted file. A malformed entry is a finding, never a silent acceptance. */
export function parseAccepted(raw: unknown): { entries: Accepted; problems: Finding[] } {
  const entries: Accepted = {};
  const problems: Finding[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { entries, problems: [{ code: "PA-ACCEPTED-INVALID:file", detail: `${ACCEPTED_FILE} must be one JSON object keyed by finding code` }] };
  }
  for (const [code, entry] of Object.entries(raw as Record<string, unknown>)) {
    const e = entry as { reason?: unknown; until?: unknown };
    const owner = CHECK_OF[code.split(":")[0]];
    const until = typeof e?.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.until) && !Number.isNaN(Date.parse(e.until)) ? e.until : null;
    if (!owner || !code.includes(":")) {
      problems.push({ code: `PA-ACCEPTED-INVALID:${code}`, detail: `not a code a check emits (prefixes: ${Object.keys(CHECK_OF).join(", ")}); PA-UNKNOWN is never accepted` });
    } else if (typeof e?.reason !== "string" || e.reason.trim() === "" || !until) {
      problems.push({ code: `PA-ACCEPTED-INVALID:${code}`, detail: `needs { "reason": "<why>", "until": "YYYY-MM-DD" }` });
    } else {
      entries[code] = { reason: e.reason, until };
    }
  }
  return { entries, problems };
}

/** An entry accepts through the end of its `until` day (UTC). */
function expired(until: string, now: Date): boolean {
  return now.getTime() >= Date.parse(until) + DAY_MS;
}

export function judge(checks: CheckResult[], accepted: Accepted, problems: Finding[], now: Date): Row[] {
  const rows: Row[] = [];
  for (const c of checks) {
    if (c.unknown) rows.push({ status: "unknown", code: `PA-UNKNOWN:${c.check}`, detail: describeUnknown(c.unknown) });
    for (const f of c.findings) {
      const a = accepted[f.code];
      if (a && !expired(a.until, now)) rows.push({ status: "accepted", code: f.code, detail: `${f.detail} (accepted to ${a.until}: ${a.reason})` });
      else rows.push({ status: "fail", code: f.code, detail: f.detail });
    }
  }
  const ran = new Set(checks.filter((c) => !c.unknown && !c.skipped).map((c) => c.check));
  const fired = new Set(checks.flatMap((c) => c.findings.map((f) => f.code)));
  for (const [code, a] of Object.entries(accepted)) {
    if (expired(a.until, now)) {
      rows.push({ status: "fail", code: `PA-ACCEPTED-EXPIRED:${code}`, detail: `accepted to ${a.until}: fix it, or renew the entry with a new reason` });
    } else if (ran.has(CHECK_OF[code.split(":")[0]]) && !fired.has(code)) {
      rows.push({ status: "fail", code: `PA-ACCEPTED-STALE:${code}`, detail: `its finding no longer fires: delete the entry from ${ACCEPTED_FILE}` });
    }
  }
  for (const p of problems) rows.push({ status: "fail", ...p });
  return rows;
}

export async function audit(io: Io, rawAccepted: unknown): Promise<Report> {
  // One ruleset read serves two checks: memoize every GitHub call for the run.
  const memo = new Map<string, Promise<Got>>();
  const cached: Io = {
    ...io,
    github: (path) => {
      if (!memo.has(path)) memo.set(path, io.github(path));
      return memo.get(path)!;
    },
  };
  const head = (await cached.git(["rev-parse", "--short", MAIN])).stdout.trim() || "(unresolved)";
  const checks: CheckResult[] = [];
  for (const [check, fn] of CHECKS) {
    try {
      checks.push({ check, ...(await fn(cached)) });
    } catch (e) {
      checks.push({ check, findings: [], notes: [], unknown: asUnknown(e) });
    }
  }
  const { entries, problems } = parseAccepted(rawAccepted);
  const rows = judge(checks, entries, problems, io.now);
  const notes = checks.flatMap((c) => [...(c.skipped ? [c.skipped] : []), ...c.notes].map((n) => `${c.check}: ${n}`));
  return { head, rows, notes, checks, failed: rows.filter((r) => r.status !== "accepted").length };
}

// ── The public view ─────────────────────────────────────────────────────────

/** The checks whose details are live business numbers (the package's values, Welcome gift
 *  counts). The repo is public, and so are its job summaries and logs: there the sweep
 *  prints only their codes and verdicts, and the details go to Linear. */
export const PRIVATE_CHECKS: ReadonlySet<CheckId> = new Set<CheckId>(["offer-numbers", "welcome-gift"]);
export const WITHHELD = "withheld from the public log (live business numbers)";

/** A row a private check owns, or an accepted-file row about one (PA-ACCEPTED-*:PA-OFFER-DRIFT:…). */
function isPrivateCode(code: string): boolean {
  const parts = code.split(":");
  if (parts.some((part) => PRIVATE_CHECKS.has(CHECK_OF[part]))) return true;
  // PA-UNKNOWN:<check> carries a check id, not a code prefix: private when that check is private,
  // and when the id is not a check this audit knows (fail closed on an unreadable row).
  const known = new Set<string>(Object.values(CHECK_OF));
  return parts.some((part, i) => parts[i - 1] === "PA-UNKNOWN" && (PRIVATE_CHECKS.has(part as CheckId) || !known.has(part)));
}

/** The report with every private detail and note replaced, and the lines it took out. Pure. */
export function publicView(report: Report): { report: Report; withheld: string[] } {
  const withheld: string[] = [];
  const rows = report.rows.map((r) => {
    if (!isPrivateCode(r.code)) return r;
    withheld.push(`${r.status} \`${r.code}\`: ${r.detail}`);
    return { ...r, detail: WITHHELD };
  });
  const notes = report.notes.filter((n) => {
    const own = [...PRIVATE_CHECKS].some((c) => n.startsWith(`${c}: `));
    if (own) withheld.push(n);
    return !own;
  });
  return { report: { ...report, rows, notes }, withheld };
}

const cell = (s: string) => s.replaceAll("|", "\\|").replaceAll("\n", " ");

export function render(report: Report, now: Date, extraNotes: string[] = []): string {
  const unknown = report.rows.filter((r) => r.status === "unknown").length;
  const fails = report.rows.filter((r) => r.status === "fail").length;
  const out = [`## Pipeline audit · ${MAIN} ${report.head} · ${now.toISOString().slice(0, 10)}`, ""];
  out.push(report.failed === 0
    ? "**PASS**: no finding outside the accepted list."
    : `**FAIL**: ${fails} finding(s) to fix or accept, ${unknown} check(s) that could not run.`);
  out.push("");
  if (report.rows.length > 0) {
    out.push("| Result | Code | Detail |", "| --- | --- | --- |");
    for (const r of report.rows) out.push(`| ${r.status} | \`${cell(r.code)}\` | ${cell(r.detail)} |`);
    out.push("");
  }
  const verdict = (c: CheckResult) => c.unknown ? "unknown" : c.skipped ? "SKIPPED" : c.findings.length === 0 ? "ok" : `${c.findings.length} finding(s)`;
  out.push(`Checks: ${report.checks.map((c) => `${c.check} ${verdict(c)}`).join(" · ")}`);
  const notes = [...extraNotes, ...report.notes];
  if (notes.length > 0) out.push("", "Notes:", ...notes.map((n) => `- ${n}`));
  out.push("", `Accept a finding in \`${ACCEPTED_FILE}\` with a reason and an \`until\` date; a check that could not run is never accepted.`);
  return out.join("\n");
}

// ── CLI ─────────────────────────────────────────────────────────────────────

export const USAGE = "usage: deno task pipeline-audit [--public] [--ef-deploy <sha>]";

/** Files the withheld lines as one Low Linear issue; the line the public log prints instead. */
async function fileWithheld(withheld: string[], head: string, now: Date): Promise<string> {
  const n = `${withheld.length} private line(s) withheld from this public log`;
  const key = Deno.env.get("LINEAR_API_KEY");
  if (!key) return `${n}; LINEAR_API_KEY is not set, so read them with \`deno task pipeline-audit\` locally`;
  const title = `Pipeline audit ${now.toISOString().slice(0, 10)}: the private numbers`;
  const body = [`The weekly pipeline audit of ${MAIN} ${head} (scripts/pipeline-audit.ts). These lines stay out of the public job summary.`, "", ...withheld.map((l) => `- ${l}`)].join("\n");
  let id: string | null = null;
  try {
    id = await linearIssue(key, title, body, 4);
  } catch {
    id = null;
  }
  return id ? `${n}; filed to Linear as ${id}` : `${n}; filing them to Linear failed, so read them with \`deno task pipeline-audit\` locally`;
}

async function exec(cmd: string, args: string[], cwd: string): Promise<Exec> {
  try {
    const o = await new Deno.Command(cmd, { args, cwd, stdout: "piped", stderr: "piped" }).output();
    const dec = new TextDecoder();
    return { code: o.code, stdout: dec.decode(o.stdout), stderr: dec.decode(o.stderr) };
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return { code: 127, stdout: "", stderr: `${cmd} is not installed` };
    throw e;
  }
}

function json(r: Exec): Got {
  if (r.code !== 0) {
    const status = /HTTP (\d{3})/.exec(r.stderr)?.[1];
    return { ok: false, status: status ? Number(status) : null, message: firstLine(r.stderr) };
  }
  try {
    return { ok: true, data: JSON.parse(r.stdout) };
  } catch {
    return { ok: false, status: null, message: `not JSON: ${firstLine(r.stdout)}` };
  }
}

function liveIo(): Io {
  return {
    github: async (path) => json(await exec("gh", ["api", path], repoRoot)),
    functions: async () => json(await exec("supabase", ["functions", "list", "--project-ref", SUPABASE_PROJECT, "-o", "json"], join(repoRoot, "supabase"))),
    // --agent no keeps the plain JSON list on stdout; the CLI's notices go to stderr.
    sql: async (query) => {
      const r = await exec("supabase", ["db", "query", "--linked", "--agent", "no", "--output-format", "json", query], join(repoRoot, "supabase"));
      return json(r.code === 0 ? r : { ...r, stderr: cliError(r.stderr) });
    },
    git: (args) => exec("git", args, repoRoot),
    vercel: vercelReader(Deno.env.get("VERCEL_TOKEN")),
    now: new Date(),
  };
}

async function main(argv: string[]): Promise<number> {
  const isPublic = argv[0] === "--public";
  const args = isPublic ? argv.slice(1) : argv;
  const io = liveIo();
  const fetched = await io.git(["fetch", "--quiet", "origin", "main"]);
  const notes = fetched.code === 0 ? [] : [`git fetch origin main failed (${firstLine(fetched.stderr)}); audited the local ${MAIN}`];
  if (args.length === 2 && args[0] === "--ef-deploy" && /^[0-9a-f]{7,40}$/.test(args[1])) {
    const r = await efDeploy(io, args[1]);
    for (const l of [...notes, ...r.lines]) console.log(l);
    return r.ok ? 0 : 1;
  }
  if (args.length !== 0) {
    console.error(USAGE);
    return 2;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await Deno.readTextFile(join(repoRoot, ACCEPTED_FILE)));
  } catch (e) {
    raw = e instanceof Deno.errors.NotFound ? {} : null; // null: unreadable, reported as invalid
  }
  const report = await audit(io, raw);
  if (isPublic) {
    const { report: shown, withheld } = publicView(report);
    if (withheld.length > 0) notes.push(await fileWithheld(withheld, report.head, io.now));
    console.log(render(shown, io.now, notes));
  } else {
    console.log(render(report, io.now, notes));
  }
  return report.failed === 0 ? 0 : 1;
}

if (import.meta.main) Deno.exit(await main(Deno.args));
