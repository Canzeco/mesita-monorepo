// Rename Edge Functions (MESITA-5449, backend refactor phase 3).
//
//   deno run -A scripts/ef-rename.ts <map.txt> <prefix>
//
// map.txt holds "old new" per line. Only lines whose OLD name starts with
// <prefix> are applied (one caller per PR). For each: the folder moves
// (git mv) and every whole-name mention in the repo becomes the new name —
// the config.toml block, serveJson names, X-Internal-Caller values, the apps'
// fetch paths, render/, elevenlabs/, docs. A whole name is one not touching
// another [A-Za-z0-9-] character, so `x-get-place` never rewrites inside
// `x-get-place-create`. Migrations are history and are never edited; the
// cron.job URLs are repointed by a new migration.
import { join, resolve } from "jsr:@std/path@1";

const REPO = resolve(new URL("../..", import.meta.url).pathname);
const FUNCTIONS = join(REPO, "supabase/supabase/functions");
const [mapPath, prefix] = Deno.args;
if (!mapPath || !prefix) {
  console.error("usage: ef-rename.ts <map.txt> <old-name-prefix>");
  Deno.exit(2);
}

const pairs = (await Deno.readTextFile(mapPath)).split("\n")
  .map((l) => l.trim().split(/\s+/))
  .filter((p) => p.length === 2 && p[0].startsWith(prefix))
  .filter(([old]) => {
    try {
      return Deno.statSync(join(FUNCTIONS, old)).isDirectory;
    } catch {
      console.log(`skip ${old}: no folder`);
      return false;
    }
  })
  .sort((a, b) => b[0].length - a[0].length);
if (pairs.length === 0) Deno.exit(0);

const git = new Deno.Command("git", { args: ["ls-files", "-z"], cwd: REPO, stdout: "piped" }).outputSync();
const files = new TextDecoder().decode(git.stdout).split("\0").filter(Boolean)
  .filter((f) => !f.startsWith("supabase/supabase/migrations/"))
  // Its fixtures are made-up slugs whose prefix relations are the test.
  .filter((f) => !f.endsWith("_shared/guards/leftover-efs.test.ts"))
  .filter((f) => !/(^|\/)(node_modules|pnpm-lock\.yaml|package-lock\.json|deno\.lock)/.test(f))
  .filter((f) => /\.(ts|tsx|js|mjs|cjs|json|md|ya?ml|sh|toml|sql|txt|html|css)$/.test(f));

const res = pairs.map(([o, n]) => [new RegExp(`(?<![A-Za-z0-9-])${o}(?![A-Za-z0-9-])`, "g"), n] as const);
let changed = 0;
for (const f of files) {
  const abs = join(REPO, f);
  let text: string;
  try {
    text = await Deno.readTextFile(abs);
  } catch {
    continue;
  }
  let next = text;
  for (const [re, n] of res) next = next.replace(re, n);
  if (next !== text) {
    await Deno.writeTextFile(abs, next);
    changed++;
  }
}
for (const [o, n] of pairs) {
  const r = new Deno.Command("git", { args: ["mv", join(FUNCTIONS, o), join(FUNCTIONS, n)], cwd: REPO }).outputSync();
  if (!r.success) throw new Error(new TextDecoder().decode(r.stderr));
}
console.log(`${pairs.length} functions renamed, ${changed} files rewritten`);
console.log(pairs.map(([o, n]) => `${o} ${n}`).join("\n"));
