// auth-settings (MESITA-8207): production's Auth settings against
// supabase/supabase/auth-settings.json. What may be written is decided in
// supabase/supabase/functions/_shared/guards/auth-settings.ts (tested there).
//
// Usage, from supabase/:
//   deno task auth-settings check                 production against the file; writes nothing
//   deno task auth-settings apply --before <sha>  writes the keys the file changed since <sha>
//   deno task auth-settings restore               writes the file over every difference
//   deno task auth-settings diff --base <ref>     the file against <ref>'s; no token, no network
// All but diff need SUPABASE_ACCESS_TOKEN. .github/workflows/supabase-auth.yml
// runs them on main; a pull request only runs diff (supabase.yml).
//
// It prints the listed keys and nothing else of production's answer: that answer
// also holds secrets, and the logs are public.
// Exit 0 production equals the file · 1 it does not, or a refusal · 2 usage or API error.

import { describe, parseSettings, patchBody, plan, readLive, same, type Settings } from "../supabase/functions/_shared/guards/auth-settings.ts";

const API = "https://api.supabase.com/v1/projects/yjalywfzdelacdzccpgb/config/auth";
const PATH = "supabase/supabase/auth-settings.json";

function die(msg: string): never {
  console.error(`auth-settings: ${msg}`);
  Deno.exit(2);
}

async function call(method: "GET" | "PATCH", body?: unknown): Promise<Settings> {
  const token = Deno.env.get("SUPABASE_ACCESS_TOKEN");
  if (!token) die("SUPABASE_ACCESS_TOKEN is not set");
  const res = await fetch(API, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  // Status only: the body of an answer here is never printed.
  if (!res.ok) {
    await res.body?.cancel();
    die(`${method} config/auth answered ${res.status}`);
  }
  return readLive(await res.json());
}

/** The file at a commit: null when that commit has none. An unreadable commit is an error. Not
 *  validated: an older file may hold a key KEYS has since dropped. */
async function fileAt(ref: string): Promise<Settings | null> {
  const git = (...args: string[]) => new Deno.Command("git", { args, stdout: "piped", stderr: "piped" }).output();
  if (!(await git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`)).success) die(`cannot read commit ${ref}`);
  const listed = await git("ls-tree", "--full-tree", "--name-only", ref, "--", PATH);
  if (!listed.success) die(`cannot list ${ref}`);
  if (listed.stdout.length === 0) return null;
  const shown = await git("show", `${ref}:${PATH}`);
  if (!shown.success) die(`cannot read ${PATH} at ${ref}`);
  return JSON.parse(new TextDecoder().decode(shown.stdout)) as Settings;
}

const MODES: Record<string, string | undefined> = { check: undefined, restore: undefined, apply: "--before", diff: "--base" };
const [mode, flag, ref, ...rest] = Deno.args.filter((a) => a !== "--");
if (!Object.hasOwn(MODES, mode ?? "") || flag !== MODES[mode] || (flag && !ref) || rest.length) {
  die("usage: check | restore | apply --before <sha> | diff --base <ref>");
}

const file = parseSettings(Deno.readTextFileSync(new URL("../supabase/auth-settings.json", import.meta.url)));

if (mode === "diff") {
  const base = await fileAt(ref);
  if (!base) {
    console.log("auth-settings: the base has no file; the first merge only compares and writes nothing");
    Deno.exit(0);
  }
  const keys = [...new Set([...Object.keys(base), ...Object.keys(file)])].filter((k) => !same(base[k], file[k]));
  console.log(keys.length ? "auth-settings: merging this changes production's" : "auth-settings: no change");
  for (const k of keys) console.log(describe(k, base[k], file[k]));
  Deno.exit(0);
}

const before = mode === "apply" && !/^0+$/.test(ref) ? await fileAt(ref) : null;
const live = await call("GET");
const { apply, drift, unknown } = plan(file, before, live);
const write = mode === "restore" ? [...apply, ...drift] : apply;

for (const k of unknown) console.log(`${k}: the Management API has no such setting`);
if (unknown.length || (drift.length && mode !== "restore")) {
  for (const k of drift) console.log(`differs, production -> file · ${describe(k, live[k], file[k])}`);
  console.log("auth-settings: production is not what the file says; nothing was written.");
  console.log("Keep production's value: put it in the file by PR. Keep the file's: run the supabase auth workflow with restore on.");
  Deno.exit(1);
}
if (write.length === 0) {
  console.log(`auth-settings: no difference, ${Object.keys(file).length} settings compared`);
  Deno.exit(0);
}

for (const k of write) console.log(`writing, production -> file · ${describe(k, live[k], file[k])}`);
await call("PATCH", patchBody(file, write));
const now = await call("GET");
const left = Object.keys(file).filter((k) => !same(file[k], now[k]));
for (const k of left) console.log(`still differs · ${describe(k, now[k], file[k])}`);
console.log(left.length ? "auth-settings: production did not take the change" : "auth-settings: written and read back");
Deno.exit(left.length ? 1 : 0);
