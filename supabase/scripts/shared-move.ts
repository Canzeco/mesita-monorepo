// Move files inside supabase/supabase/functions/_shared/ and rewrite every
// reference to them (MESITA-5448, backend refactor phase 2: moves only).
//
//   deno run -A scripts/shared-move.ts <plan.json> [--dry]
//
// plan.json maps paths relative to _shared/ to their new place:
//   { "http.ts": "core/http.ts", "reservationist/": "reservations/reservationist/" }
// A file moves with its siblings of the same stem (`x.ts` takes `x.test.ts`,
// `x.contract.test.ts`, `x.fixture.json`), so tests stay beside their file.
// A key ending in `/` moves a whole folder.
//
// Two rewrites, run from the repo root's git file list:
//   1. Every relative path literal ("./x.ts", '../_shared/x.ts', `../${y}`)
//      in a code file is resolved against the file's old folder and, when it
//      or its target moved, recomputed from the new places. This covers
//      imports, `new URL(…, import.meta.url)` and template-literal prefixes.
//   2. Every `_shared/<old path>` mention anywhere else (comments, workflows,
//      shell, docs) becomes `_shared/<new path>`. Migrations are history and
//      are never edited.
import { dirname, join, relative, resolve } from "jsr:@std/path@1";

const REPO = resolve(new URL("../..", import.meta.url).pathname);
const SHARED = join(REPO, "supabase/supabase/functions/_shared");
const CODE_EXT = /\.(ts|tsx|js|mjs|cjs)$/;
const TEXT_EXT = /\.(ts|tsx|js|mjs|cjs|json|md|ya?ml|sh|toml|sql|txt)$/;

const [planPath, ...flags] = Deno.args;
const dry = flags.includes("--dry");
if (!planPath) {
  console.error("usage: shared-move.ts <plan.json> [--dry]");
  Deno.exit(2);
}
const plan: Record<string, string> = JSON.parse(await Deno.readTextFile(planPath));

function listDir(dir: string): string[] {
  const out: string[] = [];
  for (const e of Deno.readDirSync(dir)) {
    const p = join(dir, e.name);
    if (e.isDirectory) out.push(...listDir(p));
    else out.push(p);
  }
  return out;
}

// old absolute path -> new absolute path, files only.
const moves = new Map<string, string>();
// old absolute folder -> new absolute folder (for folder refs like "../x/").
const dirMoves = new Map<string, string>();
for (const [from, to] of Object.entries(plan)) {
  if (from.endsWith("/")) {
    const src = join(SHARED, from);
    const dst = join(SHARED, to);
    dirMoves.set(src.replace(/\/$/, ""), dst.replace(/\/$/, ""));
    for (const f of listDir(src)) moves.set(f, join(dst, relative(src, f)));
    continue;
  }
  const src = join(SHARED, from);
  try {
    Deno.statSync(src);
  } catch {
    throw new Error(`plan names a missing file: ${from}`);
  }
  const stem = from.split("/").pop()!.split(".")[0];
  const srcDir = dirname(src);
  const dstDir = dirname(join(SHARED, to));
  for (const e of Deno.readDirSync(srcDir)) {
    if (!e.isFile) continue;
    if (e.name.split(".")[0] !== stem) continue;
    moves.set(join(srcDir, e.name), join(dstDir, e.name));
  }
}
for (const [src, dst] of moves) {
  try {
    Deno.statSync(dst);
    if (!moves.has(dst)) throw new Error(`target exists: ${relative(REPO, dst)} (from ${relative(REPO, src)})`);
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
  }
}

const git = new Deno.Command("git", { args: ["ls-files", "-z"], cwd: REPO, stdout: "piped" }).outputSync();
const files = new TextDecoder().decode(git.stdout).split("\0").filter(Boolean)
  .filter((f) => !f.startsWith("supabase/supabase/migrations/"))
  .filter((f) => !f.includes("node_modules/"))
  .filter((f) => TEXT_EXT.test(f) || f.endsWith("CLAUDE.md") || f.endsWith("AGENTS.md"));

function exists(p: string): "file" | "dir" | null {
  try {
    const s = Deno.statSync(p);
    return s.isDirectory ? "dir" : "file";
  } catch {
    return null;
  }
}

function newPlaceOf(abs: string): string {
  const f = moves.get(abs);
  if (f) return f;
  for (const [src, dst] of dirMoves) {
    if (abs === src) return dst;
    if (abs.startsWith(src + "/")) return dst + abs.slice(src.length);
  }
  return abs;
}

function rel(fromDir: string, to: string, trailing: boolean): string {
  let r = relative(fromDir, to);
  if (r === "") r = ".";
  if (!r.startsWith(".")) r = "./" + r;
  return trailing && !r.endsWith("/") ? r + "/" : r;
}

const LITERAL = /(["'`])(\.{1,2}\/[^"'`\n$]*?)(?=\1|\$\{)/g;
const BARE_URL = /new URL\((["'])(\.\.?)\1\s*,\s*import\.meta\.url/g;

let changed = 0;
const out = new Map<string, string>();
for (const f of files) {
  const abs = join(REPO, f);
  let text: string;
  try {
    text = await Deno.readTextFile(abs);
  } catch {
    continue;
  }
  let next = text;
  const self = newPlaceOf(abs);
  if (CODE_EXT.test(f)) {
    const oldDir = dirname(abs);
    const newDir = dirname(self);
    next = next.replace(LITERAL, (whole, q: string, spec: string) => {
      const target = resolve(oldDir, spec);
      const kind = exists(target);
      if (!kind) return whole;
      const moved = newPlaceOf(target);
      if (moved === target && newDir === oldDir) return whole;
      const trailing = spec.endsWith("/") || (kind === "dir" && /\/\.?\.?$/.test(spec));
      const fresh = rel(newDir, moved, trailing && spec !== "." && spec !== "..");
      return q + fresh;
    });
    // A bare "." or ".." only counts as a path as `new URL(…, import.meta.url)`.
    if (newDir !== oldDir) {
      next = next.replace(BARE_URL, (_whole, q: string, spec: string) => {
        const moved = newPlaceOf(resolve(oldDir, spec));
        return `new URL(${q}${rel(newDir, moved, false)}${q}, import.meta.url`;
      });
    }
  }
  // `_shared/<old>` mentions. Longest first so "a/b.ts" wins over "b.ts".
  const olds = [...moves.keys(), ...[...dirMoves.keys()].map((d) => d + "/")]
    .map((p) => relative(SHARED, p) + (p.endsWith("/") ? "/" : ""))
    .sort((a, b) => b.length - a.length);
  if (next.includes("_shared/")) {
    for (const o of olds) {
      if (!next.includes("_shared/" + o)) continue;
      const isDir = o.endsWith("/");
      const dst = isDir
        ? relative(SHARED, dirMoves.get(join(SHARED, o).replace(/\/$/, ""))!) + "/"
        : relative(SHARED, moves.get(join(SHARED, o))!);
      const esc = o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?<![\\w-])_shared/${esc}${isDir ? "" : "(?![\\w.-])"}`, "g");
      next = next.replace(re, "_shared/" + dst);
    }
  }
  if (next !== text) {
    out.set(abs, next);
    changed++;
  }
}

console.log(`${moves.size} files move, ${changed} files rewrite`);
if (dry) {
  for (const [s, d] of moves) console.log(`  ${relative(SHARED, s)} -> ${relative(SHARED, d)}`);
  Deno.exit(0);
}
for (const [abs, text] of out) await Deno.writeTextFile(abs, text);
for (const [src, dst] of moves) {
  await Deno.mkdir(dirname(dst), { recursive: true });
  const r = new Deno.Command("git", { args: ["mv", src, dst], cwd: REPO }).outputSync();
  if (!r.success) throw new Error(new TextDecoder().decode(r.stderr));
}
console.log("done");
