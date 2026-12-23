// The fleet tool, `land`: from a finished branch to a merged PR. The commands and their rules:
// worktree.ts.

import { join } from "@std/path";
import {
  type Env,
  GhError,
  git,
  gitOk,
  isClean,
  issueFromBranch,
  realpath,
  repoSlug,
  worktreeConfig,
  WtError,
} from "./worktree-core.ts";
import { openPrsByHead, restJson } from "./worktree-github.ts";
import { pr } from "./worktree-pr.ts";
import { leave } from "./worktree-leave.ts";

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
  "scripts/worktree-add.ts",
  "scripts/worktree-core.ts",
  "scripts/worktree-disk.ts",
  "scripts/worktree-github.ts",
  "scripts/worktree-land.ts",
  "scripts/worktree-leave.ts",
  "scripts/worktree-lobby.ts",
  "scripts/worktree-pr.ts",
  "scripts/worktree-sweep.ts",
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
