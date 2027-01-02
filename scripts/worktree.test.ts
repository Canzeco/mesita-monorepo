// Tests for scripts/worktree.ts on a throwaway git repo with a fake gh.
// Every path goes through Deno.realPath on both sides (macOS: /var vs /private/var).
//
// The fixture deliberately does NOT enable extensions.worktreeConfig: a real clone never has
// it either, and the script must turn it on itself before the first `git config --worktree`.
// Fixture commits pass --no-verify because `add` installs the pre-commit gate, and only the
// tests about the gate want to meet it. The suite must pass with CLAUDE_CODE_REMOTE both set and
// unset in the parent environment (a cloud session runs it too): mode is always passed explicitly.

import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "@std/assert";
import { join, relative } from "@std/path";
import { add, findWorkspace, seedFrom } from "./worktree-add.ts";
import {
  alertsLine,
  auditLine,
  boot,
  defaultRunner,
  describeAlerts,
  describeAudit,
  hostHash,
} from "./worktree.ts";
import {
  AUDIT_TIMEOUT_MS,
  type Cloud,
  cloudFromEnv,
  composeClaim,
  decide,
  declaredPlatform,
  ensureWorktreeConfig,
  type Env,
  type Exec,
  FLEET_DIR,
  fleetDirOf,
  GhError,
  isClean,
  isCloudPlatform,
  lockReason,
  parseLock,
  parseWorktreeList,
  platformDirOf,
  prefixFor,
  preflight,
  PREFLIGHT_SH,
  showPath,
  TIMEOUT_CODE,
  validateId,
  validateSlug,
  WtError,
} from "./worktree-core.ts";
import { buildOutputOf } from "./worktree-disk.ts";
import {
  businessLineFrom,
  diagramsLineFrom,
  docsLineFrom,
  mobileLineFrom,
  pr,
  withJoin,
} from "./worktree-pr.ts";
import { checksVerdict, landNotices, mainMovedNotices } from "./worktree-land.ts";
import { classifyLanded } from "./worktree-github.ts";
import { decideRemote, originFlags, parseOriginRefs, sweep, sweepCounts } from "./worktree-sweep.ts";
import { leave, remove } from "./worktree-leave.ts";
import { repairLobby } from "./worktree-lobby.ts";

// ── Fixture ─────────────────────────────────────────────────────────────────

type PrRow = { number: number; merged: boolean; headRefOid: string };

type Fixture = {
  tmp: string;
  main: string;
  originPath: string;
  prsByOid: Map<string, PrRow[]>;
  prsByHead: Map<string, { number: number; headRefOid: string }[]>;
  calls: string[][];
  ghOverride?: (args: string[]) => Exec | undefined;
};

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await defaultRunner("git", [
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.com",
    ...args,
  ], { cwd });
  if (r.code !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${r.stderr}`);
  }
  return r.stdout.trim();
}

async function write(path: string, content: string) {
  await Deno.mkdir(join(path, ".."), { recursive: true });
  await Deno.writeTextFile(path, content);
}

async function commitFile(
  cwd: string,
  rel: string,
  content: string,
  msg: string,
): Promise<string> {
  await write(join(cwd, rel), content);
  await git(cwd, "add", rel);
  await git(cwd, "commit", "-q", "--no-verify", "-m", msg);
  return await git(cwd, "rev-parse", "HEAD");
}

/** `commitFile` with a committer date: `git log` orders by it, so a test can make one commit the newest in the history. */
async function commitFileAt(
  cwd: string,
  rel: string,
  content: string,
  msg: string,
  iso: string,
): Promise<string> {
  await write(join(cwd, rel), content);
  await git(cwd, "add", rel);
  const r = await defaultRunner("git", [
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.com",
    "commit",
    "-q",
    "--no-verify",
    "-m",
    msg,
  ], { cwd, env: { GIT_COMMITTER_DATE: iso } });
  if (r.code !== 0) throw new Error(`git commit failed in ${cwd}: ${r.stderr}`);
  return await git(cwd, "rev-parse", "HEAD");
}

/** A commit that MEETS the pre-commit gate: the exit code and stderr are the assertion. */
async function gatedCommit(
  cwd: string,
  rel: string,
  msg: string,
): Promise<Exec> {
  await write(join(cwd, rel), `${rel}\n`);
  await git(cwd, "add", rel);
  return await defaultRunner("git", [
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.com",
    "commit",
    "-q",
    "-m",
    msg,
  ], { cwd });
}

/**
 * `scripts/preflight.sh <mode>` fed `stdin`. `path` replaces PATH inside the gate, so a test can
 * take the JSON readers away: bash starts by name (the suite's one bash grant) and re-execs itself.
 */
async function gate(
  mode: string,
  stdin: string,
  env: Record<string, string> = {},
  opts: { cwd?: string; path?: string } = {},
): Promise<Exec> {
  const args = opts.path
    ? [
      "-c",
      'PATH="$1" exec bash "$2" "$3"',
      "_",
      opts.path,
      PREFLIGHT_SH,
      mode,
    ]
    : [PREFLIGHT_SH, mode];
  return await bashFed(args, stdin, env, opts.cwd);
}

/** bash with `args`, fed `stdin`. */
async function bashFed(
  args: string[],
  stdin: string,
  env: Record<string, string>,
  cwd?: string,
): Promise<Exec> {
  const c = new Deno.Command("bash", {
    args,
    cwd,
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
    env,
  });
  const child = c.spawn();
  const w = child.stdin.getWriter();
  await w.write(new TextEncoder().encode(stdin));
  await w.close();
  const o = await child.output();
  const dec = new TextDecoder();
  return {
    code: o.code,
    stdout: dec.decode(o.stdout),
    stderr: dec.decode(o.stderr),
  };
}

/** The Claude Code PreToolUse hook, fed the stdin contract the harness uses. */
async function claudeHook(
  input: Record<string, unknown>,
  env: Record<string, string> = {},
  opts: { cwd?: string; path?: string } = {},
): Promise<Exec> {
  return await gate("claude", JSON.stringify(input), env, opts);
}

/**
 * The PreToolUse command a tracked hook config spells, run the way a harness runs it: by a shell,
 * in the session's `cwd`, the payload on stdin. An empty `projectDir` is CLAUDE_PROJECT_DIR unset.
 */
async function configuredHook(
  config: string,
  input: Record<string, unknown>,
  cwd: string,
  projectDir = "",
): Promise<Exec> {
  const json = JSON.parse(
    await Deno.readTextFile(join(PREFLIGHT_SH, "..", "..", config)),
  );
  const command: string = json.hooks.PreToolUse[0].hooks[0].command;
  return await bashFed(["-c", command], JSON.stringify(input), {
    CLAUDE_PROJECT_DIR: projectDir,
  }, cwd);
}

/** A PATH holding only the tools the gate runs, plus `reader`; null when this host has no such reader. */
async function gatePath(
  tmp: string,
  reader?: "jq" | "deno" | "python3",
): Promise<string | null> {
  const tools = [
    "bash",
    "git",
    "dirname",
    "basename",
    "sed",
    "grep",
    "head",
    "tr",
    "cat",
    "mkdir",
    "chmod",
    ...(reader ? [reader] : []),
  ];
  const found = await defaultRunner("bash", [
    "-c",
    'for t in "$@"; do command -v "$t" || exit 1; done',
    "_",
    ...tools,
  ]);
  if (found.code !== 0) {
    if (!reader) {
      throw new Error(
        `the gate's own tools are missing on this host: ${found.stdout}`,
      );
    }
    return null;
  }
  const bin = await Deno.makeTempDir({
    dir: tmp,
    prefix: `bin-${reader ?? "no-reader"}-`,
  });
  const paths = found.stdout.trim().split("\n");
  for (let i = 0; i < tools.length; i++) {
    await Deno.symlink(paths[i], join(bin, tools[i]));
  }
  return bin;
}

async function makeFixture(): Promise<Fixture> {
  const tmp = await Deno.realPath(
    await Deno.makeTempDir({ prefix: "wt-test-" }),
  );
  const originPath = join(tmp, "origin.git");
  await git(tmp, "init", "-q", "--bare", "-b", "main", originPath);
  const main = join(tmp, "main");
  await git(tmp, "init", "-q", "-b", "main", main);
  await write(join(main, ".gitignore"), ".env.local\n.claude/worktrees/\n");
  await write(join(main, ".worktreeinclude"), "apps/*/.env.local\n");
  await write(join(main, "apps/web/.env.local"), "SECRET=1\n");
  await write(join(main, "README"), "one\n");
  await git(main, "add", "-A");
  await git(main, "commit", "-q", "-m", "one");
  await git(main, "remote", "add", "origin", originPath);
  await git(main, "push", "-q", "-u", "origin", "main");
  return {
    tmp,
    main,
    originPath,
    prsByOid: new Map(),
    prsByHead: new Map(),
    calls: [],
  };
}

function makeEnv(
  f: Fixture,
  opts: { cwd?: string; now?: () => Date; host?: string; cloud?: Cloud } = {},
): Env & { log: (l: string) => void; lines: string[] } {
  const lines: string[] = [];
  const runner = async (
    cmd: string,
    args: string[],
    o?: { cwd?: string },
  ): Promise<Exec> => {
    if (cmd !== "gh") return await defaultRunner(cmd, args, o);
    f.calls.push(args);
    const over = f.ghOverride?.(args);
    if (over) return over;
    if (args[0] === "api" && args[1] === "graphql") {
      const oid = args.find((a) => a.startsWith("oid="))!.slice(4);
      const depth = Number(args.find((a) => a.startsWith("depth="))!.slice(6));
      const oids = (await git(f.main, "rev-list", "-n", String(depth), oid))
        .split("\n").filter(Boolean);
      const nodes = [];
      for (const o of oids) {
        const date = await git(f.main, "show", "-s", "--format=%cI", o);
        nodes.push({
          oid: o,
          committedDate: date,
          associatedPullRequests: { nodes: f.prsByOid.get(o) ?? [] },
        });
      }
      return {
        code: 0,
        stdout: JSON.stringify({
          data: { repository: { object: { history: { nodes } } } },
        }),
        stderr: "",
      };
    }
    if (args[0] === "pr" && args[1] === "list") {
      const head = args[args.indexOf("--head") + 1];
      const state = args[args.indexOf("--state") + 1];
      if (state === "merged") {
        return {
          code: 0,
          stdout: JSON.stringify(f.prsByHead.get(head) ?? []),
          stderr: "",
        };
      }
      return { code: 0, stdout: "[]", stderr: "" };
    }
    return { code: 0, stdout: "", stderr: "" };
  };
  return {
    runner,
    now: opts.now ?? (() => new Date()),
    host: opts.host ?? "t3st",
    cwd: opts.cwd ?? f.main,
    log: (l) => lines.push(l),
    lines,
    sleep: () => Promise.resolve(),
    cloud: opts.cloud ?? null,
    clipboard: false,
  };
}

/** A cloud session's clone: fresh, single worktree, on a harness-named branch, no extension, no fleet. */
async function makeClone(
  f: Fixture,
  branch = "claude/some-task-abc123",
): Promise<string> {
  const clone = join(f.tmp, `clone-${Math.random().toString(36).slice(2, 8)}`);
  await git(f.tmp, "clone", "-q", f.originPath, clone);
  if (branch !== "main") await git(clone, "switch", "-q", "-c", branch);
  return await Deno.realPath(clone);
}

const CLOUD: Cloud = { platform: "claude-code-cloud", session: "cse_01TEST" };

/** A worktree with one commit on a branch, made through git directly (the harness way). */
async function rawWorktree(
  f: Fixture,
  name: string,
  branch: string,
  opts: { commit?: boolean } = { commit: true },
): Promise<{ path: string; tip: string }> {
  const path = join(fleetDirOf(f.main), name);
  await git(f.main, "worktree", "add", "-q", path, "-b", branch, "origin/main");
  let tip = await git(path, "rev-parse", "HEAD");
  if (opts.commit) {
    tip = await commitFile(path, `${name}.txt`, `${name}\n`, `${name} work`);
  }
  return { path: await Deno.realPath(path), tip };
}

const later = (hours: number) => () => new Date(Date.now() + hours * 3_600_000);

// ── Pure parsing and validation ─────────────────────────────────────────────

Deno.test("parseWorktreeList reads -z entries with locks, prunable and detached", () => {
  const z = [
    "worktree /r",
    "HEAD aaa",
    "branch refs/heads/main",
    "",
    "worktree /r/w1",
    "HEAD bbb",
    "branch refs/heads/x",
    "locked mesita claim=MESITA-1 since=2026-09-06T00:00:00Z",
    "",
    "worktree /r/w2",
    "HEAD ccc",
    "detached",
    "prunable gitdir file points to non-existent location",
    "",
    "",
  ].join("\0");
  const rows = parseWorktreeList(z);
  assertEquals(rows.length, 3);
  assertEquals(rows[0].branch, "main");
  assertEquals(rows[1].locked, true);
  assertEquals(parseLock(rows[1].lockReason), {
    ours: true,
    issue: "MESITA-1",
    since: new Date("2026-09-06T00:00:00Z"),
  });
  assertEquals(rows[2].branch, null);
  assertEquals(rows[2].prunable, true);
  assertEquals(parseLock("EnterWorktree session"), {
    ours: false,
    issue: null,
    since: null,
  });
});

Deno.test("ids and slugs are validated before any git call, in the house error style", () => {
  assertEquals(validateId("MESITA-1566"), "MESITA-1566");
  const e = (() => {
    try {
      validateId("mesita-1");
    } catch (x) {
      return x as WtError;
    }
  })();
  assert(e instanceof WtError);
  assertStringIncludes(e.message, "INVALID ID: mesita-1 — ");
  assertStringIncludes(e.message, " (I-3)");
  assertEquals(validateSlug("rules-v7-mechanisms"), "rules-v7-mechanisms");
  for (const bad of ["Rules", "a--b", "-a", "a".repeat(41)]) {
    let threw = false;
    try {
      validateSlug(bad);
    } catch {
      threw = true;
    }
    assert(threw, bad);
  }
});

Deno.test("claim line is the key=value grammar", () => {
  const c = {
    platform: "claude-code",
    host: "5a4b",
    branch: "claude/MESITA-1566-x",
    worktree: ".claude/worktrees/MESITA-1566-x",
    footprint: "scripts/,deno.json",
  };
  const line = composeClaim(c);
  assertEquals(
    line,
    "claimed platform=claude-code host=5a4b branch=claude/MESITA-1566-x worktree=.claude/worktrees/MESITA-1566-x footprint=scripts/,deno.json",
  );
  assert(composeClaim({ ...c, footprint: "" }).endsWith(" footprint=none"));
});

Deno.test("decide keeps the shared checkout, the cwd, active, locked, unclean and unlanded workspaces", () => {
  const now = new Date("2026-09-06T12:00:00Z");
  const row = {
    path: "/r/.claude/worktrees/a",
    head: "x",
    branch: "b",
    bare: false,
    locked: false,
    lockReason: "",
    prunable: false,
    prunableReason: "",
  };
  const base = {
    row,
    issue: null,
    host: null,
    landed: { kind: "exact" as const, pr: 1 },
    clean: true,
    activity: new Date("2026-09-04T00:00:00Z"),
    lock: parseLock(""),
  };
  const ctx = { cwd: "/r", main: "/r", now };
  assertEquals(decide(base, ctx).decision, "remove");
  assertEquals(
    decide({ ...base, row: { ...row, path: "/r" } }, ctx).reason,
    "shared checkout",
  );
  assertEquals(
    decide(base, { ...ctx, cwd: "/r/.claude/worktrees/a/sub" }).reason,
    "own cwd",
  );
  // A merged PR goes at once; the lease guards only work no PR proves (MESITA-6813).
  assertEquals(
    decide({ ...base, activity: new Date("2026-09-06T11:00:00Z") }, ctx)
      .decision,
    "remove",
  );
  assertEquals(
    decide({
      ...base,
      landed: { kind: "merge-tree" },
      activity: new Date("2026-09-06T11:00:00Z"),
    }, ctx).reason,
    "active within 24h",
  );
  assertEquals(
    decide({
      ...base,
      row: { ...row, locked: true, lockReason: "EnterWorktree" },
      lock: parseLock("EnterWorktree"),
    }, ctx).reason,
    "locked (not ours)",
  );
  const fresh = lockReason("MESITA-1", new Date("2026-09-06T11:30:00Z"));
  assertEquals(
    decide({
      ...base,
      row: { ...row, locked: true, lockReason: fresh },
      lock: parseLock(fresh),
    }, ctx).decision,
    "remove",
  );
  assertEquals(
    decide({
      ...base,
      landed: { kind: "merge-tree" },
      row: { ...row, locked: true, lockReason: fresh },
      lock: parseLock(fresh),
    }, ctx).reason,
    "locked (ours, within lease)",
  );
  const old = lockReason("MESITA-1", new Date("2026-09-01T00:00:00Z"));
  assertEquals(
    decide({
      ...base,
      row: { ...row, locked: true, lockReason: old },
      lock: parseLock(old),
    }, ctx).decision,
    "remove",
  );
  assertEquals(decide({ ...base, clean: false }, ctx).reason, "unclean");
  assertEquals(
    decide({ ...base, landed: { kind: "unlanded" } }, ctx).reason,
    "unlanded",
  );
  assertEquals(
    decide({ ...base, landed: { kind: "ahead", pr: 1, by: 1 } }, ctx).reason,
    "residue (ahead of its merged PR)",
  );
  assertEquals(decide({ ...base, landed: null }, ctx).reason, "landed unknown");
  assertEquals(
    decide(base, { ...ctx, busy: ["/r/.claude/worktrees/a/apps/web"] }).reason,
    "in use (a process works there)",
  );
  assertEquals(
    decide(base, { ...ctx, busy: ["/r/.claude/worktrees/ab"] }).decision,
    "remove",
    "a sibling's process is not this one's",
  );
});

// ── add (ISOLATE) ───────────────────────────────────────────────────────────

Deno.test("add creates a claimed, seeded, locked workspace under the main worktree and prints the claim", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  assertEquals(
    (await defaultRunner("git", [
      "config",
      "--get",
      "extensions.worktreeConfig",
    ], { cwd: f.main })).code,
    1,
    "a real clone starts without the extension",
  );
  const out = await add(env, {
    id: "MESITA-7",
    slug: "seven",
    footprint: "scripts/",
  });
  assertEquals(
    await git(f.main, "config", "--get", "extensions.worktreeConfig"),
    "true",
    "add turns the extension on, or the claim step is fatal",
  );
  const path = join(platformDirOf(f.main, "claude-code"), "MESITA-7-seven");
  assertEquals(
    await git(path, "rev-parse", "--abbrev-ref", "HEAD"),
    "claude/MESITA-7-seven",
  );
  assertEquals(
    await Deno.readTextFile(join(path, "apps/web/.env.local")),
    "SECRET=1\n",
  );
  assertEquals(
    await git(path, "config", "--worktree", "--get", "mesita.issue"),
    "MESITA-7",
  );
  assertEquals(
    await git(path, "config", "--worktree", "--get", "mesita.host"),
    "t3st",
  );
  assertEquals(
    (await defaultRunner("git", [
      "config",
      "--worktree",
      "--get",
      "mesita.claimedAt",
    ], { cwd: path })).code,
    1,
    "the claim time lives in the lock reason, never a second copy",
  );
  const list = parseWorktreeList(
    await git(f.main, "worktree", "list", "--porcelain", "-z"),
  );
  const row = list.find((r) => r.path.endsWith("MESITA-7-seven"))!;
  assert(row.locked && parseLock(row.lockReason).ours);
  const text = out.join("\n");
  assertStringIncludes(
    text,
    "claimed platform=claude-code host=t3st branch=claude/MESITA-7-seven worktree=worktrees/claude-code/MESITA-7-seven footprint=scripts/",
  );
  assertStringIncludes(text, "seeded 1 file(s)");
  assertStringIncludes(
    text,
    "ok: workspace",
    "the claim is verified through the gate (I-9)",
  );
  assertStringIncludes(
    text,
    ", or cd ",
    "the enter step names a plain cd, not only EnterWorktree",
  );
  await assertRejects(() => add(env, { id: "bad" }), WtError, "INVALID ID");
  // Any well-formed token is a platform now (agent/ prefix); only an ill-formed one is refused.
  await assertRejects(
    () => add(env, { id: "MESITA-8", platform: "VIM!" }),
    WtError,
    "INVALID PLATFORM",
  );
});

Deno.test("seedFrom never overwrites a file the target tracks", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const target = join(f.tmp, "target");
  await git(f.tmp, "init", "-q", "-b", "main", target);
  await write(join(target, "apps/web/.env.local"), "TRACKED=1\n");
  await git(target, "add", "-f", "-A");
  await git(target, "commit", "-q", "-m", "t");
  await write(join(f.main, "apps/web/.env.other"), "X=1\n");
  await write(
    join(f.main, ".worktreeinclude"),
    "apps/*/.env.local\napps/*/.env.other\n",
  );
  await write(
    join(f.main, ".gitignore"),
    ".env.local\n.env.other\n.claude/worktrees/\n",
  );
  const seed = await seedFrom(env, f.main, target);
  assertEquals(seed.copied, 1);
  assertEquals(
    await Deno.readTextFile(join(target, "apps/web/.env.local")),
    "TRACKED=1\n",
  );
  assertEquals(
    await git(target, "diff", "--stat"),
    "",
    "the tracked file is untouched",
  );
});

Deno.test("ensureWorktreeConfig is idempotent and carries core.worktree into the main worktree's own file", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  await git(f.main, "config", "core.worktree", f.main);
  assertEquals(await ensureWorktreeConfig(env, f.main), true);
  assertEquals(await ensureWorktreeConfig(env, f.main), false);
  assertEquals(
    await git(f.main, "config", "--get", "extensions.worktreeConfig"),
    "true",
  );
  assertEquals(
    (await defaultRunner(
      "git",
      ["config", "--local", "--get", "core.worktree"],
      { cwd: f.main },
    )).code,
    1,
    "moved out of the shared file",
  );
  assertEquals(
    await git(f.main, "config", "--worktree", "--get", "core.worktree"),
    f.main,
  );
});

Deno.test("add resumes the live workspace an issue already has, under any slug, and never doubles it", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  await add(env, { id: "MESITA-7", slug: "seven", footprint: "apps/web/" });
  const again = (await add(env, { id: "MESITA-7", slug: "other" })).join("\n");
  assertStringIncludes(
    again,
    "resumed worktrees/claude-code/MESITA-7-seven on claude/MESITA-7-seven: MESITA-7 already has this workspace",
  );
  assertStringIncludes(
    again,
    "claimed platform=claude-code host=t3st branch=claude/MESITA-7-seven worktree=worktrees/claude-code/MESITA-7-seven footprint=apps/web/",
    "a resume keeps the claim's footprint",
  );
  const rows = parseWorktreeList(
    await git(f.main, "worktree", "list", "--porcelain", "-z"),
  );
  assertEquals(
    rows.filter((r) => r.branch?.includes("MESITA-7")).length,
    1,
    "one workspace per issue",
  );
  assertEquals(
    (await defaultRunner("git", [
      "rev-parse",
      "--verify",
      "--quiet",
      "refs/heads/claude/MESITA-7-other",
    ], { cwd: f.main })).code,
    1,
    "no second branch",
  );
  const lane = await rawWorktree(f, "lane", "claude/lane", { commit: false });
  await assertRejects(
    () => add(env, { id: "MESITA-7", adopt: lane.path }),
    WtError,
    "CLAIMED",
  );
  assertEquals(
    (await defaultRunner("git", [
      "config",
      "--worktree",
      "--get",
      "mesita.issue",
    ], { cwd: lane.path })).code,
    1,
    "the second path stays unclaimed",
  );
  const found = await findWorkspace(env, f.main, rows, "MESITA-7");
  assert(found?.path.endsWith("MESITA-7-seven"));
});

Deno.test("add re-attaches a loose branch that carries the id instead of cutting a second one", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const old = await rawWorktree(f, "old", "claude/MESITA-8-old");
  await git(f.main, "worktree", "remove", old.path);
  const out = (await add(env, { id: "MESITA-8", slug: "new" })).join("\n");
  assertStringIncludes(
    out,
    "re-attached branch claude/MESITA-8-old at worktrees/claude-code/MESITA-8-new",
  );
  assertStringIncludes(
    out,
    "branch=claude/MESITA-8-old worktree=worktrees/claude-code/MESITA-8-new",
  );
  const path = join(platformDirOf(f.main, "claude-code"), "MESITA-8-new");
  assertEquals(
    await git(path, "rev-parse", "HEAD"),
    old.tip,
    "the branch and its commits came back",
  );
  assertEquals(
    await git(path, "config", "--worktree", "--get", "mesita.issue"),
    "MESITA-8",
  );
  assertEquals(
    (await defaultRunner("git", [
      "rev-parse",
      "--verify",
      "--quiet",
      "refs/heads/claude/MESITA-8-new",
    ], { cwd: f.main })).code,
    1,
  );
});

Deno.test("adopt takes any registered worktree, even one outside the fleet dir, never the shared checkout", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const outsidePath = join(f.tmp, "outside-lane");
  await git(
    f.main,
    "worktree",
    "add",
    "-q",
    outsidePath,
    "-b",
    "agent/lane",
    "origin/main",
  );
  const out = (await add(env, {
    id: "MESITA-12",
    adopt: outsidePath,
    platform: "opencode",
  }))
    .join("\n");
  assertStringIncludes(
    out,
    "renamed branch agent/lane → agent/MESITA-12-lane",
  );
  // Outside the fleet dir the claim and the enter line print the absolute path, never ../outside-lane.
  assertStringIncludes(
    out,
    `claimed platform=opencode host=t3st branch=agent/MESITA-12-lane worktree=${outsidePath}`,
  );
  assertStringIncludes(out, `next: enter ${outsidePath} (`);
  assertEquals(
    await git(outsidePath, "config", "--worktree", "--get", "mesita.issue"),
    "MESITA-12",
  );
  assertEquals(
    await Deno.readTextFile(join(outsidePath, "apps/web/.env.local")),
    "SECRET=1\n",
    "seeded from .worktreeinclude like any workspace",
  );
  await assertRejects(
    () => add(env, { id: "MESITA-13", adopt: f.main }),
    WtError,
    "NOT ADOPTABLE",
  );
  await assertRejects(
    () => add(env, { id: "MESITA-13", adopt: join(f.tmp, "nowhere") }),
    WtError,
    "NOT ADOPTABLE",
  );
});

Deno.test("add anchors on the main worktree even when run from a linked worktree, and adopts an unclaimed one", async () => {
  const f = await makeFixture();
  const w = await rawWorktree(f, "lane", "claude/lane", { commit: false });
  const env = makeEnv(f, { cwd: w.path });
  await add(env, { id: "MESITA-9", slug: "nine" });
  const rows = parseWorktreeList(
    await git(f.main, "worktree", "list", "--porcelain", "-z"),
  );
  assert(
    rows.some((r) =>
      r.path.endsWith(join(FLEET_DIR, "claude-code", "MESITA-9-nine"))
    ),
  );
  assert(!rows.some((r) => r.path.includes("lane/.claude")));
  const adopted = await add(env, { id: "MESITA-10", adopt: w.path });
  assertStringIncludes(
    adopted.join("\n"),
    "renamed branch claude/lane → claude/MESITA-10-lane",
  );
  assertStringIncludes(
    adopted.join("\n"),
    "branch=claude/MESITA-10-lane worktree=worktrees/lane",
  );
  assertEquals(
    await git(w.path, "config", "--worktree", "--get", "mesita.issue"),
    "MESITA-10",
  );
  await assertRejects(
    () => add(env, { id: "MESITA-11", adopt: w.path }),
    WtError,
    "NOT A LOBBY",
  );
  await assertRejects(
    () => add(env, { id: "MESITA-11", adopt: f.main }),
    WtError,
    "NOT ADOPTABLE",
  );
  // The main worktree never claims locally, whatever branch someone parked it on.
  await git(f.main, "switch", "-q", "-c", "pato/MESITA-11-by-hand");
  await assertRejects(
    () => add(env, { id: "MESITA-11", adopt: f.main }),
    WtError,
    "NOT ADOPTABLE",
  );
  await git(f.main, "switch", "-q", "main");
});

// ── cloud: the clone is the workspace ───────────────────────────────────────

Deno.test("cloud: boot reads the clone instead of repairing it, add --adopt . claims the clone itself, a second issue is refused, resume finds it", async () => {
  const f = await makeFixture();
  const clone = await makeClone(f);
  const env = makeEnv(f, { cwd: clone, cloud: CLOUD });
  const before = (await boot(env)).join("\n");
  assertStringIncludes(
    before,
    "where: cloud clone on claude/some-task-abc123 with no claim",
  );
  assertStringIncludes(before, "fleet: none here");
  assertStringIncludes(before, "preflight: UNCLAIMED CLONE");
  const out = (await add(env, {
    id: "MESITA-30",
    slug: "audit",
    adopt: ".",
    footprint: "scripts/",
  })).join("\n");
  assertStringIncludes(
    out,
    "renamed branch claude/some-task-abc123 → claude/MESITA-30-audit",
  );
  assertStringIncludes(
    out,
    "claimed platform=claude-code-cloud host=t3st branch=claude/MESITA-30-audit worktree=cloud:cse_01TEST footprint=scripts/",
  );
  assertStringIncludes(out, "ok: cloud clone");
  assertStringIncludes(out, "this clone is the workspace");
  assert(!out.includes("EnterWorktree"), "no nested worktree in the cloud");
  assertEquals(
    await git(clone, "config", "--worktree", "--get", "mesita.issue"),
    "MESITA-30",
  );
  assertEquals(
    await git(clone, "config", "--worktree", "--get", "mesita.session"),
    "cse_01TEST",
  );
  assertEquals(
    parseWorktreeList(await git(clone, "worktree", "list", "--porcelain", "-z"))
      .length,
    1,
    "the clone stays a single worktree",
  );
  const after = (await boot(env)).join("\n");
  assertStringIncludes(
    after,
    "claimed by MESITA-30 (session cse_01TEST): resume it",
  );
  await assertRejects(
    () => add(env, { id: "MESITA-31", slug: "second", adopt: "." }),
    WtError,
    "NOT A LOBBY",
  );
  assertEquals(
    await git(clone, "config", "--worktree", "--get", "mesita.issue"),
    "MESITA-30",
    "the second issue changed nothing",
  );
  const resumed = (await add(env, { id: "MESITA-30", slug: "whatever" })).join(
    "\n",
  );
  assertStringIncludes(
    resumed,
    "resumed . on claude/MESITA-30-audit: MESITA-30 already has this workspace",
  );
  await assertRejects(
    () => repairLobby(env, clone, { apply: true }),
    WtError,
    "NO LOBBY",
  );
  await assertRejects(() => sweep(env, { apply: false }), WtError, "NO LOBBY");
});

Deno.test("cloud: a harness branch that already names the issue is kept; a clone on main is the shared checkout; local sessions never claim the main worktree", async () => {
  const f = await makeFixture();
  const named = await makeClone(f, "claude/MESITA-40-from-the-title-1a2b3c");
  const env = makeEnv(f, {
    cwd: named,
    cloud: { platform: "claude-code-cloud", session: null },
  });
  const out = (await add(env, { id: "MESITA-40", adopt: "." })).join("\n");
  assert(!out.includes("renamed branch"), "the id is already in the name");
  assertStringIncludes(
    out,
    "branch=claude/MESITA-40-from-the-title-1a2b3c worktree=cloud:clone",
  );
  const onMain = await makeClone(f, "main");
  await assertRejects(
    () =>
      add(makeEnv(f, { cwd: onMain, cloud: CLOUD }), {
        id: "MESITA-41",
        adopt: ".",
      }),
    WtError,
    "NOT ADOPTABLE",
  );
  const local = await makeClone(f, "claude/hand-made");
  await assertRejects(
    () => add(makeEnv(f, { cwd: local }), { id: "MESITA-42", adopt: "." }),
    WtError,
    "NOT ADOPTABLE",
  );
  assertEquals(
    cloudFromEnv((k) =>
      ({ CLAUDE_CODE_REMOTE: "true", CLAUDE_CODE_REMOTE_SESSION_ID: "cse_9" })[
        k
      ]
    ),
    { platform: "claude-code-cloud", session: "cse_9" },
  );
  assertEquals(cloudFromEnv(() => undefined), null);
  assert(isCloudPlatform("opencode-cloud") && !isCloudPlatform("opencode"));
});

// ── the write gate (scripts/preflight.sh) ───────────────────────────────────

Deno.test("preflight refuses the shared checkout and an unclaimed worktree, passes a claimed one, and catches a branch switch inside it", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const shared = await preflight(env, f.main);
  assert(!shared.ok);
  assertStringIncludes(shared.line, "SHARED CHECKOUT");
  assertStringIncludes(shared.line, "non-code work needs no workspace");
  const lane = await rawWorktree(f, "launch", "claude/launch-1a2b3c", {
    commit: false,
  });
  const unclaimed = await preflight(env, lane.path);
  assert(!unclaimed.ok);
  assertStringIncludes(
    unclaimed.line,
    `UNCLAIMED WORKTREE: ${lane.path} on claude/launch-1a2b3c`,
  );
  assertStringIncludes(unclaimed.line, `--adopt ${lane.path}`);
  await add(env, { id: "MESITA-50", adopt: lane.path });
  const claimed = await preflight(
    env,
    join(lane.path, "apps", "not-yet-there.ts"),
  );
  assert(claimed.ok, claimed.line);
  assertStringIncludes(
    claimed.line,
    `ok: workspace ${lane.path} claimed by MESITA-50 on claude/MESITA-50-launch-1a2b3c`,
  );
  await git(lane.path, "switch", "-q", "-c", "claude/MESITA-51-second");
  const switched = await preflight(env, lane.path);
  assert(!switched.ok);
  assertStringIncludes(switched.line, "CLAIM MISMATCH");
  assertStringIncludes(
    switched.line,
    "claimed by MESITA-50 but sits on claude/MESITA-51-second",
  );
  assertStringIncludes(switched.line, "git switch claude/MESITA-50-");
  // The way home is never refused (MESITA-6813); any other write here still is.
  const bash = (command: string) =>
    claudeHook({ tool_name: "Bash", cwd: lane.path, tool_input: { command } });
  assertEquals(
    (await bash("git switch claude/MESITA-50-launch-1a2b3c")).code,
    0,
  );
  assertEquals((await bash("git switch claude/MESITA-5-x")).code, 2);
  assertEquals((await bash("git commit -m x")).code, 2);
  const outside = await preflight(env, f.tmp);
  assert(outside.ok && outside.line.includes("outside any git checkout"));
});

Deno.test("the pre-commit hook add installs refuses a commit in the shared checkout and lets the claimed workspace commit", async () => {
  const f = await makeFixture();
  // The hook runs the committing checkout's own copy of the gate, so the fixture tracks one, like every real branch.
  await commitFile(
    f.main,
    "scripts/preflight.sh",
    await Deno.readTextFile(PREFLIGHT_SH),
    "track the gate",
  );
  await git(f.main, "push", "-q", "origin", "main");
  const env = makeEnv(f);
  await add(env, { id: "MESITA-60", slug: "sixty" });
  const hook = await Deno.readTextFile(
    join(f.main, ".git", "hooks", "pre-commit"),
  );
  assertStringIncludes(hook, "mesita preflight");
  assert(
    !hook.includes(PREFLIGHT_SH),
    "the hook names no absolute path: a removed checkout's copy is never run",
  );
  const lobby = await gatedCommit(f.main, "lobby.txt", "work in the lobby");
  assertEquals(lobby.code, 1);
  assertStringIncludes(lobby.stderr, "PREFLIGHT REFUSED commit");
  assertStringIncludes(lobby.stderr, "SHARED CHECKOUT");
  await git(f.main, "reset", "-q");
  const ws = await gatedCommit(
    join(platformDirOf(f.main, "claude-code"), "MESITA-60-sixty"),
    "ok.txt",
    "work in the workspace",
  );
  assertEquals(ws.code, 0, ws.stderr);
  const foreign = await rawWorktree(f, "foreign", "claude/foreign-9f9f9f", {
    commit: false,
  });
  const unclaimed = await gatedCommit(
    foreign.path,
    "x.txt",
    "work in an unclaimed worktree",
  );
  assertEquals(unclaimed.code, 1);
  assertStringIncludes(unclaimed.stderr, "UNCLAIMED WORKTREE");
});

Deno.test("the Claude Code hook refuses Edit/Write in the shared checkout and in an unclaimed worktree, allows a claimed workspace and paths outside the fleet", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const refused = await claudeHook({
    cwd: f.main,
    tool_name: "Edit",
    tool_input: { file_path: join(f.main, "CLAUDE.md") },
  });
  assertEquals(
    refused.code,
    2,
    "exit 2 is the harness's unconditional refusal",
  );
  assertStringIncludes(refused.stderr, "PREFLIGHT REFUSED Edit");
  assertStringIncludes(refused.stderr, "SHARED CHECKOUT");
  const lane = await rawWorktree(f, "lane", "claude/lane-abc", {
    commit: false,
  });
  const unclaimed = await claudeHook({
    cwd: lane.path,
    tool_name: "Write",
    tool_input: { file_path: "apps/new.ts" },
  });
  assertEquals(unclaimed.code, 2);
  assertStringIncludes(unclaimed.stderr, "UNCLAIMED WORKTREE");
  await add(env, { id: "MESITA-70", adopt: lane.path });
  const allowed = await claudeHook({
    cwd: lane.path,
    tool_name: "Write",
    tool_input: { file_path: "apps/new.ts" },
  });
  assertEquals(allowed.code, 0, allowed.stderr);
  // A launch dir stays the project dir after EnterWorktree; cwd follows the worktree. An absolute path into the lobby is still the lobby.
  const escape = await claudeHook({
    cwd: lane.path,
    tool_name: "Edit",
    tool_input: { file_path: join(f.main, "README") },
  }, { CLAUDE_PROJECT_DIR: f.main });
  assertEquals(escape.code, 2);
  const scratch = await claudeHook({
    cwd: f.main,
    tool_name: "Write",
    tool_input: { file_path: join(f.tmp, "scratch", "notes.md") },
  });
  assertEquals(
    scratch.code,
    0,
    "outside any git checkout is not a repository write",
  );
  const other = join(f.tmp, "other-repo");
  await git(f.tmp, "init", "-q", other);
  const foreign = await claudeHook({
    cwd: other,
    tool_name: "Write",
    tool_input: { file_path: join(other, "a.txt") },
  }, { CLAUDE_PROJECT_DIR: f.main });
  assertEquals(foreign.code, 0, "another repository is not this fleet's law");
  const notebook = await claudeHook({
    cwd: f.main,
    tool_name: "NotebookEdit",
    tool_input: { notebook_path: join(f.main, "n.ipynb") },
  });
  assertEquals(notebook.code, 2);
});

Deno.test("the Claude Code hook on a cloud clone: refused until the clone is claimed, then allowed", async () => {
  const f = await makeFixture();
  const clone = await makeClone(f);
  const refused = await claudeHook({
    cwd: clone,
    tool_name: "Write",
    tool_input: { file_path: join(clone, "x.ts") },
  }, { CLAUDE_CODE_REMOTE: "true" });
  assertEquals(refused.code, 2);
  assertStringIncludes(refused.stderr, "UNCLAIMED CLONE");
  assertStringIncludes(refused.stderr, "deno task start MESITA-<id> <slug>");
  await add(makeEnv(f, { cwd: clone, cloud: CLOUD }), {
    id: "MESITA-80",
    slug: "cloud",
    adopt: ".",
  });
  const allowed = await claudeHook({
    cwd: clone,
    tool_name: "Write",
    tool_input: { file_path: join(clone, "x.ts") },
  }, { CLAUDE_CODE_REMOTE: "true" });
  assertEquals(allowed.code, 0, allowed.stderr);
});

Deno.test("the Claude Code hook reads its payload with jq, deno or python3, and with none refuses a named file instead of judging the cwd", async () => {
  const f = await makeFixture();
  await add(makeEnv(f), { id: "MESITA-71", slug: "readers" });
  const ws = await Deno.realPath(
    join(platformDirOf(f.main, "claude-code"), "MESITA-71-readers"),
  );
  const intoLobby = {
    cwd: ws,
    tool_name: "Edit",
    tool_input: { file_path: join(f.main, "README") },
  };
  const intoWorkspace = {
    cwd: ws,
    tool_name: "Write",
    tool_input: { file_path: join(ws, "apps", "new.ts") },
  };
  let readers = 0;
  for (const reader of ["jq", "deno", "python3"] as const) {
    const path = await gatePath(f.tmp, reader);
    if (!path) continue; // this host lacks the reader; the next one still runs
    readers++;
    const lobby = await claudeHook(intoLobby, {}, { cwd: ws, path });
    assertEquals(lobby.code, 2, `${reader}: ${lobby.stderr}`);
    assertStringIncludes(lobby.stderr, "SHARED CHECKOUT", reader);
    const own = await claudeHook(intoWorkspace, {}, { cwd: ws, path });
    assertEquals(own.code, 0, `${reader}: ${own.stderr}`);
  }
  assert(readers > 0, "no JSON reader on this host, so no reader path ran");
  // No reader: the hook runs from a claimed workspace, so judging the cwd would let the lobby write through.
  const none = (await gatePath(f.tmp))!;
  const blind = await claudeHook(intoLobby, {}, { cwd: ws, path: none });
  assertEquals(blind.code, 2, blind.stderr);
  assertStringIncludes(
    blind.stderr,
    "the payload names a file this host could not read",
  );
  assertStringIncludes(
    blind.stderr,
    "preflight: cannot read the tool payload (no jq, no deno): brew install jq / apt-get install -y jq, or npm install -g deno@2.9.1",
  );
  assertEquals(
    (await claudeHook(intoWorkspace, {}, { cwd: ws, path: none })).code,
    2,
    "unread, even a workspace write is refused: its file is unknown",
  );
  const started = await gate("session-start", "", { MESITA_CLOUD: "0" }, {
    cwd: ws,
    path: none,
  });
  assertStringIncludes(
    started.stdout,
    "preflight: NO JSON READER: no jq, no deno, no python3 on this host",
  );
  assertStringIncludes(
    started.stdout,
    `ok: workspace ${ws} claimed by MESITA-71`,
    "the warning does not replace the verdict",
  );
  // A reader that deno is not (session-start would run deno task redeye --auto in the fixture).
  const quiet = await gatePath(f.tmp, "jq") ?? await gatePath(f.tmp, "python3");
  if (quiet) {
    assert(
      !(await gate("session-start", "", { MESITA_CLOUD: "0" }, {
        cwd: ws,
        path: quiet,
      })).stdout.includes("NO JSON READER"),
    );
  }
});

Deno.test("the gate refuses an Expo cloud build everywhere, and a local build, an update or a submit Pato did not ask for (MESITA-8221)", async () => {
  const f = await makeFixture();
  const run = (command: string, cloud = "0") =>
    claudeHook(
      { cwd: f.tmp, tool_name: "Bash", tool_input: { command } },
      { MESITA_CLOUD: cloud },
      { cwd: f.tmp },
    );
  const asked = "PATO_ASKED=MESITA-1 ";
  for (
    const command of [
      "eas build -p ios --profile preview --auto-submit",
      `${asked}pnpm dlx eas-cli@27.11.0 build --platform ios --json`,
      `cd apps/mobile/consumer && ${asked}npx eas-cli build`,
      `${asked}eas build --local -p ios && ${asked}eas build -p android`,
      `${asked}./node_modules/.bin/eas workflow:run .eas/workflows/x.yml`,
      "eas build --local -p ios",
      "eas submit -p ios --latest",
      "pnpm dlx eas-cli@27.11.0 update --channel preview; echo done",
      "eas update:republish --group x",
      "bash -c 'eas update --channel preview'",
      "eas \\\n  update --channel preview",
    ]
  ) {
    const ran = await run(command);
    assertEquals(ran.code, 2, command);
    assertStringIncludes(ran.stderr, "EXPO", command);
  }
  for (
    const command of [
      `${asked}eas build --local -p ios --profile preview`,
      `${asked}pnpm dlx eas-cli@27.11.0 submit -p ios --path app.ipa`,
      `cd apps && ${asked}eas update --channel preview`,
      "pnpm dlx eas-cli@27.11.0 build:list --limit 1 --json",
      "eas update:list --branch preview",
      "grep -rn 'eas build' docs",
      "gh pr view 1 --json body # eas build",
      "ls apps/mobile/consumer/.eas build",
    ]
  ) {
    const ran = await run(command);
    assertEquals(ran.code, 0, `${command}: ${ran.stderr}`);
  }
  // A cloud clone is not his Mac, asked or not.
  assertEquals((await run(`${asked}eas build --local -p ios`, "1")).code, 2);
  // The connector, whatever id it is mounted under: the configured matcher reaches it and the gate refuses it.
  const settings = JSON.parse(
    await Deno.readTextFile(
      join(PREFLIGHT_SH, "..", "..", ".claude/settings.json"),
    ),
  );
  const matcher = new RegExp(`^(?:${settings.hooks.PreToolUse[0].matcher})$`);
  for (const verb of ["build_run", "build_submit", "workflow_run"]) {
    const tool_name = `mcp__f3daaa34-1__${verb}`;
    assert(matcher.test(tool_name), tool_name);
    const ran = await claudeHook({ cwd: f.tmp, tool_name, tool_input: {} });
    assertEquals(ran.code, 2, tool_name);
  }
  assert(!matcher.test("mcp__f3daaa34-1__build_list"));
});

Deno.test("the hook commands the configs spell find the gate from the checkout when the project dir is unset, stale or another repository, and refuse the call when there is no gate to run", async () => {
  const f = await makeFixture();
  // The commands run a checkout's own copy of the gate, so the fixture tracks one, like every real branch.
  await commitFile(
    f.main,
    "scripts/preflight.sh",
    await Deno.readTextFile(PREFLIGHT_SH),
    "track the gate",
  );
  const stale = join(f.tmp, "first-folder");
  await Deno.mkdir(stale);
  const other = join(f.tmp, "other-repo");
  await git(f.tmp, "init", "-q", other);
  const read = (cwd: string) => ({
    cwd,
    tool_name: "Bash",
    tool_input: { command: "git status" },
  });
  const intoLobby = (cwd: string) => ({
    cwd,
    tool_name: "Write",
    tool_input: { file_path: join(f.main, "README") },
  });
  // Claude Code: a session that started in another folder keeps CLAUDE_PROJECT_DIR there. A project
  // dir that is another repository must not become the fleet, or the lobby write would pass as foreign.
  for (const projectDir of ["", stale, other]) {
    const ran = await configuredHook(
      ".claude/settings.json",
      read(f.main),
      f.main,
      projectDir,
    );
    assertEquals(ran.code, 0, `project dir '${projectDir}': ${ran.stderr}`);
    const refused = await configuredHook(
      ".claude/settings.json",
      intoLobby(f.main),
      f.main,
      projectDir,
    );
    assertEquals(
      refused.code,
      2,
      `project dir '${projectDir}': ${refused.stderr}`,
    );
    assertStringIncludes(refused.stderr, "SHARED CHECKOUT");
  }
  // A project dir that holds the gate still decides: the session's cwd in another repository changes nothing.
  const foreign = await configuredHook(
    ".claude/settings.json",
    {
      cwd: other,
      tool_name: "Write",
      tool_input: { file_path: join(other, "a.txt") },
    },
    other,
    f.main,
  );
  assertEquals(foreign.code, 0, foreign.stderr);
  const escape = await configuredHook(
    ".claude/settings.json",
    intoLobby(other),
    other,
    f.main,
  );
  assertEquals(escape.code, 2, escape.stderr);
  assertStringIncludes(escape.stderr, "SHARED CHECKOUT");
  // With CLAUDE_PROJECT_DIR unset the hook runs in the session's cwd, which may be a subdirectory of the checkout.
  const sub = join(f.main, "apps");
  assertEquals(
    (await configuredHook(".claude/settings.json", read(sub), sub)).code,
    0,
  );
  const fromSub = await configuredHook(
    ".claude/settings.json",
    intoLobby(sub),
    sub,
  );
  assertEquals(fromSub.code, 2, fromSub.stderr);
  assertStringIncludes(fromSub.stderr, "SHARED CHECKOUT");
  // No gate anywhere: nothing can judge the call, so nothing passes, not even a read.
  const blind = await configuredHook(
    ".claude/settings.json",
    read(f.tmp),
    f.tmp,
    stale,
  );
  assertEquals(blind.code, 2, blind.stderr);
  assertStringIncludes(
    blind.stderr,
    "PREFLIGHT REFUSED: no scripts/preflight.sh",
  );
});

Deno.test("a shell write is refused outside a claimed workspace, and a read is not", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const lane = await rawWorktree(f, "lane", "claude/lane-sh", {
    commit: false,
  });
  await add(env, { id: "MESITA-73", adopt: lane.path });
  const bash = (cwd: string, command: string) =>
    claudeHook({ cwd, tool_name: "Bash", tool_input: { command } });
  assertEquals((await bash(f.main, "git status")).code, 0);
  assertEquals((await bash(f.main, "git status 2>/dev/null")).code, 0);
  assertEquals((await bash(f.main, "ls -la")).code, 0);
  assertEquals(
    (await bash(f.main, "deno task worktree add MESITA-1 slug")).code,
    0,
  );
  assertEquals(
    (await bash(f.main, 'echo "git commit"')).code,
    0,
    "a quoted mention is not a command",
  );
  const redir = await bash(f.main, "echo hi > apps/x.ts");
  assertEquals(redir.code, 2, redir.stderr);
  assertStringIncludes(redir.stderr, "SHARED CHECKOUT");
  const sed = await bash(f.main, "sed -i 's/a/b/' CLAUDE.md");
  assertEquals(sed.code, 2, sed.stderr);
  const py = await bash(
    f.main,
    `python3 -c 'open("apps/x.ts","w").write("x")'`,
  );
  assertEquals(py.code, 2, py.stderr);
  const escape = await bash(lane.path, `sed -i 's/a/b/' ${f.main}/CLAUDE.md`);
  assertEquals(escape.code, 2, escape.stderr);
  assertStringIncludes(escape.stderr, "SHARED CHECKOUT");
  assertEquals((await bash(lane.path, "echo hi > apps/x.ts")).code, 0);
  assertEquals(
    (await bash(f.main, `echo hi > ${f.tmp}/scratch.txt`)).code,
    0,
    "a write outside the repo is not this law",
  );
});

Deno.test("quoted text, a heredoc body and a comment are not a write; the real write beside each one is still refused", async () => {
  const f = await makeFixture();
  await add(makeEnv(f), { id: "MESITA-74", slug: "quoted" });
  const ws = await Deno.realPath(
    join(platformDirOf(f.main, "claude-code"), "MESITA-74-quoted"),
  );
  const run = (cwd: string, command: string) =>
    claudeHook({ cwd, tool_name: "Bash", tool_input: { command } });
  const passes = async (cwd: string, command: string, why: string) => {
    const r = await run(cwd, command);
    assertEquals(r.code, 0, `${why}\n${command}\n${r.stderr}`);
  };
  const refused = async (cwd: string, command: string, why: string) => {
    const r = await run(cwd, command);
    assertEquals(r.code, 2, `${why}\n${command}`);
    assertStringIncludes(r.stderr, "SHARED CHECKOUT", why);
  };
  const message =
    "Title\n\nreads a > b and x >> y, not a write\n\nCo-Authored-By: An Agent <agent@example.com>";

  // A quoted message on several lines, with > and < in it.
  await passes(
    ws,
    `git commit -m "${message}"`,
    "a multi-line message, from the workspace",
  );
  await passes(
    f.main,
    `git -C ${ws} commit -m "${message}"`,
    "a multi-line message, from the lobby into the workspace",
  );
  await passes(
    f.main,
    `cd ${ws} && git commit -m '${message}'`,
    "single quotes, after cd",
  );
  await passes(
    f.main,
    `cd ${ws} && git commit -m "it's \\"quoted\\" > here\nand > there"`,
    "an escaped quote does not end the string",
  );
  await refused(
    f.main,
    `git commit -m "${message}"`,
    "the same commit in the lobby is a real write",
  );
  await refused(
    f.main,
    `git -C ${ws} commit -m "${message}" && echo done > apps/x.ts`,
    "a redirect after a multi-line quoted string",
  );
  await refused(
    ws,
    `git commit -m "${message}"; echo done > ${f.main}/apps/x.ts`,
    "a redirect into the lobby after a quoted string, from the workspace",
  );
  await refused(
    f.main,
    `echo "one\ntwo" > apps/x.ts`,
    "a multi-line string redirected into the lobby",
  );
  await refused(
    f.main,
    `echo hi > "apps/x.ts"`,
    "a quoted redirect target is still the target",
  );
  await refused(
    ws,
    `echo hi > "${f.main}/apps/x.ts"`,
    "a quoted absolute redirect target",
  );

  // A heredoc body is data, whatever it holds.
  const body =
    "/**\n * The gate's own doc: a > b, Promise<void>, x => y\n */\nexport const a = 1 > 0;";
  await passes(
    f.main,
    `cat > ${ws}/a.ts <<'EOF'\n${body}\nEOF`,
    "a quoted heredoc written into the workspace",
  );
  await passes(
    f.main,
    `cat <<"EOF" > ${ws}/a.ts\n${body}\nEOF`,
    "the redirect after the heredoc word",
  );
  await passes(
    f.main,
    `cd ${ws} && git commit -m "$(cat <<'EOF'\n${message}\nEOF\n)"`,
    "a message through $(cat <<'EOF')",
  );
  await passes(
    f.main,
    `git -C ${ws} commit -F - <<EOF\n${message}\nEOF`,
    "an unquoted heredoc body is data too",
  );
  await passes(
    f.main,
    `cat <<'EOF'\n${body}\nEOF`,
    "a heredoc that writes nowhere is a read",
  );
  await refused(
    f.main,
    `cat > ${f.main}/a.ts <<'EOF'\n${body}\nEOF`,
    "a heredoc written into the lobby",
  );
  await refused(
    f.main,
    `cat > a.ts <<'EOF'\n${body}\nEOF`,
    "a heredoc written to a relative path in the lobby",
  );
  await refused(
    f.main,
    `cat <<'EOF'\n${body}\nEOF\necho hi > apps/x.ts`,
    "a redirect after the heredoc ends",
  );
  await refused(
    f.main,
    `cat <<-'EOF' | tee apps/x.ts\n\t${body}\n\tEOF`,
    "tee fed by a heredoc",
  );
  await refused(
    f.main,
    `git -C ${ws} commit -F - <<EOF\n$(echo hi > apps/x.ts)\nEOF`,
    "a $(…) inside an unquoted heredoc body runs",
  );
  await refused(
    f.main,
    `git -C ${ws} commit -m "$(echo hi > apps/x.ts)"`,
    "a $(…) inside double quotes runs",
  );
  await refused(
    f.main,
    `bash <<'EOF'\necho hi > apps/x.ts\nEOF`,
    "a heredoc fed to a shell is a script",
  );
  await refused(
    f.main,
    `bash -c '\necho hi > apps/x.ts\n'`,
    "a string handed to bash -c is a script",
  );
  await refused(f.main, `bash -c 'echo hi > apps/x.ts'`, "bash -c on one line");
  await refused(
    ws,
    `/bin/bash <<'EOF'\ntouch ${f.main}/apps/x.ts\nEOF`,
    "a shell called by its path",
  );
  await refused(
    ws,
    `env bash <<'EOF'\necho hi > ${f.main}/apps/x.ts\nEOF`,
    "a shell behind env",
  );
  await refused(
    ws,
    `timeout 60 bash <<'EOF'\nrm -rf ${f.main}/apps\nEOF`,
    "a shell behind timeout",
  );
  await refused(
    ws,
    `sudo -u nobody bash <<'EOF'\ntouch ${f.main}/apps/x.ts\nEOF`,
    "a shell behind sudo with options",
  );
  await refused(
    ws,
    `/bin/bash -c '\ntouch ${f.main}/apps/x.ts\n'`,
    "a -c string after a shell's path",
  );
  await refused(
    ws,
    `nohup . <<'EOF'\ntouch ${f.main}/apps/x.ts\nEOF`,
    "a dot behind a wrapper",
  );
  await refused(
    f.main,
    `echo $((1<<2))\necho hi > apps/x.ts\n2`,
    "a shift in $(( )) opens no heredoc",
  );
  await refused(
    f.main,
    `# don't stop reading here\necho hi > apps/x.ts`,
    "an apostrophe in a comment opens no quote",
  );
  await refused(
    f.main,
    `echo it\\'s; echo hi > apps/x.ts`,
    "an escaped apostrophe opens no quote",
  );

  // A command that does not write, with > in its text.
  await passes(
    f.main,
    `gh pr merge 12 --squash --body "Closes MESITA-74\n\nCo-Authored-By: An Agent <agent@example.com>" 2>&1`,
    "gh pr merge with an address in its body",
  );
  await passes(
    f.main,
    `cd ${ws} && gh pr merge 12 --squash --subject 'a > b' 2>&1 | tail -5`,
    "gh pr merge after cd",
  );
  await passes(
    f.main,
    `grep -rn "/**" scripts | head -3`,
    "a JSDoc opener in a search",
  );

  // A path from ~, $HOME or $TMPDIR is outside the lobby.
  await passes(f.main, `mkdir -p ~/tmp/x`, "mkdir under ~");
  await passes(f.main, `rm -rf $TMPDIR/x`, "rm under $TMPDIR");
  await passes(f.main, `echo hi > "$HOME/x"`, "a quoted redirect under $HOME");
  await passes(
    f.main,
    `echo hi > "\${TMPDIR}x"`,
    "a quoted redirect under \${TMPDIR}",
  );

  // sed -n is a read, even on a path that holds -…i.
  await passes(
    f.main,
    `sed -n '1,5p' ${f.main}/mesita-monorepo/scripts/a-file.txt`,
    "sed -n on a path with -…i",
  );
  await passes(
    f.main,
    `sed -n 1,5p scripts/pre-flight.sh`,
    "sed -n on a relative path with -…i",
  );
  await refused(
    f.main,
    `sed -E -i.bak 's/a/b/' CLAUDE.md`,
    "sed -i with a suffix",
  );
  await refused(
    f.main,
    `sed -n -i 's/a/b/' CLAUDE.md`,
    "sed -i after another option",
  );
  await refused(f.main, `sed --in-place 's/a/b/' CLAUDE.md`, "sed --in-place");
  await refused(f.main, `perl -pi -e 's/a/b/' CLAUDE.md`, "perl -pi");

  // A relative target is judged where the command's own leading cd puts it.
  await passes(
    f.main,
    `cd ${ws} && echo hi > apps/x.ts`,
    "cd into the workspace, then a relative redirect",
  );
  await passes(
    f.main,
    `cd "${ws}" && git commit -m x`,
    "a quoted cd, then a commit",
  );
  await passes(
    f.main,
    `cd ${ws} && printf '%s\\n' "/** doc */" > doc.ts`,
    "a JSDoc opener written after cd",
  );
  await refused(
    f.main,
    `printf '%s\\n' "/** doc */" > doc.ts`,
    "the same write without the cd",
  );
  await refused(
    ws,
    `cd ${f.main} && echo hi > x.ts`,
    "cd into the lobby from the workspace",
  );
  await refused(
    ws,
    `cd ${relative(ws, f.main)} && git add x.ts`,
    "a relative cd into the lobby",
  );
  await refused(
    f.main,
    `cd ${ws} && cd ${f.main} && echo hi > x.ts`,
    "cd in, then back out",
  );
  await refused(
    f.main,
    `cd ${ws} && true && cd - && echo hi > x.ts`,
    "a later cd makes the place unknown",
  );
  await refused(
    f.main,
    `(cd ${ws}) && echo hi > x.ts`,
    "a cd in a subshell moves nothing",
  );
  await refused(
    f.main,
    `cd ${ws} || echo hi > x.ts`,
    "the branch that runs when cd fails",
  );
  await refused(
    f.main,
    `cd ${ws}/no-such-dir; echo hi > x.ts`,
    "a cd that fails leaves the command in the lobby",
  );
});

Deno.test("the gate judges the real target: a relative path that climbs with .. and an unquoted ~, $HOME or ${HOME} into the lobby are refused", async () => {
  const f = await makeFixture();
  await add(makeEnv(f), { id: "MESITA-75", slug: "real-target" });
  const ws = await Deno.realPath(
    join(platformDirOf(f.main, "claude-code"), "MESITA-75-real-target"),
  );
  await Deno.mkdir(join(ws, "apps"), { recursive: true });
  // HOME and TMPDIR point into the fixture, so the lobby (f.tmp/main) sits under $HOME.
  const env = { HOME: f.tmp, TMPDIR: `${f.tmp}/` };
  const run = (cwd: string, command: string) =>
    claudeHook({ cwd, tool_name: "Bash", tool_input: { command } }, env);
  const passes = async (cwd: string, command: string, why: string) => {
    const r = await run(cwd, command);
    assertEquals(r.code, 0, `${why}\n${command}\n${r.stderr}`);
  };
  const refused = async (cwd: string, command: string, why: string) => {
    const r = await run(cwd, command);
    assertEquals(r.code, 2, `${why}\n${command}`);
    assertStringIncludes(r.stderr, "SHARED CHECKOUT", why);
  };
  const up = relative(ws, f.main);
  assert(up.startsWith(".."), up);

  // A relative path that climbs out of the workspace into the lobby.
  await refused(ws, `touch ${up}/x`, "touch through ..");
  await refused(ws, `rm -rf ${up}/apps`, "rm -rf through ..");
  await refused(ws, `git -C ${up} commit -m x`, "git -C through ..");
  await refused(ws, `echo hi > ${up}/x`, "a redirect through ..");
  await refused(
    ws,
    `cp a.ts --target-directory=${up}/apps`,
    "an option's value through ..",
  );
  await refused(ws, `touch apps/../${up}/x`, "a .. after a real directory");
  await refused(
    ws,
    `mkdir -p no-such/../${up}/apps/new`,
    "a .. out of a directory mkdir -p makes",
  );
  await refused(
    ws,
    `touch ${ws}/${up}/x`,
    "an absolute path that climbs with ..",
  );

  // An unquoted ~, $HOME or ${HOME} is where the shell puts it, not its tail.
  await refused(ws, `touch $HOME/main/x`, "an unquoted $HOME");
  await refused(ws, `touch \${HOME}/main/x`, "an unquoted ${HOME}");
  await refused(ws, `touch ~/main/x`, "an unquoted ~");
  await refused(ws, `echo hi >$HOME/main/x`, "a redirect glued to $HOME");
  await refused(ws, `git -C $HOME/main commit -m x`, "git -C $HOME");

  // Writes inside the workspace, outside the repository and to $TMPDIR still pass.
  await passes(ws, `touch apps/../x.ts`, "a .. that stays in the workspace");
  await passes(
    ws,
    `touch apps/x.ts && mv apps/x.ts ./apps/../y.ts`,
    "relative paths inside the workspace",
  );
  await passes(
    ws,
    `echo hi > ../scratch.txt`,
    "a .. out of the workspace into the fleet folder, outside the repository",
  );
  await passes(ws, `touch $TMPDIR/x \${TMPDIR}y`, "$TMPDIR");
  await passes(ws, `touch ~/x $HOME/y`, "$HOME outside the repository");
  await passes(
    f.main,
    `touch $HOME/main/../x`,
    "$HOME/main/.. climbs back out of the lobby",
  );
  await passes(
    f.main,
    `git -C $HOME/main/../${relative(f.tmp, ws)} commit -m x`,
    "a commit into the workspace spelled through $HOME and ..",
  );
  await passes(
    f.main,
    `git log HEAD..origin/main && git diff main...HEAD`,
    "a revision range is not a path",
  );
});

// ── classifyLanded (I-10) ───────────────────────────────────────────────────

Deno.test("classifyLanded: on-main, exact, ahead, tree-equal, merge-tree and unlanded", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const lane = await rawWorktree(f, "lane", "claude/lane", { commit: false });
  assertEquals(
    (await classifyLanded(env, f.main, lane.tip, "claude/lane")).landed,
    { kind: "on-main" },
  );

  const exact = await rawWorktree(f, "exact", "claude/exact");
  f.prsByOid.set(exact.tip, [{
    number: 1,
    merged: true,
    headRefOid: exact.tip,
  }]);
  assertEquals(
    (await classifyLanded(env, f.main, exact.tip, "claude/exact")).landed,
    { kind: "exact", pr: 1 },
  );

  const ahead = await rawWorktree(f, "ahead", "claude/ahead");
  f.prsByOid.set(ahead.tip, [{
    number: 2,
    merged: true,
    headRefOid: ahead.tip,
  }]);
  const aheadTip = await commitFile(
    ahead.path,
    "after.txt",
    "after\n",
    "after merge",
  );
  assertEquals(
    (await classifyLanded(env, f.main, aheadTip, "claude/ahead")).landed,
    { kind: "ahead", pr: 2, by: 1 },
  );

  const amended = await rawWorktree(f, "amended", "claude/amended");
  const tree = await git(f.main, "rev-parse", `${amended.tip}^{tree}`);
  const parent = await git(f.main, "rev-parse", `${amended.tip}^`);
  const twin = await git(
    f.main,
    "commit-tree",
    tree,
    "-p",
    parent,
    "-m",
    "the pushed head, later amended locally",
  );
  f.prsByHead.set("claude/amended", [{ number: 3, headRefOid: twin }]);
  assertEquals(
    (await classifyLanded(env, f.main, amended.tip, "claude/amended")).landed,
    { kind: "tree", pr: 3 },
  );

  const dup = await rawWorktree(f, "dup", "claude/dup");
  await commitFile(
    f.main,
    "dup.txt",
    "dup\n",
    "same change landed on main another way",
  );
  await git(f.main, "push", "-q", "origin", "main");
  assertEquals(
    (await classifyLanded(env, f.main, dup.tip, "claude/dup")).landed,
    { kind: "merge-tree" },
  );

  const fresh = await rawWorktree(f, "fresh", "claude/fresh");
  assertEquals(
    (await classifyLanded(env, f.main, fresh.tip, "claude/fresh")).landed,
    { kind: "unlanded" },
  );
});

Deno.test("classifyLanded aborts on a gh failure instead of guessing", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const w = await rawWorktree(f, "w", "claude/w");
  f.ghOverride = () => ({
    code: 4,
    stdout: "",
    stderr: "gh: To authenticate, run gh auth login",
  });
  await assertRejects(
    () => classifyLanded(env, f.main, w.tip, "claude/w"),
    GhError,
    "GH FAILED",
  );
});

// ── sweep ───────────────────────────────────────────────────────────────────

Deno.test("sweep dry-run changes nothing; --apply removes only landed, clean, unlocked workspaces and backs the branch up", async () => {
  const f = await makeFixture();
  const landed = await rawWorktree(f, "landed", "claude/landed");
  f.prsByOid.set(landed.tip, [{
    number: 5,
    merged: true,
    headRefOid: landed.tip,
  }]);
  const dirty = await rawWorktree(f, "dirty", "claude/dirty");
  f.prsByOid.set(dirty.tip, [{
    number: 6,
    merged: true,
    headRefOid: dirty.tip,
  }]);
  await write(join(dirty.path, "edit.txt"), "uncommitted\n");
  const locked = await rawWorktree(f, "locked", "claude/locked");
  f.prsByOid.set(locked.tip, [{
    number: 7,
    merged: true,
    headRefOid: locked.tip,
  }]);
  await git(
    f.main,
    "worktree",
    "lock",
    "--reason",
    "EnterWorktree session",
    locked.path,
  );
  const unlanded = await rawWorktree(f, "unlanded", "claude/unlanded");

  const dry = await sweep(makeEnv(f, { now: later(48) }), { apply: false });
  assertStringIncludes(dry.lines.join("\n"), "would remove worktrees/landed");
  assertStringIncludes(dry.lines.join("\n"), "dry run: nothing changed");
  assert(await Deno.stat(landed.path));

  // A merged PR needs no 24h lease (MESITA-6813): applied right away, it goes.
  const applied = await sweep(makeEnv(f), { apply: true });
  const text = applied.lines.join("\n");
  assertStringIncludes(text, "removed worktrees/landed");
  assertStringIncludes(
    text,
    "deleted branch claude/landed (backup refs/swept/",
  );
  await assertRejects(() => Deno.stat(landed.path));
  const swept = await git(
    f.main,
    "for-each-ref",
    "--format=%(refname)",
    "refs/swept/",
  );
  assertStringIncludes(swept, "/claude/landed");
  assert(await Deno.stat(dirty.path), "dirty kept");
  assert(await Deno.stat(locked.path), "locked by someone else kept");
  assert(await Deno.stat(unlanded.path), "unlanded kept");
  assertStringIncludes(text, "keep: unclean");
  assertStringIncludes(text, "keep: locked (not ours)");
  assertStringIncludes(text, "keep: unlanded");
  const again = await sweep(makeEnv(f, { now: later(48) }), { apply: true });
  assert(
    !again.lines.join("\n").includes("removed .claude"),
    "second run is a no-op",
  );
});

Deno.test("sweep deletes loose landed branches with a backup ref and keeps unlanded, ahead and backup/* branches", async () => {
  const f = await makeFixture();
  const landed = await rawWorktree(f, "l", "claude/loose-landed");
  f.prsByOid.set(landed.tip, [{
    number: 9,
    merged: true,
    headRefOid: landed.tip,
  }]);
  const open = await rawWorktree(f, "u", "claude/loose-unlanded");
  await git(f.main, "branch", "backup/keep-me", open.tip);
  for (const p of [landed.path, open.path]) {
    await git(f.main, "worktree", "remove", p);
  }
  const r = await sweep(makeEnv(f, { now: later(48) }), { apply: true });
  const text = r.lines.join("\n");
  assertStringIncludes(text, "claude/loose-landed | landed #9 | delete");
  assertStringIncludes(text, "claude/loose-unlanded | UNLANDED | keep");
  assertStringIncludes(text, "backup/keep-me | UNLANDED | keep");
  const heads = await git(
    f.main,
    "for-each-ref",
    "--format=%(refname:short)",
    "refs/heads/",
  );
  assert(!heads.includes("claude/loose-landed"));
  assert(
    heads.includes("claude/loose-unlanded") && heads.includes("backup/keep-me"),
  );
  assertStringIncludes(
    await git(f.main, "for-each-ref", "--format=%(refname)", "refs/swept/"),
    "/claude/loose-landed",
  );
});

Deno.test("sweep never removes its own cwd, even through a symlink, and deletes nothing when gh fails", async () => {
  const f = await makeFixture();
  const w = await rawWorktree(f, "home", "claude/home");
  f.prsByOid.set(w.tip, [{ number: 8, merged: true, headRefOid: w.tip }]);
  const link = join(f.tmp, "link-to-home");
  await Deno.symlink(w.path, link);
  const viaLink = await sweep(makeEnv(f, { cwd: link, now: later(48) }), {
    apply: true,
  });
  assertStringIncludes(viaLink.lines.join("\n"), "keep: own cwd");
  assert(await Deno.stat(w.path));
  f.ghOverride = () => ({
    code: 1,
    stdout: "",
    stderr: "HTTP 403: rate limit exceeded",
  });
  await assertRejects(
    () => sweep(makeEnv(f, { now: later(48) }), { apply: true }),
    GhError,
  );
  assert(await Deno.stat(w.path), "nothing deleted after a gh failure");
});

Deno.test("sweep refuses to prune when the repo looks moved, and prunes a single stale registration", async () => {
  const f = await makeFixture();
  const paths = [];
  for (const n of ["a", "b", "c", "d"]) {
    paths.push((await rawWorktree(f, n, `claude/${n}`)).path);
  }
  for (const p of paths) await Deno.remove(p, { recursive: true });
  await assertRejects(
    () => sweep(makeEnv(f, { now: later(48) }), { apply: true }),
    WtError,
    "REPO MOVED?",
  );
  await git(f.main, "worktree", "prune");
  const one = await rawWorktree(f, "e", "claude/e");
  await Deno.remove(one.path, { recursive: true });
  const r = await sweep(makeEnv(f, { now: later(48) }), { apply: true });
  assertStringIncludes(
    r.lines.join("\n"),
    "pruned stale registration worktrees/e",
  );
});

// ── remove (LEAVE) ──────────────────────────────────────────────────────────

Deno.test("remove refuses from inside the target, on ambiguity and on unlanded work; otherwise removes with a backup ref", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  await add(env, { id: "MESITA-20", slug: "twenty" });
  const path = join(platformDirOf(f.main, "claude-code"), "MESITA-20-twenty");
  const tip = await commitFile(path, "t.txt", "t\n", "twenty");
  await assertRejects(
    () => remove(makeEnv(f, { cwd: path }), "MESITA-20"),
    WtError,
    "INSIDE TARGET",
  );
  await assertRejects(() => remove(env, "MESITA-20"), WtError, "UNLANDED");
  f.prsByOid.set(tip, [{ number: 20, merged: true, headRefOid: tip }]);
  const other = await rawWorktree(f, "other", "claude/other", {
    commit: false,
  });
  await git(other.path, "config", "--worktree", "mesita.issue", "MESITA-20");
  await assertRejects(() => remove(env, "MESITA-20"), WtError, "AMBIGUOUS");
  await git(other.path, "config", "--worktree", "--unset", "mesita.issue");
  const out = await remove(env, "MESITA-20");
  assertStringIncludes(
    out.join("\n"),
    "removed worktrees/claude-code/MESITA-20-twenty",
  );
  assertStringIncludes(
    out.join("\n"),
    "deleted branch claude/MESITA-20-twenty (backup refs/swept/",
  );
  assertEquals(
    (await defaultRunner("git", [
      "rev-parse",
      "--verify",
      "--quiet",
      "refs/heads/claude/MESITA-20-twenty",
    ], { cwd: f.main })).code,
    1,
  );
  await assertRejects(() => remove(env, "MESITA-21"), WtError, "NO ISSUE");
});

// ── repair-lobby (I-4) ──────────────────────────────────────────────────────

Deno.test("repair-lobby resets a stranded shared checkout, saves edits under a named ref, backs up own commits, refuses unknown trees, and is idempotent", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  assertStringIncludes(
    (await repairLobby(env, f.main, { apply: true })).join("\n"),
    "holds no work of its own",
  );
  const w = await rawWorktree(f, "pusher", "claude/pusher");
  await git(w.path, "push", "-q", "origin", "HEAD:main");
  await git(f.main, "fetch", "-q", "origin", "main");
  const newer = await git(f.main, "rev-parse", "origin/main");
  await git(f.main, "update-ref", "refs/heads/main", newer); // the harness's ref-only move
  const status = await git(f.main, "status", "--porcelain");
  assert(
    status.includes("pusher.txt"),
    "the index now shows the reverse of the newer merge",
  );
  const dry = await repairLobby(env, f.main, { apply: false });
  assertStringIncludes(dry.join("\n"), "would reset");
  assert(
    (await git(f.main, "status", "--porcelain")).includes("pusher.txt"),
    "dry run touched nothing",
  );
  const fixed = await repairLobby(env, f.main, { apply: true });
  assertStringIncludes(
    fixed.join("\n"),
    "reset the shared checkout to origin/main",
  );
  assertEquals(await git(f.main, "status", "--porcelain"), "");
  assertEquals(await git(f.main, "rev-parse", "HEAD"), newer);

  await Deno.writeTextFile(join(f.main, "README"), "edited\n");
  await git(
    f.main,
    "update-ref",
    "refs/heads/main",
    await git(f.main, "rev-parse", "HEAD~1"),
  );
  const stashed = await repairLobby(env, f.main, { apply: true });
  assertStringIncludes(
    stashed.join("\n"),
    "LOBBY HAD EDITS: saved under refs/lobby-backup/",
  );
  assertStringIncludes(
    await git(f.main, "for-each-ref", "refs/lobby-backup/"),
    "refs/lobby-backup/",
  );
  assertEquals(
    await git(f.main, "stash", "list"),
    "",
    "the shared stash stack stays untouched",
  );
  assertEquals(await git(f.main, "rev-parse", "HEAD"), newer);

  await commitFile(
    f.main,
    "own.txt",
    "own\n",
    "a commit made in the shared checkout",
  );
  const backed = await repairLobby(env, f.main, { apply: true });
  assertStringIncludes(
    backed.join("\n"),
    "LOBBY HAD COMMITS: 1 backed up on backup/lobby-",
  );
  assertEquals(await git(f.main, "rev-parse", "HEAD"), newer);

  await write(join(f.main, "unknown.txt"), "x\n");
  await git(f.main, "add", "unknown.txt");
  await assertRejects(
    () => repairLobby(env, f.main, { apply: true }),
    WtError,
    "LOBBY UNKNOWN",
  );
  assert(
    (await git(f.main, "status", "--porcelain")).includes("unknown.txt"),
    "refused without touching anything",
  );
  await git(f.main, "reset", "-q", "HEAD", "unknown.txt");
  await Deno.remove(join(f.main, "unknown.txt"));

  await git(f.main, "checkout", "-q", "--detach");
  await assertRejects(
    () => repairLobby(env, f.main, { apply: true }),
    WtError,
    "LOBBY UNKNOWN",
  );
  await git(f.main, "checkout", "-q", "main");
  await repairLobby(env, f.main, { apply: true });
  assertStringIncludes(
    (await repairLobby(env, f.main, { apply: true })).join("\n"),
    "holds no work of its own",
  );
});

async function exists(p: string): Promise<boolean> {
  try {
    await Deno.lstat(p);
    return true;
  } catch {
    return false;
  }
}

Deno.test("repair-lobby moves a deleted app's untracked folder to the Trash, never a folder with a tracked file or a worktree, and a second run is a no-op", async () => {
  const f = await makeFixture();
  const trash = join(f.tmp, "Trash");
  await Deno.mkdir(trash);
  const day = "2026-12-09";
  const env = {
    ...makeEnv(f, { now: () => new Date(`${day}T12:00:00Z`) }),
    trash,
  };
  await commitFile(f.main, "apps/live/package.json", "{}\n", "a live app");
  await git(f.main, "push", "-q", "origin", "main");
  // A deleted app's leftovers: ignored files only, nothing git tracks.
  await write(join(f.main, "apps/old-app/node_modules/x/index.js"), "x\n");
  await write(join(f.main, "apps/old-app/.env.local"), "KEY=1\n");
  // An untracked-only folder under packages/ goes too.
  await write(join(f.main, "packages/gone/a.txt"), "a\n");
  // A folder that holds a git worktree is never moved.
  await git(
    f.main,
    "worktree",
    "add",
    "-q",
    "--detach",
    join(f.main, "apps/holds-wt"),
  );
  // A worktree one level down: the folder has no .git of its own, only git's worktree list knows.
  await Deno.mkdir(join(f.main, "apps/nests-wt"));
  await git(
    f.main,
    "worktree",
    "add",
    "-q",
    "--detach",
    join(f.main, "apps/nests-wt/inner"),
  );
  // Make apps/web (the fixture's .env.local-only folder) already have a dated Trash twin.
  await Deno.mkdir(join(trash, `web-${day}`));

  const dry = (await repairLobby(env, f.main, { apply: false })).join("\n");
  assertStringIncludes(
    dry,
    `would move apps/old-app to ${join(trash, `old-app-${day}`)}`,
  );
  assert(await exists(join(f.main, "apps/old-app")), "dry run moved nothing");

  const notes = (await repairLobby(env, f.main, { apply: true })).join("\n");
  assertStringIncludes(notes, "holds no work of its own");
  assertStringIncludes(
    notes,
    `moved apps/old-app to ${join(trash, `old-app-${day}`)}`,
  );
  assertStringIncludes(
    notes,
    `moved apps/web to ${join(trash, `web-${day}-2`)}`,
  );
  assertStringIncludes(notes, "kept apps/holds-wt");
  assertStringIncludes(notes, "kept apps/nests-wt");
  assert(
    await exists(join(f.main, "apps/nests-wt/inner/.git")),
    "a worktree one level down stays",
  );
  assertEquals(
    await Deno.readTextFile(join(trash, `old-app-${day}`, ".env.local")),
    "KEY=1\n",
    "moved whole, restorable",
  );
  assert(!(await exists(join(f.main, "apps/old-app"))));
  assert(
    await exists(join(f.main, "apps/live/package.json")),
    "a folder on origin/main stays",
  );
  assert(await exists(join(f.main, "apps/holds-wt/.git")), "a worktree stays");
  assertStringIncludes(notes, "moved packages/gone");

  // A folder origin/main lacks but git tracks a file in (intent-to-add puts it in the index).
  await write(join(f.main, "packages/tracked/a.txt"), "a\n");
  await git(f.main, "add", "-N", "packages/tracked/a.txt");
  const kept = (await repairLobby(env, f.main, { apply: false })).join("\n");
  assert(!kept.includes("packages/tracked"), kept);
  assert(
    await exists(join(f.main, "packages/tracked/a.txt")),
    "a tracked file's folder is untouched",
  );
  await git(f.main, "rm", "-q", "--cached", "packages/tracked/a.txt");
  await Deno.remove(join(f.main, "packages/tracked"), { recursive: true });

  await git(
    f.main,
    "worktree",
    "remove",
    "--force",
    join(f.main, "apps/holds-wt"),
  );
  await git(
    f.main,
    "worktree",
    "remove",
    "--force",
    join(f.main, "apps/nests-wt/inner"),
  );
  await Deno.remove(join(f.main, "apps/nests-wt"), { recursive: true });
  const before = [...Deno.readDirSync(trash)].map((e) => e.name).sort();
  const again = await repairLobby(env, f.main, { apply: true });
  assertEquals(again, [
    "shared checkout holds no work of its own: HEAD == origin/main, index == HEAD, working tree == index",
  ]);
  assertEquals(
    [...Deno.readDirSync(trash)].map((e) => e.name).sort(),
    before,
    "a second run moves nothing",
  );
});

Deno.test("repair-lobby without a Trash folder only reports a dead folder", async () => {
  const f = await makeFixture();
  const env = { ...makeEnv(f), trash: join(f.tmp, "no-trash-here") };
  const notes = (await repairLobby(env, f.main, { apply: true })).join("\n");
  assertStringIncludes(notes, "DEAD FOLDER: apps/web");
  assert(await exists(join(f.main, "apps/web/.env.local")), "nothing moved");
});

// ── pr (SHIP) ───────────────────────────────────────────────────────────────

Deno.test("pr adopts an open PR and adds Closes and Docs, or creates one with both in the body; no Docs page and no --docs is refused", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  await add(env, { id: "MESITA-30", slug: "thirty" });
  const path = join(platformDirOf(f.main, "claude-code"), "MESITA-30-thirty");
  await commitFile(path, "p.txt", "p\n", "thirty subject");
  f.ghOverride = (args) => {
    if (args[0] === "pr" && args[1] === "list" && args.includes("open")) {
      return {
        code: 0,
        stdout: JSON.stringify([{
          number: 44,
          body: "harness body",
          isDraft: true,
        }]),
        stderr: "",
      };
    }
    if (args[0] === "pr" && args[1] === "edit") {
      return { code: 0, stdout: "", stderr: "" };
    }
    return undefined;
  };
  // The branch changed no file under docs/: the author has to say so.
  await assertRejects(
    () => pr(makeEnv(f, { cwd: path })),
    WtError,
    "NO DOCS LINE",
  );
  const adopted = await pr(makeEnv(f, { cwd: path }), {
    docs: "none: tooling only, no product knowledge changed",
  });
  assertStringIncludes(adopted.join("\n"), "adopted PR #44");
  assertStringIncludes(
    adopted.join("\n"),
    "Docs: none — tooling only, no product knowledge changed",
  );
  const edit = f.calls.find((c) => c[0] === "pr" && c[1] === "edit")!;
  const editedBody = edit[edit.indexOf("--body") + 1];
  assertStringIncludes(editedBody, "Closes MESITA-30");
  assertStringIncludes(
    editedBody,
    "\nDocs: none — tooling only, no product knowledge changed\n",
  );
  assertStringIncludes(editedBody, "harness body");
  f.calls.length = 0;
  f.ghOverride = (args) => {
    if (args[0] === "pr" && args[1] === "list") {
      return { code: 0, stdout: "[]", stderr: "" };
    }
    if (args[0] === "pr" && args[1] === "create") {
      return { code: 0, stdout: "https://github.com/x/y/pull/45", stderr: "" };
    }
    return undefined;
  };
  const created = await pr(makeEnv(f, { cwd: path }), {
    docs: "docs/apps/consumer.md",
  });
  assertStringIncludes(
    created.join("\n"),
    "opened https://github.com/x/y/pull/45",
  );
  const create = f.calls.find((c) => c[0] === "pr" && c[1] === "create")!;
  assertEquals(create[create.indexOf("--title") + 1], "thirty subject");
  assertEquals(
    create[create.indexOf("--body") + 1],
    "Closes MESITA-30\nDocs: docs/apps/consumer.md",
  );
  // A branch that rewrote Docs composes the line by itself, read off its diff.
  await add(env, { id: "MESITA-31", slug: "docs" });
  const docsPath = join(platformDirOf(f.main, "claude-code"), "MESITA-31-docs");
  await commitFile(docsPath, "docs/places/facts.md", "d\n", "docs subject");
  await commitFile(
    docsPath,
    "docs/apps/consumer.md",
    "d\n",
    "docs subject two",
  );
  f.calls.length = 0;
  const auto = await pr(makeEnv(f, { cwd: docsPath }));
  assertStringIncludes(
    auto.join("\n"),
    "Docs: docs/apps/consumer.md,docs/places/facts.md",
  );
  await assertRejects(
    () => pr(makeEnv(f, { cwd: f.main })),
    WtError,
    "NO ISSUE",
  );
});

Deno.test("pr writes a Mobile: none line only when --mobile is given; the flag stays optional, matching the twin rule check which decides when it is actually required", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  await add(env, { id: "MESITA-36", slug: "nomobile" });
  const path = join(platformDirOf(f.main, "claude-code"), "MESITA-36-nomobile");
  await commitFile(path, "n.txt", "n\n", "nomobile subject");
  f.ghOverride = (args) => {
    if (args[0] === "pr" && args[1] === "list") {
      return { code: 0, stdout: "[]", stderr: "" };
    }
    if (args[0] === "pr" && args[1] === "create") {
      return { code: 0, stdout: "https://github.com/x/y/pull/49", stderr: "" };
    }
    return undefined;
  };
  // No --mobile: the body carries Closes and Docs only, no Mobile line at all.
  await pr(makeEnv(f, { cwd: path }), { docs: "none: tooling only, no docs" });
  const create1 = f.calls.find((c) => c[0] === "pr" && c[1] === "create")!;
  assertEquals(
    create1[create1.indexOf("--body") + 1],
    "Closes MESITA-36\nDocs: none — tooling only, no docs",
  );
  f.calls.length = 0;

  await add(env, { id: "MESITA-37", slug: "withmobile" });
  const mobilePath = join(
    platformDirOf(f.main, "claude-code"),
    "MESITA-37-withmobile",
  );
  await commitFile(mobilePath, "m.txt", "m\n", "withmobile subject");
  const withMobile = await pr(makeEnv(f, { cwd: mobilePath }), {
    docs: "none: tooling only, no docs",
    mobile: "none: a copy-only change",
  });
  assertStringIncludes(
    withMobile.join("\n"),
    "Mobile: none — a copy-only change",
  );
  const create2 = f.calls.find((c) => c[0] === "pr" && c[1] === "create")!;
  assertEquals(
    create2[create2.indexOf("--body") + 1],
    "Closes MESITA-37\nDocs: none — tooling only, no docs\nMobile: none — a copy-only change",
  );

  // --mobile with an invalid shape is refused the same way an invalid --docs is.
  await add(env, { id: "MESITA-38", slug: "badmobile" });
  const badPath = join(
    platformDirOf(f.main, "claude-code"),
    "MESITA-38-badmobile",
  );
  await commitFile(badPath, "b.txt", "b\n", "badmobile subject");
  await assertRejects(
    () =>
      pr(makeEnv(f, { cwd: badPath }), {
        docs: "none: tooling only, no docs",
        mobile: "touched but no why",
      }),
    WtError,
    "INVALID MOBILE",
  );
});

Deno.test("pr waits for the harness's draft PR only in a cloud session; a local claude/ branch opens its PR without sleeping", async () => {
  const f = await makeFixture();
  await add(makeEnv(f), { id: "MESITA-32", slug: "local" });
  const path = join(platformDirOf(f.main, "claude-code"), "MESITA-32-local");
  await commitFile(path, "l.txt", "l\n", "local subject");
  f.ghOverride = (args) => {
    if (args[0] === "pr" && args[1] === "list") {
      return { code: 0, stdout: "[]", stderr: "" };
    }
    if (args[0] === "pr" && args[1] === "create") {
      return { code: 0, stdout: "https://github.com/x/y/pull/46", stderr: "" };
    }
    return undefined;
  };
  let sleeps = 0;
  const local = {
    ...makeEnv(f, { cwd: path }),
    sleep: () => Promise.resolve(void sleeps++),
  };
  assertStringIncludes(
    (await pr(local, { docs: "none: tooling only, no docs" })).join("\n"),
    "opened https://github.com/x/y/pull/46",
  );
  assertEquals(sleeps, 0, "nothing opens a draft locally, so nothing waits");

  const clone = await makeClone(f);
  await add(makeEnv(f, { cwd: clone, cloud: CLOUD }), {
    id: "MESITA-33",
    slug: "cloud",
    adopt: ".",
  });
  await commitFile(clone, "c.txt", "c\n", "cloud subject");
  let lists = 0;
  f.ghOverride = (args) => {
    if (args[0] === "pr" && args[1] === "list") {
      return {
        code: 0,
        stdout: ++lists < 3
          ? "[]"
          : JSON.stringify([{ number: 47, body: "", isDraft: true }]),
        stderr: "",
      };
    }
    if (args[0] === "pr" && args[1] === "edit") {
      return { code: 0, stdout: "", stderr: "" };
    }
    return undefined;
  };
  const cloud = {
    ...makeEnv(f, { cwd: clone, cloud: CLOUD }),
    sleep: () => Promise.resolve(void sleeps++),
  };
  assertStringIncludes(
    (await pr(cloud, { docs: "none: tooling only, no docs" })).join("\n"),
    "adopted PR #47 on claude/MESITA-33-cloud (draft",
  );
  assertEquals(
    sleeps,
    2,
    "the cloud session waited until the harness draft appeared, then adopted it",
  );
  assert(
    !f.calls.some((c) =>
      c[0] === "pr" && c[1] === "create" && c.includes("claude/MESITA-33-cloud")
    ),
    "no second PR beside the draft",
  );
});

Deno.test("pr titles a new PR from the branch's own newest commit after a merge of main, and from the issue id when it has none of its own", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  f.ghOverride = (args) => {
    if (args[0] === "pr" && args[1] === "list") {
      return { code: 0, stdout: "[]", stderr: "" };
    }
    if (args[0] === "pr" && args[1] === "create") {
      return { code: 0, stdout: "https://github.com/x/y/pull/48", stderr: "" };
    }
    return undefined;
  };
  const titleOf = async (cwd: string): Promise<string> => {
    f.calls.length = 0;
    await pr(makeEnv(f, { cwd }), { docs: "none: tooling only, no docs" });
    const create = f.calls.find((c) => c[0] === "pr" && c[1] === "create")!;
    return create[create.indexOf("--title") + 1];
  };
  // Main moves on with a commit dated after every commit of ours, then the workspace merges it in.
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  const mergeNewerMain = async (cwd: string, subject: string) => {
    await commitFileAt(
      f.main,
      `${subject.replaceAll(" ", "-")}.txt`,
      "m\n",
      subject,
      tomorrow,
    );
    await git(f.main, "push", "-q", "origin", "main");
    await git(
      cwd,
      "merge",
      "-q",
      "--no-verify",
      "--no-edit",
      "--no-ff",
      "origin/main",
    );
  };

  await add(env, { id: "MESITA-34", slug: "merged" });
  const merged = join(platformDirOf(f.main, "claude-code"), "MESITA-34-merged");
  await commitFile(merged, "own.txt", "own\n", "own work");
  await mergeNewerMain(merged, "main moved on");
  assertStringIncludes(
    await git(merged, "log", "-1", "--format=%s"),
    "Merge",
    "the tip is the merge of main",
  );
  assertEquals(
    await git(merged, "log", "-1", "--no-merges", "--format=%s"),
    "main moved on",
    "plain --no-merges would name main's commit",
  );
  assertEquals(await titleOf(merged), "own work");

  await add(env, { id: "MESITA-35", slug: "bare" });
  const bare = join(platformDirOf(f.main, "claude-code"), "MESITA-35-bare");
  await mergeNewerMain(bare, "main moved on again");
  assertEquals(
    await titleOf(bare),
    "MESITA-35",
    "only the merge of main to go on: the issue id, never a merge subject",
  );
});

Deno.test("docsLineFrom reads the line off the changed docs/ files, accepts paths or none:<why>, refuses the rest, and withJoin keeps an author's own Docs line", () => {
  assertEquals(
    docsLineFrom(["docs/credits/pay.md", "", "docs/apps/consumer.md"]),
    "Docs: docs/apps/consumer.md,docs/credits/pay.md",
  );
  const many = ["a", "b", "c", "d", "e", "f", "g"].map((n) =>
    `docs/credits/${n}.md`
  );
  assertEquals(
    docsLineFrom([...many, "docs/apps/consumer.md", "docs/README.md"]),
    "Docs: docs/README.md,docs/apps/,docs/credits/",
    "many files collapse to their domain folders",
  );
  assertEquals(
    docsLineFrom([], "docs/credits/pay.md, docs/apps/"),
    "Docs: docs/credits/pay.md,docs/apps/",
  );
  assertEquals(
    docsLineFrom(
      ["docs/credits/pay.md"],
      "none — a rename stopped at the label",
    ),
    "Docs: none — a rename stopped at the label",
    "the flag wins over the diff",
  );
  assertEquals(
    docsLineFrom([], "none: tooling only, no product knowledge"),
    "Docs: none — tooling only, no product knowledge",
  );
  // MESITA-6534: closes.yml refuses a cut-off reason, so the tool refuses it first.
  for (
    const short of [
      "none: tooling",
      "none — wallet",
      "none:a b c",
      "none: tooling\u00a0only,\u00a0no\u00a0docs",
    ]
  ) {
    try {
      docsLineFrom([], short);
      throw new Error("unreachable");
    } catch (e) {
      assert(
        e instanceof WtError && e.what === "DOCS REASON TOO SHORT",
        `${short}: ${e}`,
      );
    }
  }
  for (
    const bad of [
      "notion:3bfa9bf37a52816eaa9dc2d7b8b74525",
      "none",
      "handoff:docs/apps/",
      "apps/web-admin/src",
      "whatever",
    ]
  ) {
    try {
      docsLineFrom([], bad);
      throw new Error("unreachable");
    } catch (e) {
      assert(e instanceof WtError && e.what === "INVALID DOCS", `${bad}: ${e}`);
    }
  }
  try {
    docsLineFrom(["scripts/worktree.ts"]);
    throw new Error("unreachable");
  } catch (e) {
    assert(e instanceof WtError && e.what === "NO DOCS LINE", String(e));
  }
  assertEquals(
    withJoin("", "MESITA-1", "Docs: none — x"),
    "Closes MESITA-1\nDocs: none — x",
  );
  assertEquals(
    withJoin(
      "Closes MESITA-1\nDocs: notion:3bfa9bf37a52816eaa9dc2d7b8b74525\n\nbody",
      "MESITA-1",
      "Docs: none — x",
    ),
    "Closes MESITA-1\nDocs: notion:3bfa9bf37a52816eaa9dc2d7b8b74525\n\nbody",
    "the author's line stays",
  );
});

Deno.test("mobileLineFrom is optional, accepts only none:<why>, and withJoin inserts it after Docs without disturbing an author's own Mobile line", () => {
  assertEquals(
    mobileLineFrom(undefined),
    undefined,
    "most PRs need no Mobile line; the CI job, not this script, decides",
  );
  assertEquals(
    mobileLineFrom("none: a copy change, no layout touched"),
    "Mobile: none — a copy change, no layout touched",
  );
  assertEquals(
    mobileLineFrom("none — em dash works too"),
    "Mobile: none — em dash works too",
  );
  try {
    mobileLineFrom("touched");
    throw new Error("unreachable");
  } catch (e) {
    assert(e instanceof WtError && e.what === "INVALID MOBILE", String(e));
  }
  assertEquals(
    withJoin("", "MESITA-1", "Docs: none — x", "Mobile: none — y"),
    "Closes MESITA-1\nDocs: none — x\nMobile: none — y",
  );
  assertEquals(
    withJoin(
      "Closes MESITA-1\nDocs: notion:3bfa9bf37a52816eaa9dc2d7b8b74525\nMobile: none — author's own\n\nbody",
      "MESITA-1",
      "Docs: none — x",
      "Mobile: none — y",
    ),
    "Closes MESITA-1\nDocs: notion:3bfa9bf37a52816eaa9dc2d7b8b74525\nMobile: none — author's own\n\nbody",
    "both the author's Docs and Mobile lines stay",
  );
  assertEquals(
    withJoin("", "MESITA-1", "Docs: none — x"),
    "Closes MESITA-1\nDocs: none — x",
    "no mobileLine given means no Mobile line added",
  );
});

// ── clean ───────────────────────────────────────────────────────────────────

Deno.test("isClean is false for edits, untracked files and an operation in progress", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  const w = await rawWorktree(f, "c", "claude/c");
  assertEquals(await isClean(env, w.path), true);
  await write(join(w.path, "new.txt"), "u\n");
  assertEquals(await isClean(env, w.path), false);
  await Deno.remove(join(w.path, "new.txt"));
  const dir = await git(w.path, "rev-parse", "--absolute-git-dir");
  await write(join(dir, "MERGE_HEAD"), "abc\n");
  assertEquals(await isClean(env, w.path), false);
});

// ── boot ────────────────────────────────────────────────────────────────────

Deno.test("boot names the worktree it runs from, not the shared checkout that contains the fleet", async () => {
  const f = await makeFixture();
  const w = await rawWorktree(f, "launch", "claude/launch");
  const fromRoot = (await boot(makeEnv(f, { cwd: w.path }))).join("\n");
  assertStringIncludes(
    fromRoot,
    `where: ${
      join(FLEET_DIR, "launch")
    } on claude/launch with no claim: a lobby`,
  );
  const sub = join(w.path, "apps", "web");
  await Deno.mkdir(sub, { recursive: true });
  const fromSub = (await boot(makeEnv(f, { cwd: sub }))).join("\n");
  assertStringIncludes(
    fromSub,
    `where: ${join(FLEET_DIR, "launch")} on claude/launch`,
  );
  const fromShared = (await boot(makeEnv(f))).join("\n");
  assertStringIncludes(
    fromShared,
    "where: the shared checkout (a lobby; never claimable)",
  );
  assertStringIncludes(
    fromShared,
    "rules: rules/README.md MISSING",
    "the fixture ships no rules/",
  );
  await write(
    join(f.main, "rules", "README.md"),
    "# Rules\n\n## 0. Boot\n\nthe law\n",
  );
  const withRules = (await boot(makeEnv(f))).join("\n");
  assertStringIncludes(withRules, "rules: rules/README.md is the law");
  const fromWorktree = (await boot(makeEnv(f, { cwd: w.path }))).join("\n");
  assertStringIncludes(
    fromWorktree,
    "rules: rules/README.md MISSING",
    "the checkout that boots is the one measured, not the lobby",
  );
});

// ── boot: the pipeline audit line (MESITA-2391) ─────────────────────────────

const AUDIT_NOW = new Date("2026-10-21T12:00:00Z");
const auditRun = (conclusion: string, createdAt: string): Exec => ({
  code: 0,
  stdout: JSON.stringify([{
    conclusion,
    createdAt,
    url: "https://github.com/Canzeco/mesita-monorepo/actions/runs/1",
  }]),
  stderr: "",
});

Deno.test("describeAudit: the last run's result and age; a failed or stale run names what to do", () => {
  assertEquals(
    describeAudit(auditRun("success", "2026-10-19T09:02:11Z"), AUDIT_NOW),
    "pipeline audit: pass 2 days ago (2026-10-19)",
  );
  assertEquals(
    describeAudit(auditRun("success", "2026-10-19T15:02:11Z"), AUDIT_NOW),
    "pipeline audit: pass 1 day ago (2026-10-19)",
    "whole days, rounded down",
  );
  assertEquals(
    describeAudit(auditRun("success", "2026-10-21T09:00:00Z"), AUDIT_NOW),
    "pipeline audit: pass 3 h ago (2026-10-21)",
  );
  assertEquals(
    describeAudit(auditRun("failure", "2026-10-20T09:00:00Z"), AUDIT_NOW),
    "pipeline audit: FAIL 1 day ago (2026-10-20) — read it: https://github.com/Canzeco/mesita-monorepo/actions/runs/1",
  );
  assertEquals(
    describeAudit(auditRun("success", "2026-10-12T15:00:00Z"), AUDIT_NOW),
    "pipeline audit: pass 8 days ago (2026-10-12); over 8 days old: gh workflow run pipeline-audit.yml",
  );
});

Deno.test("describeAudit: every way gh can fail is unknown with its reason, never a pass", () => {
  const fail = (code: number, stderr: string, stdout = ""): Exec => ({
    code,
    stdout,
    stderr,
  });
  const cases: [Exec, string][] = [
    [fail(TIMEOUT_CODE, "timed out after 3000 ms"), "timed out after 3 s"],
    [
      fail(
        1,
        "HTTP 401: Bad credentials (https://api.github.com/repos/Canzeco/mesita-monorepo/actions/workflows/pipeline-audit.yml)\nTry authenticating with:  gh auth login -h github.com",
      ),
      "no auth",
    ],
    [
      fail(4, "To get started with GitHub CLI, please run:  gh auth login"),
      "no auth",
    ],
    [
      fail(
        1,
        "HTTP 404: workflow pipeline-audit.yml not found on the default branch (https://api.github.com/...)",
      ),
      "no runs yet",
    ],
    [fail(0, "", "[]"), "no runs yet"],
    [fail(0, "", "<html>"), "unreadable gh output"],
    [fail(0, "", '{"message":"x"}'), "unreadable gh output"],
    [fail(1, "HTTP 502: Bad Gateway"), "gh failed: HTTP 502: Bad Gateway"],
  ];
  for (const [r, why] of cases) {
    assertEquals(
      describeAudit(r, AUDIT_NOW),
      `pipeline audit: unknown (${why}); gh workflow run pipeline-audit.yml`,
    );
  }
});

Deno.test("auditLine asks with a timeout, and a missing gh is unknown, not a crash", async () => {
  const f = await makeFixture();
  let seen: { cwd?: string; timeoutMs?: number } | undefined;
  const asked = await auditLine({
    ...makeEnv(f, { now: () => AUDIT_NOW }),
    runner: (_cmd, _args, o) => {
      seen = o;
      return Promise.resolve(auditRun("success", "2026-10-19T15:00:00Z"));
    },
  }, f.main);
  assertEquals(asked, "pipeline audit: pass 1 day ago (2026-10-19)");
  assertEquals(seen, { cwd: f.main, timeoutMs: AUDIT_TIMEOUT_MS });
  const noGh = await auditLine({
    ...makeEnv(f),
    runner: () => Promise.reject(new Deno.errors.NotFound("gh")),
  }, f.main);
  assertEquals(
    noGh,
    "pipeline audit: unknown (no gh); gh workflow run pipeline-audit.yml",
  );
});

Deno.test("defaultRunner kills a run past its timeout and returns the timeout code", async () => {
  const r = await defaultRunner("bash", ["-c", "sleep 5"], { timeoutMs: 200 });
  assertEquals(r.code, TIMEOUT_CODE);
  assertEquals(
    (await defaultRunner("bash", ["-c", "exit 3"], { timeoutMs: 2000 })).code,
    3,
    "a run inside its timeout keeps its own code",
  );
});

Deno.test("boot prints the audit line locally and in the cloud, and boots on when gh fails", async () => {
  const f = await makeFixture();
  f.ghOverride = (args) =>
    args[0] === "run" && args[1] === "list"
      ? auditRun("success", "2026-10-19T09:00:00Z")
      : undefined;
  const local = (await boot(makeEnv(f, { now: () => AUDIT_NOW }))).join("\n");
  assertStringIncludes(local, "pipeline audit: pass 2 days ago (2026-10-19)");
  f.ghOverride = (args) =>
    args[0] === "run"
      ? {
        code: 4,
        stdout: "",
        stderr: "To get started with GitHub CLI, please run:  gh auth login",
      }
      : undefined;
  const clone = await makeClone(f);
  const cloud = await boot(makeEnv(f, { cwd: clone, cloud: CLOUD }));
  assertStringIncludes(
    cloud.join("\n"),
    "pipeline audit: unknown (no auth); gh workflow run pipeline-audit.yml",
  );
  assertEquals(
    cloud.at(-1),
    "next: one Linear read for live claims, then PICK",
    "boot ran to its last line",
  );
});

Deno.test("hostHash is pinned in the home directory and survives a hostname change", async () => {
  const home = await Deno.makeTempDir({ prefix: "wt-home-" });
  const a = await hostHash({ home, hostname: () => "alpha.local" });
  const b = await hostHash({ home, hostname: () => "beta.lan" });
  assertEquals(a, b);
  assertEquals(
    (await Deno.readTextFile(join(home, ".config", "mesita", "host-id")))
      .trim(),
    a,
  );
  await Deno.writeTextFile(
    join(home, ".config", "mesita", "host-id"),
    "nope\n",
  );
  const c = await hostHash({ home, hostname: () => "beta.lan" });
  assert(/^[0-9a-f]{4}$/.test(c), "a corrupt pin is recomputed");
  assertEquals(
    (await Deno.readTextFile(join(home, ".config", "mesita", "host-id")))
      .trim(),
    c,
  );
});

Deno.test("leave clears a landed claim and keeps the checkout; adopt over a landed claim clears it and renames the branch", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  await add(env, { id: "MESITA-1", slug: "one" });
  const path = await Deno.realPath(
    join(platformDirOf(f.main, "claude-code"), "MESITA-1-one"),
  );
  const tip = await commitFile(path, "a.txt", "a\n", "work");
  await assertRejects(() => leave(env, "MESITA-1"), WtError, "UNLANDED");
  await assertRejects(
    () => add(env, { id: "MESITA-2", slug: "two", adopt: path }),
    WtError,
    "NOT A LOBBY",
  );
  f.prsByOid.set(tip, [{ number: 1, merged: true, headRefOid: tip }]);
  const where = (await boot(makeEnv(f, { cwd: path }))).join("\n");
  assertStringIncludes(
    where,
    "MESITA-1 landed, a lobby once its claim is cleared",
  );
  await git(
    path,
    "config",
    "--worktree",
    "mesita.claimedAt",
    "2026-09-01T00:00:00.000Z",
  ); // a key older claims carry
  const left = (await leave(env, "MESITA-1")).join("\n");
  assertStringIncludes(left, "left worktrees/claude-code/MESITA-1-one");
  assertEquals(
    (await defaultRunner("git", [
      "config",
      "--worktree",
      "--get-regexp",
      "^mesita\\.",
    ], { cwd: path })).code,
    1,
    "leave clears the whole claim, keys from older claims included",
  );
  assert(
    !(await git(f.main, "worktree", "list", "--porcelain")).includes("locked"),
    "leave unlocks",
  );
  const afterLeave = (await boot(makeEnv(f, { cwd: path }))).join("\n");
  assertStringIncludes(
    afterLeave,
    "a lobby on a branch that still names MESITA-1 (landed / no work yet): adopt it for the next issue",
  );
  assert(
    !/claimed by MESITA-1/.test(afterLeave),
    "a cleared claim is not a live claim",
  );
  const gate = await preflight(makeEnv(f, { cwd: path }), path);
  assertEquals(gate.ok, false);
  assertStringIncludes(gate.line, "UNCLAIMED WORKTREE");
  const adopted = (await add(env, { id: "MESITA-2", slug: "two", adopt: path }))
    .join("\n");
  assertStringIncludes(
    adopted,
    "renamed branch claude/MESITA-1-one → claude/MESITA-2-two",
  );
  assertStringIncludes(adopted, "branch=claude/MESITA-2-two");
  assertEquals(
    (await git(path, "branch", "--show-current")).trim(),
    "claude/MESITA-2-two",
  );
  const tip2 = await commitFile(path, "b.txt", "b\n", "more");
  f.prsByOid.set(tip2, [{ number: 2, merged: true, headRefOid: tip2 }]);
  const again = (await add(env, { id: "MESITA-3", slug: "three", adopt: path }))
    .join("\n");
  assertStringIncludes(again, "cleared MESITA-2: its work landed");
  assertStringIncludes(
    again,
    "renamed branch claude/MESITA-2-two → claude/MESITA-3-three",
  );
});

Deno.test("after leave, boot treats a leftover branch-id as a lobby, not a live claim", async () => {
  const f = await makeFixture();
  const env = makeEnv(f);
  await add(env, { id: "MESITA-60", slug: "left" });
  const path = await Deno.realPath(
    join(platformDirOf(f.main, "claude-code"), "MESITA-60-left"),
  );
  const left = (await leave(env, "MESITA-60")).join("\n");
  assertStringIncludes(left, "left worktrees/claude-code/MESITA-60-left");
  const booted = (await boot(makeEnv(f, { cwd: path }))).join("\n");
  assertStringIncludes(
    booted,
    "a lobby on a branch that still names MESITA-60 (landed / no work yet): adopt it for the next issue",
  );
  assert(
    !booted.includes("claimed by"),
    "boot agrees with preflight: not a live claim",
  );
  const gate = await preflight(makeEnv(f, { cwd: path }), path);
  assertEquals(gate.ok, false);
  assertStringIncludes(gate.line, "UNCLAIMED WORKTREE");
  // The branch-name fallback still lets add re-attach the loose branch.
  const resumed = (await add(env, { id: "MESITA-60" })).join("\n");
  assertStringIncludes(
    resumed,
    "resumed worktrees/claude-code/MESITA-60-left on claude/MESITA-60-left",
  );
  const reclaimed = (await boot(makeEnv(f, { cwd: path }))).join("\n");
  assertStringIncludes(
    reclaimed,
    "claimed by MESITA-60 on claude/MESITA-60-left: no work yet",
  );
});

// ── Origin claims (I-6) ─────────────────────────────────────────────────────

Deno.test("parseOriginRefs drops main and HEAD; decideRemote deletes only a landed, idle, id-carrying branch nobody checks out here", () => {
  const refs = parseOriginRefs([
    "origin/HEAD abc 2026-09-12T10:00:00+00:00",
    "origin abc 2026-09-12T10:00:00+00:00",
    "origin/main abc 2026-09-12T10:00:00+00:00",
    "origin/claude/MESITA-7-x def 2026-09-10T10:00:00+00:00",
    "origin/claude/home-soon-96e9 123 not-a-date",
  ].join("\n"));
  assertEquals(refs.map((r) => r.branch), [
    "claude/MESITA-7-x",
    "claude/home-soon-96e9",
  ]);
  assertEquals(refs[1].date, null);
  const now = new Date("2026-09-12T10:00:00Z");
  const old = new Date("2026-09-10T10:00:00Z");
  const base = {
    branch: "claude/MESITA-7-x",
    tip: "def",
    date: old,
    issue: "MESITA-7",
    here: false,
  };
  assertEquals(
    decideRemote({ ...base, landed: { kind: "exact", pr: 1 } }, now).decision,
    "delete",
  );
  assertEquals(
    decideRemote({ ...base, landed: { kind: "exact", pr: 1 }, here: true }, now)
      .reason,
    "checked out here",
  );
  assertEquals(
    decideRemote({ ...base, landed: { kind: "exact", pr: 1 }, date: now }, now)
      .decision,
    "keep",
  );
  assertEquals(
    decideRemote({ ...base, landed: { kind: "on-main" } }, now).reason,
    "claimed, no work yet",
  );
  assertStringIncludes(
    decideRemote({ ...base, landed: { kind: "unlanded" } }, now).reason,
    "takeover: candidate",
  );
  assertStringIncludes(
    decideRemote(
      { ...base, issue: null, landed: { kind: "exact", pr: 1 } },
      now,
    ).reason,
    "NO ID",
  );
  assertEquals(
    decideRemote({ ...base, landed: null }, now).reason,
    "landed unknown",
  );
});

Deno.test("add pushes the claim branch so every host sees the lock; boot reads it back from origin and reprints the claim line", async () => {
  const f = await makeFixture();
  const out = (await add(makeEnv(f), { id: "MESITA-40", slug: "forty" })).join(
    "\n",
  );
  assertStringIncludes(out, "pushed claude/MESITA-40-forty to origin");
  const heads = await git(
    f.tmp,
    "--git-dir",
    f.originPath,
    "for-each-ref",
    "--format=%(refname:short)",
    "refs/heads/",
  );
  assert(
    heads.includes("claude/MESITA-40-forty"),
    "the empty claim branch sits on origin",
  );
  const path = await Deno.realPath(
    join(platformDirOf(f.main, "claude-code"), "MESITA-40-forty"),
  );
  const booted = (await boot(makeEnv(f, { cwd: path }))).join("\n");
  assertStringIncludes(
    booted,
    "where: workspace worktrees/claude-code/MESITA-40-forty claimed by MESITA-40 on claude/MESITA-40-forty: no work yet",
  );
  assertStringIncludes(
    booted,
    "origin/claude/MESITA-40-forty | MESITA-40 | no work yet | on-main | keep: checked out here",
  );
  assertStringIncludes(
    booted,
    "claim: claimed platform=claude-code host=t3st branch=claude/MESITA-40-forty worktree=worktrees/claude-code/MESITA-40-forty footprint=none",
  );
  // A second checkout of the same origin — another host — sees the claim without any ledger read.
  const other = await makeClone(f, "main");
  const seen = (await boot(makeEnv(f, { cwd: other }))).join("\n");
  assertStringIncludes(
    seen,
    "origin/claude/MESITA-40-forty | MESITA-40 | no work yet | on-main | keep: claimed, no work yet",
  );
  assertStringIncludes(seen, "1 claim(s)");
});

Deno.test("sweep deletes a landed origin branch past the lease with a backup ref, keeps a fresh claim, and reports an id-less branch", async () => {
  const f = await makeFixture();
  const landed = await rawWorktree(f, "rl", "claude/MESITA-50-remote-landed");
  f.prsByOid.set(landed.tip, [{
    number: 11,
    merged: true,
    headRefOid: landed.tip,
  }]);
  await git(
    landed.path,
    "push",
    "-q",
    "-u",
    "origin",
    "claude/MESITA-50-remote-landed",
  );
  await git(f.main, "worktree", "remove", landed.path);
  const noid = await rawWorktree(f, "ni", "claude/home-soon-96e9");
  await git(noid.path, "push", "-q", "-u", "origin", "claude/home-soon-96e9");
  await git(f.main, "worktree", "remove", noid.path);
  await git(
    f.main,
    "push",
    "-q",
    "origin",
    "main:refs/heads/claude/MESITA-51-fresh",
  );
  const dry = await sweep(makeEnv(f, { now: later(48) }), { apply: false });
  const dryText = dry.lines.join("\n");
  assertStringIncludes(
    dryText,
    "would delete origin/claude/MESITA-50-remote-landed (landed #11)",
  );
  assertStringIncludes(dryText, "origin/claude/home-soon-96e9 | - |");
  assertStringIncludes(dryText, "NO ID");
  assertStringIncludes(
    dryText,
    "origin/claude/MESITA-51-fresh | MESITA-51 | no work yet | on-main | keep: claimed, no work yet",
  );
  let heads = await git(
    f.tmp,
    "--git-dir",
    f.originPath,
    "for-each-ref",
    "--format=%(refname:short)",
    "refs/heads/",
  );
  assert(
    heads.includes("claude/MESITA-50-remote-landed"),
    "dry run deletes nothing on origin",
  );
  const applied = await sweep(makeEnv(f, { now: later(48) }), { apply: true });
  assertStringIncludes(
    applied.lines.join("\n"),
    "deleted origin/claude/MESITA-50-remote-landed (landed #11; backup refs/swept/",
  );
  heads = await git(
    f.tmp,
    "--git-dir",
    f.originPath,
    "for-each-ref",
    "--format=%(refname:short)",
    "refs/heads/",
  );
  assert(
    !heads.includes("claude/MESITA-50-remote-landed"),
    "the landed origin branch is gone",
  );
  assert(
    heads.includes("claude/home-soon-96e9") &&
      heads.includes("claude/MESITA-51-fresh"),
    "id-less and fresh claims stay",
  );
  assertStringIncludes(
    await git(f.main, "for-each-ref", "--format=%(refname)", "refs/swept/"),
    "/origin/claude/MESITA-50-remote-landed",
  );
  const counts = JSON.parse(dry.json) as {
    noId: number;
    remoteLanded: number;
    staleClaim: number;
    fleet: unknown[];
  };
  assertEquals(counts.noId, dry.origin.filter((c) => !c.issue).length);
  assert(
    dry.origin.some((c) => c.branch.endsWith("home-soon-96e9") && !c.issue),
  );
  assertEquals(counts.remoteLanded, 1);
  assertEquals(counts.staleClaim, 1);
  assert(Array.isArray(counts.fleet));
});

Deno.test("originFlags: noId vs remoteLanded vs staleClaim are the three doctor 8.1 counts", () => {
  const now = new Date("2026-09-12T00:00:00Z");
  const base = {
    branch: "x",
    tip: "abc",
    date: new Date("2026-09-10T00:00:00Z"),
    here: false,
  };
  assertEquals(
    originFlags(
      { ...base, issue: null, landed: { kind: "exact", pr: 1 } },
      now,
    ),
    { noId: true, remoteLanded: true, staleClaim: false },
  );
  assertEquals(
    originFlags({
      ...base,
      issue: "MESITA-1",
      landed: { kind: "exact", pr: 1 },
    }, now),
    { noId: false, remoteLanded: true, staleClaim: true },
  );
  assertEquals(
    originFlags({
      ...base,
      issue: "MESITA-1",
      landed: { kind: "on-main" },
      here: true,
    }, now),
    { noId: false, remoteLanded: false, staleClaim: false },
  );
  assertEquals(
    originFlags(
      { ...base, issue: "MESITA-1", landed: { kind: "unlanded" } },
      now,
    ),
    { noId: false, remoteLanded: false, staleClaim: true },
  );
  assertEquals(
    sweepCounts([{ ...base, issue: null, landed: { kind: "exact", pr: 1 } }, {
      ...base,
      issue: "MESITA-1",
      landed: { kind: "unlanded" },
    }], now),
    { noId: 1, remoteLanded: 1, staleClaim: 1 },
  );
});

// ── The platform contract (SADLC adapters, item 4) ───────────────────────────

Deno.test("MESITA_PLATFORM declares the interface: a *-cloud token is cloud mode, a declared token wins, unknown tokens earn the agent prefix", () => {
  const env = (vars: Record<string, string>) => (k: string) => vars[k];
  assertEquals(
    cloudFromEnv(
      env({ MESITA_PLATFORM: "zed-cloud", MESITA_SESSION: "bc_1" }),
    ),
    { platform: "zed-cloud", session: "bc_1" },
  );
  assertEquals(cloudFromEnv(env({ MESITA_PLATFORM: "opencode-cloud" })), {
    platform: "opencode-cloud",
    session: null,
  });
  assertEquals(
    cloudFromEnv(env({ MESITA_PLATFORM: "opencode" })),
    null,
    "a local token is not cloud mode",
  );
  assertEquals(
    cloudFromEnv(
      env({ MESITA_PLATFORM: "zed-cloud", CLAUDE_CODE_REMOTE: "true" }),
    )?.platform,
    "zed-cloud",
    "the declared token wins",
  );
  assertEquals(
    cloudFromEnv(
      env({
        CLAUDE_CODE_REMOTE: "true",
        CLAUDE_CODE_REMOTE_SESSION_ID: "cse_1",
      }),
    ),
    { platform: "claude-code-cloud", session: "cse_1" },
  );
  assertEquals(
    declaredPlatform(env({ MESITA_PLATFORM: " opencode " })),
    "opencode",
  );
  assertEquals(declaredPlatform(env({})), null);
  assertEquals(prefixFor("claude-code"), "claude");
  assertEquals(prefixFor("claude-code-cloud"), "claude");
  assertEquals(
    prefixFor("cursor"),
    "agent",
    "a retired platform earns agent/ like any token without its own prefix (MESITA-6758)",
  );
  assertEquals(prefixFor("opencode-cloud"), "agent");
  assertEquals(prefixFor("opencode"), "agent");
  try {
    prefixFor("Bad Token");
    throw new Error("unreachable");
  } catch (e) {
    assert(e instanceof WtError && e.what === "INVALID PLATFORM", String(e));
  }
  assertEquals(showPath("/a/b", "/a/b/c/d"), "c/d");
  assertEquals(showPath("/a/b", "/a/b"), ".");
  assertEquals(showPath("/a/b", "/a/x/y"), "/a/x/y");
  assertEquals(
    showPath("/a/b", "/a/worktrees/c"),
    "worktrees/c",
    "a fleet worktree prints fleet-relative",
  );
  assertEquals(
    showPath("/a/b", "/a/worktrees/opencode/c"),
    "worktrees/opencode/c",
    "a platform folder is part of the printed path",
  );
  assertEquals(
    showPath("/a/b", "/a/b/.claude/worktrees/d"),
    ".claude/worktrees/d",
    "a desktop launch worktree prints repo-relative",
  );
});

Deno.test("an undeclared cloud interface claims its clone with its own token and the agent prefix, and the write gate accepts it from MESITA_PLATFORM alone", async () => {
  const f = await makeFixture();
  const clone = await makeClone(f, "claude/random-task-9z9z9z");
  const refused = await claudeHook({
    cwd: clone,
    tool_name: "Write",
    tool_input: { file_path: join(clone, "x.ts") },
  }, { MESITA_PLATFORM: "opencode-cloud", MESITA_SESSION: "run_7" });
  assertEquals(refused.code, 2);
  assertStringIncludes(refused.stderr, "UNCLAIMED CLONE");
  const env = makeEnv(f, {
    cwd: clone,
    cloud: { platform: "opencode-cloud", session: "run_7" },
  });
  const out = (await add(env, { id: "MESITA-90", slug: "oc", adopt: "." }))
    .join("\n");
  assertStringIncludes(
    out,
    "renamed branch claude/random-task-9z9z9z → agent/MESITA-90-oc",
  );
  assertStringIncludes(
    out,
    "claimed platform=opencode-cloud host=t3st branch=agent/MESITA-90-oc worktree=cloud:run_7 footprint=none",
  );
  assertStringIncludes(out, "ok: cloud clone");
  const allowed = await claudeHook({
    cwd: clone,
    tool_name: "Write",
    tool_input: { file_path: join(clone, "x.ts") },
  }, { MESITA_PLATFORM: "opencode-cloud" });
  assertEquals(allowed.code, 0, allowed.stderr);
  // A local interface that only declares itself: no --platform, still the agent prefix.
  const local = makeEnv(f);
  local.platform = "opencode";
  const made = (await add(local, { id: "MESITA-91", slug: "oc" })).join("\n");
  assertStringIncludes(
    made,
    "claimed platform=opencode host=t3st branch=agent/MESITA-91-oc worktree=worktrees/opencode/MESITA-91-oc",
  );
  await assertRejects(
    () =>
      add(makeEnv(f), { id: "MESITA-92", slug: "bad", platform: "Bad Token" }),
    WtError,
    "INVALID PLATFORM",
  );
});

Deno.test("sweep: a platform folder at the fleet root is never an orphan; a stray directory inside a platform folder is", async () => {
  const f = await makeFixture();
  await Deno.mkdir(platformDirOf(f.main, "claude-code"), { recursive: true });
  await Deno.mkdir(join(platformDirOf(f.main, "opencode"), "ghost"), {
    recursive: true,
  });
  await rawWorktree(f, "straggler", "claude/straggler");
  const res = await sweep(makeEnv(f), { apply: false });
  const flagged = res.lines.filter((l) => /ORPHAN|repaired/.test(l)).join("\n");
  assert(
    !/claude-code\b/.test(flagged),
    `a platform folder is not an orphan:\n${flagged}`,
  );
  assertStringIncludes(flagged, "ORPHAN: worktrees/opencode/ghost");
  assertStringIncludes(
    res.json,
    `"path":"worktrees/straggler"`,
    "a registered worktree at the fleet root stays in the table",
  );
  assert(
    await Deno.stat(platformDirOf(f.main, "claude-code")),
    "the empty platform folder survives",
  );
});

// ── Disk (MESITA-4067) ──────────────────────────────────────────────────────

const HAS_LSOF =
  (await defaultRunner("bash", ["-c", "command -v lsof"])).code === 0;

/** The fixture's main ignores build output the way the repo does, on origin/main too. */
async function ignoreBuildOutput(f: Fixture) {
  await commitFile(
    f.main,
    ".gitignore",
    ".env.local\n.claude/worktrees/\nnode_modules/\n.next/\n",
    "ignore build output",
  );
  await git(f.main, "push", "-q", "origin", "main");
}

/** apps/web/node_modules and apps/web/.next, each with one file. */
async function fakeBuild(path: string) {
  await write(join(path, "apps/web/node_modules/pkg/index.js"), "x\n");
  await write(join(path, "apps/web/.next/cache.bin"), "x\n");
}

async function present(p: string): Promise<boolean> {
  try {
    await Deno.lstat(p);
    return true;
  } catch {
    return false;
  }
}

Deno.test("buildOutputOf lists only present, gitignored directories that hold no tracked file", async () => {
  const f = await makeFixture();
  await ignoreBuildOutput(f);
  await fakeBuild(f.main);
  await write(join(f.main, "packages/lib/node_modules/keep.js"), "tracked\n");
  await git(f.main, "add", "-f", "packages/lib/node_modules/keep.js");
  await git(
    f.main,
    "commit",
    "-q",
    "--no-verify",
    "-m",
    "a tracked node_modules",
  );
  await write(join(f.main, "render/node_modules/x.js"), "x\n");
  assertEquals((await buildOutputOf(makeEnv(f), f.main)).sort(), [
    "apps/web/.next",
    "apps/web/node_modules",
    "render/node_modules",
  ]);
});

Deno.test({
  name:
    "boot reclaims locally: removes a workspace whose PR merged at once, and never touches a claim, unlanded work or a checkout a process stands in",
  ignore: !HAS_LSOF,
  fn: async () => {
    const f = await makeFixture();
    await ignoreBuildOutput(f);
    const landed = await rawWorktree(f, "landed", "claude/landed");
    f.prsByOid.set(landed.tip, [{
      number: 5,
      merged: true,
      headRefOid: landed.tip,
    }]);
    await fakeBuild(landed.path);
    const busy = await rawWorktree(f, "busy", "claude/busy");
    f.prsByOid.set(busy.tip, [{
      number: 6,
      merged: true,
      headRefOid: busy.tip,
    }]);
    await fakeBuild(busy.path);
    const unlanded = await rawWorktree(f, "unlanded", "claude/unlanded");
    await fakeBuild(unlanded.path);
    await add(makeEnv(f), { id: "MESITA-30", slug: "claimed" });
    const claimed = await Deno.realPath(
      join(platformDirOf(f.main, "claude-code"), "MESITA-30-claimed"),
    );
    await fakeBuild(claimed);
    const sleeper = new Deno.Command("bash", {
      args: ["-c", "sleep 60"],
      cwd: busy.path,
      stdout: "null",
      stderr: "null",
    }).spawn();
    try {
      // Off (--no-sweep, CI): only says what a sweep would free.
      const off = (await boot(makeEnv(f, { now: later(48) }), {
        reclaim: false,
        why: "off (--no-sweep)",
      })).join("\n");
      assertStringIncludes(off, "SWEEPABLE: 1 worktree(s)");
      assertStringIncludes(off, "reclaim off (--no-sweep)");
      assertStringIncludes(off, "disk: fleet");
      assert(
        await present(landed.path) &&
          await present(join(landed.path, "apps/web/node_modules")),
        "off changes nothing",
      );

      // A merged PR needs no lease (MESITA-6813): the landed checkout goes at once, with a backup
      // ref; the claim, the unlanded work and the busy checkout keep everything.
      const now = (await boot(makeEnv(f), { reclaim: true })).join("\n");
      assertStringIncludes(now, "reclaim: removed worktrees/landed (landed #5");
      assertStringIncludes(
        now,
        "deleted branch claude/landed (backup refs/swept/",
      );
      assertStringIncludes(now, "keep: in use (a process works there)");
      assert(!(await present(landed.path)));
      for (const p of [busy.path, unlanded.path, claimed]) {
        assert(
          await present(join(p, "apps/web/node_modules")),
          `${p} untouched`,
        );
      }
    } finally {
      sleeper.kill();
      await sleeper.status;
    }
  },
});

Deno.test("leave and remove drop a landed workspace's build output", async () => {
  const f = await makeFixture();
  await ignoreBuildOutput(f);
  const env = makeEnv(f);
  await add(env, { id: "MESITA-40", slug: "forty" });
  const path = await Deno.realPath(
    join(platformDirOf(f.main, "claude-code"), "MESITA-40-forty"),
  );
  const tip = await commitFile(path, "a.txt", "a\n", "work");
  await fakeBuild(path);
  f.prsByOid.set(tip, [{ number: 40, merged: true, headRefOid: tip }]);
  const left = (await leave(env, "MESITA-40")).join("\n");
  assertStringIncludes(
    left,
    "dropped build output in worktrees/claude-code/MESITA-40-forty: apps/web/node_modules, apps/web/.next",
  );
  assert(
    await present(join(path, "a.txt")) &&
      !(await present(join(path, "apps/web/node_modules"))),
    "leave keeps the checkout, not its build output",
  );
  await fakeBuild(path);
  const removed = (await remove(env, "MESITA-40")).join("\n");
  assertStringIncludes(
    removed,
    "removed worktrees/claude-code/MESITA-40-forty",
  );
  assertStringIncludes(
    removed,
    "dropped build output in worktrees/claude-code/MESITA-40-forty",
  );
  assert(!(await present(path)));
});

// ── cloud sessions without GraphQL (MESITA-6410) ────────────────────────────

Deno.test("cloud: with GraphQL refused, pr opens and adopts through REST; leave releases the landed clone onto origin/main; a detached adopt cuts the next issue's branch", async () => {
  const f = await makeFixture();
  const clone = await makeClone(f);
  const env = makeEnv(f, { cwd: clone, cloud: CLOUD });
  await add(env, { id: "MESITA-50", slug: "rest", adopt: "." });
  await commitFile(clone, "r.txt", "r\n", "rest subject");
  let open: unknown[] = [];
  f.ghOverride = (args) => {
    if (args[0] === "pr" || (args[0] === "api" && args[1] === "graphql")) {
      return {
        code: 1,
        stdout: "",
        stderr: "HTTP 403: Forbidden (https://api.github.com/graphql)",
      };
    }
    if (args[0] === "api" && args.some((a) => a.includes("&state=open"))) {
      return { code: 0, stdout: JSON.stringify(open), stderr: "" };
    }
    if (args[0] === "api" && args.includes("POST")) {
      return {
        code: 0,
        stdout: JSON.stringify({
          number: 51,
          html_url: "https://github.com/x/y/pull/51",
        }),
        stderr: "",
      };
    }
    if (args[0] === "api" && args.includes("PATCH")) {
      return { code: 0, stdout: "{}", stderr: "" };
    }
    return undefined;
  };
  const created = (await pr(env, { docs: "none: tooling only, no docs" })).join(
    "\n",
  );
  assertStringIncludes(created, "opened https://github.com/x/y/pull/51");
  const post = f.calls.find((c) => c.includes("POST"))!;
  assert(post.includes("head=claude/MESITA-50-rest"), "REST names the head");
  assert(post.includes("base=main"));
  assert(post.includes("title=rest subject"));
  assert(
    post.some((a) => a.startsWith("body=Closes MESITA-50\nDocs: none — ")),
    "the REST body carries Closes and Docs",
  );

  open = [{ number: 51, body: "", draft: true }];
  const adopted = (await pr(env, { docs: "none: tooling only, no docs" })).join(
    "\n",
  );
  assertStringIncludes(
    adopted,
    "adopted PR #51 on claude/MESITA-50-rest (draft",
  );
  const patch = f.calls.find((c) => c.includes("PATCH"))!;
  assert(patch.some((a) => a.startsWith("body=Closes MESITA-50")));

  // The work lands on main; leave clears the clone's claim and parks it detached.
  await git(clone, "push", "-q", "origin", "HEAD:main");
  await git(clone, "fetch", "-q", "origin");
  const left = (await leave(env, "MESITA-50")).join("\n");
  assertStringIncludes(left, "left the cloud clone: MESITA-50 cleared");
  assertStringIncludes(left, "HEAD parked detached on origin/main");
  assertEquals(
    (await defaultRunner("git", [
      "config",
      "--worktree",
      "--get",
      "mesita.issue",
    ], {
      cwd: clone,
    })).code,
    1,
    "the claim is gone",
  );
  assertEquals(
    (await defaultRunner("git", ["symbolic-ref", "-q", "HEAD"], { cwd: clone }))
      .code,
    1,
    "HEAD is detached",
  );

  const next = (await add(env, { id: "MESITA-52", slug: "next", adopt: "." }))
    .join("\n");
  assertStringIncludes(next, "cut branch claude/MESITA-52-next");
  assertStringIncludes(next, "branch=claude/MESITA-52-next");
  assert(!next.includes("PUSH SKIPPED"), "the new branch is pushed");
  assertEquals(
    (await git(clone, "branch", "--show-current")).trim(),
    "claude/MESITA-52-next",
  );
});

// ── MESITA-6813: more agents in parallel ────────────────────────────────────

Deno.test("cloud: a clone whose claim merged starts the next issue with no --adopt and no hand leave; an unmerged one is refused", async () => {
  const f = await makeFixture();
  const clone = await makeClone(f);
  const env = makeEnv(f, { cwd: clone, cloud: CLOUD });
  const first = (await add(env, { id: "MESITA-60", slug: "one" })).join("\n");
  assertStringIncludes(first, "branch=claude/MESITA-60-one");
  const tip = await commitFile(clone, "s.txt", "s\n", "sixty");
  await git(clone, "push", "-q", "origin", "HEAD");
  await git(f.main, "fetch", "-q", "origin"); // the fake GitHub answers from the fixture's main
  await assertRejects(
    () => add(env, { id: "MESITA-61", slug: "two" }),
    WtError,
    "NOT A LOBBY",
  );
  f.prsByOid.set(tip, [{ number: 60, merged: true, headRefOid: tip }]);
  const next = (await add(env, { id: "MESITA-61", slug: "two" })).join("\n");
  assertStringIncludes(next, "left the cloud clone: MESITA-60 cleared");
  assertStringIncludes(next, "cut branch claude/MESITA-61-two");
  assertEquals(
    await git(clone, "config", "--worktree", "--get", "mesita.issue"),
    "MESITA-61",
  );
});

Deno.test("land's notices: main changed a file this branch changes, or the pipeline, and nothing else (MESITA-7666)", async () => {
  assertEquals(mainMovedNotices(["a.ts"], ["b.ts"], 3), []);
  const both = mainMovedNotices(
    ["docs/x.md", "a.ts"],
    ["docs/x.md", "b.ts"],
    2,
  );
  assertEquals(both.length, 1);
  assertStringIncludes(
    both[0],
    "main changed 1 file(s) this branch also changes (docs/x.md)",
  );
  assertStringIncludes(both[0], "land goes on");
  const after = mainMovedNotices(
    ["docs/x.md"],
    ["docs/x.md", "scripts/worktree.ts"],
    2,
    "after",
  );
  assertEquals(
    after.length,
    1,
    "after the checks only the shared files matter",
  );
  assertStringIncludes(after[0], "merging now");
  const pipe = mainMovedNotices(["a.ts"], [
    ".github/workflows/web.yml",
    "scripts/worktree.ts",
    "rules/README.md",
  ], 4);
  assertEquals(pipe.length, 1);
  assertStringIncludes(
    pipe[0],
    "4 commit(s) since this branch left it (scripts/worktree.ts)",
  );
  assertEquals(
    mainMovedNotices(
      ["a.ts"],
      [".github/workflows/web.yml", "rules/README.md"],
      4,
    ),
    [],
  );

  // Against a real repository: silent at the branch point, one line once main moves under the file.
  const f = await makeFixture();
  try {
    const env = makeEnv(f);
    const w = join(f.tmp, "w");
    await git(
      f.main,
      "worktree",
      "add",
      "-q",
      "-b",
      "claude/MESITA-9-x",
      w,
      "main",
    );
    await write(join(w, "README"), "mine\n");
    await git(w, "commit", "-q", "-am", "mine");
    assertEquals(await landNotices(env, w), []);
    await write(join(f.main, "README"), "theirs\n");
    await write(join(f.main, "other"), "x\n");
    await git(f.main, "mv", ".worktreeinclude", "moved");
    await git(f.main, "add", "-A");
    await git(f.main, "commit", "-q", "-m", "theirs");
    await git(f.main, "push", "-q", "origin", "main");
    const lines = await landNotices(env, w);
    assertEquals(lines.length, 1);
    assertStringIncludes(lines[0], "(README)");
    // A file main renamed and the branch edited is seen under its old name.
    await write(join(w, ".worktreeinclude"), "edited\n");
    await git(w, "commit", "-q", "-am", "edit a file main renamed");
    assertStringIncludes((await landNotices(env, w))[0], "2 file(s)");
    // No remote to ask: no notice, and no throw.
    assertEquals(await landNotices(env, f.tmp), []);
  } finally {
    await Deno.remove(f.tmp, { recursive: true });
  }
});

Deno.test("boot's alerts line names a red main and the open deploy-watch issues, and never stops boot (MESITA-7677)", async () => {
  const run = (
    workflowName: string,
    conclusion: string,
    createdAt: string,
  ) => ({
    workflowName,
    conclusion,
    createdAt,
    url: `https://x/${workflowName}/${createdAt}`,
  });
  assertEquals(
    describeAlerts([], [
      run("web", "success", "2"),
      run("web", "failure", "1"),
      run("rules", "cancelled", "3"),
    ]),
    "alerts: none [read: 3 newest push runs on main, 2 workflows; deploy-watch issues]",
    "an older failure a newer success replaced is not red, and a cancelled run is not a failure",
  );
  const red = describeAlerts(
    [{ number: 7073, title: "Outage? 42703 column a.b does not exist" }],
    [
      run("web", "success", "1"),
      run("web", "failure", "2"),
      run("rules", "success", "2"),
    ],
  );
  assertStringIncludes(red, "main is RED on web (https://x/web/2)");
  assert(!red.includes("RED on rules"));
  assertStringIncludes(red, "1 open deploy-watch issue(s): #7073 Outage?");
  const env = (answer: (args: string[]) => Exec) =>
    ({
      runner: (_c: string, args: string[]) => Promise.resolve(answer(args)),
    }) as unknown as Env;
  const issues = JSON.stringify([{ number: 7073, title: "Outage? x" }]);
  assertStringIncludes(
    await alertsLine(
      env(() => ({ code: 1, stdout: "", stderr: "HTTP 403" })),
      ".",
    ),
    "alerts: unknown",
  );
  assertStringIncludes(
    await alertsLine(env(() => ({ code: 0, stdout: "{}", stderr: "" })), "."),
    "alerts: unknown",
  );
  // The halves fail apart: the run query timing out still prints the issues, and the reverse.
  const half = await alertsLine(
    env((args) =>
      args[0] === "issue"
        ? { code: 0, stdout: issues, stderr: "" }
        : { code: 124, stdout: "", stderr: "timeout" }
    ),
    ".",
  );
  assertStringIncludes(half, "#7073");
  assertStringIncludes(half, "push runs unknown");
  const other = await alertsLine(
    env((args) =>
      args[0] === "issue" ? { code: 1, stdout: "", stderr: "" } : {
        code: 0,
        stdout: JSON.stringify([run("web", "failure", "1")]),
        stderr: "",
      }
    ),
    ".",
  );
  assertStringIncludes(other, "main is RED on web");
  assertStringIncludes(other, "deploy-watch issues unknown");
  // A quiet half with the other unknown is not "none".
  assertStringIncludes(
    await alertsLine(
      env((args) =>
        args[0] === "issue"
          ? { code: 0, stdout: "[]", stderr: "" }
          : { code: 1, stdout: "", stderr: "" }
      ),
      ".",
    ),
    "alerts: unknown",
  );
});

Deno.test("land merges only when every required check passed on the head", () => {
  const req = ["a", "b"];
  const done = (name: string, conclusion: string) => ({
    name,
    status: "completed",
    conclusion,
  });
  assertEquals(
    checksVerdict(req, [done("a", "success"), done("b", "skipped")]).state,
    "green",
  );
  assertEquals(
    checksVerdict(req, [done("a", "success")]).pending,
    ["b"],
    "a check that never reported is pending, never green",
  );
  assertEquals(
    checksVerdict(req, [done("a", "success"), done("b", "failure")]).state,
    "red",
  );
  assertEquals(
    checksVerdict(req, [
      done("a", "success"),
      { name: "b", status: "in_progress", conclusion: null },
    ]).state,
    "pending",
  );
});

Deno.test("businessLineFrom takes none:<why> of four words or MESITA-<id>, and withJoin puts it after Docs and Mobile (MESITA-6845)", () => {
  assertEquals(businessLineFrom(undefined), undefined);
  assertEquals(
    businessLineFrom("none: the phone has no payouts page"),
    "Business: none — the phone has no payouts page",
  );
  assertEquals(businessLineFrom("mesita-42"), "Business: MESITA-42");
  for (const bad of ["none: copy only", "touched", "42"]) {
    try {
      businessLineFrom(bad);
      throw new Error("unreachable");
    } catch (e) {
      assert(
        e instanceof WtError && e.what === "INVALID BUSINESS",
        `${bad}: ${e}`,
      );
    }
  }
  assertEquals(
    withJoin(
      "",
      "MESITA-1",
      "Docs: none — x",
      "Mobile: none — y",
      "Business: MESITA-42",
    ),
    "Closes MESITA-1\nDocs: none — x\nMobile: none — y\nBusiness: MESITA-42",
  );
  assertEquals(
    withJoin(
      "",
      "MESITA-1",
      "Docs: none — x",
      undefined,
      "Business: MESITA-42",
    ),
    "Closes MESITA-1\nDocs: none — x\nBusiness: MESITA-42",
  );
  assertEquals(
    withJoin(
      "Closes MESITA-1\nDocs: none — x\nBusiness: none — the author's own reason here\n\nbody",
      "MESITA-1",
      "Docs: none — z",
      undefined,
      "Business: MESITA-42",
    ),
    "Closes MESITA-1\nDocs: none — x\nBusiness: none — the author's own reason here\n\nbody",
    "the author's Business line stays",
  );
});

Deno.test("diagramsLineFrom takes none:<why> of four words, and withJoin writes it once (MESITA-7120)", () => {
  assertEquals(diagramsLineFrom(undefined), undefined);
  const line = diagramsLineFrom("none: a log line, no state moved");
  assertEquals(line, "Diagrams: none — a log line, no state moved");
  for (const bad of ["none: copy only", "updated", "MESITA-42"]) {
    try {
      diagramsLineFrom(bad);
      throw new Error("unreachable");
    } catch (e) {
      assert(
        e instanceof WtError && e.what === "INVALID DIAGRAMS",
        `${bad}: ${e}`,
      );
    }
  }
  const once = withJoin(
    "",
    "MESITA-1",
    "Docs: none — x",
    undefined,
    undefined,
    line,
  );
  assertEquals(once, `Closes MESITA-1\nDocs: none — x\n${line}`);
  assertEquals(
    withJoin(once, "MESITA-1", "Docs: none — x", undefined, undefined, line),
    once,
  );
});
