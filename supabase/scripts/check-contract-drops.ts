// check-contract-drops (MESITA-5427): a migration may drop, rename or tighten
// only what the functions on base no longer use.
//
// Supabase's GitHub integration applies a merge's migrations minutes before it
// redeploys the functions, so for those minutes the base tree's functions run
// against the new schema. This fails a PR whose ADDED migrations hold a
// non-exempt destructive statement whose name the BASE tree's non-test code
// under supabase/supabase/functions/ still uses. The logic is pure, in
// supabase/supabase/functions/_shared/guards/: contract-drops.ts parses,
// contract-drops-decide.ts decides and renders (tested there); this file only
// reads git and prints. Rule: supabase/CLAUDE.md#contract-drops.
//
// Usage (paths are repo-root relative; every git runs as `git -C <root>`):
//   cd supabase && deno task contract-drops --base origin/main            # local, before pushing
//   cd supabase && deno task contract-drops --base HEAD^1 --head HEAD     # CI: HEAD is the PR merge commit
//   deno task contract-drops --help
// Without --head the range is merge-base(<base>, HEAD)..HEAD plus uncommitted
// and untracked migration files. A lone `--` is ignored.
//
// Exemptions, on the line above the statement:
//   -- contract-drop-ok: #<PR>             a merged PR on base that removed the last use
//                                          (checked: its commit must touch supabase/supabase/functions/)
//   -- contract-drop-ok: unused <reason>   nothing ever used it; printed loudly in the step summary
//
// Exit 0 ok · 1 CONTRACT_DROP / CONTRACT_DROP_EXEMPT_UNVERIFIED · 2 CONTRACT_DROP_USAGE /
// CONTRACT_DROP_GIT / CONTRACT_DROP_INTERNAL. Writes nothing but $GITHUB_STEP_SUMMARY.

import {
  baseDefinitions,
  destructiveAcross,
  namesToLookUp,
  parseMigration,
} from "../supabase/functions/_shared/guards/contract-drops.ts";
import {
  decide,
  render,
  type Result,
  usedBy,
  USAGE,
  usesWord,
} from "../supabase/functions/_shared/guards/contract-drops-decide.ts";

const MIGRATIONS = "supabase/supabase/migrations";
const FUNCTIONS = "supabase/supabase/functions";

class GitError extends Error {
  constructor(readonly args: string[], readonly stderr: string) {
    super(`git ${args.join(" ")} failed${stderr ? `: ${stderr.trim()}` : ""}`);
  }
}

class UsageError extends Error {}

async function exec(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out = await new Deno.Command("git", { args, stdout: "piped", stderr: "piped" }).output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

function parseArgv(argv: string[]): { help: true } | { help: false; base: string; head?: string } {
  let base: string | undefined;
  let head: string | undefined;
  const args = argv.filter((a) => a !== "--");
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--help" || a === "-h") return { help: true };
    const eq = /^--(base|head)=(.+)$/.exec(a);
    if (eq) {
      if (eq[1] === "base") base = eq[2];
      else head = eq[2];
      continue;
    }
    if (a === "--base" || a === "--head") {
      const v = args[++i];
      if (!v || v.startsWith("--")) throw new UsageError(`${a} needs a ref`);
      if (a === "--base") base = v;
      else head = v;
      continue;
    }
    throw new UsageError(`unknown argument ${a}`);
  }
  if (!base) throw new UsageError("--base is required");
  return { help: false, base, head };
}

async function main(argv: string[]): Promise<Result | "help"> {
  let opts;
  try {
    opts = parseArgv(argv);
  } catch (e) {
    if (e instanceof UsageError) return { code: "CONTRACT_DROP_USAGE", message: e.message };
    throw e;
  }
  if (opts.help) return "help";
  const { base, head } = opts;

  const top = await exec(["rev-parse", "--show-toplevel"]);
  if (top.code !== 0) throw new GitError(["rev-parse", "--show-toplevel"], top.stderr);
  const root = top.stdout.trim();
  const git = async (args: string[], ok = [0]) => {
    const r = await exec(["-C", root, ...args]);
    if (!ok.includes(r.code)) throw new GitError(args, r.stderr);
    return r;
  };
  const sha = async (ref: string) => {
    const r = await exec(["-C", root, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    if (r.code !== 0) throw new GitError(["rev-parse", "--verify", `${ref}^{commit}`], r.stderr || `${ref} is not a commit here`);
    return r.stdout.trim();
  };
  const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

  const baseSha = await sha(base);
  let headSha: string;
  let fromSha: string;
  const added = new Map<string, () => Promise<string>>();
  if (head) {
    headSha = await sha(head);
    fromSha = baseSha;
    const diff = await git(["diff", "--no-renames", "--diff-filter=A", "--name-only", fromSha, headSha, "--", MIGRATIONS]);
    for (const f of lines(diff.stdout)) added.set(f, async () => (await git(["show", `${headSha}:${f}`])).stdout);
  } else {
    headSha = await sha("HEAD");
    fromSha = (await git(["merge-base", baseSha, headSha])).stdout.trim();
    const fromDisk = (f: string) => () => Deno.readTextFile(`${root}/${f}`);
    const committed = await git(["diff", "--no-renames", "--diff-filter=A", "--name-only", fromSha, headSha, "--", MIGRATIONS]);
    const staged = await git(["diff", "--no-renames", "--diff-filter=A", "--name-only", "HEAD", "--", MIGRATIONS]);
    const untracked = await git(["ls-files", "--others", "--exclude-standard", "--", MIGRATIONS]);
    for (const f of [...lines(committed.stdout), ...lines(staged.stdout), ...lines(untracked.stdout)]) {
      added.set(f, fromDisk(f));
    }
  }
  const range = `base ${baseSha.slice(0, 7)}..head ${head ? headSha.slice(0, 7) : `${headSha.slice(0, 7)}+worktree`}`;
  const migrations = await Promise.all(
    [...added].filter(([f]) => f.endsWith(".sql")).map(async ([file, read]) => ({ file, raw: await read() })),
  );

  // Base definitions of the functions and views the PR drops (for drop + recreate).
  const dropped = new Set<string>();
  for (const m of migrations) {
    for (const d of parseMigration(m.raw, m.file).destructive) {
      if (d.op === "drop" && (d.kind === "function" || d.kind === "view")) dropped.add(d.name);
    }
  }
  const baseFiles = new Set<string>();
  for (const name of dropped) {
    const r = await git(["grep", "-l", "-i", "-w", "-F", "-e", name, baseSha, "--", MIGRATIONS], [0, 1]);
    for (const l of lines(r.stdout)) baseFiles.add(l.slice(baseSha.length + 1));
  }
  const baseRaw = await Promise.all(
    [...baseFiles].map(async (file) => ({ file, raw: (await git(["show", `${baseSha}:${file}`])).stdout })),
  );
  // Where a name appears as a whole word in base's non-test function code
  // (git grep finds candidates; a mention only inside a comment is no use).
  const source = new Map<string, Promise<string>>();
  const read = (file: string) => {
    if (!source.has(file)) source.set(file, git(["show", `${baseSha}:${file}`]).then((r) => r.stdout));
    return source.get(file)!;
  };
  const filesUsing = async (name: string) => {
    const r = await git(
      ["grep", "-l", "-w", "-F", "-e", name, baseSha, "--", FUNCTIONS, ":(exclude)*.test.ts", ":(exclude)*_test.ts"],
      [0, 1],
    );
    const files = lines(r.stdout).map((l) => l.slice(baseSha.length + 1));
    const hits = await Promise.all(files.map(async (f) => usesWord(await read(f), name)));
    return files.filter((_, k) => hits[k]);
  };

  // A recreated function may lose a defaulted argument the base code never names.
  const baseDefs = baseDefinitions(baseRaw);
  const argNames = new Set<string>();
  for (const name of dropped) {
    for (const f of baseDefs.functions.get(name) ?? []) for (const a of f.args) if (a.default && a.name) argNames.add(a.name);
  }
  const argsUsed = new Set<string>();
  for (const a of argNames) if ((await filesUsing(a)).length) argsUsed.add(a);
  const statements = destructiveAcross(migrations, baseDefs, (a) => argsUsed.has(a));

  const usedOnBase: Record<string, string[]> = {};
  for (const name of namesToLookUp(statements)) usedOnBase[name] = await filesUsing(name);

  // Verify `#<PR>` exemptions, only on statements that would otherwise fail.
  const prs = new Set<number>();
  for (const d of statements) {
    if (d.exemption?.kind === "pr" && (d.kind === "unresolved" || usedBy(d, usedOnBase).length)) prs.add(d.exemption.pr);
  }
  const exemptions: Record<number, { ok: boolean; why: string }> = {};
  if (prs.size) {
    const find = async (pr: number) =>
      lines((await git(["log", baseSha, "-E", `--grep=\\(#${pr}\\)$`, "--format=%H", "-n", "1"])).stdout)[0];
    // CI checks out depth 2, so the base tip's parent is missing and
    // diff-tree on it lists nothing (MESITA-5467: a PR merged as the base tip
    // read "touched nothing"). Unshallow once before reading any exemption.
    const shallow = (await git(["rev-parse", "--is-shallow-repository"])).stdout.trim() === "true";
    if (shallow) await git(["fetch", "--no-tags", "--filter=blob:none", "--unshallow", "origin", baseSha]);
    for (const pr of prs) {
      const commit = await find(pr);
      if (!commit) {
        exemptions[pr] = { ok: false, why: `no commit ending "(#${pr})" is reachable from base ${baseSha.slice(0, 7)} (full history searched)` };
        continue;
      }
      const touched = lines((await git(["diff-tree", "--no-commit-id", "--name-only", "-r", commit, "--", FUNCTIONS])).stdout);
      exemptions[pr] = touched.length
        ? { ok: true, why: `merged as ${commit.slice(0, 7)}` }
        : { ok: false, why: `#${pr} (${commit.slice(0, 7)}) touched nothing under ${FUNCTIONS}/` };
    }
  }

  return decide({ statements, usedOnBase, exemptions, range });
}

if (import.meta.main) {
  let result: Result | "help";
  try {
    result = await main(Deno.args);
  } catch (e) {
    if (e instanceof GitError) {
      const v = await exec(["--version"]).catch(() => ({ stdout: "git --version failed" }));
      const at = Deno.args.indexOf("--base");
      const base = at >= 0 ? Deno.args[at + 1] : Deno.args.find((a) => a.startsWith("--base="))?.slice(7);
      result = { code: "CONTRACT_DROP_GIT", message: e.message, detail: v.stdout.trim(), base };
    } else {
      const err = e instanceof Error ? e : new Error(String(e));
      const stack = (err.stack ?? "").split("\n").slice(1, 6).map((l) => l.trim()).join("\n");
      result = { code: "CONTRACT_DROP_INTERNAL", message: err.message, detail: stack };
    }
  }
  if (result === "help") {
    console.log(USAGE);
    Deno.exit(0);
  }
  const out = render(result);
  if (out.stdout) console.log(out.stdout);
  if (out.stderr) console.error(out.stderr);
  const summaryPath = Deno.env.get("GITHUB_STEP_SUMMARY");
  if (summaryPath) {
    try {
      await Deno.writeTextFile(summaryPath, out.summary + "\n", { append: true });
    } catch (e) {
      console.error(`contract-drops: could not write $GITHUB_STEP_SUMMARY (${e instanceof Error ? e.message : e})`);
    }
  }
  Deno.exit(out.exitCode);
}
