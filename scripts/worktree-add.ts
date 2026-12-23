// The fleet tool, `add`: one claimed workspace per issue (I-3, I-6). The commands and their
// rules: worktree.ts.

import { dirname, join, resolve } from "@std/path";
import {
  claimOf,
  clearClaim,
  composeClaim,
  describeLanded,
  type Env,
  git,
  gitOk,
  installHook,
  isClean,
  isCloudPlatform,
  isLanded,
  issueFromBranch,
  LAUNCH_DIR,
  lockReason,
  mainWorktree,
  platformDirOf,
  prefixFor,
  preflight,
  realpath,
  type Row,
  showPath,
  SLUG_RE,
  validateId,
  validateSlug,
  worktreeConfig,
  WtError,
} from "./worktree-core.ts";
import { classifyLanded } from "./worktree-github.ts";
import { leave } from "./worktree-leave.ts";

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
