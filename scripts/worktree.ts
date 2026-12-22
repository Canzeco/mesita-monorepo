// scripts/worktree.ts — the fleet tool behind Rules I-3, I-4, I-6, I-9 and I-10.
//
//   deno task boot [--no-sweep]                      where am I, the shared-checkout checks, the last pipeline audit, the fleet, the origin claims (every host's pushed branches), my claim line, my resumable workspaces;
//                                                    locally it also reclaims disk (landed, clean, inactive, unclaimed workspaces go; landed ones drop their build output) and prints the fleet's disk use
//   deno task worktree add MESITA-<id> [slug] [--platform <token>] [--footprint <paths>] [--adopt <path>]
//   deno task worktree preflight [path]              may this checkout receive writes? the verdict scripts/preflight.sh gives every hook
//   deno task worktree pr [--docs <value>] [--mobile <value>] [--business <value>] [--diagrams <value>]  adopt or open the PR for this workspace; the body carries
//                                                    Closes MESITA-<id>, a Docs: line, and, only when given, a Mobile:, a Business: and a Diagrams: line
//                                                    (--docs docs/<path>[,…] | none:<why>; default: the docs/ files this branch changed)
//                                                    (--mobile none:<why>; omit it when this PR carries its own mobile twin under apps/mobile)
//                                                    (--business none:<why> | MESITA-<id>; when this PR changes one Business surface only, MESITA-6845/7608)
//                                                    (--diagrams none:<why>; when this PR changes code behind a drawn lifecycle and no state moved, MESITA-7120)
//   deno task land [--docs <value>] [--mobile <value>] [--business <value>] [--diagrams <value>] [--timeout-min <m>]
//                                                    push, pr, mark ready, wait for the required checks, squash-merge over REST,
//                                                    then leave: the one command that ends an issue (MESITA-6813)
//   deno task worktree remove MESITA-<id>            from a lobby: drop its build output, unlock, remove, back the branch up under refs/swept/, delete it
//   deno task worktree leave MESITA-<id>             a launch worktree after its issue landed: unlock, clear the claim, drop its build output, keep the checkout and branch
//   deno task worktree sweep [--apply]               dry-run by default; --apply removes proven-landed, clean, inactive workspaces, drops the build output of landed unclaimed
//                                                    ones it keeps, and deletes landed origin branches past the lease
//   deno task worktree repair-lobby                  the shared checkout holds no work of its own (I-4), idempotent
//
// `add` never makes a second workspace for an issue that has one: it resumes the live one
// (any slug, any registered path), re-attaches a loose branch that carries the id, and
// refuses `--adopt` of another path while the issue lives elsewhere (I-3).
//
// Platform tokens (the SADLC adapter contract, item 4): an interface declares itself with the
// MESITA_PLATFORM env var (MESITA_SESSION in the cloud), or with --platform, which wins. Known
// tokens pick their branch prefix; any other well-formed token gets the prefix `agent`, so a
// new interface needs no line of code here. A `*-cloud` token means the fresh clone IS the
// workspace: `add MESITA-<id> <slug> --adopt .` claims the main worktree itself (never a nested
// worktree), the claim line reads worktree=cloud:<session>, and boot / sweep / repair-lobby stop
// treating the clone as the shared checkout. CLAUDE_CODE_REMOTE=true means claude-code-cloud.
// Locally the main worktree is the lobby and stays unclaimable.
//
// The pushed branch is the fleet-wide lock (I-6): `add` pushes the claim branch to origin the
// moment it exists — empty, at origin/main, when no work has started — so every host and every
// cloud clone sees every live claim through git, with no secret. `boot` prints that table and
// reprints this workspace's claim line; `sweep` deletes landed origin branches past the lease and
// reports id-less ones. Linear stays the ledger people read; the branch is what machines read.
//
// A claim is the `mesita` section of the workspace's `git config --worktree`, which git refuses
// in a multi-worktree repo until extensions.worktreeConfig is on; every command turns it on first.
//
// git and gh only, through argv arrays (never a shell), plus bash for scripts/preflight.sh,
// the write gate every hook shares. Linear is the agent's job: this script prints the
// claim line and the sweep table; it never reads or writes the ledger. Deno's own writes
// are the seeded files copied into a new workspace; every other mutation is a git
// subprocess, which is why the task line grants --allow-write broadly and --allow-run to
// git, gh and bash only. Output prints paths, never file contents.

import { dirname, fromFileUrl, join, relative, resolve } from "@std/path";

// ── Types ───────────────────────────────────────────────────────────────────

export type Exec = { code: number; stdout: string; stderr: string };
/** `timeoutMs`: the run is killed past it and returns TIMEOUT_CODE, as coreutils `timeout` does. */
export type Runner = (
  cmd: string,
  args: string[],
  opts?: { cwd?: string; env?: Record<string, string>; timeoutMs?: number },
) => Promise<Exec>;

/** A cloud session: the clone is the workspace; `session` is the harness id the claim line names. */
export type Cloud = { platform: string; session: string | null };

export type Env = {
  runner: Runner;
  now: () => Date;
  host: string;
  cwd: string;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  cloud: Cloud | null;
  platform?: string | null; // MESITA_PLATFORM as declared by the interface; the default for add without --platform
  clipboard?: boolean; // boot copies the claim line with pbcopy when not false; tests pass false
  ci?: boolean; // CI=true: boot never reclaims disk there
  trash?: string | null; // where repair-lobby moves dead app folders (~/.Trash on macOS); unset = report only
};

export type Row = {
  path: string;
  head: string;
  branch: string | null; // null = detached
  bare: boolean;
  locked: boolean;
  lockReason: string;
  prunable: boolean;
  prunableReason: string;
};

export type Landed =
  | { kind: "on-main" }
  | { kind: "exact"; pr: number }
  | { kind: "tree"; pr: number }
  | { kind: "ahead"; pr: number; by: number }
  | { kind: "merge-tree" }
  | { kind: "unlanded" };

export type Fleet = {
  row: Row;
  issue: string | null;
  host: string | null;
  landed: Landed | null;
  clean: boolean | null;
  activity: Date | null;
  lock: { ours: boolean; issue: string | null; since: Date | null };
  claim?: string | null; // the live claim (`mesita.issue`), never the id a branch name carries
  decision: "remove" | "keep";
  reason: string;
};

export const LEASE_MS = 24 * 60 * 60 * 1000; // I-6: 24h of inactivity is stale
export const SWEPT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // refs/swept/ live 30 days
export const PRUNABLE_REFUSAL = 3; // more than this many prunable entries = the repo moved
export const HISTORY_DEPTH = 20;
export const ANCESTOR_BOUND = 1000;
// `add` files a workspace BESIDE the checkout, one folder per code surface: `<parent of
// main>/worktrees/<platform>/<name>`, the platform being the claim's token (claude-code,
// claude-code-cloud, …), so the fleet is visible in Finder. The Claude Code desktop app launches every
// session in a worktree of its own INSIDE the checkout, `.claude/worktrees/<name>` (gitignored),
// which `add --adopt .` claims where it stands. Sweep scans both folders.
export const FLEET_DIR = "worktrees";
export const LAUNCH_DIR = ".claude/worktrees";
export function fleetDirOf(main: string): string {
  return join(dirname(main), FLEET_DIR);
}
/** Where `add` files a worktree: `<fleet>/<platform>/`. */
export function platformDirOf(main: string, platform: string): string {
  return join(fleetDirOf(main), platform);
}
export const LOCK_PREFIX = "mesita claim=";
export const TIMEOUT_CODE = 124;
// The weekly pipeline audit (.github/workflows/pipeline-audit.yml, MESITA-2391). Boot asks the
// Actions API for its last run, and never waits on it longer than AUDIT_TIMEOUT_MS.
export const AUDIT_WORKFLOW = "pipeline-audit.yml";
export const AUDIT_STALE_MS = 8 * 24 * 60 * 60 * 1000; // a weekly run, plus a day of slack
export const AUDIT_TIMEOUT_MS = 3000;
const ALERTS_TIMEOUT_MS = 8000;
export const DRAFT_WAIT_MS = 60_000;
export const DRAFT_POLL_MS = 10_000;

export const PLATFORM_PREFIX: Record<string, string> = {
  "claude-code": "claude",
  "claude-code-cloud": "claude",
};

export const PLATFORM_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A `*-cloud` token is the only claim the main worktree may carry: the clone is the workspace. */
export function isCloudPlatform(platform: string): boolean {
  return platform.endsWith("-cloud");
}

/** The branch prefix a token earns: known tokens keep theirs, any other well-formed token is `agent`. */
export function prefixFor(platform: string): string {
  const known = PLATFORM_PREFIX[platform];
  if (known) return known;
  if (!PLATFORM_RE.test(platform)) {
    throw new WtError(
      "INVALID PLATFORM",
      platform,
      `a token is lowercase letters, digits and single dashes; known: ${
        Object.keys(PLATFORM_PREFIX).join(", ")
      }; any other token gets the agent/ prefix, and a *-cloud token claims the clone`,
      "pass --platform <token> or set MESITA_PLATFORM",
      "I-6",
    );
  }
  return "agent";
}

/** The interface's own declaration (MESITA_PLATFORM), if any; add's default when --platform is absent. */
export function declaredPlatform(
  get: (key: string) => string | undefined,
): string | null {
  const p = get("MESITA_PLATFORM")?.trim();
  return p ? p : null;
}

/**
 * Cloud mode: MESITA_PLATFORM=<token>-cloud (with MESITA_SESSION) is the contract any interface
 * meets; CLAUDE_CODE_REMOTE=true means claude-code-cloud. A declared token wins.
 */
export function cloudFromEnv(
  get: (key: string) => string | undefined,
): Cloud | null {
  const declared = declaredPlatform(get);
  if (declared && isCloudPlatform(declared)) {
    return {
      platform: declared,
      session: get("MESITA_SESSION")?.trim() || null,
    };
  }
  if (get("CLAUDE_CODE_REMOTE") === "true") {
    return {
      platform: "claude-code-cloud",
      session: get("CLAUDE_CODE_REMOTE_SESSION_ID") ?? null,
    };
  }
  return null;
}

/**
 * A path as boot and the claim line print it: `worktrees/<platform>/<name>` for a fleet worktree
 * (relative to the checkout's parent), `.claude/worktrees/<name>` for a desktop launch worktree
 * (relative to the checkout), and absolute anywhere else (an adopted worktree outside both).
 */
export function showPath(main: string, path: string): string {
  const inMain = relative(main, path);
  if (inMain === "") return ".";
  if (!inMain.startsWith("..")) return inMain;
  const inFleet = relative(fleetDirOf(main), path);
  return inFleet === "" || inFleet.startsWith("..")
    ? path
    : join(FLEET_DIR, inFleet);
}

/** The write gate every hook shares; this script delegates to it rather than restating the rule. */
export const PREFLIGHT_SH = join(
  dirname(fromFileUrl(import.meta.url)),
  "preflight.sh",
);

// ── Errors (house style, scripts/sync-rules.ts): WHAT: what — why — fix (where) ───

export class WtError extends Error {
  constructor(
    public readonly what: string,
    public readonly detail: string,
    public readonly why: string,
    public readonly fix: string,
    public readonly where: string,
  ) {
    super(`${what}: ${detail} — ${why} — ${fix} (${where})`);
  }
}

export class GhError extends WtError {
  constructor(detail: string) {
    super(
      "GH FAILED",
      detail,
      "GitHub could not be asked, so no landed verdict is trustworthy",
      "run gh auth login or retry when the network is back; nothing was deleted",
      "I-10",
    );
  }
}

// ── Validation ──────────────────────────────────────────────────────────────

export const ID_RE = /^MESITA-\d{1,6}$/;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateId(id: string): string {
  if (!ID_RE.test(id)) {
    throw new WtError(
      "INVALID ID",
      id,
      "an issue id is MESITA-<1 to 6 digits>",
      "pass the Linear identifier, e.g. MESITA-1566",
      "I-3",
    );
  }
  return id;
}

export function validateSlug(slug: string): string {
  if (!SLUG_RE.test(slug) || slug.length > 40) {
    throw new WtError(
      "INVALID SLUG",
      slug,
      "a slug is lowercase letters, digits and single dashes, at most 40 characters",
      "e.g. rules-v7-mechanisms",
      "I-3",
    );
  }
  return slug;
}

export function issueFromBranch(branch: string | null): string | null {
  const m = branch?.match(/MESITA-\d{1,6}/);
  return m ? m[0] : null;
}

// ── Claim line ──────────────────────────────────────────────────────────────

export type Claim = {
  platform: string;
  host: string;
  branch: string;
  worktree: string;
  footprint: string;
};

export function composeClaim(c: Claim): string {
  return `claimed platform=${c.platform} host=${c.host} branch=${c.branch} worktree=${c.worktree} footprint=${
    c.footprint || "none"
  }`;
}

// ── Parsing ─────────────────────────────────────────────────────────────────

/** `git worktree list --porcelain -z`: NUL-terminated attributes, entries separated by an extra NUL. */
export function parseWorktreeList(porcelainZ: string): Row[] {
  const rows: Row[] = [];
  for (const entry of porcelainZ.split("\0\0")) {
    if (!entry.trim()) continue;
    const row: Row = {
      path: "",
      head: "",
      branch: null,
      bare: false,
      locked: false,
      lockReason: "",
      prunable: false,
      prunableReason: "",
    };
    for (const line of entry.split("\0")) {
      if (line.startsWith("worktree ")) row.path = line.slice(9);
      else if (line.startsWith("HEAD ")) row.head = line.slice(5);
      else if (line.startsWith("branch ")) {
        row.branch = line.slice(7).replace(/^refs\/heads\//, "");
      } else if (line === "bare") row.bare = true;
      else if (line === "detached") row.branch = null;
      else if (line === "locked" || line.startsWith("locked ")) {
        row.locked = true;
        row.lockReason = line.length > 6 ? line.slice(7) : "";
      } else if (line === "prunable" || line.startsWith("prunable ")) {
        row.prunable = true;
        row.prunableReason = line.length > 8 ? line.slice(9) : "";
      }
    }
    if (row.path) rows.push(row);
  }
  return rows;
}

export function parseLock(
  reason: string,
): { ours: boolean; issue: string | null; since: Date | null } {
  if (!reason.startsWith(LOCK_PREFIX)) {
    return { ours: false, issue: null, since: null };
  }
  const issue = reason.match(/claim=(MESITA-\d+)/)?.[1] ?? null;
  const sinceRaw = reason.match(/since=(\S+)/)?.[1];
  const since = sinceRaw ? new Date(sinceRaw) : null;
  return {
    ours: true,
    issue,
    since: since && !isNaN(since.getTime()) ? since : null,
  };
}

export function lockReason(issue: string, now: Date): string {
  return `${LOCK_PREFIX}${issue} since=${now.toISOString()}`;
}

// ── Decision (pure) ─────────────────────────────────────────────────────────

export function isLanded(l: Landed | null): boolean {
  return l !== null &&
    (l.kind === "on-main" || l.kind === "exact" || l.kind === "tree" ||
      l.kind === "merge-tree");
}

export function describeLanded(l: Landed | null): string {
  if (!l) return "unknown";
  switch (l.kind) {
    case "on-main":
      return "on-main";
    case "exact":
      return `landed #${l.pr}`;
    case "tree":
      return `landed #${l.pr} (tree)`;
    case "ahead":
      return `ahead of #${l.pr} by ${l.by}`;
    case "merge-tree":
      return "landed (no PR, adds nothing)";
    case "unlanded":
      return "UNLANDED";
  }
}

export function decide(
  f: Omit<Fleet, "decision" | "reason">,
  ctx: {
    cwd: string;
    main: string;
    now: Date;
    leaseMs?: number;
    busy?: string[] | null;
  },
): { decision: "remove" | "keep"; reason: string } {
  const lease = ctx.leaseMs ?? LEASE_MS;
  const keep = (reason: string) => ({ decision: "keep" as const, reason });
  if (f.row.path === ctx.main) return keep("shared checkout");
  if (ctx.cwd === f.row.path || ctx.cwd.startsWith(f.row.path + "/")) {
    return keep("own cwd");
  }
  if (isBusy(f.row.path, ctx.busy)) {
    return keep("in use (a process works there)");
  }
  if (f.row.prunable) return keep("prunable entry");
  if (f.landed === null) return keep("landed unknown");
  if (!isLanded(f.landed)) {
    return keep(
      f.landed.kind === "ahead"
        ? "residue (ahead of its merged PR)"
        : "unlanded",
    );
  }
  if (f.clean !== true) return keep("unclean");
  // A merged PR for the tip is the end of the work (I-10): no process inside, nothing uncommitted,
  // so it goes now, not after a 24h lease (MESITA-6813). The lease guards only unproven work.
  const merged = f.landed.kind === "exact" || f.landed.kind === "tree";
  if (
    !merged && f.activity && ctx.now.getTime() - f.activity.getTime() < lease
  ) {
    return keep("active within 24h");
  }
  if (f.row.locked) {
    if (!f.lock.ours) return keep("locked (not ours)");
    if (
      !merged &&
      (!f.lock.since || ctx.now.getTime() - f.lock.since.getTime() < lease)
    ) {
      return keep("locked (ours, within lease)");
    }
  }
  return { decision: "remove", reason: describeLanded(f.landed) };
}

// ── Git and gh helpers ──────────────────────────────────────────────────────

async function git(env: Env, cwd: string, ...args: string[]): Promise<Exec> {
  return await env.runner("git", args, { cwd });
}

async function gitOk(
  env: Env,
  cwd: string,
  ...args: string[]
): Promise<string> {
  const r = await git(env, cwd, ...args);
  if (r.code !== 0) {
    throw new WtError(
      "GIT FAILED",
      `git ${args.join(" ")}`,
      r.stderr.trim() || `exit ${r.code}`,
      "fix the git state named above and rerun",
      "I-3",
    );
  }
  return r.stdout;
}

/** True when a path exists (a `.git` link marks a worktree directory). */
async function exists(p: string): Promise<boolean> {
  try {
    await Deno.stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function realpath(p: string): Promise<string> {
  try {
    return await Deno.realPath(p);
  } catch {
    return resolve(p);
  }
}

export async function listFleet(env: Env, anyCwd: string): Promise<Row[]> {
  const out = await gitOk(env, anyCwd, "worktree", "list", "--porcelain", "-z");
  const rows = parseWorktreeList(out);
  for (const r of rows) r.path = await realpath(r.path);
  return rows;
}

/**
 * `git config --worktree` is fatal in a repo with several worktrees until extensions.worktreeConfig
 * is on, and nothing turns it on by itself: without this, `add` would make the worktree and then
 * die on the claim step (no config, no lock, no claim line). core.worktree, when set, moves into the
 * main worktree's own file as git's manual prescribes; core.bare=false applies to every worktree
 * either way. Idempotent.
 */
export async function ensureWorktreeConfig(
  env: Env,
  main: string,
): Promise<boolean> {
  const on = await git(
    env,
    main,
    "config",
    "--get",
    "extensions.worktreeConfig",
  );
  if (on.code === 0 && on.stdout.trim() === "true") return false;
  const coreWorktree = await git(env, main, "config", "--get", "core.worktree");
  if (coreWorktree.code === 0) {
    await gitOk(env, main, "config", "--unset", "core.worktree");
  }
  await gitOk(env, main, "config", "extensions.worktreeConfig", "true");
  if (coreWorktree.code === 0) {
    await gitOk(
      env,
      main,
      "config",
      "--worktree",
      "core.worktree",
      coreWorktree.stdout.trim(),
    );
  }
  return true;
}

/** The main worktree anchors every path; the first entry of `git worktree list` is it. */
export async function mainWorktree(
  env: Env,
): Promise<{ main: string; rows: Row[] }> {
  const probe = await git(env, env.cwd, "rev-parse", "--show-toplevel");
  if (probe.code !== 0) {
    throw new WtError(
      "NO MAIN WORKTREE",
      env.cwd,
      "not inside a git checkout of the fleet",
      "run from the repo or one of its worktrees",
      "I-3",
    );
  }
  const rows = await listFleet(env, env.cwd);
  if (rows.length === 0 || rows[0].bare) {
    throw new WtError(
      "NO MAIN WORKTREE",
      env.cwd,
      "the fleet has no main worktree entry",
      "run from the repo checkout",
      "I-3",
    );
  }
  await ensureWorktreeConfig(env, rows[0].path);
  return { main: rows[0].path, rows };
}

/** Live claim only: the config key. A leftover branch id is not a live claim (boot, preflight). */
async function liveClaimOf(env: Env, row: Row): Promise<string | null> {
  return await worktreeConfig(env, row.path, "mesita.issue");
}

/**
 * The claim a checkout carries: the live config, else the id its branch names (harness or
 * hand-made branches). The fallback lets `add` re-attach a loose branch; it is not a live
 * claim, so boot never says "claimed by" from it (a branch keeps its id after `leave`).
 */
async function claimOf(env: Env, row: Row): Promise<string | null> {
  return await liveClaimOf(env, row) ?? issueFromBranch(row.branch);
}

// ── preflight (the gate) ────────────────────────────────────────────────────

/** `scripts/preflight.sh check <path>`: the verdict every hook gives, so add can verify what it made (I-9). */
export async function preflight(
  env: Env,
  path: string,
): Promise<{ ok: boolean; line: string }> {
  // No cwd: the path may not exist yet (a file about to be written); the script walks up itself.
  // The mode is passed explicitly: the gate must not guess it from whatever CLAUDE_CODE_REMOTE the
  // parent process happens to carry (a cloud session running the local suite, or the reverse).
  const r = await env.runner("bash", [PREFLIGHT_SH, "check", path], {
    env: { MESITA_CLOUD: env.cloud ? "1" : "0" },
  });
  const first = (r.stdout.trim() || r.stderr.trim()).split("\n")[0] ?? "";
  return { ok: r.code === 0, line: first.replace(/^preflight: /, "") };
}

/** The pre-commit wrapper in the fleet's common hooks dir: the same gate for agents and humans. */
export async function installHook(env: Env, main: string): Promise<string> {
  const r = await env.runner("bash", [PREFLIGHT_SH, "install-hook", main], {
    cwd: main,
  });
  return (r.stdout.trim() || r.stderr.trim() || `hook install exited ${r.code}`)
    .replace(/^preflight: /, "");
}

async function worktreeConfig(
  env: Env,
  path: string,
  key: string,
): Promise<string | null> {
  const r = await git(env, path, "config", "--worktree", "--get", key);
  return r.code === 0 ? r.stdout.trim() || null : null;
}

async function gitDir(env: Env, path: string): Promise<string> {
  const out = await gitOk(env, path, "rev-parse", "--absolute-git-dir");
  return out.trim();
}

const STATE_FILES = [
  "rebase-merge",
  "rebase-apply",
  "MERGE_HEAD",
  "CHERRY_PICK_HEAD",
  "REVERT_HEAD",
  "BISECT_LOG",
];

export async function isClean(env: Env, path: string): Promise<boolean> {
  const st = await git(
    env,
    path,
    "status",
    "--porcelain",
    "--untracked-files=normal",
  );
  if (st.code !== 0 || st.stdout.trim() !== "") return false;
  const dir = await gitDir(env, path);
  for (const f of STATE_FILES) {
    try {
      await Deno.stat(join(dir, f));
      return false;
    } catch { /* absent, good */ }
  }
  return true;
}

async function mtime(p: string): Promise<Date | null> {
  try {
    return (await Deno.stat(p)).mtime ?? null;
  } catch {
    return null;
  }
}

/** I-9: liveness is activity, never inference from landedness. */
export async function lastActivity(
  env: Env,
  path: string,
  lockSince: Date | null,
  tipDate: Date | null,
): Promise<Date | null> {
  const dir = await gitDir(env, path);
  const candidates = [
    await mtime(join(dir, "logs", "HEAD")),
    await mtime(join(dir, "index")),
    lockSince,
    tipDate,
  ];
  let best: Date | null = null;
  for (const c of candidates) if (c && (!best || c > best)) best = c;
  return best;
}

type HistoryNode = {
  oid: string;
  committedDate: string;
  prs: { number: number; merged: boolean; headRefOid: string }[];
};

const HISTORY_QUERY =
  `query($owner: String!, $name: String!, $oid: GitObjectID!, $depth: Int!) {
  repository(owner: $owner, name: $name) { object(oid: $oid) { ... on Commit {
    history(first: $depth) { nodes { oid committedDate
      associatedPullRequests(first: 5) { nodes { number merged headRefOid } } } } } } } }`;

export async function repoSlug(
  env: Env,
  cwd: string,
): Promise<{ owner: string; name: string }> {
  const url = (await gitOk(env, cwd, "remote", "get-url", "origin")).trim();
  const m = url.match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?$/);
  if (!m) {
    throw new WtError(
      "NO ORIGIN",
      url,
      "origin is not a GitHub remote",
      "set origin to the GitHub repo",
      "I-10",
    );
  }
  return { owner: m[1], name: m[2] };
}

// ── GitHub REST fallback (MESITA-6410) ──────────────────────────────────────
//
// Claude Code's cloud sessions reach GitHub through a proxy that refuses GraphQL with a 403, and
// `gh pr list|edit|create` and the history query below are GraphQL. Each call here tries the usual
// command first and, only when GraphQL was refused, asks the REST API for the same answer.

/** A gh call that failed because GraphQL was refused, so its REST twin is worth a try. */
export function graphqlRefused(r: Exec): boolean {
  return r.code !== 0 && /graphql|\b403\b|forbidden/i.test(r.stderr);
}

/** `gh api <path>` read as JSON; a failure throws, naming the path. */
async function restJson(
  env: Env,
  cwd: string,
  args: string[],
): Promise<unknown> {
  const r = await env.runner("gh", ["api", ...args], { cwd });
  if (r.code !== 0) {
    throw new GhError(
      `gh api ${args.join(" ")}: ${r.stderr.trim() || `exit ${r.code}`}`,
    );
  }
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new GhError(`gh api ${args[0]} returned no JSON`);
  }
}

type RestPull = {
  number: number;
  body?: string | null;
  draft?: boolean;
  merged_at?: string | null;
  html_url?: string;
  head?: { sha?: string };
};

export type OpenPr = { number: number; body: string; isDraft: boolean };

/** The open PRs whose head is `branch`: gh pr list, or REST when GraphQL is refused. */
export async function openPrsByHead(
  env: Env,
  cwd: string,
  branch: string,
): Promise<OpenPr[]> {
  const r = await env.runner("gh", [
    "pr",
    "list",
    "--head",
    branch,
    "--state",
    "open",
    "--json",
    "number,body,isDraft",
  ], { cwd });
  if (r.code === 0) {
    try {
      return JSON.parse(r.stdout) as OpenPr[];
    } catch {
      return [];
    }
  }
  if (!graphqlRefused(r)) {
    throw new GhError(r.stderr.trim() || `gh exit ${r.code}`);
  }
  const { owner, name } = await repoSlug(env, cwd);
  const pulls = await restJson(env, cwd, [
    `repos/${owner}/${name}/pulls?head=${owner}:${branch}&state=open`,
  ]) as RestPull[];
  return pulls.map((p) => ({
    number: p.number,
    body: p.body ?? "",
    isDraft: Boolean(p.draft),
  }));
}

/** Replace a PR's body: gh pr edit, or REST when GraphQL is refused. */
async function editPrBody(
  env: Env,
  cwd: string,
  n: number,
  body: string,
): Promise<void> {
  const ed = await env.runner("gh", [
    "pr",
    "edit",
    String(n),
    "--body",
    body,
  ], { cwd });
  if (ed.code === 0) return;
  if (!graphqlRefused(ed)) throw new GhError(ed.stderr.trim());
  const { owner, name } = await repoSlug(env, cwd);
  await restJson(env, cwd, [
    "-X",
    "PATCH",
    `repos/${owner}/${name}/pulls/${n}`,
    "-f",
    `body=${body}`,
  ]);
}

/** Open a PR against main and return its URL: gh pr create, or REST when GraphQL is refused. */
async function createPr(
  env: Env,
  cwd: string,
  pr: { branch: string; title: string; body: string },
): Promise<string> {
  const created = await env.runner("gh", [
    "pr",
    "create",
    "--head",
    pr.branch,
    "--title",
    pr.title,
    "--body",
    pr.body,
  ], { cwd });
  if (created.code === 0) return created.stdout.trim();
  if (!graphqlRefused(created)) throw new GhError(created.stderr.trim());
  const { owner, name } = await repoSlug(env, cwd);
  const p = await restJson(env, cwd, [
    "-X",
    "POST",
    `repos/${owner}/${name}/pulls`,
    "-f",
    `head=${pr.branch}`,
    "-f",
    "base=main",
    "-f",
    `title=${pr.title}`,
    "-f",
    `body=${pr.body}`,
  ]) as RestPull;
  return p.html_url ?? `#${p.number}`;
}

/** The history query's REST twin: the tip alone, with the PRs GitHub links to it. A commit GitHub
 *  does not know (never pushed) has no node, as in GraphQL. Without the older nodes the "ahead"
 *  case is not seen; the merge-tree test after it still is. */
async function historyRest(
  env: Env,
  cwd: string,
  oid: string,
): Promise<HistoryNode[]> {
  const { owner, name } = await repoSlug(env, cwd);
  const r = await env.runner("gh", [
    "api",
    `repos/${owner}/${name}/commits/${oid}/pulls`,
  ], { cwd });
  if (r.code !== 0) return [];
  let pulls: RestPull[];
  try {
    pulls = JSON.parse(r.stdout) as RestPull[];
  } catch {
    return [];
  }
  const date = await git(env, cwd, "show", "-s", "--format=%cI", oid);
  return [{
    oid,
    committedDate: date.code === 0 ? date.stdout.trim() : "",
    prs: pulls.map((p) => ({
      number: p.number,
      merged: Boolean(p.merged_at),
      headRefOid: p.head?.sha ?? "",
    })),
  }];
}

export async function history(
  env: Env,
  cwd: string,
  oid: string,
): Promise<HistoryNode[]> {
  const { owner, name } = await repoSlug(env, cwd);
  const r = await env.runner("gh", [
    "api",
    "graphql",
    "-f",
    `query=${HISTORY_QUERY}`,
    "-F",
    `owner=${owner}`,
    "-F",
    `name=${name}`,
    "-F",
    `oid=${oid}`,
    "-F",
    `depth=${HISTORY_DEPTH}`,
  ], { cwd });
  if (graphqlRefused(r)) return await historyRest(env, cwd, oid);
  if (r.code !== 0) throw new GhError(r.stderr.trim() || `gh exit ${r.code}`);
  let parsed: {
    data?: {
      repository?: {
        object?: {
          history?: {
            nodes?: {
              oid: string;
              committedDate: string;
              associatedPullRequests: {
                nodes: {
                  number: number;
                  merged: boolean;
                  headRefOid: string;
                }[];
              };
            }[];
          };
        };
      };
    };
    errors?: unknown;
  };
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    throw new GhError("gh returned no JSON");
  }
  if (parsed.errors) {
    throw new GhError(JSON.stringify(parsed.errors).slice(0, 200));
  }
  const nodes = parsed.data?.repository?.object?.history?.nodes ?? [];
  return nodes.map((n) => ({
    oid: n.oid,
    committedDate: n.committedDate,
    prs: n.associatedPullRequests.nodes,
  }));
}

async function mergedPrsByHead(
  env: Env,
  cwd: string,
  branch: string,
): Promise<{ number: number; headRefOid: string }[]> {
  const r = await env.runner("gh", [
    "pr",
    "list",
    "--head",
    branch,
    "--state",
    "merged",
    "--limit",
    "3",
    "--json",
    "number,headRefOid",
  ], { cwd });
  if (graphqlRefused(r)) {
    const { owner, name } = await repoSlug(env, cwd);
    const pulls = await restJson(env, cwd, [
      `repos/${owner}/${name}/pulls?head=${owner}:${branch}&state=closed&per_page=10`,
    ]) as RestPull[];
    return pulls.filter((p) => p.merged_at).slice(0, 3).map((p) => ({
      number: p.number,
      headRefOid: p.head?.sha ?? "",
    }));
  }
  if (r.code !== 0) throw new GhError(r.stderr.trim() || `gh exit ${r.code}`);
  try {
    return JSON.parse(r.stdout) as { number: number; headRefOid: string }[];
  } catch {
    throw new GhError("gh pr list returned no JSON");
  }
}

async function treeOf(
  env: Env,
  cwd: string,
  oid: string,
  pr: number,
): Promise<string | null> {
  let r = await git(env, cwd, "rev-parse", `${oid}^{tree}`);
  if (r.code !== 0) {
    await git(env, cwd, "fetch", "--quiet", "origin", `refs/pull/${pr}/head`);
    r = await git(env, cwd, "rev-parse", `${oid}^{tree}`);
  }
  return r.code === 0 ? r.stdout.trim() : null;
}

/** I-10: landed is judged against GitHub, per branch. */
export async function classifyLanded(
  env: Env,
  main: string,
  tip: string,
  branch: string | null,
): Promise<{ landed: Landed; tipDate: Date | null }> {
  const onMain = await git(
    env,
    main,
    "merge-base",
    "--is-ancestor",
    tip,
    "origin/main",
  );
  if (onMain.code === 0) return { landed: { kind: "on-main" }, tipDate: null };
  const nodes = await history(env, main, tip);
  const tipDate = nodes[0]?.committedDate
    ? new Date(nodes[0].committedDate)
    : null;
  const tipNode = nodes[0];
  const tipTree = (await gitOk(env, main, "rev-parse", `${tip}^{tree}`)).trim();
  if (tipNode) {
    for (const pr of tipNode.prs) {
      if (pr.merged && pr.headRefOid === tip) {
        return { landed: { kind: "exact", pr: pr.number }, tipDate };
      }
    }
  }
  const candidates: { number: number; headRefOid: string }[] = [
    ...(tipNode?.prs.filter((p) => p.merged) ?? []),
  ];
  if (branch) candidates.push(...await mergedPrsByHead(env, main, branch));
  for (const pr of candidates) {
    if (pr.headRefOid === tip) {
      return { landed: { kind: "exact", pr: pr.number }, tipDate };
    }
    const t = await treeOf(env, main, pr.headRefOid, pr.number);
    if (t && t === tipTree) {
      return { landed: { kind: "tree", pr: pr.number }, tipDate };
    }
  }
  for (let i = 1; i < nodes.length; i++) {
    for (const pr of nodes[i].prs) {
      if (pr.merged && pr.headRefOid === nodes[i].oid) {
        return { landed: { kind: "ahead", pr: pr.number, by: i }, tipDate };
      }
    }
  }
  const mainTree = (await gitOk(env, main, "rev-parse", "origin/main^{tree}"))
    .trim();
  const mt = await git(
    env,
    main,
    "merge-tree",
    "--write-tree",
    "origin/main",
    tip,
  );
  const resultTree = mt.stdout.split("\n")[0]?.trim();
  if (mt.code === 0 && resultTree === mainTree) {
    return { landed: { kind: "merge-tree" }, tipDate };
  }
  return { landed: { kind: "unlanded" }, tipDate };
}

// ── Fleet inspection ────────────────────────────────────────────────────────

export async function inspect(
  env: Env,
  main: string,
  rows: Row[],
  opts: { landed: boolean; busy?: string[] | null },
): Promise<Fleet[]> {
  const cwd = await realpath(env.cwd);
  const out: Fleet[] = [];
  for (const row of rows) {
    const isMain = row.path === main;
    let issue: string | null = null,
      claim: string | null = null,
      host: string | null = null,
      landed: Landed | null = null,
      clean: boolean | null = null,
      activity: Date | null = null;
    const lock = parseLock(row.lockReason);
    if (!row.prunable && !row.bare) {
      claim = await worktreeConfig(env, row.path, "mesita.issue");
      issue = claim ?? issueFromBranch(row.branch);
      host = await worktreeConfig(env, row.path, "mesita.host");
      clean = await isClean(env, row.path);
      let tipDate: Date | null = null;
      if (!isMain && opts.landed) {
        const c = await classifyLanded(env, main, row.head, row.branch);
        landed = c.landed;
        tipDate = c.tipDate;
      }
      activity = await lastActivity(env, row.path, lock.since, tipDate);
    }
    const base = { row, issue, host, landed, clean, activity, lock, claim };
    out.push({
      ...base,
      ...decide(base, { cwd, main, now: env.now(), busy: opts.busy }),
    });
  }
  return out;
}

export function table(main: string, fleet: Fleet[], now: Date): string {
  const lines = [
    "path | branch | landed | clean | activity | lock | issue | decision",
  ];
  for (const f of fleet) {
    const rel = f.row.path === main
      ? "(shared checkout)"
      : showPath(main, f.row.path);
    const age = f.activity
      ? `${Math.round((now.getTime() - f.activity.getTime()) / 3_600_000)}h`
      : "?";
    const lock = f.row.locked ? (f.lock.ours ? "ours" : "other") : "-";
    lines.push(
      `${rel} | ${f.row.branch ?? "(detached)"} | ${
        describeLanded(f.landed)
      } | ${
        f.clean === null ? "?" : f.clean ? "yes" : "NO"
      } | ${age} | ${lock} | ${f.issue ?? "-"} | ${f.decision}: ${f.reason}`,
    );
  }
  return lines.join("\n");
}

export function fleetRows(
  main: string,
  fleet: Fleet[],
): Record<string, unknown>[] {
  return fleet.map((f) => ({
    path: showPath(main, f.row.path) || ".",
    branch: f.row.branch,
    landed: describeLanded(f.landed),
    clean: f.clean,
    activity: f.activity?.toISOString() ?? null,
    locked: f.row.locked,
    lockOurs: f.lock.ours,
    issue: f.issue,
    host: f.host,
    decision: f.decision,
    reason: f.reason,
  }));
}

/** Doctor 8.1 reads this object — never a hand count. Counts come from origin; fleet stays the row list. */
export function toJson(
  main: string,
  fleet: Fleet[],
  counts: { noId: number; remoteLanded: number; staleClaim: number } = {
    noId: 0,
    remoteLanded: 0,
    staleClaim: 0,
  },
): string {
  return JSON.stringify({ fleet: fleetRows(main, fleet), ...counts });
}

// ── repair-lobby (I-4) ──────────────────────────────────────────────────────

export async function repairLobby(
  env: Env,
  main: string,
  opts: { apply: boolean },
): Promise<string[]> {
  const notes = await resetLobby(env, main, opts);
  return [...notes, ...await trashDeadFolders(env, main, opts)];
}

/** The folders that hold a deleted app's leftovers: untracked residue git never sees. */
const DEAD_FOLDER_ROOTS = ["apps", "packages"];

/**
 * A folder directly under apps/ or packages/ in the shared checkout that origin/main lacks and
 * git tracks no file in (a deleted app's node_modules, .next, .env.local) goes to the Trash, never
 * rm: its .env.local may hold keys someone wants back. A folder with a tracked file, a git
 * worktree or a .git link is never touched. No Trash folder: report only.
 */
async function trashDeadFolders(
  env: Env,
  main: string,
  opts: { apply: boolean },
): Promise<string[]> {
  const notes: string[] = [];
  const onMain = new Set(
    (await gitOk(
      env,
      main,
      "ls-tree",
      "-d",
      "--name-only",
      "origin/main",
      ...DEAD_FOLDER_ROOTS.map((r) => `${r}/`),
    )).split("\n").map((l) => l.trim()).filter(Boolean),
  );
  const worktrees = (await listFleet(env, main)).map((r) => r.path);
  const trash = env.trash ?? null;
  const trashExists = trash !== null && await isDir(trash);
  const day = env.now().toISOString().slice(0, 10);
  for (const root of DEAD_FOLDER_ROOTS) {
    let entries: Deno.DirEntry[] = [];
    try {
      entries = [...Deno.readDirSync(join(main, root))];
    } catch {
      continue; // no such root in this checkout
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory) continue; // files and symlinks are never touched
      const rel = `${root}/${e.name}`;
      if (onMain.has(rel)) continue;
      const abs = join(main, rel);
      const tracked = (await gitOk(env, main, "ls-files", "--", `${rel}/`))
        .trim();
      if (tracked) continue;
      const real = await realpath(abs);
      if (
        await exists(join(abs, ".git")) ||
        worktrees.some((w) => w === real || w.startsWith(real + "/"))
      ) {
        notes.push(
          `kept ${rel}: origin/main has no such folder, but a git worktree lives in it — remove that worktree first (I-4)`,
        );
        continue;
      }
      if (!trashExists) {
        notes.push(
          `DEAD FOLDER: ${rel} — origin/main has no such folder and git tracks no file in it — no Trash folder here, move it out by hand (I-4)`,
        );
        continue;
      }
      let dest = join(trash!, `${e.name}-${day}`);
      for (let n = 2; await exists(dest); n++) {
        dest = join(trash!, `${e.name}-${day}-${n}`);
      }
      if (!opts.apply) {
        notes.push(
          `would move ${rel} to ${dest} (origin/main has no such folder, git tracks no file in it)`,
        );
        continue;
      }
      try {
        await Deno.rename(abs, dest);
        notes.push(
          `moved ${rel} to ${dest} — origin/main has no such folder and git tracked no file in it; restore it from the Trash (I-4)`,
        );
      } catch (err) {
        notes.push(
          `DEAD FOLDER: ${rel} could not move to ${dest}: ${
            err instanceof Error ? err.message : String(err)
          } — move it out by hand (I-4)`,
        );
      }
    }
  }
  return notes;
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await Deno.stat(p)).isDirectory;
  } catch {
    return false;
  }
}

async function resetLobby(
  env: Env,
  main: string,
  opts: { apply: boolean },
): Promise<string[]> {
  if (env.cloud) {
    throw new WtError(
      "NO LOBBY",
      main,
      "a cloud clone is one workspace, not the shared checkout",
      "nothing to repair or sweep here; fleet hygiene runs from the fleet's host",
      "I-4",
    );
  }
  const notes: string[] = [];
  const fetch = await git(env, main, "fetch", "--quiet", "origin", "main");
  if (fetch.code !== 0) {
    throw new WtError(
      "FETCH FAILED",
      fetch.stderr.trim() || "git fetch origin main",
      "offline or not authenticated",
      "retry with network, or gh auth login",
      "I-4",
    );
  }
  const headRef = await git(env, main, "symbolic-ref", "-q", "HEAD");
  if (headRef.code !== 0 || headRef.stdout.trim() !== "refs/heads/main") {
    throw new WtError(
      "LOBBY UNKNOWN",
      headRef.stdout.trim() || "detached HEAD",
      "the shared checkout must sit on main",
      "git checkout main in the shared checkout, then rerun",
      "I-4",
    );
  }
  const head = (await gitOk(env, main, "rev-parse", "HEAD")).trim();
  const origin = (await gitOk(env, main, "rev-parse", "origin/main")).trim();
  const indexTree = (await gitOk(env, main, "write-tree")).trim();
  const headTree = (await gitOk(env, main, "rev-parse", "HEAD^{tree}")).trim();
  const unstaged = (await git(env, main, "diff", "--quiet")).code !== 0;
  if (head === origin && indexTree === headTree && !unstaged) {
    notes.push(
      "shared checkout holds no work of its own: HEAD == origin/main, index == HEAD, working tree == index",
    );
    return notes;
  }
  // Staged work the checkout cannot explain is the one state that refuses. A stale index
  // (the harness moved the ref and left the tree behind) is always an older main tree;
  // an index equal to HEAD carries no staged work, so own commits can be backed up and reset.
  if (indexTree !== headTree) {
    const ancestors = await gitOk(
      env,
      main,
      "rev-list",
      "--first-parent",
      "-n",
      String(ANCESTOR_BOUND),
      "--format=%T",
      "origin/main",
    );
    const trees = new Set(
      ancestors.split("\n").map((l) => l.trim()).filter((l) =>
        l && !l.startsWith("commit ")
      ),
    );
    if (!trees.has(indexTree)) {
      throw new WtError(
        "LOBBY UNKNOWN",
        `index tree ${indexTree.slice(0, 9)}`,
        `staged work that is not the tree of any first-parent ancestor of origin/main within ${ANCESTOR_BOUND} commits`,
        "inspect the shared checkout by hand and file an Ops issue; nothing was reset",
        "I-4",
      );
    }
  }
  const stamp = env.now().toISOString().replace(/[:.]/g, "-");
  const ownCommits = Number(
    (await gitOk(env, main, "rev-list", "--count", "origin/main..HEAD")).trim(),
  );
  if (!opts.apply) {
    notes.push(
      `would reset the shared checkout to origin/main (${
        origin.slice(0, 9)
      }); index at an older main tree${
        unstaged
          ? "; unstaged edits would be saved under refs/lobby-backup/"
          : ""
      }${ownCommits ? `; ${ownCommits} own commit(s) would be backed up` : ""}`,
    );
    return notes;
  }
  if (unstaged) {
    const ref = `refs/lobby-backup/${stamp}-${head.slice(0, 9)}`;
    const sha = (await gitOk(env, main, "stash", "create")).trim();
    if (sha) await gitOk(env, main, "update-ref", ref, sha);
    notes.push(
      `LOBBY HAD EDITS: saved under ${ref} — the shared checkout carried unstaged edits — recover with git stash apply ${ref} (I-4)`,
    );
  }
  if (ownCommits > 0) {
    const name = `backup/lobby-${stamp}`;
    await gitOk(env, main, "branch", name, "HEAD");
    notes.push(
      `LOBBY HAD COMMITS: ${ownCommits} backed up on ${name} — the shared checkout is never a workspace — land them through a PR from a workspace (I-4)`,
    );
  }
  await gitOk(env, main, "reset", "--hard", "origin/main");
  notes.push(
    `reset the shared checkout to origin/main (${origin.slice(0, 9)})`,
  );
  return notes;
}

// ── add (ISOLATE) ───────────────────────────────────────────────────────────

export async function seedFrom(
  env: Env,
  main: string,
  target: string,
): Promise<{ copied: number; missing: boolean }> {
  const r = await git(
    env,
    main,
    "ls-files",
    "-o",
    "-i",
    "--exclude-from=.worktreeinclude",
    "-z",
  );
  if (r.code !== 0) return { copied: 0, missing: true };
  const files = r.stdout.split("\0").filter(Boolean);
  // A tracked file belongs to git, not to the seed: copying over it dirties the workspace (UNCLEAN).
  const tracked = new Set(
    (await git(env, target, "ls-files", "-z")).stdout.split("\0").filter(
      Boolean,
    ),
  );
  let copied = 0;
  for (const f of files) {
    if (tracked.has(f)) continue;
    const src = join(main, f);
    const dst = join(target, f);
    try {
      const st = await Deno.stat(src);
      if (!st.isFile) continue;
      await Deno.mkdir(dirname(dst), { recursive: true });
      await Deno.copyFile(src, dst);
      copied++;
    } catch {
      /* a listed path that vanished; the warning below covers an empty seed */
    }
  }
  return { copied, missing: files.length === 0 };
}

async function claimWorkspace(
  env: Env,
  main: string,
  path: string,
  issue: string,
  platform: string,
  footprint: string,
): Promise<void> {
  const now = env.now();
  await gitOk(env, path, "config", "--worktree", "mesita.issue", issue);
  await gitOk(env, path, "config", "--worktree", "mesita.platform", platform);
  await gitOk(env, path, "config", "--worktree", "mesita.host", env.host);
  await gitOk(
    env,
    path,
    "config",
    "--worktree",
    "mesita.footprint",
    footprint || "none",
  );
  if (path === main) {
    // A cloud clone: git cannot lock the main worktree, and the session id is what a later
    // visit resumes by. The claim dies with the container; Closes flips the issue at merge.
    await gitOk(
      env,
      path,
      "config",
      "--worktree",
      "mesita.session",
      env.cloud?.session ?? "clone",
    );
    return;
  }
  const lock = await git(
    env,
    main,
    "worktree",
    "lock",
    "--reason",
    lockReason(issue, now),
    path,
  );
  if (lock.code !== 0 && !/already locked/.test(lock.stderr)) {
    throw new WtError(
      "GIT FAILED",
      "git worktree lock",
      lock.stderr.trim(),
      "check the worktree registration",
      "I-9",
    );
  }
}

/** The one workspace an issue may have: a registered checkout claimed for it, or whose branch names it (I-3). */
export async function findWorkspace(
  env: Env,
  main: string,
  rows: Row[],
  id: string,
): Promise<Row | null> {
  for (const r of rows) {
    if (r.prunable || r.bare) continue;
    if (r.path === main) {
      // The lobby's branch never claims (it sits on main); a cloud clone claims through its config.
      const claim = await worktreeConfig(env, main, "mesita.issue") ??
        (env.cloud ? issueFromBranch(r.branch) : null);
      if (claim === id) return r;
      continue;
    }
    if (await claimOf(env, r) === id) return r;
  }
  return null;
}

/** A local branch carrying the id that no worktree checks out: re-attached rather than duplicated. */
async function looseBranchOf(
  env: Env,
  main: string,
  rows: Row[],
  id: string,
): Promise<string | null> {
  const attached = new Set(rows.map((r) => r.branch));
  const refs = (await gitOk(
    env,
    main,
    "for-each-ref",
    "--format=%(refname:short)",
    "refs/heads/",
  )).split("\n").filter(Boolean);
  return refs.find((b) =>
    !attached.has(b) && !b.startsWith("backup/") && issueFromBranch(b) === id
  ) ?? null;
}

function enterLine(main: string, target: string, id: string): string {
  return `next: enter ${
    showPath(main, target)
  } (Claude Code: EnterWorktree path=${target}, or cd ${target}), move ${id} to In Progress, paste the claim line`;
}

export async function add(
  env: Env,
  args: {
    id: string;
    slug?: string;
    platform?: string;
    footprint?: string;
    adopt?: string;
  },
): Promise<string[]> {
  const id = validateId(args.id);
  const platform = args.platform ?? env.cloud?.platform ?? env.platform ??
    "claude-code";
  const prefix = prefixFor(platform);
  const { main, rows } = await mainWorktree(env);
  const out: string[] = [];

  // One workspace per issue (I-3): a live one is resumed, whatever its slug or path, never doubled.
  const live = await findWorkspace(env, main, rows, id);
  let adopt = args.adopt
    ? await realpath(resolve(env.cwd, args.adopt))
    : undefined;
  if (live && adopt && adopt !== live.path) {
    throw new WtError(
      "CLAIMED",
      `${id} lives at ${showPath(main, live.path) || "."} on ${
        live.branch ?? "(detached)"
      }`,
      "an issue has one workspace",
      `resume it: deno task worktree add ${id} (no --adopt), or remove it first`,
      "I-3",
    );
  }
  // No --adopt and no live workspace: the checkout the agent launched in is the natural one, so it
  // is adopted without being named (MESITA-6813) — a cloud clone always, a desktop launch worktree
  // (.claude/worktrees/<name>) when no claim holds it. Anything else gets a new worktree.
  if (!adopt && !live) {
    const top = await git(env, env.cwd, "rev-parse", "--show-toplevel");
    const here = top.code === 0 ? await realpath(top.stdout.trim()) : null;
    if (here && here === main && isCloudPlatform(platform)) adopt = main;
    else if (
      here && here !== main && here.includes(`/${LAUNCH_DIR}/`) &&
      !(await worktreeConfig(env, here, "mesita.issue"))
    ) adopt = here;
  }
  // A resume keeps the footprint the claim was made with unless a new one is passed.
  let footprint = args.footprint ?? "";
  if (live && !adopt) {
    adopt = live.path;
    out.push(
      `resumed ${showPath(main, live.path) || "."} on ${
        live.branch ?? "(detached)"
      }: ${id} already has this workspace`,
    );
    if (!footprint) {
      footprint =
        (await worktreeConfig(env, live.path, "mesita.footprint") ?? "")
          .replace(/^none$/, "");
    }
  }

  if (adopt) {
    const target = adopt;
    const row = rows.find((r) => r.path === target);
    if (!row) {
      throw new WtError(
        "NOT ADOPTABLE",
        args.adopt ?? target,
        "only a registered worktree can be adopted (git worktree list)",
        "run deno task worktree add without --adopt to create one",
        "I-3",
      );
    }
    if (target === main) {
      // The main worktree is the shared checkout everywhere but the cloud, where the fresh clone is the workspace.
      if (!isCloudPlatform(platform)) {
        throw new WtError(
          "NOT ADOPTABLE",
          showPath(main, target) || ".",
          "the shared checkout is a lobby, never a workspace (I-4); only a cloud clone claims its main worktree",
          "locally: deno task worktree add without --adopt; in the cloud: --platform claude-code-cloud (set by CLAUDE_CODE_REMOTE)",
          "I-4",
        );
      }
      if (row.branch === "main") {
        throw new WtError(
          "NOT ADOPTABLE",
          showPath(main, target) || ".",
          "a clone sitting on main is the shared checkout, not a cloud workspace (I-4)",
          "git switch -c <prefix>/MESITA-<id>-<slug> first, then --adopt .",
          "I-4",
        );
      }
    }
    const existing = await worktreeConfig(env, target, "mesita.issue");
    let parked = false;
    if (existing && existing !== id && target === main) {
      // A cloud clone serves one live claim at a time. Once that claim's PR merged and the tree is
      // clean, the next issue starts here with no hand `leave` (MESITA-6813): leave parks the clone on
      // origin/main and the new branch is cut there.
      const { landed } = await classifyLanded(env, main, row.head, row.branch);
      const merged = isLanded(landed) && landed!.kind !== "on-main";
      if (!merged || !(await isClean(env, target))) {
        throw new WtError(
          "NOT A LOBBY",
          `this clone is claimed by ${existing} (${describeLanded(landed)})`,
          "a cloud clone serves one live claim at a time",
          `deno task land ${existing} first; or start another session for the second`,
          "I-3",
        );
      }
      out.push(...await leave(env, existing));
      parked = true;
    } else if (existing && existing !== id) {
      // A claim whose PR merged and whose tree is clean is a lobby nobody cleared: clear it and go on. A tip still on main is a live claim with no work yet, never adopted over.
      const { landed } = await classifyLanded(env, main, row.head, row.branch);
      const merged = isLanded(landed) && landed!.kind !== "on-main";
      if (!merged || !(await isClean(env, target))) {
        throw new WtError(
          "NOT A LOBBY",
          `${showPath(main, target)} is claimed by ${existing} (${
            describeLanded(landed)
          })`,
          "one live claim per workspace",
          "add a new workspace for the second issue; a merged PR for the old claim is what lets adopt clear it, or leave it yourself",
          "I-3",
        );
      }
      if (row.locked) await git(env, main, "worktree", "unlock", target);
      await clearClaim(env, target);
      out.push(
        `cleared ${existing}: its work landed (${describeLanded(landed)})`,
      );
    }
    // closes.yml reads the issue id off the branch name, so a harness-named branch is renamed in place.
    let branch = parked
      ? (await git(env, target, "symbolic-ref", "--short", "-q", "HEAD"))
        .stdout.trim() || null
      : row.branch;
    if (branch && issueFromBranch(branch) !== id) {
      const tail = branch.split("/").pop() ?? "work";
      const slug = validateSlug(
        args.slug ?? (SLUG_RE.test(tail) && tail.length <= 40 ? tail : "work"),
      );
      const renamed = `${prefix}/${id}-${slug}`;
      const mv = await git(env, target, "branch", "-m", renamed);
      if (mv.code !== 0) {
        throw new WtError(
          "GIT FAILED",
          "git branch -m",
          mv.stderr.trim(),
          "rename the branch by hand, then rerun",
          "I-3",
        );
      }
      out.push(
        `renamed branch ${branch} → ${renamed} (closes.yml wants the id in the branch name)`,
      );
      branch = renamed;
    }
    // A detached HEAD (a cloud clone after leave, a harness checkout) has no branch to claim or push:
    // cut the issue's branch where HEAD stands, so the claim is never `branch=none` (MESITA-6410).
    if (!branch) {
      const cut = `${prefix}/${id}-${validateSlug(args.slug ?? "work")}`;
      const sw = await git(env, target, "switch", "-c", cut);
      if (sw.code !== 0) {
        throw new WtError(
          "GIT FAILED",
          "git switch -c",
          sw.stderr.trim(),
          `cut the branch by hand (git switch -c ${cut}), then rerun`,
          "I-3",
        );
      }
      out.push(
        `cut branch ${cut} at the detached HEAD (a claim needs a branch to push)`,
      );
      branch = cut;
    }
    if (target !== main) {
      const seed = await seedFrom(env, main, target);
      if (seed.missing) {
        out.push(
          "NO SEED: nothing matched .worktreeinclude in the main worktree — env files are absent there — copy them by hand (I-3)",
        );
      }
    }
    await claimWorkspace(env, main, target, id, platform, footprint);
    out.push(await pushClaim(env, target, branch));
    const worktree = target === main
      ? `cloud:${env.cloud?.session ?? "clone"}`
      : showPath(main, target);
    out.push(
      composeClaim({
        platform,
        host: env.host,
        branch: branch ?? "none",
        worktree,
        footprint,
      }),
    );
    out.push(await installHook(env, main));
    await verifyClaim(env, target, out);
    if (target === main) {
      out.push(
        `next: this clone is the workspace; move ${id} to In Progress, paste the claim line`,
      );
    } else out.push(enterLine(main, target, id));
    return out;
  }

  const slug = validateSlug(args.slug ?? "work");
  const name = `${id}-${slug}`;
  const branch = `${prefix}/${name}`;
  const target = join(platformDirOf(main, platform), name);
  const check = await git(env, main, "check-ref-format", "--branch", branch);
  if (check.code !== 0) {
    throw new WtError(
      "INVALID SLUG",
      branch,
      "git rejects the branch name",
      "shorten or simplify the slug",
      "I-3",
    );
  }
  const fetch = await git(env, main, "fetch", "--quiet", "origin", "main");
  if (fetch.code !== 0) {
    throw new WtError(
      "FETCH FAILED",
      fetch.stderr.trim() || "git fetch origin main",
      "offline or not authenticated",
      "retry with network, or gh auth login",
      "I-3",
    );
  }
  // A loose branch that names the issue (its worktree was removed, or it was made by hand) is
  // re-attached: one issue = one branch, so a second branch is never cut for it.
  const loose = await looseBranchOf(env, main, rows, id);
  const branchExists = (await git(
    env,
    main,
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/heads/${branch}`,
  )).code === 0;
  let pathExists = false;
  try {
    await Deno.stat(target);
    pathExists = true;
  } catch { /* absent, good */ }
  if (pathExists) {
    throw new WtError(
      "EXISTS",
      showPath(main, target),
      "a directory sits where the workspace would go, and it is not a registered worktree",
      "move it away, or git worktree repair it, then rerun",
      "I-3",
    );
  }
  await Deno.mkdir(platformDirOf(main, platform), { recursive: true });
  const attach = loose ?? (branchExists ? branch : null);
  const addRes = attach
    ? await git(env, main, "worktree", "add", target, attach)
    : await git(
      env,
      main,
      "worktree",
      "add",
      target,
      "-b",
      branch,
      "origin/main",
    );
  if (addRes.code !== 0) {
    if (/already checked out|is already used by worktree/.test(addRes.stderr)) {
      throw new WtError(
        "ELSEWHERE",
        attach ?? branch,
        "that branch is checked out in another workspace",
        "takeover removes the stale one first (I-6)",
        "I-6",
      );
    }
    throw new WtError(
      "GIT FAILED",
      "git worktree add",
      addRes.stderr.trim(),
      "fix the state named above and rerun",
      "I-3",
    );
  }
  if (attach) {
    out.push(
      `re-attached branch ${attach} at ${
        showPath(main, target)
      }: ${id} already had a branch, so no second one was cut`,
    );
  }
  const seed = await seedFrom(env, main, target);
  if (seed.missing) {
    out.push(
      "NO SEED: nothing matched .worktreeinclude in the main worktree — env files are absent there — copy them by hand (I-3)",
    );
  } else out.push(`seeded ${seed.copied} file(s) from .worktreeinclude`);
  await claimWorkspace(env, main, target, id, platform, footprint);
  out.push(await pushClaim(env, target, attach ?? branch));
  out.push(
    composeClaim({
      platform,
      host: env.host,
      branch: attach ?? branch,
      worktree: showPath(main, target),
      footprint,
    }),
  );
  out.push(await installHook(env, main));
  await verifyClaim(env, target, out);
  out.push(enterLine(main, target, id));
  return out;
}

/** I-6: the claim becomes visible from every host the moment it exists; a failed push is reported, never fatal. */
async function pushClaim(
  env: Env,
  path: string,
  branch: string | null,
): Promise<string> {
  if (!branch) {
    return "PUSH SKIPPED: a detached HEAD carries no branch to push — the claim is visible on this host only (I-6)";
  }
  const r = await git(env, path, "push", "--quiet", "-u", "origin", branch);
  if (r.code !== 0) {
    return `PUSH FAILED: ${
      r.stderr.trim().split("\n")[0] || `exit ${r.code}`
    } — the claim is visible on this host only — git push -u origin ${branch} when the network is back (I-6)`;
  }
  return `pushed ${branch} to origin: the claim is visible from every host (I-6)`;
}

/** I-9: the claim is verified by observed state, through the same gate every hook runs. */
async function verifyClaim(
  env: Env,
  target: string,
  out: string[],
): Promise<void> {
  const v = await preflight(env, target);
  if (!v.ok) {
    throw new WtError(
      "PREFLIGHT",
      v.line,
      "the workspace just claimed does not pass the write gate",
      "inspect the claim with git config --worktree --list, then rerun",
      "I-9",
    );
  }
  out.push(v.line);
}

// ── pr (SHIP) ───────────────────────────────────────────────────────────────

export function withCloses(body: string, id: string): string {
  return new RegExp(`Closes ${id}\\b`).test(body)
    ? body
    : `Closes ${id}\n\n${body}`.trim();
}

/** A path under docs/: a file (`docs/credits/pay.md`), a domain folder (`docs/credits/`) or the tree (`docs/`). */
const DOCS_PATH_RE = /^docs\/[A-Za-z0-9._/-]*$/;
/** Past this many changed files the line names their domain folders instead, so it stays one readable line. */
export const DOCS_LINE_MAX_FILES = 6;

/** The Docs line's paths for the docs/ files a branch changed: the files, or their domain folders when there are many. */
export function docsPathsFrom(changed: string[]): string[] {
  const files = [
    ...new Set(
      changed.map((s) => s.trim()).filter((s) => s.startsWith("docs/")),
    ),
  ].sort();
  if (files.length <= DOCS_LINE_MAX_FILES) return files;
  return [
    ...new Set(
      files.map((f) =>
        f.split("/").length > 2 ? `docs/${f.split("/")[1]}/` : f
      ),
    ),
  ].sort();
}

/** closes.yml's floor for a `Docs: none — <why>` reason (MESITA-6534): "none — wallet" is no reason. */
export const DOCS_REASON_MIN_WORDS = 4;

/**
 * I-8 made observable: the PR body names the docs/ files the change rewrote, or says `none — <why>`
 * when no product knowledge changed. closes.yml requires the line. Default: the docs/ files this
 * branch changed against origin/main, so the line is read off the diff; when it changed none, the
 * author has to say so with --docs, so a PR never carries an unthinking `none` (MESITA-6286).
 */
export function docsLineFrom(changedDocs: string[], docs?: string): string {
  if (docs !== undefined) {
    const d = docs.trim();
    const paths = d.split(",").map((s) => s.trim()).filter(Boolean);
    if (paths.length && paths.every((s) => DOCS_PATH_RE.test(s))) {
      return `Docs: ${paths.join(",")}`;
    }
    const none = d.match(/^none\s*[:—-]\s*(.+)$/);
    // Words split on ASCII whitespace only, as closes.yml's [[:space:]] does: a no-break
    // space joins two words there, so it joins them here too.
    if (
      none &&
      none[1].trim().split(/[ \t\n\r\f\v]+/).length < DOCS_REASON_MIN_WORDS
    ) {
      throw new WtError(
        "DOCS REASON TOO SHORT",
        d,
        `a none reason is one clause of at least ${DOCS_REASON_MIN_WORDS} words, and closes.yml refuses a shorter one`,
        "pass --docs none:<why no product knowledge changed>, e.g. none:tooling only, no product behaviour changed",
        "I-8",
      );
    }
    if (none) return `Docs: none — ${none[1].trim()}`;
    throw new WtError(
      "INVALID DOCS",
      d,
      "the Docs line is docs/<path>[,…] or none:<why>",
      "pass --docs with one of those shapes",
      "I-8",
    );
  }
  const paths = docsPathsFrom(changedDocs);
  if (paths.length) return `Docs: ${paths.join(",")}`;
  throw new WtError(
    "NO DOCS LINE",
    "no file under docs/ changed",
    "I-8 asks which Docs were read and rewritten, and this branch rewrote none",
    "rewrite the docs/ files the change touched and rerun, or rerun with --docs none:<why> (no product knowledge changed)",
    "I-8",
  );
}

/**
 * MESITA-5108's twin rule, made observable the same way --docs is: `--mobile none:<why>` says the
 * PR needs no phone twin, and closes.yml's mobile-twin job requires this exact line when a watched
 * web look path changed with nothing under apps/mobile. Unlike --docs it has no default and
 * no required/empty case: most PRs touch neither side of the rule, so the flag stays optional here —
 * the CI job, not this script, decides whether a PR actually needed one.
 */
export function mobileLineFrom(mobile?: string): string | undefined {
  if (mobile === undefined) return undefined;
  const d = mobile.trim();
  const none = d.match(/^none\s*[:—-]\s*(.+)$/);
  if (none) return `Mobile: none — ${none[1].trim()}`;
  throw new WtError(
    "INVALID MOBILE",
    d,
    "the Mobile line is none:<why> — it says why this look change needs no phone twin",
    "pass --mobile none:<why>, or touch apps/mobile with the matching change instead",
    "I-8",
  );
}

/**
 * The Business twin (Rules §2, MESITA-6640; checked by closes.yml since MESITA-6845, again since MESITA-7579;
 * the flag back since MESITA-7608): a PR that changes one Business surface (apps/mobile/business/src/app or
 * src/features and the shared Business side menu, or apps/web-business/src) and not the other says why, `--business none:<why>`, or names the issue carrying the twin,
 * `--business MESITA-<id>`. Optional like --mobile: the CI step decides whether the PR needed it.
 */
export function businessLineFrom(business?: string): string | undefined {
  if (business === undefined) return undefined;
  const d = business.trim();
  const issue = d.match(/^(MESITA-\d+)$/i);
  if (issue) return `Business: ${issue[1].toUpperCase()}`;
  const none = d.match(/^none\s*[:—-]\s*(.+)$/);
  if (none && none[1].trim().split(/\s+/).length >= 4) {
    return `Business: none — ${none[1].trim()}`;
  }
  throw new WtError(
    "INVALID BUSINESS",
    d,
    "the Business line is none:<why> (at least four words) or MESITA-<id>, the issue that carries the other surface's twin",
    "pass --business none:<why> or --business MESITA-<id>, or make the same change on the other Business surface",
    "I-8",
  );
}

/**
 * The diagrams (Rules lifecycle.md, Build; checked by closes.yml, MESITA-7120): a PR that changes code
 * behind a lifecycle drawn in docs/diagrams/ redraws it, or says why nothing drawn moved,
 * `--diagrams none:<why>`. Optional like --mobile: the CI step decides whether the PR needed it.
 */
export function diagramsLineFrom(diagrams?: string): string | undefined {
  if (diagrams === undefined) return undefined;
  const d = diagrams.trim();
  const none = d.match(/^none\s*[:—-]\s*(.+)$/);
  if (none && none[1].trim().split(/\s+/).length >= 4) {
    return `Diagrams: none — ${none[1].trim()}`;
  }
  throw new WtError(
    "INVALID DIAGRAMS",
    d,
    "the Diagrams line is none:<why> (at least four words): why no state, arrow or rule drawn in docs/diagrams/ moved",
    "pass --diagrams none:<why>, or update the lifecycle's file in docs/diagrams/ in this PR",
    "I-8",
  );
}

/** Closes, Docs and (when given) Mobile, Business and Diagrams, added when absent; an existing line is the author's and stays. */
export function withJoin(
  body: string,
  id: string,
  docsLine: string,
  mobileLine?: string,
  businessLine?: string,
  diagramsLine?: string,
): string {
  const closed = withCloses(body, id);
  const withDocs = /^Docs: /m.test(closed)
    ? closed
    : `${closed.split("\n")[0]}\n${docsLine}\n${
      closed.split("\n").slice(1).join("\n")
    }`.trim();
  const lines = withDocs.split("\n");
  const after = (line: string) => {
    const at = lines.findIndex((l) =>
      l.startsWith("Docs: ") || l.startsWith("Mobile: ")
    );
    const last = lines.reduce(
      (n, l, i) => (l.startsWith("Docs: ") || l.startsWith("Mobile: ") ? i : n),
      at,
    );
    lines.splice(last + 1, 0, line);
  };
  if (mobileLine !== undefined && !/^Mobile: /m.test(withDocs)) {
    after(mobileLine);
  }
  if (businessLine !== undefined && !/^Business: /m.test(withDocs)) {
    after(businessLine);
  }
  if (diagramsLine !== undefined && !/^Diagrams: /m.test(withDocs)) {
    after(diagramsLine);
  }
  return lines.join("\n").trim();
}

export async function pr(
  env: Env,
  opts: {
    docs?: string;
    mobile?: string;
    business?: string;
    diagrams?: string;
  } = {},
): Promise<string[]> {
  const { main } = await mainWorktree(env);
  const cwd = await realpath(env.cwd);
  const branch = (await gitOk(env, cwd, "rev-parse", "--abbrev-ref", "HEAD"))
    .trim();
  const issue = await worktreeConfig(env, cwd, "mesita.issue") ??
    issueFromBranch(branch);
  if (!issue) {
    throw new WtError(
      "NO ISSUE",
      showPath(main, cwd) || ".",
      "this checkout is not a workspace",
      "deno task worktree add MESITA-<id>, or --adopt this path",
      "I-3",
    );
  }
  const changedDocs = await env.runner("git", [
    "diff",
    "--name-only",
    "origin/main...HEAD",
    "--",
    "docs/",
  ], { cwd });
  const docsLine = docsLineFrom(
    changedDocs.code === 0 ? changedDocs.stdout.split("\n") : [],
    opts.docs,
  );
  const mobileLine = mobileLineFrom(opts.mobile);
  const businessLine = businessLineFrom(opts.business);
  const diagramsLine = diagramsLineFrom(opts.diagrams);
  let open = await openPrsByHead(env, cwd, branch);
  if (open.length === 0 && env.cloud && branch.startsWith("claude/")) {
    // Claude Code's cloud harness opens a draft PR for its own branch: wait for it, so pr adopts
    // that one instead of opening a second. Nothing opens one locally, so nothing waits there.
    // Bounded by attempts, not the wall clock: an injected instant sleeper must not spin.
    const attempts = Math.ceil(DRAFT_WAIT_MS / DRAFT_POLL_MS);
    for (let i = 0; i < attempts && open.length === 0; i++) {
      await env.sleep(DRAFT_POLL_MS);
      open = await openPrsByHead(env, cwd, branch).catch(() => []);
    }
  }
  const summary = `Closes ${issue}, ${docsLine}${
    mobileLine ? `, and ${mobileLine}` : ""
  }${businessLine ? `, and ${businessLine}` : ""}${
    diagramsLine ? `, and ${diagramsLine}` : ""
  }`;
  if (open.length > 0) {
    const p = open[0];
    const body = withJoin(
      p.body ?? "",
      issue,
      docsLine,
      mobileLine,
      businessLine,
      diagramsLine,
    );
    if (body !== (p.body ?? "")) await editPrBody(env, cwd, p.number, body);
    return [
      `adopted PR #${p.number} on ${branch}${
        p.isDraft ? " (draft: run gh pr ready before merging)" : ""
      }; body carries ${summary}`,
    ];
  }
  // The title is the squash commit's subject. After `git merge origin/main` the tip is the merge, and plain
  // `--no-merges` would name main's newest commit when that is newer than ours: only origin/main..HEAD is ours.
  const subject = (await gitOk(
    env,
    cwd,
    "log",
    "-1",
    "--no-merges",
    "--format=%s",
    "origin/main..HEAD",
  )).trim() || issue;
  const url = await createPr(env, cwd, {
    branch,
    title: subject,
    body: withJoin(
      "",
      issue,
      docsLine,
      mobileLine,
      businessLine,
      diagramsLine,
    ),
  });
  return [`opened ${url} on ${branch}; body carries ${summary}`];
}

// ── land (MESITA-6813): one command from a finished branch to a merged PR and a free checkout ──
//
// `deno task land` replaces the four steps an agent used to type (worktree pr, gh pr ready,
// gh pr merge --squash, worktree leave/remove), each of which could fail differently in the cloud,
// where GraphQL is refused. Everything here is REST or has a REST twin.

export const LAND_TIMEOUT_MS = 45 * 60 * 1000;
export const LAND_POLL_MS = 20_000;
const GREEN = new Set(["success", "skipped", "neutral"]);

export type CheckRun = {
  name: string;
  status: string; // queued | in_progress | completed
  conclusion: string | null;
  details_url?: string | null;
};

/** The required checks against the latest run of each name on the head commit. */
export function checksVerdict(
  required: string[],
  runs: CheckRun[],
): { state: "green" | "pending" | "red"; pending: string[]; red: CheckRun[] } {
  const pending: string[] = [];
  const red: CheckRun[] = [];
  for (const name of required) {
    const mine = runs.filter((r) => r.name === name);
    if (
      mine.some((r) =>
        r.status === "completed" && GREEN.has(r.conclusion ?? "")
      )
    ) continue;
    if (mine.length === 0 || mine.some((r) => r.status !== "completed")) {
      pending.push(name);
    } else red.push(mine[mine.length - 1]);
  }
  return {
    state: red.length ? "red" : pending.length ? "pending" : "green",
    pending,
    red,
  };
}

/** The files that decide how a branch is checked and landed; a change to one on main means this checkout runs an old copy. */
const PIPELINE_PATHS = [
  ".github/required-checks.json",
  "scripts/worktree.ts",
  "scripts/preflight.sh",
];

/**
 * What main did since this branch left it, as advisory lines (MESITA-7666). Every required check
 * runs on the PR alone, so two green PRs can be red together: three times in two weeks, parallel
 * PRs each passed and main went red. A line here blocks nothing. Before the checks it says land
 * goes on and how to stop; after them the merge is next, so it says what to look at on main.
 */
export function mainMovedNotices(
  mine: string[],
  theirs: string[],
  behind: number,
  when: "before" | "after" = "before",
): string[] {
  const out: string[] = [];
  const list = (fs: string[]) =>
    fs.slice(0, 5).join(", ") +
    (fs.length > 5 ? `, +${fs.length - 5} more` : "");
  const set = new Set(mine);
  const both = theirs.filter((f) => set.has(f));
  if (both.length) {
    out.push(
      when === "before"
        ? `notice: main changed ${both.length} file(s) this branch also changes (${
          list(both)
        }) — the checks run without main's version — land goes on; to be safe stop it, git merge origin/main, push, and rerun deno task land (advisory, MESITA-7666)`
        : `notice: main changed ${both.length} file(s) this PR also changes (${
          list(both)
        }) and the checks ran without main's version — merging now; afterwards look at the push runs on main for this commit (I-9, MESITA-7666)`,
    );
  }
  const pipeline = when === "before"
    ? theirs.filter((f) => PIPELINE_PATHS.includes(f))
    : [];
  if (pipeline.length) {
    out.push(
      `notice: main changed how branches land, ${behind} commit(s) since this branch left it (${
        list(pipeline)
      }) — this checkout runs the old copy — git merge origin/main before the next land to run the current one (advisory, MESITA-7666)`,
    );
  }
  return out;
}

/** mainMovedNotices for the checkout at cwd; any git failure means no notice, never a failed land. */
export async function landNotices(
  env: Env,
  cwd: string,
  when: "before" | "after" = "before",
): Promise<string[]> {
  try {
    if (
      (await git(env, cwd, "fetch", "--quiet", "origin", "main")).code !== 0
    ) {
      return [];
    }
    const base = (await git(env, cwd, "merge-base", "HEAD", "origin/main"))
      .stdout.trim();
    if (!base) return [];
    // --no-renames: a file main renamed and this branch edited is listed under both names.
    const names = async (to: string) => {
      const r = await git(
        env,
        cwd,
        "diff",
        "--name-only",
        "--no-renames",
        base,
        to,
      );
      return r.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
    };
    const behind = Number(
      (await git(env, cwd, "rev-list", "--count", `${base}..origin/main`))
        .stdout.trim(),
    ) || 0;
    if (!behind) return [];
    return mainMovedNotices(
      await names("HEAD"),
      await names("origin/main"),
      behind,
      when,
    );
  } catch {
    return [];
  }
}

/** The Actions run id behind a check run, from its details URL; null for another app's check. */
export function runIdOf(r: CheckRun): string | null {
  return r.details_url?.match(/\/actions\/runs\/(\d+)/)?.[1] ?? null;
}

async function markReady(
  env: Env,
  cwd: string,
  n: number,
): Promise<void> {
  const r = await env.runner("gh", ["pr", "ready", String(n)], { cwd });
  if (r.code === 0) return;
  // Claude Code's cloud proxy refuses GraphQL and serves the same mutation at this REST path.
  const { owner, name } = await repoSlug(env, cwd);
  const ccr = await env.runner("gh", [
    "api",
    "-X",
    "POST",
    `repos/${owner}/${name}/pulls/${n}/ccr/ready_for_review`,
  ], { cwd });
  if (ccr.code === 0) return;
  throw new WtError(
    "NOT READY",
    `PR #${n} is still a draft`,
    `gh pr ready failed (${
      r.stderr.trim().split("\n")[0] || `exit ${r.code}`
    })`,
    `mark PR #${n} ready for review on GitHub, then rerun deno task land`,
    "I-2",
  );
}

export async function land(
  env: Env,
  opts: {
    docs?: string;
    mobile?: string;
    business?: string;
    diagrams?: string;
    timeoutMs?: number;
  } = {},
): Promise<string[]> {
  const cwd = await realpath(env.cwd);
  const branch = (await gitOk(env, cwd, "rev-parse", "--abbrev-ref", "HEAD"))
    .trim();
  const issue = await worktreeConfig(env, cwd, "mesita.issue") ??
    issueFromBranch(branch);
  if (!issue || branch === "HEAD" || branch === "main") {
    throw new WtError(
      "NO ISSUE",
      branch,
      "land runs inside a claimed workspace, on its issue branch",
      "deno task start MESITA-<id> <slug> first",
      "I-3",
    );
  }
  if (!(await isClean(env, cwd))) {
    throw new WtError(
      "UNCLEAN",
      cwd,
      "uncommitted edits would be left out of the PR",
      "commit them (or stash what does not belong), then rerun",
      "I-9",
    );
  }
  const out: string[] = [];
  const push = await git(env, cwd, "push", "--quiet", "-u", "origin", branch);
  if (push.code !== 0) {
    throw new WtError(
      "PUSH FAILED",
      branch,
      push.stderr.trim().split("\n")[0] || `exit ${push.code}`,
      "behind origin? git pull --no-rebase origin " + branch +
        "; behind main? git merge origin/main; then rerun",
      "I-2",
    );
  }
  const notice = async (when: "before" | "after") => {
    for (const l of await landNotices(env, cwd, when)) {
      env.log(l);
      out.push(l);
    }
  };
  await notice("before");
  for (const l of await pr(env, opts)) {
    env.log(l);
    out.push(l);
  }
  const open = await openPrsByHead(env, cwd, branch);
  if (!open.length) {
    throw new GhError(`no open PR for ${branch} after worktree pr`);
  }
  const n = open[0].number;
  if (open[0].isDraft) {
    await markReady(env, cwd, n);
    out.push(`PR #${n} marked ready for review`);
  }
  const sha = (await gitOk(env, cwd, "rev-parse", "HEAD")).trim();
  const required = JSON.parse(
    await Deno.readTextFile(join(cwd, ".github", "required-checks.json")),
  ) as string[];
  const { owner, name } = await repoSlug(env, cwd);
  const deadline = env.now().getTime() + (opts.timeoutMs ?? LAND_TIMEOUT_MS);
  const rerun = new Set<string>();
  let last = "";
  for (;;) {
    const res = await restJson(env, cwd, [
      `repos/${owner}/${name}/commits/${sha}/check-runs?per_page=100&filter=latest`,
    ]) as { check_runs?: CheckRun[] };
    const v = checksVerdict(required, res.check_runs ?? []);
    if (v.state === "green") break;
    if (v.state === "red") {
      // A cancelled run is a duplicate that lost a concurrency race (open, then ready, fires a
      // workflow twice): re-run it once instead of calling the PR red.
      const cancelled = v.red.filter((r) =>
        r.conclusion === "cancelled" && runIdOf(r) && !rerun.has(r.name)
      );
      if (cancelled.length !== v.red.length) {
        throw new WtError(
          "CHECKS RED",
          `PR #${n}: ${
            v.red.map((r) => `${r.name} (${r.conclusion})`).join(", ")
          }`,
          "a PR merges only when every required check passes",
          "read the failing job's log, fix, commit, then rerun deno task land",
          "I-2",
        );
      }
      for (const r of cancelled) {
        rerun.add(r.name);
        await env.runner("gh", [
          "api",
          "-X",
          "POST",
          `repos/${owner}/${name}/actions/runs/${runIdOf(r)}/rerun`,
        ], { cwd });
        env.log(`re-ran cancelled ${r.name}`);
      }
    }
    if (env.now().getTime() > deadline) {
      throw new WtError(
        "CHECKS PENDING",
        `PR #${n}: ${v.pending.join(", ")}`,
        "the required checks did not finish in time",
        "rerun deno task land; it picks up where it stopped",
        "I-2",
      );
    }
    const line = `waiting on ${v.pending.length} required check(s): ${
      v.pending.join(", ")
    }`;
    if (line !== last) env.log(line);
    last = line;
    await env.sleep(LAND_POLL_MS);
  }
  out.push(`PR #${n}: every required check passed`);
  await notice("after"); // main may have moved during the wait
  const merge = await env.runner("gh", [
    "api",
    "-X",
    "PUT",
    `repos/${owner}/${name}/pulls/${n}/merge`,
    "-f",
    "merge_method=squash",
    "-f",
    `sha=${sha}`,
  ], { cwd });
  if (merge.code !== 0) {
    throw new WtError(
      "MERGE REFUSED",
      `PR #${n}`,
      merge.stderr.trim().split("\n")[0] || `exit ${merge.code}`,
      "behind main? git merge origin/main, push, rerun deno task land",
      "I-2",
    );
  }
  out.push(`squash-merged PR #${n} (Closes ${issue})`);
  // GitHub links the merged PR to the tip within seconds; leave proves the landing itself.
  for (let i = 0;; i++) {
    try {
      out.push(...await leave(env, issue));
      break;
    } catch (e) {
      if (!(e instanceof WtError) || e.what !== "UNLANDED" || i >= 5) {
        out.push(
          `claim not cleared yet (${
            e instanceof Error ? e.message.split(" — ")[0] : e
          }): deno task worktree leave ${issue} later; boot sweeps it too`,
        );
        break;
      }
      await env.sleep(5000);
    }
  }
  out.push(
    "next: verify the deploy on main (I-9), then deno task start MESITA-<id> <slug> for the next issue",
  );
  return out;
}

// ── Disk (MESITA-4067): build output, sizes, the processes that hold a checkout ──
//
// A checkout's source is ~23 MB; its weight is gitignored build output, which git calls clean:
// node_modules per pnpm root (every app and every package is its own root), render's npm
// node_modules, and .next per app. Only a directory that exists, is gitignored and holds no
// tracked file is build output; nothing else is ever deleted here.

export const BUILD_ROOTS = ["apps", "packages"]; // one install root per child
export const BUILD_DIRS = ["node_modules", ".next", ".turbo"];
export const BUILD_SINGLES = ["node_modules", "render/node_modules"];
export const DU_BUDGET_MS = 4000; // boot's whole disk measure; past it, the rest is "unmeasured"
export const BUSY_TIMEOUT_MS = 3000;

export function formatKb(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)} GB`;
  if (kb >= 1024) return `${Math.round(kb / 1024)} MB`;
  return `${kb} KB`;
}

async function isRealDir(p: string): Promise<boolean> {
  try {
    return (await Deno.lstat(p)).isDirectory; // a symlink is never followed
  } catch {
    return false;
  }
}

/** The build-output directories a checkout holds, relative to it: present, gitignored, no tracked file inside. */
export async function buildOutputOf(env: Env, path: string): Promise<string[]> {
  const rel = [...BUILD_SINGLES];
  for (const root of BUILD_ROOTS) {
    try {
      for await (const e of Deno.readDir(join(path, root))) {
        if (e.isDirectory) {
          for (const d of BUILD_DIRS) rel.push(`${root}/${e.name}/${d}`);
        }
      }
    } catch { /* no such root */ }
  }
  const present: string[] = [];
  for (const r of rel) if (await isRealDir(join(path, r))) present.push(r);
  if (!present.length) return [];
  // The trailing slash makes git judge each path as the directory it is (`/.next/` patterns).
  const ign = await git(
    env,
    path,
    "check-ignore",
    ...present.map((r) => `${r}/`),
  );
  const ignored = new Set(
    ign.stdout.split("\n").map((l) => l.trim().replace(/\/$/, "")).filter(
      Boolean,
    ),
  );
  const out: string[] = [];
  for (const r of present) {
    if (!ignored.has(r)) continue;
    const tracked = await git(env, path, "ls-files", "--", r);
    if (tracked.code === 0 && tracked.stdout.trim() === "") out.push(r);
  }
  return out;
}

/** `du -sk` over paths, summed; null when it timed out or measured nothing. */
export async function sizeKb(
  env: Env,
  paths: string[],
  timeoutMs: number,
): Promise<number | null> {
  if (!paths.length) return 0;
  if (timeoutMs <= 0) return null;
  const r = await env.runner("bash", [
    "-c",
    'du -sk "$@" 2>/dev/null',
    "_",
    ...paths,
  ], { timeoutMs });
  if (r.code === TIMEOUT_CODE || !r.stdout.trim()) return null;
  let sum = 0;
  for (const l of r.stdout.split("\n")) {
    const n = parseInt(l, 10);
    if (!isNaN(n)) sum += n;
  }
  return sum;
}

/** Measures, and with apply deletes, a checkout's build output. Callers decide whether the checkout may lose it. */
export async function dropBuildOutput(
  env: Env,
  path: string,
  opts: { apply: boolean },
): Promise<{ dirs: string[]; kb: number | null }> {
  const dirs = await buildOutputOf(env, path);
  if (!dirs.length) return { dirs, kb: 0 };
  const kb = await sizeKb(env, dirs.map((d) => join(path, d)), DU_BUDGET_MS);
  if (opts.apply) {
    for (const d of dirs) {
      try {
        await Deno.remove(join(path, d), { recursive: true });
      } catch { /* vanished or held; the next sweep tries again */ }
    }
  }
  return { dirs, kb };
}

function droppedLine(
  main: string,
  path: string,
  d: { dirs: string[]; kb: number | null },
  verb: string,
): string {
  return `${verb} build output in ${showPath(main, path)}: ${
    d.dirs.join(", ")
  }${d.kb ? ` (${formatKb(d.kb)})` : ""}`;
}

/**
 * Every process's working directory (lsof), so a checkout an open session or shell stands in is
 * never removed or emptied: git activity alone cannot see a session that only reads. Null when
 * the list cannot be had (no lsof, a timeout, an empty answer — the asking shell always has one).
 */
export async function busyPaths(env: Env): Promise<string[] | null> {
  const r = await env.runner("bash", [
    "-c",
    "command -v lsof >/dev/null 2>&1 || exit 127; lsof -a -d cwd -Fn 2>/dev/null; exit 0",
  ], { timeoutMs: BUSY_TIMEOUT_MS });
  if (r.code !== 0) return null;
  const paths = r.stdout.split("\n").filter((l) => l.startsWith("n/")).map((
    l,
  ) => l.slice(1));
  return paths.length ? paths : null;
}

export function isBusy(
  path: string,
  busy: string[] | null | undefined,
): boolean {
  return Boolean(busy?.some((p) => p === path || p.startsWith(path + "/")));
}

/** Boot's own reclaim is stricter than a hand sweep: a workspace a live claim names goes only once that claim's work merged. */
export function autoRemovable(f: Fleet): boolean {
  if (f.decision !== "remove") return false;
  if (
    f.claim && !(f.landed && isLanded(f.landed) && f.landed.kind !== "on-main")
  ) return false;
  return true;
}

/**
 * A workspace that stays but may lose its build output: its work merged through a PR (on-main is
 * only "no work yet"), clean, unlocked, unclaimed, not the caller's cwd, no process inside it.
 */
export function trimmable(
  f: Fleet,
  ctx: { main: string; cwd: string; busy: string[] | null },
): boolean {
  if (
    f.decision !== "keep" || f.row.path === ctx.main || f.row.prunable ||
    f.row.bare || f.row.locked || f.claim
  ) return false;
  if (
    ctx.cwd === f.row.path || ctx.cwd.startsWith(f.row.path + "/") ||
    isBusy(f.row.path, ctx.busy)
  ) return false;
  return f.clean === true && f.landed !== null && isLanded(f.landed) &&
    f.landed.kind !== "on-main";
}

/** Sizes per checkout, one `du` each, within one budget for all of them: the rest stays null (unmeasured). */
export async function fleetSizes(
  env: Env,
  paths: string[],
  budgetMs: number = DU_BUDGET_MS,
): Promise<Map<string, number | null>> {
  const sizes = new Map<string, number | null>();
  const deadline = Date.now() + budgetMs;
  for (const p of paths) {
    sizes.set(p, await sizeKb(env, [p], deadline - Date.now()));
  }
  return sizes;
}

async function freeKb(env: Env, path: string): Promise<number | null> {
  const r = await env.runner(
    "bash",
    ["-c", 'df -Pk "$1" | tail -1', "_", path],
    { timeoutMs: 2000 },
  );
  const n = parseInt(r.stdout.trim().split(/\s+/)[3] ?? "", 10);
  return r.code === 0 && !isNaN(n) ? n : null;
}

/** Boot's disk line: the fleet's size (fleet folder and the desktop app's launch folder apart), the heaviest checkout, free space. */
export function diskLine(
  main: string,
  sizes: Map<string, number | null>,
  free: number | null,
  budgetMs: number = DU_BUDGET_MS,
): string {
  const groups = new Map<string, { kb: number; n: number }>();
  let total = 0, unmeasured = 0, heaviest: [string, number] | null = null;
  for (const [p, kb] of sizes) {
    const shown = showPath(main, p);
    const g = shown.startsWith(`${FLEET_DIR}/`)
      ? `${FLEET_DIR}/`
      : shown.startsWith(`${LAUNCH_DIR}/`)
      ? `${LAUNCH_DIR}/`
      : "elsewhere";
    const cur = groups.get(g) ?? { kb: 0, n: 0 };
    cur.n++;
    if (kb === null) unmeasured++;
    else {
      cur.kb += kb;
      total += kb;
      if (!heaviest || kb > heaviest[1]) heaviest = [shown, kb];
    }
    groups.set(g, cur);
  }
  const parts = [...groups].map(([g, v]) => `${g} ${formatKb(v.kb)} (${v.n})`)
    .join(", ");
  let line = `disk: fleet ${unmeasured ? "≥ " : ""}${
    formatKb(total)
  } in ${sizes.size} worktree(s)${parts ? ` — ${parts}` : ""}`;
  if (heaviest) line += `; heaviest ${heaviest[0]} ${formatKb(heaviest[1])}`;
  if (unmeasured) {
    line += `; ${unmeasured} unmeasured (du stopped after ${
      budgetMs / 1000
    } s)`;
  }
  if (free !== null) line += `; ${formatKb(free)} free on this disk`;
  return line;
}

/**
 * Boot's reclaim (I-10): with apply, removes what autoRemovable allows and drops the build output
 * of what trimmable allows; without it, says loudly what a sweep would free. Never runs without
 * the process list: an open session must not lose its checkout.
 */
export async function reclaim(
  env: Env,
  main: string,
  cwd: string,
  fleet: Fleet[],
  busy: string[] | null,
  opts: { apply: boolean; why?: string },
): Promise<string[]> {
  const lines: string[] = [];
  const now = env.now();
  const checkouts = fleet.filter((f) =>
    f.row.path !== main && !f.row.prunable && !f.row.bare
  );
  const sizes = await fleetSizes(env, checkouts.map((f) => f.row.path));
  const removable = fleet.filter(autoRemovable);
  const trims = fleet.filter((f) => trimmable(f, { main, cwd, busy }));
  const byHand = fleet.filter((f) =>
    f.decision === "remove" && !autoRemovable(f)
  );
  const apply = opts.apply && busy !== null;
  const why = !opts.apply
    ? opts.why ?? "off"
    : "off: no process list (lsof), so an open session could not be protected";
  let freed = 0;
  if (!apply) {
    const kb = removable.reduce((s, f) => s + (sizes.get(f.row.path) ?? 0), 0);
    if (removable.length || trims.length) {
      lines.push(
        `SWEEPABLE: ${removable.length} worktree(s) (${formatKb(kb)})${
          trims.length ? ` and the build output of ${trims.length} more` : ""
        } — reclaim ${why} — deno task worktree sweep --apply from the shared checkout frees it`,
      );
    } else lines.push(`sweepable: 0 (reclaim ${why})`);
  } else {
    for (const f of removable) {
      const shown = showPath(main, f.row.path);
      if (f.row.locked) await git(env, main, "worktree", "unlock", f.row.path);
      const rm = await git(env, main, "worktree", "remove", f.row.path);
      if (rm.code !== 0) {
        lines.push(
          `reclaim: kept ${shown}: ${rm.stderr.trim().split("\n")[0]}`,
        );
        continue;
      }
      const kb = sizes.get(f.row.path) ?? null;
      if (kb) freed += kb;
      sizes.delete(f.row.path);
      lines.push(
        `reclaim: removed ${shown} (${f.reason}${
          kb ? `, ${formatKb(kb)}` : ""
        })`,
      );
      if (f.row.branch) {
        lines.push(
          `reclaim: ${await backupAndDelete(
            env,
            main,
            f.row.branch,
            f.row.head,
            now,
          )}`,
        );
      }
    }
    for (const f of trims) {
      const d = await dropBuildOutput(env, f.row.path, { apply: true });
      if (!d.dirs.length) continue;
      if (d.kb) {
        freed += d.kb;
        const before = sizes.get(f.row.path);
        if (before != null) sizes.set(f.row.path, Math.max(0, before - d.kb));
      }
      lines.push(`reclaim: ${droppedLine(main, f.row.path, d, "dropped")}`);
    }
    const rule =
      "a landed, clean, unclaimed workspace goes after 24 h idle, and one that stays loses its build output (I-10)";
    lines.push(
      removable.length || trims.length
        ? `reclaim: freed ${
          formatKb(freed)
        } — ${rule}; deno task boot --no-sweep skips it`
        : `reclaim: nothing to free — ${rule}`,
    );
  }
  if (byHand.length) {
    lines.push(
      `sweepable by hand: ${
        byHand.map((f) =>
          `${showPath(main, f.row.path)} (${f.claim}: claimed, no work yet)`
        ).join(", ")
      } — deno task worktree sweep --apply, or takeover: (I-6)`,
    );
  }
  lines.push(diskLine(main, sizes, await freeKb(env, main)));
  return lines;
}

// ── remove (LEAVE) ──────────────────────────────────────────────────────────

async function backupAndDelete(
  env: Env,
  main: string,
  branch: string,
  tip: string,
  now: Date,
): Promise<string> {
  const date = now.toISOString().slice(0, 10);
  const ref = `refs/swept/${date}/${branch}`;
  await gitOk(env, main, "update-ref", ref, tip);
  const del = await git(env, main, "branch", "-D", branch);
  if (del.code !== 0) {
    return `kept branch ${branch} (backup ${ref}): ${del.stderr.trim()}`;
  }
  return `deleted branch ${branch} (backup ${ref}, 30 days)`;
}

export async function expireSwept(
  env: Env,
  main: string,
  now: Date,
): Promise<number> {
  const refs =
    (await git(env, main, "for-each-ref", "--format=%(refname)", "refs/swept/"))
      .stdout.split("\n").filter(Boolean);
  let n = 0;
  for (const ref of refs) {
    const date = ref.split("/")[2];
    const t = Date.parse(date);
    if (!isNaN(t) && now.getTime() - t > SWEPT_TTL_MS) {
      await git(env, main, "update-ref", "-d", ref);
      n++;
    }
  }
  return n;
}

export async function remove(env: Env, id: string): Promise<string[]> {
  validateId(id);
  const { main, rows } = await mainWorktree(env);
  const cwd = await realpath(env.cwd);
  const matches: Row[] = [];
  for (const r of rows) {
    if (r.path === main || r.prunable || r.bare) continue;
    const issue = await worktreeConfig(env, r.path, "mesita.issue") ??
      issueFromBranch(r.branch);
    if (issue === id) matches.push(r);
  }
  if (matches.length === 0) {
    throw new WtError(
      "NO ISSUE",
      id,
      "no workspace carries this claim",
      "check deno task boot for the fleet",
      "I-3",
    );
  }
  if (matches.length > 1) {
    throw new WtError(
      "AMBIGUOUS",
      matches.map((m) => showPath(main, m.path)).join(", "),
      "two workspaces carry one claim",
      "adopt the right one and remove the other by hand",
      "I-3",
    );
  }
  const row = matches[0];
  if (cwd === row.path || cwd.startsWith(row.path + "/")) {
    throw new WtError(
      "INSIDE TARGET",
      showPath(main, row.path),
      "a workspace cannot remove its own cwd (git would succeed and strand the session)",
      `cd ${main} first, then rerun`,
      "I-9",
    );
  }
  const { landed } = await classifyLanded(env, main, row.head, row.branch);
  if (!isLanded(landed)) {
    throw new WtError(
      "UNLANDED",
      `${row.branch ?? row.head.slice(0, 9)} is ${describeLanded(landed)}`,
      "only landed work is removed",
      "ship it, or file a handoff: comment and keep it",
      "I-10",
    );
  }
  if (!(await isClean(env, row.path))) {
    throw new WtError(
      "UNCLEAN",
      showPath(main, row.path),
      "the workspace has edits or an operation in progress",
      "commit, stash or abort, then rerun",
      "I-10",
    );
  }
  // Landed and clean: its build output goes first, so the disk comes back even if git cannot remove the checkout.
  const dropped = await dropBuildOutput(env, row.path, { apply: true });
  if (row.locked) await git(env, main, "worktree", "unlock", row.path);
  const rm = await git(env, main, "worktree", "remove", row.path);
  if (rm.code !== 0) {
    throw new WtError(
      "GIT FAILED",
      "git worktree remove",
      rm.stderr.trim(),
      "close programs holding files there and rerun",
      "I-9",
    );
  }
  const out = [`removed ${showPath(main, row.path)}`];
  if (dropped.dirs.length) {
    out.push(droppedLine(main, row.path, dropped, "dropped"));
  }
  if (row.branch) {
    out.push(await backupAndDelete(env, main, row.branch, row.head, env.now()));
  }
  return out;
}

// ── leave (LEAVE for a launch worktree: clear the claim, keep the checkout) ─────

/** The claim is the whole `mesita` section, so every key goes, whatever version of this script wrote it. */
async function clearClaim(env: Env, path: string): Promise<void> {
  await git(env, path, "config", "--worktree", "--remove-section", "mesita");
}

/** A landed, clean workspace gives its claim and lock back and stays on disk as a lobby (I-9); idempotent. */
export async function leave(env: Env, id: string): Promise<string[]> {
  validateId(id);
  const { main, rows } = await mainWorktree(env);
  const matches: Row[] = [];
  for (const r of rows) {
    if (r.prunable || r.bare) continue;
    if (r.path === main) {
      // The shared checkout never carries a claim; a cloud clone's main worktree is its workspace,
      // and only its own claim (a *-cloud platform) names it (MESITA-6410).
      const platform = await worktreeConfig(env, main, "mesita.platform") ??
        "";
      if (
        platform.endsWith("-cloud") &&
        await worktreeConfig(env, main, "mesita.issue") === id
      ) matches.push(r);
      continue;
    }
    const issue = await worktreeConfig(env, r.path, "mesita.issue") ??
      issueFromBranch(r.branch);
    if (issue === id) matches.push(r);
  }
  if (matches.length === 0) {
    throw new WtError(
      "NO ISSUE",
      id,
      "no workspace carries this claim",
      "check deno task boot for the fleet",
      "I-3",
    );
  }
  if (matches.length > 1) {
    throw new WtError(
      "AMBIGUOUS",
      matches.map((m) => showPath(main, m.path)).join(", "),
      "two workspaces carry one claim",
      "remove the wrong one first",
      "I-3",
    );
  }
  const row = matches[0];
  const clone = row.path === main;
  const { landed } = await classifyLanded(env, main, row.head, row.branch);
  if (!isLanded(landed)) {
    throw new WtError(
      "UNLANDED",
      `${row.branch ?? row.head.slice(0, 9)} is ${describeLanded(landed)}`,
      "a claim is cleared only after its work landed",
      "ship it, or file a handoff: comment and keep the claim",
      "I-10",
    );
  }
  if (!(await isClean(env, row.path))) {
    throw new WtError(
      "UNCLEAN",
      showPath(main, row.path),
      "the workspace has edits or an operation in progress",
      "commit, stash or abort, then rerun",
      "I-10",
    );
  }
  if (clone) {
    // A cloud clone has no lobby to return to and git cannot lock it: clear the claim and park it
    // detached on origin/main, where `add MESITA-<id> --adopt .` cuts the next issue's branch fresh.
    await clearClaim(env, row.path);
    await git(env, row.path, "fetch", "--quiet", "origin", "main");
    const park = await git(
      env,
      row.path,
      "checkout",
      "--detach",
      "origin/main",
    );
    return [
      `left the cloud clone: ${id} cleared (${describeLanded(landed)}); ${
        park.code === 0
          ? "HEAD parked detached on origin/main"
          : `HEAD stays on ${
            row.branch ?? "(detached)"
          } (git checkout --detach origin/main failed)`
      }; ${row.branch ?? "the branch"} stays`,
    ];
  }
  if (row.locked) await git(env, main, "worktree", "unlock", row.path);
  await clearClaim(env, row.path);
  const out = [
    `left ${showPath(main, row.path)}: a lobby again on ${
      row.branch ?? "(detached)"
    } (${describeLanded(landed)}); the checkout and branch stay`,
  ];
  // The checkout stays; its landed build output does not (reinstall for the next issue).
  const dropped = await dropBuildOutput(env, row.path, { apply: true });
  if (dropped.dirs.length) {
    out.push(droppedLine(main, row.path, dropped, "dropped"));
  }
  return out;
}

// ── sweep ───────────────────────────────────────────────────────────────────

export async function sweep(
  env: Env,
  opts: { apply: boolean },
): Promise<
  {
    lines: string[];
    fleet: Fleet[];
    json: string;
    loose: { branch: string; tip: string; landed: Landed }[];
    origin: OriginClaim[];
  }
> {
  const { main } = await mainWorktree(env);
  const lines: string[] = [];
  for (const n of await repairLobby(env, main, { apply: opts.apply })) {
    lines.push(n);
  }
  // Orphans present on disk but unregistered: repair before anything prunes. The fleet root holds
  // one folder per platform (a directory without a .git link, scanned one level down); a worktree
  // sitting at the root itself is scanned as one; anything that is not a directory (a file, a
  // symlink) is skipped. The desktop app's launch folder inside the checkout is flat.
  let registered = await listFleet(env, main);
  const known = new Set(registered.map((r) => r.path));
  const unregistered: string[] = [];
  const scan = async (dir: string, platformLevel: boolean) => {
    try {
      for await (const e of Deno.readDir(dir)) {
        if (!e.isDirectory) continue;
        const p = await realpath(join(dir, e.name));
        if (known.has(p)) continue;
        if (platformLevel && !(await exists(join(p, ".git")))) {
          await scan(p, false);
        } else unregistered.push(p);
      }
    } catch { /* no such folder yet */ }
  };
  await scan(fleetDirOf(main), true);
  await scan(join(main, LAUNCH_DIR), false);
  for (const p of unregistered) {
    const rep = await git(env, main, "worktree", "repair", p);
    if (
      rep.code === 0 && rep.stderr.trim() === "" ||
      (await listFleet(env, main)).some((r) => r.path === p)
    ) {
      lines.push(`repaired ${showPath(main, p)}`);
    } else {
      lines.push(
        `ORPHAN: ${
          showPath(main, p)
        } — its admin entry is gone, git worktree repair cannot re-register it — compare it against its branch tip by hand (read-tree recipe) before deleting; the sweep never touches it (I-10)`,
      );
    }
  }
  registered = await listFleet(env, main);
  const prunable = registered.filter((r) => r.prunable);
  if (prunable.length > PRUNABLE_REFUSAL) {
    throw new WtError(
      "REPO MOVED?",
      `${prunable.length} prunable entries`,
      "that many stale registrations at once means the repo or its worktrees moved",
      "git worktree repair the moved paths first, then rerun",
      "I-10",
    );
  }
  for (const r of prunable) {
    lines.push(
      `${opts.apply ? "pruned" : "would prune"} stale registration ${
        showPath(main, r.path)
      }`,
    );
    if (opts.apply) {
      if (r.locked) await git(env, main, "worktree", "unlock", r.path);
    }
  }
  if (opts.apply && prunable.length > 0) {
    await git(env, main, "worktree", "prune");
    registered = await listFleet(env, main);
  }
  const busy = await busyPaths(env);
  const fleet = await inspect(env, main, registered, { landed: true, busy });
  const now = env.now();
  lines.push(table(main, fleet, now));
  for (const f of fleet) {
    if (f.decision !== "remove") continue;
    if (!opts.apply) {
      lines.push(`would remove ${showPath(main, f.row.path)} (${f.reason})`);
      continue;
    }
    if (f.row.locked) await git(env, main, "worktree", "unlock", f.row.path);
    const rm = await git(env, main, "worktree", "remove", f.row.path);
    if (rm.code !== 0) {
      lines.push(`kept ${showPath(main, f.row.path)}: ${rm.stderr.trim()}`);
      continue;
    }
    lines.push(`removed ${showPath(main, f.row.path)} (${f.reason})`);
    if (f.row.branch) {
      lines.push(
        await backupAndDelete(env, main, f.row.branch, f.row.head, now),
      );
    }
  }
  // Kept, but landed through a PR and unclaimed: the checkout stays, its build output goes.
  const cwd = await realpath(env.cwd);
  for (const f of fleet) {
    if (!trimmable(f, { main, cwd, busy })) continue;
    const d = await dropBuildOutput(env, f.row.path, { apply: opts.apply });
    if (d.dirs.length) {
      lines.push(
        droppedLine(main, f.row.path, d, opts.apply ? "dropped" : "would drop"),
      );
    }
  }
  // Loose branches: local heads no worktree checks out. Landed ones are deleted with a
  // backup ref; ahead, unlanded and backup/* branches stay and are reported.
  const loose = await looseBranches(env, main, registered);
  if (loose.length) {
    lines.push("branch | landed | decision");
    for (const b of loose) {
      const removable = isLanded(b.landed) && !b.branch.startsWith("backup/");
      lines.push(
        `${b.branch} | ${describeLanded(b.landed)} | ${
          removable ? (opts.apply ? "delete" : "would delete") : "keep"
        }`,
      );
      if (removable && opts.apply) {
        lines.push(await backupAndDelete(env, main, b.branch, b.tip, now));
      }
    }
  }
  // Origin: the pushed claims. A landed branch idle past the lease is deleted (its tip survives under
  // refs/pull/N/head and a refs/swept/ backup); id-less and unlanded branches are reported, never swept.
  const origin = await originClaims(env, main, registered, { landed: true });
  if (origin.length) {
    lines.push(originTable(origin, now));
    for (const c of origin) {
      const d = decideRemote(c, now);
      if (d.decision !== "delete") continue;
      if (!opts.apply) {
        lines.push(`would delete origin/${c.branch} (${d.reason})`);
        continue;
      }
      const ref = `refs/swept/${
        now.toISOString().slice(0, 10)
      }/origin/${c.branch}`;
      await gitOk(env, main, "update-ref", ref, c.tip);
      const del = await git(
        env,
        main,
        "push",
        "--quiet",
        "origin",
        "--delete",
        c.branch,
      );
      lines.push(
        del.code === 0
          ? `deleted origin/${c.branch} (${d.reason}; backup ${ref}, 30 days)`
          : `kept origin/${c.branch}: ${del.stderr.trim()}`,
      );
    }
  }
  if (opts.apply) {
    const expired = await expireSwept(env, main, now);
    if (expired) {
      lines.push(`expired ${expired} refs/swept/ backup(s) older than 30 days`);
    }
  } else {
    lines.push(
      "dry run: nothing changed; rerun with --apply to remove what is marked remove or delete, and drop what would drop",
    );
  }
  return {
    lines,
    fleet,
    json: toJson(main, fleet, sweepCounts(origin, now)),
    loose,
    origin,
  };
}

export async function looseBranches(
  env: Env,
  main: string,
  rows: Row[],
): Promise<{ branch: string; tip: string; landed: Landed }[]> {
  const attached = new Set(
    rows.map((r) => r.branch).filter((b): b is string => b !== null),
  );
  const out: { branch: string; tip: string; landed: Landed }[] = [];
  const refs = (await gitOk(
    env,
    main,
    "for-each-ref",
    "--format=%(refname:short) %(objectname)",
    "refs/heads/",
  )).split("\n").filter(Boolean);
  for (const line of refs) {
    const [branch, tip] = line.split(" ");
    if (branch === "main" || attached.has(branch)) continue;
    const { landed } = await classifyLanded(env, main, tip, branch);
    out.push({ branch, tip, landed });
  }
  return out;
}

// ── Origin claims (I-6: the pushed branch is the fleet-wide lock) ───────────

export type OriginRef = { branch: string; tip: string; date: Date | null };
export type OriginClaim = OriginRef & {
  issue: string | null;
  landed: Landed | null;
  here: boolean;
};

/** `git for-each-ref --format='%(refname:short) %(objectname) %(committerdate:iso-strict)' refs/remotes/origin/`, main and HEAD dropped. */
export function parseOriginRefs(text: string): OriginRef[] {
  const out: OriginRef[] = [];
  for (const line of text.split("\n")) {
    const [ref, tip, date] = line.trim().split(/\s+/);
    if (!ref || !tip) continue;
    const branch = ref.replace(/^origin\//, "");
    if (
      !branch || branch === "HEAD" || branch === "main" || branch === "origin"
    ) continue;
    const d = date ? new Date(date) : null;
    out.push({ branch, tip, date: d && !isNaN(d.getTime()) ? d : null });
  }
  return out;
}

/** Every branch on origin but main: the id it carries, whether a worktree here checks it out, and (when asked) whether it landed. */
export async function originClaims(
  env: Env,
  main: string,
  rows: Row[],
  opts: { landed: boolean },
): Promise<OriginClaim[]> {
  const fetch = await git(env, main, "fetch", "--quiet", "--prune", "origin");
  if (fetch.code !== 0) {
    throw new WtError(
      "FETCH FAILED",
      fetch.stderr.trim() || "git fetch --prune origin",
      "offline or not authenticated, so no origin claim is visible",
      "retry with network, or gh auth login",
      "I-6",
    );
  }
  const text = await gitOk(
    env,
    main,
    "for-each-ref",
    "--format=%(refname:short) %(objectname) %(committerdate:iso-strict)",
    "refs/remotes/origin/",
  );
  const attached = new Set(
    rows.map((r) => r.branch).filter((b): b is string => b !== null),
  );
  const out: OriginClaim[] = [];
  for (const r of parseOriginRefs(text)) {
    const landed = opts.landed
      ? (await classifyLanded(env, main, r.tip, r.branch)).landed
      : null;
    out.push({
      ...r,
      issue: issueFromBranch(r.branch),
      landed,
      here: attached.has(r.branch),
    });
  }
  return out;
}

/** Pure: what sweep may do to an origin branch. Only a landed, idle, id-carrying branch nobody checks out here is deleted. */
export function decideRemote(
  c: OriginClaim,
  now: Date,
  leaseMs: number = LEASE_MS,
): { decision: "delete" | "keep"; reason: string } {
  const keep = (reason: string) => ({ decision: "keep" as const, reason });
  const idle = c.date ? now.getTime() - c.date.getTime() >= leaseMs : false;
  if (c.here) return keep("checked out here");
  if (!c.issue) {
    return keep("NO ID: claim it (add --adopt) or handoff:, never swept");
  }
  if (c.landed === null) return keep("landed unknown");
  if (c.landed.kind === "on-main") return keep("claimed, no work yet");
  if (!isLanded(c.landed)) {
    return keep(
      `${describeLanded(c.landed)}${
        idle ? ", idle past the lease: takeover: candidate" : ", active"
      }`,
    );
  }
  if (!idle) return keep(`${describeLanded(c.landed)}, within the lease`);
  return { decision: "delete", reason: describeLanded(c.landed) };
}

export function originTable(
  claims: OriginClaim[],
  now: Date,
  leaseMs: number = LEASE_MS,
): string {
  const lines = ["origin branch | issue | tip age | landed | decision"];
  for (const c of claims) {
    const d = decideRemote(c, now, leaseMs);
    const age = c.landed?.kind === "on-main"
      ? "no work yet"
      : c.date
      ? `${Math.round((now.getTime() - c.date.getTime()) / 3_600_000)}h`
      : "?";
    lines.push(
      `origin/${c.branch} | ${c.issue ?? "-"} | ${age} | ${
        describeLanded(c.landed)
      } | ${d.decision}: ${d.reason}`,
    );
  }
  return lines.join("\n");
}

/** Flags the doctor reads off each origin-json row. `on-main` is a live claim with no work, not remote-landed. */
export function originFlags(
  c: OriginClaim,
  now: Date,
  leaseMs: number = LEASE_MS,
): { noId: boolean; remoteLanded: boolean; staleClaim: boolean } {
  const idle = c.date ? now.getTime() - c.date.getTime() >= leaseMs : false;
  const kind = c.landed?.kind;
  return {
    noId: !c.issue,
    remoteLanded: kind === "exact" || kind === "tree" || kind === "merge-tree",
    staleClaim: Boolean(c.issue) && idle && !c.here && kind !== "on-main",
  };
}

export function sweepCounts(
  origin: OriginClaim[],
  now: Date,
  leaseMs: number = LEASE_MS,
): { noId: number; remoteLanded: number; staleClaim: number } {
  let noId = 0, remoteLanded = 0, staleClaim = 0;
  for (const c of origin) {
    const f = originFlags(c, now, leaseMs);
    if (f.noId) noId++;
    if (f.remoteLanded) remoteLanded++;
    if (f.staleClaim) staleClaim++;
  }
  return { noId, remoteLanded, staleClaim };
}

/** Boot's pointer at the law: rules/ in the checkout that boots (MESITA-6285). A checkout without it predates the move out of Notion. */
export async function rulesLine(root: string): Promise<string> {
  try {
    await Deno.stat(join(root, "rules", "README.md"));
    return "rules: rules/README.md is the law (§0 is the root CLAUDE.md); rules/lifecycle.md before a change";
  } catch {
    return "rules: rules/README.md MISSING — this checkout predates the law's move into the repo; bring it to origin/main";
  }
}

/** The claim line a workspace carries, recomposed from its config keys so boot can reprint it for the ledger. */
export async function claimLineOf(
  env: Env,
  main: string,
  row: Row,
): Promise<string | null> {
  const issue = await worktreeConfig(env, row.path, "mesita.issue");
  if (!issue) return null;
  const platform = await worktreeConfig(env, row.path, "mesita.platform") ??
    "claude-code";
  const host = await worktreeConfig(env, row.path, "mesita.host") ?? env.host;
  const footprint = await worktreeConfig(env, row.path, "mesita.footprint") ??
    "none";
  const session = await worktreeConfig(env, row.path, "mesita.session");
  const worktree = row.path === main
    ? `cloud:${session ?? "clone"}`
    : showPath(main, row.path);
  return composeClaim({
    platform,
    host,
    branch: row.branch ?? "none",
    worktree,
    footprint,
  });
}

/** macOS pbcopy through bash (the one non-git runner this script is granted); silently false elsewhere. */
async function copyToClipboard(env: Env, text: string): Promise<boolean> {
  if (env.clipboard === false) return false;
  const r = await env.runner("bash", [
    "-c",
    'command -v pbcopy >/dev/null 2>&1 && printf "%s" "$1" | pbcopy',
    "_",
    text,
  ]);
  return r.code === 0;
}

// ── boot ────────────────────────────────────────────────────────────────────

/**
 * Boot's line for the weekly pipeline audit: the last completed run on main, its result and its
 * age. It never fails boot: no gh, no auth, no run yet or a slow API is `unknown (<reason>)`, and
 * a stale or unknown audit prints the command that runs one now.
 */
export function describeAudit(r: Exec, now: Date): string {
  const rerun = `gh workflow run ${AUDIT_WORKFLOW}`;
  const unknown = (why: string) => `pipeline audit: unknown (${why}); ${rerun}`;
  if (r.code === TIMEOUT_CODE) {
    return unknown(`timed out after ${AUDIT_TIMEOUT_MS / 1000} s`);
  }
  if (r.code !== 0) {
    const err = r.stderr.trim();
    if (/HTTP 401|auth login/i.test(err)) return unknown("no auth");
    if (
      /not found on the default branch|could not find any workflows/i.test(err)
    ) return unknown("no runs yet");
    return unknown(`gh failed: ${(err.split("\n")[0] ?? "").slice(0, 80)}`);
  }
  let runs: unknown;
  try {
    runs = JSON.parse(r.stdout);
  } catch {
    return unknown("unreadable gh output");
  }
  if (!Array.isArray(runs)) return unknown("unreadable gh output");
  if (runs.length === 0) return unknown("no runs yet");
  const last = runs[0] as {
    conclusion?: string;
    createdAt?: string;
    url?: string;
  };
  const at = Date.parse(last.createdAt ?? "");
  if (Number.isNaN(at)) return unknown("unreadable gh output");
  const hours = Math.floor((now.getTime() - at) / (60 * 60 * 1000));
  const age = hours < 24
    ? `${hours} h ago`
    : hours < 48
    ? "1 day ago"
    : `${Math.floor(hours / 24)} days ago`;
  const result = last.conclusion === "success"
    ? "pass"
    : last.conclusion === "failure"
    ? "FAIL"
    : last.conclusion ?? "no result";
  let line = `pipeline audit: ${result} ${age} (${
    new Date(at).toISOString().slice(0, 10)
  })`;
  if (last.conclusion !== "success") line += ` — read it: ${last.url}`;
  if (now.getTime() - at > AUDIT_STALE_MS) {
    line += `; over 8 days old: ${rerun}`;
  }
  return line;
}

export async function auditLine(env: Env, cwd: string): Promise<string> {
  try {
    const r = await env.runner("gh", [
      "run",
      "list",
      "--workflow",
      AUDIT_WORKFLOW,
      "--branch",
      "main",
      "--status",
      "completed",
      "--limit",
      "1",
      "--json",
      "conclusion,createdAt,url",
    ], { cwd, timeoutMs: AUDIT_TIMEOUT_MS });
    return describeAudit(r, env.now());
  } catch {
    return `pipeline audit: unknown (no gh); gh workflow run ${AUDIT_WORKFLOW}`;
  }
}

export type AlertIssue = { number: number; title: string };
export type MainRun = {
  workflowName: string;
  conclusion: string | null;
  url: string;
  createdAt: string;
};

/**
 * What is wrong on main right now, in one line (MESITA-7677): the open deploy-watch issues, and
 * each workflow whose newest finished push run failed. Nobody was told: three deploy-watch issues
 * sat open 5 to 15 days, and PRs merged onto a red main. A cancelled run is a superseded one, not
 * a failure.
 */
export function describeAlerts(
  issues: AlertIssue[] | null,
  runs: MainRun[] | null,
): string {
  const newest = new Map<string, MainRun>();
  for (const r of runs ?? []) {
    const prev = newest.get(r.workflowName);
    if (!prev || r.createdAt > prev.createdAt) newest.set(r.workflowName, r);
  }
  const red = [...newest.values()].filter((r) =>
    r.conclusion === "failure" || r.conclusion === "timed_out" ||
    r.conclusion === "startup_failure"
  ).sort((a, b) => a.workflowName.localeCompare(b.workflowName));
  const bad: string[] = [];
  if (red.length) {
    bad.push(
      `main is RED on ${
        red.map((r) => `${r.workflowName} (${r.url})`).join(", ")
      }`,
    );
  }
  if (issues?.length) {
    bad.push(
      `${issues.length} open deploy-watch issue(s): ${
        issues.slice(0, 5).map((i) => `#${i.number} ${i.title.slice(0, 70)}`)
          .join("; ")
      }${issues.length > 5 ? `; +${issues.length - 5} more` : ""}`,
    );
  }
  // What was looked at, and what was not: a quiet half is only as good as its sample.
  const seen = [
    runs
      ? `${runs.length} newest push runs on main, ${newest.size} workflows`
      : "push runs unknown (gh did not answer)",
    issues
      ? "deploy-watch issues"
      : "deploy-watch issues unknown (gh did not answer)",
  ].join("; ");
  if (bad.length) {
    return `alerts: ${
      bad.join(" · ")
    } — fix one, or say why not, before new work lands on it (I-9) [read: ${seen}]`;
  }
  return issues && runs
    ? `alerts: none [read: ${seen}]`
    : `alerts: unknown [read: ${seen}]; gh run list --branch main --event push`;
}

/** describeAlerts from gh. The two questions are asked together and fail apart: one that gh
 *  does not answer leaves the other on the line, and boot goes on. */
export async function alertsLine(env: Env, cwd: string): Promise<string> {
  const ask = async <T>(args: string[]): Promise<T[] | null> => {
    try {
      const r = await env.runner("gh", args, {
        cwd,
        timeoutMs: ALERTS_TIMEOUT_MS,
      });
      if (r.code !== 0) return null;
      const rows = JSON.parse(r.stdout);
      return Array.isArray(rows) ? rows as T[] : null;
    } catch {
      return null;
    }
  };
  // 100 runs is one API page (about 2 s); 200 is two and passed 3 s.
  const [issues, runs] = await Promise.all([
    ask<AlertIssue>([
      "issue",
      "list",
      "--label",
      "deploy-watch",
      "--state",
      "open",
      "--limit",
      "30",
      "--json",
      "number,title",
    ]),
    ask<MainRun>([
      "run",
      "list",
      "--branch",
      "main",
      "--event",
      "push",
      "--status",
      "completed",
      "--limit",
      "100",
      "--json",
      "workflowName,conclusion,url,createdAt",
    ]),
  ]);
  return describeAlerts(issues, runs);
}

/** `reclaim`: free disk as the fleet allows (the CLI turns it on locally, off with --no-sweep or in CI); off, boot only reports. */
export async function boot(
  env: Env,
  opts: { reclaim?: boolean; why?: string } = {},
): Promise<string[]> {
  const { main, rows } = await mainWorktree(env);
  const cwd = await realpath(env.cwd);
  const lines: string[] = [];
  if (env.cloud) {
    // The clone is the workspace: no shared checkout to repair, no fleet to sweep. gh may be
    // missing or signed out here, so its one call, the audit line, degrades to unknown.
    const clone = rows[0];
    const issue = await worktreeConfig(env, main, "mesita.issue");
    const session = await worktreeConfig(env, main, "mesita.session");
    if (issue) {
      lines.push(
        `where: cloud clone on ${
          clone.branch ?? "(detached)"
        } claimed by ${issue}${
          session ? ` (session ${session})` : ""
        }: resume it`,
      );
    } else {lines.push(
        `where: cloud clone on ${
          clone.branch ?? "(detached)"
        } with no claim: the first code issue claims it with deno task worktree add MESITA-<id> <slug> --adopt . (never a nested worktree); non-code work claims nothing`,
      );}
    lines.push(`host: ${env.host} (this container; the claim line's host=)`);
    lines.push(await rulesLine(main));
    lines.push(`gate: ${await installHook(env, main)}`);
    lines.push(`preflight: ${(await preflight(env, cwd)).line}`);
    lines.push(await auditLine(env, main));
    lines.push(await alertsLine(env, main));
    lines.push(
      "fleet: none here (a cloud clone is one workspace; sweep and repair-lobby run on the fleet's host)",
    );
    const origin = await originClaims(env, main, rows, { landed: false });
    lines.push(originTable(origin, env.now()));
    lines.push(
      `origin: ${origin.length} branch(es), ${
        origin.filter((c) => c.issue).length
      } claim(s) — a pushed branch is the fleet-wide lock (I-6); Linear is what people read`,
    );
    const line = await claimLineOf(env, main, clone);
    if (line) lines.push(`claim: ${line}`);
    lines.push("next: one Linear read for live claims, then PICK");
    return lines;
  }
  // A desktop launch worktree lives inside the shared checkout, so the shared row prefix-matches it: the most specific path wins.
  const here =
    rows.filter((r) => cwd === r.path || cwd.startsWith(r.path + "/")).sort((
      a,
      b,
    ) => b.path.length - a.path.length)[0];
  const liveClaim = here && here.path !== main
    ? await liveClaimOf(env, here)
    : null;
  const namedIssue = here && here.path !== main
    ? issueFromBranch(here.branch)
    : null;
  // An empty claim's tip is origin/main, which classifies "on-main": claimed, no work yet — not landed.
  const hereClass = here && here.path !== main && liveClaim
    ? (await classifyLanded(env, main, here.head, here.branch)).landed
    : null;
  const hereLanded = hereClass !== null && isLanded(hereClass) &&
    hereClass.kind !== "on-main";
  if (!here) lines.push(`where: ${cwd} (outside the fleet)`);
  else if (here.path === main) {
    lines.push(`where: the shared checkout (a lobby; never claimable)`);
  } else if (liveClaim && hereLanded) {
    lines.push(
      `where: ${showPath(main, here.path)} on ${
        here.branch ?? "(detached)"
      }: ${liveClaim} landed, a lobby once its claim is cleared: deno task worktree leave ${liveClaim}, or deno task worktree add MESITA-<id> --adopt ${
        showPath(main, here.path)
      } for the next issue`,
    );
  } else if (liveClaim && hereClass?.kind === "on-main") {
    lines.push(
      `where: workspace ${
        showPath(main, here.path)
      } claimed by ${liveClaim} on ${here.branch ?? "(detached)"}: no work yet`,
    );
  } else if (liveClaim) {
    lines.push(
      `where: workspace ${
        showPath(main, here.path)
      } claimed by ${liveClaim} on ${here.branch ?? "(detached)"}`,
    );
  } else if (namedIssue) {
    lines.push(
      `where: ${showPath(main, here.path)} on ${
        here.branch ?? "(detached)"
      }: a lobby on a branch that still names ${namedIssue} (landed / no work yet): adopt it for the next issue`,
    );
  } else {lines.push(
      `where: ${showPath(main, here.path)} on ${
        here.branch ?? "(detached)"
      } with no claim: a lobby. First claim may adopt it: deno task worktree add MESITA-<id> --adopt ${
        showPath(main, here.path)
      }`,
    );}
  lines.push(
    `host: ${env.host} (pinned in ~/.config/mesita/host-id; the claim line's host=)`,
  );
  for (const n of await repairLobby(env, main, { apply: true })) {
    lines.push(`shared checkout: ${n}`);
  }
  // The checkout that boots is the one measured, after the lobby is at origin/main — never the lobby's stale copy.
  lines.push(await rulesLine(here?.path ?? main));
  lines.push(`gate: ${await installHook(env, main)}`);
  lines.push(`preflight: ${(await preflight(env, cwd)).line}`);
  lines.push(await auditLine(env, main));
  lines.push(await alertsLine(env, main));
  const busy = await busyPaths(env);
  const fleet = await inspect(env, main, await listFleet(env, main), {
    landed: true,
    busy,
  });
  lines.push(table(main, fleet, env.now()));
  const mine = fleet.filter((f) =>
    f.issue && f.host === env.host && f.row.path !== main
  );
  lines.push(
    mine.length
      ? `resumable on this host: ${
        mine.map((f) =>
          `${f.issue} at ${
            showPath(main, f.row.path)
          } (deno task worktree add ${f.issue} resumes it)`
        ).join("; ")
      }`
      : "resumable on this host: none",
  );
  for (
    const l of await reclaim(env, main, cwd, fleet, busy, {
      apply: opts.reclaim === true,
      why: opts.why,
    })
  ) lines.push(l);
  const origin = await originClaims(env, main, rows, { landed: true });
  lines.push(originTable(origin, env.now()));
  const claims = origin.filter((c) => c.issue).length;
  lines.push(
    `origin: ${origin.length} branch(es), ${claims} claim(s), ${
      origin.length - claims
    } without an id — a pushed branch is the fleet-wide lock (I-6); Linear is what people read`,
  );
  if (here && here.path !== main) {
    const line = await claimLineOf(env, main, here);
    if (line) {
      lines.push(
        `claim: ${line}${
          (await copyToClipboard(env, line)) ? " (copied to the clipboard)" : ""
        }`,
      );
    }
  }
  lines.push("next: one Linear read for live claims, then PICK");
  return lines;
}

// ── CLI ─────────────────────────────────────────────────────────────────────

export const defaultRunner: Runner = async (cmd, args, opts) => {
  const signal = opts?.timeoutMs
    ? AbortSignal.timeout(opts.timeoutMs)
    : undefined;
  const c = new Deno.Command(cmd, {
    args,
    cwd: opts?.cwd,
    env: opts?.env,
    stdout: "piped",
    stderr: "piped",
    signal,
  });
  const o = await c.output();
  if (signal?.aborted) {
    return {
      code: TIMEOUT_CODE,
      stdout: "",
      stderr: `timed out after ${opts?.timeoutMs} ms`,
    };
  }
  const dec = new TextDecoder();
  return {
    code: o.code,
    stdout: dec.decode(o.stdout),
    stderr: dec.decode(o.stderr),
  };
};

/**
 * A stable four-hex host id. Deno.hostname() follows the DHCP name on macOS, which can change
 * several times a day, so the first value computed is pinned in $HOME/.config/mesita/host-id
 * and every later call returns the pinned one. A missing or unwritable home still hashes the
 * hostname, which joins consistently within one run.
 */
export async function hostHash(
  opts: { home?: string; hostname?: () => string } = {},
): Promise<string> {
  const home = opts.home ?? Deno.env.get("HOME") ?? "";
  const dir = home ? `${home}/.config/mesita` : null;
  if (dir) {
    try {
      const saved = (await Deno.readTextFile(`${dir}/host-id`)).trim();
      if (/^[0-9a-f]{4}$/.test(saved)) return saved;
    } catch { /* first run on this machine */ }
  }
  let name = "unknown";
  try {
    name = (opts.hostname ?? Deno.hostname)();
  } catch {
    /* no --allow-sys; the hash of "unknown" still joins consistently on one machine */
  }
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(name),
  );
  const hash = Array.from(new Uint8Array(buf).slice(0, 2)).map((b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
  if (dir) {
    try {
      await Deno.mkdir(dir, { recursive: true });
      await Deno.writeTextFile(`${dir}/host-id`, hash + "\n");
    } catch { /* read-only home: unpinned, same as before */ }
  }
  return hash;
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export async function main(argv: string[], env: Env): Promise<number> {
  const [cmd, ...rest] = argv;
  try {
    switch (cmd) {
      case "boot": {
        const off = rest.includes("--no-sweep")
          ? "off (--no-sweep)"
          : env.ci
          ? "off (CI)"
          : null;
        for (
          const l of await boot(env, {
            reclaim: off === null,
            why: off ?? undefined,
          })
        ) env.log(l);
        return 0;
      }
      case "add": {
        const positional = rest.filter((a, i) =>
          !a.startsWith("--") && !(i > 0 && rest[i - 1].startsWith("--"))
        );
        for (
          const l of await add(env, {
            id: positional[0] ?? "",
            slug: positional[1],
            platform: flag(rest, "--platform"),
            footprint: flag(rest, "--footprint"),
            adopt: flag(rest, "--adopt"),
          })
        ) env.log(l);
        return 0;
      }
      case "preflight": {
        const v = await preflight(
          env,
          rest[0] ? resolve(env.cwd, rest[0]) : await realpath(env.cwd),
        );
        env.log(v.line);
        return v.ok ? 0 : 1;
      }
      case "pr":
        for (
          const l of await pr(env, {
            docs: flag(rest, "--docs"),
            mobile: flag(rest, "--mobile"),
            business: flag(rest, "--business"),
            diagrams: flag(rest, "--diagrams"),
          })
        ) env.log(l);
        return 0;
      case "land": {
        const t = flag(rest, "--timeout-min");
        for (
          const l of await land(env, {
            docs: flag(rest, "--docs"),
            mobile: flag(rest, "--mobile"),
            business: flag(rest, "--business"),
            diagrams: flag(rest, "--diagrams"),
            timeoutMs: t ? Number(t) * 60_000 : undefined,
          })
        ) env.log(l);
        return 0;
      }
      case "remove":
        for (const l of await remove(env, rest[0] ?? "")) env.log(l);
        return 0;
      case "leave":
        for (const l of await leave(env, rest[0] ?? "")) env.log(l);
        return 0;
      case "sweep": {
        const r = await sweep(env, { apply: rest.includes("--apply") });
        for (const l of r.lines) env.log(l);
        env.log(`json: ${r.json}`);
        env.log(`origin-json: ${
          JSON.stringify(r.origin.map((c) => ({
            branch: c.branch,
            issue: c.issue,
            tip: c.tip,
            date: c.date?.toISOString() ?? null,
            landed: describeLanded(c.landed),
            here: c.here,
            ...originFlags(c, env.now()),
            ...decideRemote(c, env.now()),
          })))
        }`);
        return 0;
      }
      case "repair-lobby": {
        const { main } = await mainWorktree(env);
        for (const l of await repairLobby(env, main, { apply: true })) {
          env.log(l);
        }
        return 0;
      }
      default:
        env.log(
          "usage: worktree.ts boot [--no-sweep] | add MESITA-<id> [slug] [--platform t] [--footprint p] [--adopt path] | preflight [path] | pr [--docs v] [--mobile v] [--business v] [--diagrams v] | land [--docs v] [--mobile v] [--business v] [--diagrams v] [--timeout-min m] | remove MESITA-<id> | leave MESITA-<id> | sweep [--apply] | repair-lobby",
        );
        return 2;
    }
  } catch (e) {
    if (e instanceof WtError) {
      env.log(e.message);
      return 1;
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (/refusing|worktree-isolated|stays inside the worktree/i.test(msg)) {
      env.log(
        `GUARD: ${
          msg.split("\n")[0]
        } — this session is inside an EnterWorktree-entered worktree, where git aimed elsewhere is blocked — run from the launch directory (I-3)`,
      );
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) {
  const getEnv = (k: string): string | undefined => {
    try {
      return Deno.env.get(k);
    } catch {
      return undefined; // not in --allow-env: local, by definition
    }
  };
  const env: Env = {
    runner: defaultRunner,
    now: () => new Date(),
    host: await hostHash(),
    cwd: Deno.cwd(),
    log: (l) => console.log(l),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    cloud: cloudFromEnv(getEnv),
    platform: declaredPlatform(getEnv),
    ci: getEnv("CI") === "true",
    trash: getEnv("HOME") ? join(getEnv("HOME")!, ".Trash") : null,
  };
  Deno.exit(await main(Deno.args, env));
}
