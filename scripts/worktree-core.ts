// The fleet tool, its ground: types, errors, the claim line, what git says of a checkout. The
// commands and their rules: worktree.ts.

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
export const ALERTS_TIMEOUT_MS = 8000;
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

export async function git(env: Env, cwd: string, ...args: string[]): Promise<Exec> {
  return await env.runner("git", args, { cwd });
}

export async function gitOk(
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
export async function exists(p: string): Promise<boolean> {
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
export async function liveClaimOf(env: Env, row: Row): Promise<string | null> {
  return await worktreeConfig(env, row.path, "mesita.issue");
}

/**
 * The claim a checkout carries: the live config, else the id its branch names (harness or
 * hand-made branches). The fallback lets `add` re-attach a loose branch; it is not a live
 * claim, so boot never says "claimed by" from it (a branch keeps its id after `leave`).
 */
export async function claimOf(env: Env, row: Row): Promise<string | null> {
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

export async function worktreeConfig(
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

export type HistoryNode = {
  oid: string;
  committedDate: string;
  prs: { number: number; merged: boolean; headRefOid: string }[];
};

export const HISTORY_QUERY =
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

export async function backupAndDelete(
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

/** The claim is the whole `mesita` section, so every key goes, whatever version of this script wrote it. */
export async function clearClaim(env: Env, path: string): Promise<void> {
  await git(env, path, "config", "--worktree", "--remove-section", "mesita");
}

export function isBusy(
  path: string,
  busy: string[] | null | undefined,
): boolean {
  return Boolean(busy?.some((p) => p === path || p.startsWith(path + "/")));
}
