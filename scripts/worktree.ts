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
// This file holds `boot` and the command line. Each other command is worktree-<command>.ts;
// worktree-core.ts, -github.ts, -disk.ts and -lobby.ts are the ground they share.
//
// git and gh only, through argv arrays (never a shell), plus bash for scripts/preflight.sh,
// the write gate every hook shares. Linear is the agent's job: this script prints the
// claim line and the sweep table; it never reads or writes the ledger. Deno's own writes
// are the seeded files copied into a new workspace; every other mutation is a git
// subprocess, which is why the task line grants --allow-write broadly and --allow-run to
// git, gh and bash only. Output prints paths, never file contents.

import { join, resolve } from "@std/path";
import {
  ALERTS_TIMEOUT_MS,
  AUDIT_STALE_MS,
  AUDIT_TIMEOUT_MS,
  AUDIT_WORKFLOW,
  cloudFromEnv,
  declaredPlatform,
  describeLanded,
  type Env,
  type Exec,
  installHook,
  isLanded,
  issueFromBranch,
  listFleet,
  liveClaimOf,
  mainWorktree,
  preflight,
  realpath,
  type Runner,
  showPath,
  TIMEOUT_CODE,
  worktreeConfig,
  WtError,
} from "./worktree-core.ts";
import { classifyLanded } from "./worktree-github.ts";
import { inspect, repairLobby, table } from "./worktree-lobby.ts";
import { add } from "./worktree-add.ts";
import { pr } from "./worktree-pr.ts";
import { land } from "./worktree-land.ts";
import { busyPaths, reclaim } from "./worktree-disk.ts";
import { leave, remove } from "./worktree-leave.ts";
import {
  claimLineOf,
  copyToClipboard,
  decideRemote,
  originClaims,
  originFlags,
  originTable,
  rulesLine,
  sweep,
} from "./worktree-sweep.ts";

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
