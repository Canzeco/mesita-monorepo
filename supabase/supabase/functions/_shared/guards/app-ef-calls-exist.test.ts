// Every Edge Function an app calls has a folder (MESITA-2090).
//
// ef-caller-acl.test.ts asks "is this app ALLOWED to call that function?" — it
// walks the folders that exist and flags a call from the wrong app. It cannot
// see a call to a function that no longer exists: retiring a folder that an
// app still invokes passes lint, typecheck and every other test, and the
// supabase-deploy.yml cleanup then deletes it from the cloud. That is how
// Testing › Billing → admin-api-health-check would have shipped broken.
//
// So: every quoted `<caller>-…` string in a surviving app's source, for the
// callers with an app of their own (admin, business, consumer, service —
// Rules §2), must name a folder under supabase/supabase/functions. The
// retired `<caller>-web-*` spelling starts with the same caller word, so it
// is caught too. Generated DB types are skipped (they are not calls).
//
// The scan reads quoted literals, not a call graph, so a few literals that
// share a caller word are not calls at all; NOT_CALLS names each one
// (MESITA-5968). Before MESITA-5968 the pattern only read `-web-` names and
// matched nothing after the renames, so it passed vacuously: the matched
// count below keeps that from happening again.

import { assertEquals } from "jsr:@std/assert@1";

const FUNCTIONS_DIR = new URL("../../", import.meta.url);
const REPO_ROOT = new URL("../../../../../", import.meta.url);
const APPS = ["web-admin", "web-landing", "web-business", "web-service", "web-rewards", "web-go", "mobile"];
const NAME = /["'`]((?:admin|business|consumer|service)-[a-z0-9-]+)["'`]/g;
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", ".vercel", "generated"]);

/**
 * Quoted literals that start with a caller word but are not Edge Function
 * calls. Keep this small: a name belongs here only if it can never be a
 * function name.
 */
const NOT_CALLS = new Set<string>([
  "admin-config", // web-admin Sidebar: a nav-group key named in a comment
  "business-menu", // web-business BusinessShell: a DOM id
  "consumer-avatars", // mobile identity/avatar.ts: a storage bucket
  "business-avatars", // web-business AccountCard.tsx: a storage bucket (MESITA-7576)
]);

async function* sourceFiles(dir: URL): AsyncGenerator<URL> {
  let entries: Deno.DirEntry[];
  try {
    entries = [...Deno.readDirSync(dir)];
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return;
    throw e;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) yield* sourceFiles(url);
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      yield url;
    }
  }
}

/** An app's source folders: the phone apps are one workspace of four,
 *  shared/, consumer/, business/ and wallet/ (apps/mobile, MESITA-6935). */
const appSrcDirs = (app: string): URL[] =>
  (app === "mobile" ? ["shared/src/", "consumer/src/", "business/src/", "wallet/src/"] : ["src/"])
    .map((dir) => new URL(`apps/${app}/${dir}`, REPO_ROOT));

Deno.test("every Edge Function an app names has a folder", async () => {
  const folders = new Set<string>();
  for await (const entry of Deno.readDir(FUNCTIONS_DIR)) {
    if (entry.isDirectory && entry.name !== "_shared") folders.add(entry.name);
  }
  const missing: string[] = [];
  let scanned = 0;
  let matched = 0;
  for (const app of APPS) {
    for (const dir of appSrcDirs(app)) for await (const file of sourceFiles(dir)) {
      scanned++;
      const text = await Deno.readTextFile(file);
      for (const m of text.matchAll(NAME)) {
        if (NOT_CALLS.has(m[1])) continue;
        matched++;
        if (!folders.has(m[1])) {
          missing.push(`${file.pathname.split("/apps/")[1]} → ${m[1]}`);
        }
      }
    }
  }
  // A walk that found nothing, or a pattern that matches nothing, would pass
  // vacuously.
  assertEquals(scanned > 100, true, `scanned only ${scanned} app files`);
  assertEquals(matched > 100, true, `matched only ${matched} Edge Function names`);
  assertEquals(
    [...new Set(missing)],
    [],
    `apps name Edge Functions that have no folder (retired, renamed or typo'd):\n`,
  );
});
