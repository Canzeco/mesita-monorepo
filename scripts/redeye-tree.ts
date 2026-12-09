// scripts/redeye-tree.ts — Redeye's planner: the night's queue as a dependency tree (MESITA-6445).
//
//   deno task redeye-tree <issues.json>          print the order, the waves and why each edge exists
//   deno task redeye-tree <issues.json> --json   the same as JSON
//   gh pr diff <n> --name-only | deno task redeye-tree <issues.json> --outside MESITA-<id>
//                                                the PR's files outside that issue's Footprint;
//                                                exit 0 when there are none, 1 when there are
//
// The conductor (rules/redeye.md) reads Linear, checks every issue against main, and writes the
// file this script reads. The script has no Linear access on purpose: it is the half of planning
// that is arithmetic, so it is a pure function a test can pin, and the half that is judgement
// (is this issue stale, is its Footprint true) stays with the agent that can read the code.
//
// The input is a JSON array of:
//   { "id": "MESITA-1", "priority": 2, "blockedBy": ["MESITA-2"], "footprint": ["apps/web-admin/src/x"], "backend": false }
// `priority` is Linear's (1 urgent … 4 low, 0 none). `blockedBy` lists OPEN blockers only: a
// blocker that is Done is left out by the conductor. `backend` may be omitted; a footprint path
// under supabase/ sets it. `"claimed": true` marks a live claim of another session: it is never
// built, and it is in the file so that nothing is built on top of it.
//
// "A before B" when any of these holds:
//   blocked   Linear says B is blocked by A
//   overlap   their footprints name the same file, or one names a folder holding the other's
//   backend   both write the backend, which is a singleton (I-5): one lane, one at a time
// A blocked edge has the direction Linear gave it. The other two are conflicts with no direction
// of their own, so they take it from the ranking: the issue that unblocks more picks its wave
// first, then the higher priority, then the lower id. A wave is a set of issues that can be built
// side by side; `order` is the waves read left to right, which is the order one builder follows.
//
// What is never guessed: a blocked-by cycle, a blocker that is not in tonight's queue, and an
// issue that conflicts with a live claim or waits on one. Each is skipped with the reason,
// together with everything that waits on it.

export type Issue = {
  id: string;
  priority?: number;
  blockedBy?: string[];
  footprint?: string[];
  backend?: boolean;
  claimed?: boolean;
};
export type EdgeWhy = "blocked" | "overlap" | "backend";
export type Edge = { before: string; after: string; why: EdgeWhy; detail: string };
export type Skip = { id: string; why: string };
export type Tree = { order: string[]; waves: string[][]; edges: Edge[]; skipped: Skip[] };

/** `apps/x/**`, `apps/x/*`, `apps/x/` and `./apps/x` are all the folder `apps/x`. */
export function normalizePath(path: string): string {
  return path.trim().replace(/^\.\//, "").replace(/\/\*{1,2}$/, "").replace(/\/+$/, "");
}

/** The first pair of paths that are the same file, or a folder and something inside it. */
export function overlap(a: string[], b: string[]): [string, string] | null {
  for (const x of a) {
    for (const y of b) {
      if (x === y || x.startsWith(y + "/") || y.startsWith(x + "/")) return [x, y];
    }
  }
  return null;
}

export function isBackend(issue: Issue, paths: string[]): boolean {
  return issue.backend === true || paths.some((p) => p === "supabase" || p.startsWith("supabase/"));
}

/** The changed files that sit under none of the footprint's paths. Empty means the tree held. */
export function outsideFootprint(footprint: string[], files: string[]): string[] {
  const paths = footprint.map(normalizePath).filter(Boolean);
  return files.map(normalizePath).filter(Boolean).filter((f) => !paths.some((p) => f === p || f.startsWith(p + "/")));
}

const idNumber = (id: string): number => Number(id.replace(/\D+/g, "")) || 0;
const rank = (priority: number | undefined): number => (priority && priority > 0 ? priority : 5);

export function buildTree(issues: Issue[]): Tree {
  const byId = new Map<string, Issue>();
  const claims = new Map<string, Issue>();
  const skipped: Skip[] = [];
  for (const issue of issues) {
    if (byId.has(issue.id) || claims.has(issue.id)) skipped.push({ id: issue.id, why: "listed twice in the input; the first row is used" });
    else (issue.claimed ? claims : byId).set(issue.id, issue);
  }

  const paths = new Map<string, string[]>();
  for (const issue of [...byId.values(), ...claims.values()]) {
    paths.set(issue.id, (issue.footprint ?? []).map(normalizePath).filter(Boolean));
  }
  const conflict = (a: Issue, b: Issue): { why: EdgeWhy; detail: string } | null => {
    const shared = overlap(paths.get(a.id)!, paths.get(b.id)!);
    if (shared) return { why: "overlap", detail: shared[0] === shared[1] ? shared[0] : `${shared[0]} and ${shared[1]}` };
    if (isBackend(a, paths.get(a.id)!) && isBackend(b, paths.get(b.id)!)) return { why: "backend", detail: "both write the backend (I-5)" };
    return null;
  };

  // Another session's live claim, or an open blocker outside the queue (needs-human), blocks
  // everything behind it.
  const out = new Map<string, string>();
  for (const issue of byId.values()) {
    const blockedBy = issue.blockedBy ?? [];
    const held = blockedBy.find((b) => claims.has(b));
    const missing = blockedBy.find((b) => !byId.has(b) && !claims.has(b));
    const clash = [...claims.values()].map((c) => ({ c, hit: conflict(c, issue) })).find((x) => x.hit);
    if (clash) out.set(issue.id, `conflicts with ${clash.c.id}, a live claim — ${clash.hit!.why}: ${clash.hit!.detail}`);
    else if (held) out.set(issue.id, `blocked by ${held}, a live claim`);
    else if (missing) out.set(issue.id, `blocked by ${missing}, which is not in tonight's queue`);
  }
  for (let changed = true; changed;) {
    changed = false;
    for (const issue of byId.values()) {
      if (out.has(issue.id)) continue;
      const gone = (issue.blockedBy ?? []).find((b) => out.has(b));
      if (gone) {
        out.set(issue.id, `blocked by ${gone}, which is skipped`);
        changed = true;
      }
    }
  }

  const live = [...byId.values()].filter((i) => !out.has(i.id));
  const blockers = new Map(live.map((i) => [i.id, [...new Set(i.blockedBy ?? [])]]));
  const dependents = new Map<string, string[]>(live.map((i) => [i.id, []]));
  for (const [id, list] of blockers) for (const b of list) dependents.get(b)!.push(id);

  // How many issues wait, directly or not, on this one. A cycle makes the walk stop at `seen`.
  const unblocks = new Map<string, number>();
  for (const issue of live) {
    const seen = new Set<string>();
    const stack = [...dependents.get(issue.id)!];
    while (stack.length) {
      const next = stack.pop()!;
      if (seen.has(next) || next === issue.id) continue;
      seen.add(next);
      stack.push(...dependents.get(next)!);
    }
    unblocks.set(issue.id, seen.size);
  }
  const first = (a: Issue, b: Issue): number =>
    unblocks.get(b.id)! - unblocks.get(a.id)! || rank(a.priority) - rank(b.priority) || idNumber(a.id) - idNumber(b.id) ||
    a.id.localeCompare(b.id);

  // Kahn's walk over the blocked edges, always taking the best ready issue. What never becomes
  // ready is in a cycle, or behind one.
  const waiting = new Map(live.map((i) => [i.id, blockers.get(i.id)!.length]));
  const ready = live.filter((i) => waiting.get(i.id) === 0);
  const order: Issue[] = [];
  while (ready.length) {
    ready.sort(first);
    const next = ready.shift()!;
    order.push(next);
    for (const d of dependents.get(next.id)!) {
      waiting.set(d, waiting.get(d)! - 1);
      if (waiting.get(d) === 0) ready.push(byId.get(d)!);
    }
  }
  const placed = new Set(order.map((i) => i.id));
  for (const issue of live) {
    if (!placed.has(issue.id)) out.set(issue.id, "in a blocked-by cycle, or waiting on one; fix the links in Linear");
  }

  // Each issue, best first, takes the earliest wave that is after its blockers and holds nothing
  // it conflicts with. So a conflict never delays an issue past a wave it could have joined.
  const waveOf = new Map<string, number>();
  const members: Issue[][] = [];
  for (const issue of order) {
    let wave = Math.max(-1, ...blockers.get(issue.id)!.map((b) => waveOf.get(b)!)) + 1;
    while ((members[wave] ?? []).some((other) => conflict(other, issue))) wave++;
    waveOf.set(issue.id, wave);
    (members[wave] ??= []).push(issue);
  }

  const edges: Edge[] = [];
  const flat = members.flat();
  for (let j = 0; j < flat.length; j++) {
    const b = flat[j];
    for (const blocker of blockers.get(b.id)!) {
      edges.push({ before: blocker, after: b.id, why: "blocked", detail: `${b.id} is blocked by ${blocker}` });
    }
    for (let i = 0; i < j; i++) {
      const a = flat[i];
      if (blockers.get(b.id)!.includes(a.id)) continue;
      const clash = conflict(a, b);
      if (clash) edges.push({ before: a.id, after: b.id, ...clash });
    }
  }

  for (const [id, why] of out) skipped.push({ id, why });
  skipped.sort((a, b) => idNumber(a.id) - idNumber(b.id));
  return { order: flat.map((i) => i.id), waves: members.map((wave) => wave.map((i) => i.id)), edges, skipped };
}

/** The input file is hand-fed by an agent, so a wrong shape is named, never coerced. */
export function parseIssues(raw: string): Issue[] {
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error("the input is not a JSON array of issues");
  return data.map((row, n) => {
    const r = row as Record<string, unknown>;
    if (typeof r?.id !== "string" || r.id === "") throw new Error(`row ${n}: "id" is missing`);
    for (const key of ["blockedBy", "footprint"] as const) {
      const v = r[key];
      if (v !== undefined && !(Array.isArray(v) && v.every((x) => typeof x === "string"))) {
        throw new Error(`${r.id}: "${key}" is not a list of strings`);
      }
    }
    if (r.priority !== undefined && typeof r.priority !== "number") throw new Error(`${r.id}: "priority" is not a number`);
    return {
      id: r.id,
      priority: r.priority,
      blockedBy: r.blockedBy,
      footprint: r.footprint,
      backend: r.backend === true,
      claimed: r.claimed === true,
    } as Issue;
  });
}

export function render(tree: Tree): string {
  const lines: string[] = [];
  lines.push(`order: ${tree.order.join(" → ") || "(nothing to build)"}`);
  tree.waves.forEach((wave, n) => lines.push(`wave ${n + 1}: ${wave.join(", ")}`));
  for (const e of tree.edges) lines.push(`${e.before} before ${e.after} — ${e.why}: ${e.detail}`);
  for (const s of tree.skipped) lines.push(`skipped ${s.id} — ${s.why}`);
  return lines.join("\n");
}

export const USAGE = "usage: deno task redeye-tree <issues.json> [--json | --outside MESITA-<id>]";

export type Args = { file: string; json: boolean; outside: string | null };

/** One file, then nothing, `--json`, or `--outside <id>`. Anything else is null. */
export function parseArgs(args: string[]): Args | null {
  const [file, flag, value, ...rest] = args;
  if (!file || file.startsWith("--") || rest.length) return null;
  if (flag === undefined) return { file, json: false, outside: null };
  if (flag === "--json" && value === undefined) return { file, json: true, outside: null };
  if (flag === "--outside" && value && !value.startsWith("--")) return { file, json: false, outside: value };
  return null;
}

async function main(): Promise<void> {
  const args = parseArgs(Deno.args);
  if (args === null) {
    console.error(USAGE);
    Deno.exit(2);
  }
  let issues: Issue[];
  try {
    issues = parseIssues(await Deno.readTextFile(args.file));
  } catch (err) {
    console.error(`redeye-tree: ${(err as Error).message}`);
    Deno.exit(1);
  }
  if (args.outside !== null) {
    const issue = issues.find((i) => i.id === args.outside);
    if (!issue) {
      console.error(`redeye-tree: ${args.outside} is not in ${args.file}`);
      Deno.exit(2);
    }
    const files = (await new Response(Deno.stdin.readable).text()).split(/\r?\n/);
    const outside = outsideFootprint(issue.footprint ?? [], files);
    if (outside.length === 0) {
      console.log(`${issue.id}: every changed file is inside its Footprint`);
      Deno.exit(0);
    }
    console.log(`${issue.id}: ${outside.length} file(s) outside its Footprint — the tree was built on a wrong Footprint`);
    for (const f of outside) console.log(f);
    Deno.exit(1);
  }
  const tree = buildTree(issues);
  console.log(args.json ? JSON.stringify(tree, null, 2) : render(tree));
}

if (import.meta.main) await main();
