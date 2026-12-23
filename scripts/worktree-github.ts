// The fleet tool, what GitHub says: pull requests over REST, history, landed or not. The
// commands and their rules: worktree.ts.

import {
  type Env,
  type Exec,
  GhError,
  git,
  gitOk,
  HISTORY_DEPTH,
  HISTORY_QUERY,
  type HistoryNode,
  type Landed,
  repoSlug,
} from "./worktree-core.ts";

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
export async function restJson(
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
export async function editPrBody(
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
export async function createPr(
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
