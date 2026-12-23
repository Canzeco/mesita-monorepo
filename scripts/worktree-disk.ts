// The fleet tool, disk use: build output, sizes, what holds a checkout. The commands and their
// rules: worktree.ts.

import { join } from "@std/path";
import {
  backupAndDelete,
  type Env,
  type Fleet,
  FLEET_DIR,
  git,
  isBusy,
  isLanded,
  LAUNCH_DIR,
  showPath,
  TIMEOUT_CODE,
} from "./worktree-core.ts";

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

export function droppedLine(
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
