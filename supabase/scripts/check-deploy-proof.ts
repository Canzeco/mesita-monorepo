// check-deploy-proof (MESITA-5904): proves a push to main reached the cloud.
//
// The Supabase GitHub integration deploys the functions and its check stays
// green when Supabase's API fails under it. This reads the cloud instead:
// every function config.toml declares must be ACTIVE, and every function
// whose code the push changed must have been redeployed after the push. It
// asks again every --interval seconds until that holds or --timeout minutes
// pass; then it prints what it saw and fails. The logic is pure, in
// supabase/supabase/functions/_shared/guards/deploy-proof.ts (tested there).
//
// Migrations too (MESITA-7668): the newest version at the push, and every
// version the push added, must be in the cloud's ledger. And both halves are
// judged against origin/main as it is at judge time: a function or a
// migration a later commit removed is no longer owed.
//
// Usage, from supabase/ (needs git, the supabase CLI and SUPABASE_ACCESS_TOKEN
// or `supabase login`, and a linked project for the ledger read:
// supabase/.temp/project-ref; reads the checked-out tree, which must be --sha):
//   deno task deploy-proof --sha <pushed sha> [--before <previous main sha>]
//     [--timeout 25] [--interval 30]
// Without --before (or with GitHub's all-zero sha) the diff is <sha>^..<sha>.
// Exit 0 deployed · 1 not deployed by the deadline · 2 usage or git error.
// Writes nothing but $GITHUB_STEP_SUMMARY.

import {
  changedFunctions,
  type CloudFunction,
  declaredFunctions,
  FUNCTIONS,
  judge,
  ledgerSql,
  MIGRATIONS,
  migrationVersions,
  moduleGraph,
  owedMigrations,
  parseCloud,
  parseLedger,
  pendingMigrations,
  render,
  renderMigrations,
  stillOnMain,
  type Verdict,
} from "../supabase/functions/_shared/guards/deploy-proof.ts";

const PROJECT_REF = "yjalywfzdelacdzccpgb";
const CONFIG = "supabase/supabase/config.toml";

const dec = new TextDecoder();

async function run(cmd: string, args: string[], cwd?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  const out = await new Deno.Command(cmd, { args, cwd, stdout: "piped", stderr: "piped" }).output();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

function usage(msg: string): never {
  console.error(`deploy-proof: ${msg}`);
  console.error("usage: deno task deploy-proof --sha <sha> [--before <sha>] [--timeout <minutes>] [--interval <seconds>]");
  Deno.exit(2);
}

function parseArgs(argv: string[]) {
  const opts: Record<string, string> = {};
  const args = argv.filter((a) => a !== "--");
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i];
    if (!["--sha", "--before", "--timeout", "--interval"].includes(k) || args[i + 1] === undefined) usage(`bad argument ${k}`);
    opts[k.slice(2)] = args[i + 1];
  }
  if (!opts.sha) usage("--sha is required");
  const timeout = Number(opts.timeout ?? 25);
  const interval = Number(opts.interval ?? 30);
  if (!(timeout > 0) || !(interval > 0)) usage("--timeout and --interval are positive numbers");
  const before = opts.before && !/^0+$/.test(opts.before) ? opts.before : `${opts.sha}^`;
  return { sha: opts.sha, before, timeoutMs: timeout * 60_000, intervalMs: interval * 1000 };
}

async function git(root: string, args: string[]): Promise<string> {
  const r = await run("git", ["-C", root, ...args]);
  if (r.code !== 0) {
    console.error(`deploy-proof: git ${args.join(" ")} failed: ${r.stderr.trim()}`);
    Deno.exit(2);
  }
  return r.stdout;
}

async function listCloud(root: string): Promise<CloudFunction[] | string> {
  const r = await run("supabase", ["functions", "list", "--project-ref", PROJECT_REF, "-o", "json"], `${root}/supabase`);
  if (r.code !== 0) return `supabase functions list failed: ${(r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ")}`;
  try {
    return parseCloud(r.stdout);
  } catch (e) {
    return (e as Error).message;
  }
}

/** The owed versions the ledger holds, read with one read-only query through the Management API. */
async function readLedger(root: string, owed: string[]): Promise<Set<string> | string> {
  // --agent no keeps the plain JSON list on stdout; the CLI's notices go to stderr.
  const r = await run("supabase", ["db", "query", "--linked", "--agent", "no", "--output-format", "json", ledgerSql(owed)], `${root}/supabase`);
  if (r.code !== 0) return `the migration ledger could not be read: ${(r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ")}`;
  try {
    return parseLedger(r.stdout);
  } catch (e) {
    return (e as Error).message;
  }
}

/** The functions and migrations origin/main holds now, or null when main cannot be read. */
async function mainNow(root: string): Promise<{ declared: string[]; migrations: string[] } | null> {
  if ((await run("git", ["-C", root, "fetch", "--quiet", "origin", "main"])).code !== 0) return null;
  const config = await run("git", ["-C", root, "show", `origin/main:${CONFIG}`]);
  const files = await run("git", ["-C", root, "ls-tree", "--name-only", "origin/main", `${MIGRATIONS}/`]);
  if (config.code !== 0 || files.code !== 0) return null;
  return { declared: declaredFunctions(config.stdout), migrations: migrationVersions(files.stdout.split("\n")) };
}

function summary(text: string) {
  const path = Deno.env.get("GITHUB_STEP_SUMMARY");
  if (path) Deno.writeTextFileSync(path, text, { append: true });
}

async function main() {
  const args = parseArgs(Deno.args);
  const { timeoutMs, intervalMs } = args;
  const root = (await git(".", ["rev-parse", "--show-toplevel"])).trim();
  const head = (await git(root, ["rev-parse", "HEAD"])).trim();
  const sha = (await git(root, ["rev-parse", args.sha])).trim();
  if (head !== sha) usage(`the checkout is ${head}, not ${sha}: the graph is read from the working tree`);
  const before = args.before === `${args.sha}^` ? `${sha}^` : args.before;

  const since = Number((await git(root, ["show", "-s", "--format=%ct", sha])).trim()) * 1000;
  const changedFiles = (await git(root, ["diff", "--name-only", before, sha])).split("\n").filter(Boolean);
  const declared = declaredFunctions(Deno.readTextFileSync(`${root}/${CONFIG}`));
  const read = (p: string) => {
    try {
      return Deno.readTextFileSync(`${root}/${p}`);
    } catch {
      return null;
    }
  };
  const graphs = new Map(declared.map((n) => [n, moduleGraph(`${FUNCTIONS}/${n}/index.ts`, read)]));
  const changed = changedFunctions(graphs, changedFiles);
  console.log(`deploy-proof: ${sha.slice(0, 9)} changes ${changed.length} of ${declared.length} declared functions: ${changed.join(", ") || "none"}`);
  const atSha = migrationVersions((await git(root, ["ls-tree", "--name-only", sha, `${MIGRATIONS}/`])).split("\n"));
  const added = migrationVersions((await git(root, ["diff", "--name-only", "--diff-filter=A", before, sha, "--", MIGRATIONS])).split("\n"));
  const owedAtPush = owedMigrations(atSha, added);
  console.log(`deploy-proof: the ledger owes ${owedAtPush.join(", ") || "nothing"} (${added.length} added by this push)`);

  const deadline = Date.now() + timeoutMs;
  let last: { verdict: Verdict; cloud: CloudFunction[]; owed: string[]; pending: string[]; declared: number } | null = null;
  let lastError = "";
  for (;;) {
    const cloud = await listCloud(root);
    const ledger = typeof cloud === "string" || owedAtPush.length === 0 ? new Set<string>() : await readLedger(root, owedAtPush);
    if (typeof cloud === "string" || typeof ledger === "string") {
      lastError = typeof cloud === "string" ? cloud : ledger as string;
      console.log(`deploy-proof: ${lastError}; asking again`);
    } else {
      lastError = "";
      let verdict = judge(declared, changed, cloud, since);
      let owed = owedAtPush;
      let count = declared.length;
      if (!verdict.ok || pendingMigrations(owed, ledger).length > 0) {
        // Judge against main as it is now: what a later commit removed is no longer owed.
        const main = await mainNow(root);
        if (main) {
          const kept = stillOnMain(declared, main.declared);
          verdict = judge(kept, stillOnMain(changed, main.declared), cloud, since);
          owed = stillOnMain(owedAtPush, main.migrations);
          count = kept.length;
        } else console.log("deploy-proof: origin/main could not be read; judging the push's own tree");
      }
      const pending = pendingMigrations(owed, ledger);
      last = { verdict, cloud, owed, pending, declared: count };
      if (verdict.ok && pending.length === 0) break;
      console.log(`deploy-proof: waiting on ${[...verdict.stale, ...verdict.missing, ...pending.map((v) => `migration ${v}`)].join(", ")}`);
    }
    if (Date.now() + intervalMs > deadline) break;
    await new Promise((r) => setTimeout(r, intervalMs));
  }

  if (!last || lastError) {
    const msg = `### Deploy proof for ${sha.slice(0, 9)}: NOT proven\n\nThe cloud could not be read for ${timeoutMs / 60_000} minutes: ${lastError}\n`;
    console.log(msg);
    summary(msg);
    Deno.exit(1);
  }
  const ok = last.verdict.ok && last.pending.length === 0;
  // The heading speaks for both halves: a pending migration is NOT deployed too.
  const text = render({ ...last.verdict, ok }, last.cloud, last.declared, sha) + renderMigrations(last.owed, last.pending);
  console.log(text);
  summary(text);
  if (!last.verdict.ok) {
    console.error(
      `deploy-proof: not deployed after ${timeoutMs / 60_000} minutes. Redeploy from supabase/: supabase functions deploy <name> --project-ref ${PROJECT_REF}`,
    );
  }
  if (last.pending.length > 0) {
    console.error(
      `deploy-proof: ${last.pending.join(", ")} not in the ledger after ${timeoutMs / 60_000} minutes. Read the Supabase integration's run on this commit: a migration that failed to apply blocks every later one.`,
    );
  }
  if (!ok) Deno.exit(1);
}

if (import.meta.main) await main();
