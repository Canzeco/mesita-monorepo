// next-migration-version (MESITA-5980): print the version a new migration
// takes, so no author invents a stamp by hand.
//
// The version is one minute after the newest migration on main and on this
// branch, or now (UTC, to the minute) when that is later. Versions run ahead
// of the calendar and the ratchet never goes back (MESITA-2588,
// MESITA-5636): a real date would land older than main's newest and be
// refused. The rule is nextVersion in
// supabase/supabase/functions/_shared/guards/migration-versions.ts.
//
// Usage, from supabase/:
//   deno task migration-next                 fetches origin main, then prints e.g. 20270126094900
//   deno task migration-next my_change       prints 20270126094900_my_change.sql
//   deno task migration-next --no-fetch      reads origin/main as it is locally
//   deno task migration-next --main <ref>    reads <ref> instead of origin/main (no fetch)
// Then `deno task migration-versions --base origin/main --write` names the file in
// migrations.newest. Exit 0 ok · 2 usage or git error.

import { nextVersion } from "../supabase/functions/_shared/guards/migration-versions.ts";

const MIGRATIONS = "supabase/supabase/migrations";
const USAGE = "usage: deno task migration-next [name] [--no-fetch] [--main <ref>]";

class Fail extends Error {}

async function git(root: string | null, args: string[]): Promise<string> {
  const full = root ? ["-C", root, ...args] : args;
  const out = await new Deno.Command("git", { args: full, stdout: "piped", stderr: "piped" }).output();
  const dec = new TextDecoder();
  if (out.code !== 0) throw new Fail(`git ${args.join(" ")} failed: ${dec.decode(out.stderr).trim()}`);
  return dec.decode(out.stdout);
}

async function run(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  let main: string | undefined;
  let fetch = true;
  let name: string | undefined;
  const args = argv.filter((a) => a !== "--");
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--no-fetch") fetch = false;
    else if (a === "--main" || a.startsWith("--main=")) {
      main = a.includes("=") ? a.slice("--main=".length) : args[++i];
      if (!main || main.startsWith("--")) throw new Fail(`--main needs a ref\n${USAGE}`);
      fetch = false;
    } else if (a.startsWith("-") || name !== undefined) throw new Fail(`unknown argument ${a}\n${USAGE}`);
    else name = a;
  }
  if (name !== undefined && !/^[a-z0-9_]+$/.test(name)) {
    throw new Fail(`a migration name is lowercase words joined by _ (got ${name})\n${USAGE}`);
  }

  const root = (await git(null, ["rev-parse", "--show-toplevel"])).trim();
  if (fetch) await git(root, ["fetch", "--no-tags", "--quiet", "origin", "main"]);
  const ref = main ?? "origin/main";
  const onMain = (await git(root, ["ls-tree", "--name-only", `${ref}^{commit}`, `${MIGRATIONS}/`]))
    .split("\n").map((l) => l.trim()).filter(Boolean);
  // The branch's own migrations count too: a second new file lands after the first.
  const here = [...Deno.readDirSync(`${root}/${MIGRATIONS}`)].filter((e) => e.isFile).map((e) => e.name);

  const version = nextVersion([...onMain, ...here], new Date());
  console.log(name ? `${version}_${name}.sql` : version);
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
