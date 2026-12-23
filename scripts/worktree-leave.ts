// The fleet tool, `remove` and `leave`: the end of a workspace. The commands and their rules:
// worktree.ts.

import {
  backupAndDelete,
  clearClaim,
  describeLanded,
  type Env,
  git,
  isClean,
  isLanded,
  issueFromBranch,
  mainWorktree,
  realpath,
  type Row,
  showPath,
  validateId,
  worktreeConfig,
  WtError,
} from "./worktree-core.ts";
import { classifyLanded } from "./worktree-github.ts";
import { dropBuildOutput, droppedLine } from "./worktree-disk.ts";

// ── remove (LEAVE) ──────────────────────────────────────────────────────────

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
