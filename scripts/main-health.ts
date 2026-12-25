// scripts/main-health.ts — "is main healthy and fully deployed?" (MESITA-7668)
//
//   deno task main-health
//
// One line a target, read-only, for origin/main as it is now:
//
//   edge functions   the newest `deploy proof` job of supabase-deploy.yml on main
//   migrations       main's newest migration version is in the cloud's ledger
//   vercel           each project's newest app commit was built (the Vercel app's commit statuses)
//   render           the Enricher's newest version is named for main's newest render/ commit
//   elevenlabs       the last agents-deploy run on main
//   alerts           open deploy-watch issues
//
// Each line is ok, wait (younger than an hour, or still running), FAIL, or unknown. It needs only
// `gh` and a checkout. Two targets read more when they can: migrations through the supabase CLI
// (`supabase login`, a linked project), render through RENDER_API_KEY. Where that is absent the
// line says `unknown: <why>` and counts as no failure: a missing secret never crashes the task.
// Exit 1 when a line says FAIL, else 0.
//
// It reads GitHub, the migration ledger (versions only) and Render's version list. It writes
// nothing.

import { parse as parseYaml } from "@std/yaml";
import { ledgerSql, MIGRATIONS, migrationVersions, parseLedger } from "../supabase/supabase/functions/_shared/guards/deploy-proof.ts";
import { type Got, type Io, liveIo, vercelRows, whyUnknown } from "./pipeline-audit.ts";

const REPO = "Canzeco/mesita-monorepo";
const MAIN = "origin/main";
const PROOF_WORKFLOW = "supabase-deploy.yml";
const PROOF_JOB = "deploy proof";
const AGENTS_WORKFLOW = "agents-deploy.yml";
const RENDER_API = "https://api.render.com/v1";
/** The Enricher's Render Workflow (docs/operations/environment.md). */
const RENDER_WORKFLOW = "mesita-monorepo";
const RENDER_ROOT = "render";
/** A deploy lands within minutes of a push; a younger commit is waited for, not failed. */
const GRACE_MS = 60 * 60 * 1000;
const RED = new Set(["failure", "timed_out", "startup_failure"]);

export type State = "ok" | "wait" | "FAIL" | "unknown";
export type Line = { target: string; state: State; detail: string };
/** The audit's readers, plus Render: one GET against api.render.com, or null with no RENDER_API_KEY. */
export type HealthIo = Io & { render: ((path: string) => Promise<Got>) | null };

type Run = { id: number; head_sha: string; status: string; conclusion: string | null; html_url: string; created_at: string };

const short = (sha: string) => sha.slice(0, 7);

async function gh(io: HealthIo, path: string): Promise<unknown> {
  const got = await io.github(path);
  if (!got.ok) throw new Error(`gh api ${path} → ${got.status === null ? "no HTTP status" : `HTTP ${got.status}`}; ${got.message}`);
  return got.data;
}

async function git(io: HealthIo, args: string[]): Promise<string> {
  const r = await io.git(args);
  if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.trim().split("\n")[0]}`);
  return r.stdout;
}

/** The newest main commit touching `paths` and its time (ms), or null when none does. */
async function newestCommit(io: HealthIo, paths: string[]): Promise<{ sha: string; time: number } | null> {
  const [sha, ct] = (await git(io, ["log", "-1", "--format=%H %ct", MAIN, "--", ...paths])).trim().split(" ");
  return sha ? { sha, time: Number(ct) * 1000 } : null;
}

const young = (io: HealthIo, time: number) => io.now.getTime() - time < GRACE_MS;

async function runsOf(io: HealthIo, workflow: string, query: string): Promise<Run[]> {
  const list = (await gh(io, `repos/${REPO}/actions/workflows/${workflow}/runs?branch=main&${query}`) as { workflow_runs?: unknown } | null)?.workflow_runs;
  if (!Array.isArray(list)) throw new Error(`the ${workflow} runs answer holds no workflow_runs list`);
  return list as Run[];
}

/** The pathspecs a workflow's push trigger names, read from main's copy of it. */
export function pushPaths(workflowYaml: string): string[] {
  const on = (parseYaml(workflowYaml) as { on?: { push?: { paths?: unknown } } } | null)?.on;
  const paths = on?.push?.paths;
  if (!Array.isArray(paths) || paths.length === 0) throw new Error("the workflow's push trigger names no paths");
  return paths.map((p) => String(p).replace(/\/\*\*$/, ""));
}

/**
 * The deploy proof speaks for a push. So: the newest push run whose proof job finished must be
 * green, and it must be at or after the newest main commit the workflow's paths name.
 */
async function edgeFunctions(io: HealthIo): Promise<Omit<Line, "target">> {
  const paths = pushPaths(await git(io, ["show", `${MAIN}:.github/workflows/${PROOF_WORKFLOW}`]));
  const owed = await newestCommit(io, paths);
  const runs = await runsOf(io, PROOF_WORKFLOW, "event=push&per_page=10");
  let running: Run | null = null;
  for (const run of runs.slice(0, 5)) {
    const jobs = (await gh(io, `repos/${REPO}/actions/runs/${run.id}/jobs?per_page=30`) as { jobs?: unknown } | null)?.jobs;
    if (!Array.isArray(jobs)) throw new Error(`run ${run.id} lists no jobs`);
    const proof = jobs.find((j) => j?.name === PROOF_JOB);
    if (!proof || proof.conclusion === "cancelled" || proof.conclusion === "skipped") continue;
    if (proof.status !== "completed") {
      running ??= run;
      continue;
    }
    if (RED.has(proof.conclusion)) {
      return { state: "FAIL", detail: `the deploy proof for ${short(run.head_sha)} failed: ${run.html_url}. Read it, then \`deno task pipeline-audit --ef-deploy ${short(run.head_sha)}\`` };
    }
    // Green. Does it cover the newest commit that owes a proof?
    const covers = !owed || owed.sha === run.head_sha || (await io.git(["merge-base", "--is-ancestor", owed.sha, run.head_sha])).code === 0;
    if (covers) return { state: "ok", detail: `deploy proof green at ${short(run.head_sha)}${running ? `; another is running for ${short(running.head_sha)}` : ""}` };
    if (running) return { state: "wait", detail: `the deploy proof for ${short(running.head_sha)} is running: ${running.html_url}` };
    if (young(io, owed!.time)) return { state: "wait", detail: `${short(owed!.sha)} merged under an hour ago; its proof has not started` };
    // The proof job runs only on a push to main, so `gh workflow run` cannot start it.
    const own = runs.find((r) => r.head_sha === owed!.sha);
    const next = own ? `Run its own push run again: \`gh run rerun ${own.id}\`` : `No push run of ${PROOF_WORKFLOW} names it; check it by hand: \`deno task pipeline-audit --ef-deploy ${short(owed!.sha)}\``;
    return { state: "FAIL", detail: `${short(owed!.sha)} changed what the proof watches and has no proof run; the newest green one is ${short(run.head_sha)}. ${next}` };
  }
  if (running) return { state: "wait", detail: `the deploy proof for ${short(running.head_sha)} is running: ${running.html_url}` };
  return { state: "unknown", detail: `none of the ${Math.min(runs.length, 5)} newest push runs of ${PROOF_WORKFLOW} has a finished proof` };
}

async function migrations(io: HealthIo): Promise<Omit<Line, "target">> {
  const files = (await git(io, ["ls-tree", "--name-only", MAIN, `${MIGRATIONS}/`])).split("\n");
  const newest = migrationVersions(files).at(-1);
  if (!newest) throw new Error(`${MAIN} holds no migration`);
  const got = await io.sql(ledgerSql([newest]));
  if (!got.ok) {
    return { state: "unknown", detail: `the ledger could not be read (${got.message || "the supabase CLI did not answer"}); it needs \`supabase login\` or SUPABASE_ACCESS_TOKEN, and a linked project` };
  }
  if (parseLedger(JSON.stringify(got.data)).has(newest)) return { state: "ok", detail: `${newest}, main's newest, is in the ledger` };
  const file = files.find((f) => f.includes(`/${newest}_`))!.trim();
  const added = await newestCommit(io, [file]);
  if (added && young(io, added.time)) return { state: "wait", detail: `${newest} merged under an hour ago (${short(added.sha)}) and is not in the ledger yet` };
  return { state: "FAIL", detail: `${newest} is on main${added ? ` since ${short(added.sha)}` : ""} and NOT in the ledger: read the Supabase integration's run on that commit; a migration that fails blocks every later one` };
}

async function vercel(io: HealthIo): Promise<Omit<Line, "target">> {
  const rows = await vercelRows(io);
  const drift = rows.filter((r) => r.verdict === "drift");
  if (drift.length) return { state: "FAIL", detail: drift.map((r) => `${r.project}: ${r.detail}`).join(" · ") };
  const waiting = rows.filter((r) => r.verdict === "young");
  if (waiting.length) return { state: "wait", detail: waiting.map((r) => `${r.project}: ${r.detail}`).join(" · ") };
  return { state: "ok", detail: `${rows.length} of ${rows.length} projects built their newest app commit (${rows.map((r) => `${r.project.replace("mesita-web-", "")} ${short(r.sha)}`).join(", ")})` };
}

/** Render lists rows bare or wrapped (`{ workflow, cursor }`); `key` names the wrapper. */
function unwrap(body: unknown, key: string): Record<string, unknown>[] {
  if (!Array.isArray(body)) throw new Error(`Render's ${key} list is not a JSON list`);
  return body.map((item) => (item?.[key] ?? item) as Record<string, unknown>);
}

/**
 * Render deploys the Enricher on every main push that changes render/, and names each version
 * by its commit's short sha. So the newest version must be named for main's newest render/
 * commit, and be ready. Render writes nothing to GitHub: without a key this cannot be read.
 */
async function render(io: HealthIo): Promise<Omit<Line, "target">> {
  const owed = await newestCommit(io, [RENDER_ROOT]);
  if (!owed) throw new Error(`${MAIN} has no commit under ${RENDER_ROOT}/`);
  if (!io.render) {
    return { state: "unknown", detail: `no RENDER_API_KEY in the environment, and Render writes nothing to GitHub; the newest version should be named ${short(owed.sha)} (Render MCP: list_workflow_versions)` };
  }
  const read = async (path: string) => {
    const got = await io.render!(path);
    if (!got.ok) throw new Error(`GET ${RENDER_API}/${path} → ${got.status === null ? "no HTTP status" : `HTTP ${got.status}`}; ${got.message}`);
    return got.data;
  };
  const workflow = unwrap(await read("workflows?limit=100"), "workflow").find((w) => w.name === RENDER_WORKFLOW || w.slug === RENDER_WORKFLOW);
  if (!workflow) throw new Error(`Render lists no workflow named ${RENDER_WORKFLOW}`);
  const versions = unwrap(await read(`workflowversions?workflowId=${workflow.id}&limit=5`), "workflowVersion")
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const newest = versions[0];
  if (typeof newest?.name !== "string") throw new Error("Render's newest workflow version has no name");
  const named = newest.name.length >= 7 && owed.sha.startsWith(newest.name);
  if (named && newest.status === "ready") return { state: "ok", detail: `version ${newest.name} is ready, main's newest ${RENDER_ROOT}/ commit` };
  if (named) {
    return /fail|error|cancel/i.test(String(newest.status))
      ? { state: "FAIL", detail: `version ${newest.name} is ${newest.status}: read its build in Render, fix, and merge` }
      : { state: "wait", detail: `version ${newest.name} is ${newest.status}` };
  }
  if (young(io, owed.time)) return { state: "wait", detail: `${short(owed.sha)} merged under an hour ago; Render's newest version is still ${newest.name}` };
  return { state: "FAIL", detail: `Render's newest version is ${newest.name} (${newest.status}); main's newest ${RENDER_ROOT}/ commit is ${short(owed.sha)}` };
}

async function elevenlabs(io: HealthIo): Promise<Omit<Line, "target">> {
  const runs = await runsOf(io, AGENTS_WORKFLOW, "per_page=10");
  // A cancelled run is one a newer push replaced (the workflow's concurrency group).
  const last = runs.find((r) => r.conclusion !== "cancelled" && r.conclusion !== "skipped");
  if (!last) return { state: "unknown", detail: `${AGENTS_WORKFLOW} has no run on main among its ${runs.length} newest` };
  const what = `the last agents deploy, ${short(last.head_sha)} on ${last.created_at.slice(0, 10)}`;
  if (last.status !== "completed") return { state: "wait", detail: `${what}, is running: ${last.html_url}` };
  if (RED.has(last.conclusion ?? "")) return { state: "FAIL", detail: `${what}, failed: ${last.html_url}` };
  return { state: "ok", detail: `${what}, succeeded` };
}

/** One page of issues, GitHub's largest: a full page means there may be more. */
const ALERTS_PAGE = 100;

async function alerts(io: HealthIo): Promise<Omit<Line, "target">> {
  const issues = await gh(io, `repos/${REPO}/issues?labels=deploy-watch&state=open&per_page=${ALERTS_PAGE}`);
  if (!Array.isArray(issues)) throw new Error("the issues answer is not a list");
  if (issues.length === 0) return { state: "ok", detail: "no open deploy-watch issue" };
  return { state: "FAIL", detail: `${issues.length >= ALERTS_PAGE ? `${ALERTS_PAGE} or more` : issues.length} open deploy-watch issue(s): ${issues.slice(0, 5).map((i) => `#${i.number}`).join(", ")}. Fix one, or close it with why` };
}

const TARGETS: [string, (io: HealthIo) => Promise<Omit<Line, "target">>][] = [
  ["edge functions", edgeFunctions],
  ["migrations", migrations],
  ["vercel", vercel],
  ["render", render],
  ["elevenlabs", elevenlabs],
  ["alerts", alerts],
];

/** One line a target. A target that throws is `unknown` with why: it never stops the others. */
export async function health(io: HealthIo): Promise<Line[]> {
  // The Vercel walk and the proof read share GitHub calls: ask each once.
  const memo = new Map<string, Promise<Got>>();
  const cached: HealthIo = {
    ...io,
    github: (path) => {
      if (!memo.has(path)) memo.set(path, io.github(path));
      return memo.get(path)!;
    },
  };
  return await Promise.all(TARGETS.map(async ([target, fn]): Promise<Line> => {
    try {
      return { target, ...(await fn(cached)) };
    } catch (e) {
      return { target, state: "unknown", detail: whyUnknown(e) };
    }
  }));
}

export function renderHealth(head: string, lines: Line[]): string {
  const bad = lines.filter((l) => l.state === "FAIL").length;
  const blind = lines.filter((l) => l.state === "unknown").length;
  const verdict = bad ? `${bad} target(s) FAIL` : `no target fails${blind ? `, ${blind} unknown` : ""}`;
  return [
    `main-health · ${MAIN} ${head} · ${verdict}`,
    ...lines.map((l) => `${l.target.padEnd(15)} ${l.state}: ${l.detail}`),
  ].join("\n");
}

/** The live Render reader; null with no key (unset or empty), so the render line says unknown. */
export function renderReader(key: string | undefined, fetchFn: typeof fetch = fetch): HealthIo["render"] {
  if (!key) return null;
  return async (path) => {
    try {
      const res = await fetchFn(`${RENDER_API}/${path}`, { headers: { Accept: "application/json", Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
      const text = await res.text();
      // Render's error body is not printed: only the status.
      if (!res.ok) return { ok: false, status: res.status, message: "Render refused the read" };
      return { ok: true, data: JSON.parse(text) };
    } catch (e) {
      return { ok: false, status: null, message: e instanceof Error ? e.name : "the request failed" };
    }
  };
}

async function main(): Promise<number> {
  let key: string | undefined;
  try {
    key = Deno.env.get("RENDER_API_KEY");
  } catch { /* no permission to read it: the line says unknown */ }
  const io: HealthIo = { ...liveIo(), render: renderReader(key) };
  const fetched = await io.git(["fetch", "--quiet", "origin", "main"]);
  const head = (await io.git(["rev-parse", "--short", MAIN])).stdout.trim() || "(unresolved)";
  const lines = await health(io);
  console.log(renderHealth(head, lines));
  if (fetched.code !== 0) console.log(`note: git fetch origin main failed; judged the local ${MAIN}`);
  return lines.some((l) => l.state === "FAIL") ? 1 : 0;
}

if (import.meta.main) Deno.exit(await main());
