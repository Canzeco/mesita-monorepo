// Imports run one way (MESITA-5448): a function's index.ts → a domain folder
// (places/, enrich/, discovery/, …) → integrations/ and core/.
//
//   · core/ imports only core/.
//   · integrations/ imports only integrations/ and core/: a vendor client that
//     needs a domain rule belongs to that domain.
//   · No _shared/ module imports a function folder, guards/ or testing/.
//
// Tests are exempt: a test may reach for any fixture. Comment lines are
// dropped first, so a mention is not an import.

import { assertEquals } from "jsr:@std/assert@1";
import { dirname, fromFileUrl, join, relative, resolve } from "jsr:@std/path@1";

const SHARED = fromFileUrl(new URL("../", import.meta.url));
const IMPORT = /\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g;

function* modules(dir: string): Generator<string> {
  for (const e of Deno.readDirSync(dir)) {
    const p = join(dir, e.name);
    if (e.isDirectory) yield* modules(p);
    else if (e.name.endsWith(".ts") && !/\.test\.ts$|\.fixtures?\.ts$/.test(e.name)) yield p;
  }
}

/** The top folder under _shared/ ("core", "integrations", "places", …), or "function" outside it. */
function layerOf(abs: string): string {
  const rel = relative(SHARED, abs).replaceAll("\\", "/");
  return rel.startsWith("..") ? "function" : rel.split("/")[0];
}

const ALLOWED: Record<string, (to: string) => boolean> = {
  core: (to) => to === "core",
  integrations: (to) => to === "integrations" || to === "core",
};
const NEVER = new Set(["function", "guards", "testing"]);

Deno.test("IMPORTS: index.ts → domain → integrations and core, never back", () => {
  const offenders: string[] = [];
  for (const file of modules(SHARED)) {
    const from = layerOf(file);
    if (from === "guards" || from === "testing") continue;
    const code = Deno.readTextFileSync(file).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
    for (const m of code.matchAll(IMPORT)) {
      const to = layerOf(resolve(dirname(file), m[1]));
      const ok = NEVER.has(to) ? false : (ALLOWED[from]?.(to) ?? true);
      if (!ok) offenders.push(`${relative(SHARED, file)} → ${m[1]}`);
    }
  }
  assertEquals(offenders, [], "an import runs the wrong way: move the module to the layer it needs");
});
