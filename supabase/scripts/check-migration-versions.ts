// check-migration-versions (MESITA-5636): a migration a PR adds must carry a
// version that current main does not hold and that is later than main's newest.
//
// The ledger is keyed by version, so a second file with a version main
// already holds is skipped by the cloud as already applied. A PR's checks
// judge the tree they ran on; this judges the PR's added files against main as
// it is when this runs, so a re-run after main moved goes red. The logic is
// pure, in supabase/supabase/functions/_shared/guards/migration-versions.ts
// (tested beside it); this file only reads git and prints.
//
// MESITA-5840: a PR that adds a migration also names the newest migration of
// the tree it would land on one line of supabase/supabase/migrations.newest.
// That line is the lock: two PRs that each add a migration both change it, so
// GitHub refuses the second as a conflict the moment the first lands.
//
// Usage (every git runs as `git -C <root>`):
//   cd supabase && git fetch origin main && deno task migration-versions --base origin/main
//       local, before landing: merge-base(<base>, HEAD)..HEAD plus staged and untracked files
//   deno task migration-versions --base origin/main --write
//       the same, after writing the newest migration's name into migrations.newest
//   deno task migration-versions --base HEAD^1 --head HEAD --main FETCH_HEAD
//       CI on a PR: HEAD is the merge commit, FETCH_HEAD is main fetched this minute
//   deno task migration-versions --base HEAD^1 --head HEAD
//       CI on main: the commit that just landed, against the main it landed on
// --main defaults to --base. A lone `--` is ignored.
//
// Exit 0 ok · 1 MIGRATION_VERSION_TAKEN / MIGRATION_VERSION_OLD / MIGRATION_NEWEST_UNNAMED · 2 usage or git error.

import {
  judgeAdded,
  judgeNewest,
  NEWEST_FILE,
  newestOf,
  withNewest,
} from "../supabase/functions/_shared/guards/migration-versions.ts";

const MIGRATIONS = "supabase/supabase/migrations";
const USAGE = "usage: deno task migration-versions --base <ref> [--head <ref>] [--main <ref>] [--write]";

class Fail extends Error {}

async function exec(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out = await new Deno.Command("git", { args, stdout: "piped", stderr: "piped" }).output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

function parseArgv(argv: string[]): { base: string; head?: string; main?: string; write: boolean } {
  const opts: Record<string, string> = {};
  const write = argv.includes("--write");
  const args = argv.filter((a) => a !== "--" && a !== "--write");
  for (let i = 0; i < args.length; i++) {
    const eq = /^--(base|head|main)(?:=(.+))?$/.exec(args[i]);
    if (!eq) throw new Fail(`unknown argument ${args[i]}\n${USAGE}`);
    const value = eq[2] ?? args[++i];
    if (!value || value.startsWith("--")) throw new Fail(`--${eq[1]} needs a ref\n${USAGE}`);
    opts[eq[1]] = value;
  }
  if (!opts.base) throw new Fail(`--base is required\n${USAGE}`);
  if (write && opts.head) throw new Fail(`--write edits the working tree, so it takes no --head\n${USAGE}`);
  return { base: opts.base, head: opts.head, main: opts.main, write };
}

async function run(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const { base, head, main, write } = parseArgv(argv);
  const top = await exec(["rev-parse", "--show-toplevel"]);
  if (top.code !== 0) throw new Fail(`not a git checkout: ${top.stderr.trim()}`);
  const root = top.stdout.trim();
  const git = async (args: string[]) => {
    const r = await exec(["-C", root, ...args]);
    if (r.code !== 0) throw new Fail(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
    return r.stdout;
  };
  const sha = async (ref: string) => (await git(["rev-parse", "--verify", `${ref}^{commit}`])).trim();
  const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
  const addedBetween = async (from: string, to: string) =>
    lines(await git(["diff", "--no-renames", "--diff-filter=A", "--name-only", from, to, "--", MIGRATIONS]));

  const baseSha = await sha(base);
  const mainSha = main ? await sha(main) : baseSha;
  // `tree` and `newestText`: the migrations and the migrations.newest of the
  // tree that would land: --head's, else the working tree.
  let added: string[];
  let tree: string[];
  let newestText: string | null = null;
  if (head) {
    const headSha = await sha(head);
    added = await addedBetween(baseSha, headSha);
    tree = lines(await git(["ls-tree", "--name-only", headSha, `${MIGRATIONS}/`]));
    // Absent is an answer; present and unreadable (a blob a partial clone could not fetch) is an error.
    if ((await git(["ls-tree", "--name-only", headSha, "--", NEWEST_FILE])).trim()) {
      newestText = await git(["show", `${headSha}:${NEWEST_FILE}`]);
    }
  } else {
    const headSha = await sha("HEAD");
    const from = (await git(["merge-base", baseSha, headSha])).trim();
    added = [
      ...await addedBetween(from, headSha),
      ...lines(await git(["diff", "--no-renames", "--diff-filter=A", "--name-only", "HEAD", "--", MIGRATIONS])),
      ...lines(await git(["ls-files", "--others", "--exclude-standard", "--", MIGRATIONS])),
    ];
    tree = [...Deno.readDirSync(`${root}/${MIGRATIONS}`)].filter((e) => e.isFile).map((e) => e.name);
    // A committed migration renamed since (a re-timestamp not committed yet) is no longer added.
    const present = new Set(tree);
    added = added.filter((f) => present.has(f.split("/").pop()!));
    const path = `${root}/${NEWEST_FILE}`;
    try {
      newestText = await Deno.readTextFile(path);
    } catch (e) {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
    }
    const newest = newestOf(tree);
    // A branch that adds no migration leaves the line alone: touching it would conflict with every migration PR.
    if (write && added.length === 0) console.log(`no new migration on this branch; ${NEWEST_FILE} is left as it is`);
    if (write && newest && added.length) {
      newestText = withNewest(newestText, newest);
      await Deno.writeTextFile(path, newestText);
      console.log(`wrote ${newest} into ${NEWEST_FILE}; commit it`);
    }
  }
  added = [...new Set(added)];
  const onMain = lines(await git(["ls-tree", "--name-only", mainSha, `${MIGRATIONS}/`]));

  // An old or taken version is re-timestamped first; the name follows the new version.
  let refusals = judgeAdded(added, onMain);
  if (refusals.length === 0) refusals = judgeNewest(added, onMain, tree, newestText);
  for (const r of refusals) {
    console.log(`${r.code}: ${r.message}`);
    if (Deno.env.get("GITHUB_ACTIONS")) console.log(`::error file=${MIGRATIONS}/${r.file}::${r.code}: ${r.message}`);
  }
  if (refusals.length) return 1;
  console.log(`ok: ${added.length} new migration(s), each later than everything on main ${mainSha.slice(0, 7)}${
    added.length ? `, the newest named in ${NEWEST_FILE}` : ""
  }`);
  return 0;
}

if (import.meta.main) {
  try {
    Deno.exit(await run(Deno.args));
  } catch (e) {
    if (!(e instanceof Fail)) throw e;
    console.error(e.message);
    Deno.exit(2);
  }
}
