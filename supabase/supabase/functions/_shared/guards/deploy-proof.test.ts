// deploy-proof (MESITA-5904): which functions a push must redeploy, and the
// verdict on what the cloud holds after it.
import { assert, assertEquals, assertStringIncludes, assertThrows } from "jsr:@std/assert@1";
import {
  changedFunctions,
  type CloudFunction,
  declaredFunctions,
  judge,
  ledgerSql,
  migrationVersions,
  moduleGraph,
  owedMigrations,
  parseCloud,
  parseLedger,
  pendingMigrations,
  relativeImports,
  render,
  resolveRelative,
  stillOnMain,
} from "./deploy-proof.ts";

Deno.test("config.toml's [functions.*] blocks are the declared functions", () => {
  const toml = `[api]\nport = 1\n\n[functions.a-one]\nverify_jwt = true\n# [functions.commented]\n[functions.b-two]\n[functions.b-two.extra]\n`;
  assertEquals(declaredFunctions(toml), ["a-one", "b-two"]);
});

Deno.test("relative run-time imports are followed; type-only and remote ones are not", () => {
  const src = [
    `import "jsr:@supabase/functions-js/edge-runtime.d.ts";`,
    `import { json, serveJson } from "../_shared/core/http.ts";`,
    `import {`,
    `  a,`,
    `  type B,`,
    `} from "../_shared/multi.ts";`,
    `import type { T } from "../_shared/types-only.ts";`,
    `export type { U } from "./types-reexport.ts";`,
    `export * from "./reexport.ts";`,
    `export { x as y } from "./named.ts";`,
    `import "./side-effect.ts";`,
    `import data from "./data.json" with { type: "json" };`,
    `const lazy = await import("./lazy.ts");`,
    `import { z } from "npm:zod@3";`,
    `export const s = "./not-an-import.ts";`,
  ].join("\n");
  assertEquals(relativeImports(src), [
    "../_shared/core/http.ts",
    "../_shared/multi.ts",
    "./reexport.ts",
    "./named.ts",
    "./side-effect.ts",
    "./data.json",
    "./lazy.ts",
  ]);
});

Deno.test("specifiers resolve against the importing file", () => {
  const f = "supabase/supabase/functions/fn/index.ts";
  assertEquals(resolveRelative(f, "../_shared/core/http.ts"), "supabase/supabase/functions/_shared/core/http.ts");
  assertEquals(resolveRelative(f, "./util.ts"), "supabase/supabase/functions/fn/util.ts");
  assertEquals(resolveRelative("a/b/c/d.ts", "../../e.ts"), "a/e.ts");
});

const FILES: Record<string, string> = {
  "f/one/index.ts": `import { h } from "../_shared/http.ts";\nimport { w } from "../_shared/wallet.ts";`,
  "f/two/index.ts": `import { h } from "../_shared/http.ts";\nimport type { T } from "../_shared/wallet.ts";`,
  "f/three/index.ts": `import "./local.ts";`,
  "f/three/local.ts": `import "../_shared/cycle-a.ts";`,
  "f/_shared/http.ts": `export const h = 1;`,
  "f/_shared/wallet.ts": `import { h } from "./http.ts";\nexport const w = h;`,
  "f/_shared/cycle-a.ts": `import "./cycle-b.ts";`,
  "f/_shared/cycle-b.ts": `import "./cycle-a.ts";`,
};
const read = (p: string) => FILES[p] ?? null;
const graphs = () => new Map(["one", "two", "three"].map((n) => [n, moduleGraph(`f/${n}/index.ts`, read)]));

Deno.test("the graph is every file an entry reaches, cycles and missing files included once", () => {
  assertEquals([...moduleGraph("f/three/index.ts", read)].sort(), ["f/_shared/cycle-a.ts", "f/_shared/cycle-b.ts", "f/three/index.ts", "f/three/local.ts"]);
  assertEquals([...moduleGraph("f/gone/index.ts", read)], ["f/gone/index.ts"]);
});

Deno.test("a push changes the functions whose graph holds a changed file, and only those", () => {
  assertEquals(changedFunctions(graphs(), ["f/_shared/http.ts"]), ["one", "two"]);
  // two imports wallet.ts for types only: not in its bundle.
  assertEquals(changedFunctions(graphs(), ["f/_shared/wallet.ts"]), ["one"]);
  assertEquals(changedFunctions(graphs(), ["f/_shared/cycle-b.ts", "README.md"]), ["three"]);
  assertEquals(changedFunctions(graphs(), ["f/_shared/wallet.test.ts", "supabase/supabase/migrations/x.sql"]), []);
});

const SINCE = Date.UTC(2026, 11, 5, 10, 0, 0);
const fn = (slug: string, minutes: number, status = "ACTIVE"): CloudFunction => ({ slug, status, updated_at: SINCE + minutes * 60_000, version: 3 });

Deno.test("deployed: every declared function ACTIVE and every changed one updated after the push", () => {
  const v = judge(["one", "two", "three"], ["one", "two"], [fn("one", 3), fn("two", 4), fn("three", -900), fn("retired", -9000)], SINCE);
  assertEquals(v, { ok: true, deployed: ["one", "two"], missing: [], stale: [] });
});

Deno.test("a changed function still older than the push is stale, and the verdict fails", () => {
  const v = judge(["one", "two"], ["one", "two"], [fn("one", 3), fn("two", -1)], SINCE);
  assertEquals(v, { ok: false, deployed: ["one"], missing: [], stale: ["two"] });
});

Deno.test("a declared function the cloud lacks, or holds not ACTIVE, is missing, and the verdict fails", () => {
  const v = judge(["one", "new-fn", "broken"], ["new-fn"], [fn("one", -5), fn("broken", 2, "THROTTLED")], SINCE);
  assertEquals(v, { ok: false, deployed: [], missing: ["broken", "new-fn"], stale: [] });
});

Deno.test("a failed or malformed listing is an error, never an empty cloud", () => {
  assertEquals(parseCloud(JSON.stringify([fn("one", 1)])), [fn("one", 1)]);
  assertEquals(parseCloud("[]"), []);
  assertThrows(() => parseCloud(`{"message":"Bad Gateway"}`), Error, "did not print a JSON list");
  assertThrows(() => parseCloud(`[{"slug":"one"}]`), Error, "without slug, status and updated_at");
  assertThrows(() => parseCloud("<html>502</html>"));
});

Deno.test("the summary names each redeployed function, and each one that is not", () => {
  const cloud = [fn("one", 3), fn("two", -1)];
  const ok = render({ ok: true, deployed: ["one"], missing: [], stale: [] }, cloud, 2, "abcdef0123456");
  assertStringIncludes(ok, "abcdef012: deployed");
  assertStringIncludes(ok, "2 of 2 declared functions are ACTIVE");
  assertStringIncludes(ok, "- `one` v3 · 2026-12-05T10:03:00.000Z · ACTIVE");
  const bad = render({ ok: false, deployed: ["one"], missing: ["new-fn"], stale: ["two"] }, cloud, 3, "abcdef0123456");
  assertStringIncludes(bad, "NOT deployed");
  assertStringIncludes(bad, "NOT redeployed (1):\n- `two`");
  assertStringIncludes(bad, "missing or not ACTIVE (1):\n- `new-fn` · not in the cloud");
  assert(render({ ok: true, deployed: [], missing: [], stale: [] }, [], 0, "x").includes("changed no function's code"));
});

// ── Migrations and judge-time main (MESITA-7668) ────────────────────────────

Deno.test("the ledger owes the newest version at the push and every version the push added", () => {
  const M = "supabase/supabase/migrations";
  const atSha = migrationVersions([`${M}/20270101000000_a.sql`, `${M}/20270103000000_c.sql`, `${M}/20270102000000_b.sql`, `${M}/README.md`, "20270104_short.sql"]);
  assertEquals(atSha, ["20270101000000", "20270102000000", "20270103000000"]);
  assertEquals(owedMigrations(atSha, []), ["20270103000000"]);
  assertEquals(owedMigrations(atSha, ["20270102000000"]), ["20270102000000", "20270103000000"]);
  assertEquals(owedMigrations([], []), []);
});

Deno.test("a migration that did not apply is pending, and a failed read is never an empty ledger", () => {
  const owed = ["20270102000000", "20270103000000"];
  assertEquals(pendingMigrations(owed, parseLedger(`[{"version":"20270102000000"}]`)), ["20270103000000"]);
  assertEquals(pendingMigrations(owed, parseLedger(`{"rows":[{"version":"20270102000000"},{"version":"20270103000000"}]}`)), []);
  assertThrows(() => parseLedger(`{"message":"Unauthorized"}`));
  assertThrows(() => parseLedger(`[{"v":1}]`));
  assertStringIncludes(ledgerSql(owed), "version in ('20270102000000', '20270103000000')");
  assertThrows(() => ledgerSql(["1'; drop table x; --"]));
});

Deno.test("what main no longer holds at judge time is no longer owed (run 50770129442)", () => {
  // The push changed two functions; a commit 19 s later deleted them from config.toml.
  const declared = ["keep", "gone-a", "gone-b"];
  const cloud: CloudFunction[] = [{ slug: "keep", status: "ACTIVE", updated_at: 10 }];
  assertEquals(judge(declared, ["gone-a", "keep"], cloud, 5).ok, false);
  const onMain = ["keep", "new-later"];
  const v = judge(stillOnMain(declared, onMain), stillOnMain(["gone-a", "keep"], onMain), cloud, 5);
  assertEquals([v.ok, v.missing, v.deployed], [true, [], ["keep"]]);
  // Main unreadable: the push's own tree stays the judge.
  assertEquals(stillOnMain(declared, null), declared);
});
