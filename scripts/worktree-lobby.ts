// The fleet tool, the fleet table and the repair of the shared checkout (I-4). The commands
// and their rules: worktree.ts.

import { join } from "@std/path";
import {
  ANCESTOR_BOUND,
  decide,
  describeLanded,
  type Env,
  exists,
  type Fleet,
  git,
  gitOk,
  isClean,
  issueFromBranch,
  type Landed,
  lastActivity,
  listFleet,
  parseLock,
  realpath,
  type Row,
  showPath,
  worktreeConfig,
  WtError,
} from "./worktree-core.ts";
import { classifyLanded } from "./worktree-github.ts";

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
