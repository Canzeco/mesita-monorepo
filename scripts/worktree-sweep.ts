// The fleet tool, `sweep` and the origin claims every host sees (I-6, I-10). The commands and
// their rules: worktree.ts.

import { join } from "@std/path";
import {
  backupAndDelete,
  composeClaim,
  describeLanded,
  type Env,
  exists,
  expireSwept,
  type Fleet,
  fleetDirOf,
  git,
  gitOk,
  isLanded,
  issueFromBranch,
  type Landed,
  LAUNCH_DIR,
  LEASE_MS,
  listFleet,
  mainWorktree,
  PRUNABLE_REFUSAL,
  realpath,
  type Row,
  showPath,
  worktreeConfig,
  WtError,
} from "./worktree-core.ts";
import { classifyLanded } from "./worktree-github.ts";
import { inspect, repairLobby, table, toJson } from "./worktree-lobby.ts";
import { busyPaths, dropBuildOutput, droppedLine, trimmable } from "./worktree-disk.ts";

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
export async function copyToClipboard(env: Env, text: string): Promise<boolean> {
  if (env.clipboard === false) return false;
  const r = await env.runner("bash", [
    "-c",
    'command -v pbcopy >/dev/null 2>&1 && printf "%s" "$1" | pbcopy',
    "_",
    text,
  ]);
  return r.code === 0;
}
