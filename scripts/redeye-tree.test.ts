// redeye-tree.test.ts — the planner's arithmetic. A wrong tree is silent until two builders write
// the same file or two migrations race the one backend, so the cases are the three ways it could
// put two issues side by side that must not be, and the two inputs it must refuse to guess.
//
// Run: deno task test:redeye   (CI: .github/workflows/rules.yml)

import { assertEquals, assertThrows } from "@std/assert";

import { buildTree, outsideFootprint, parseArgs, parseIssues } from "./redeye-tree.ts";

Deno.test("overlapping footprints never share a wave; the higher priority goes first", () => {
  const tree = buildTree([
    { id: "MESITA-1", priority: 3, footprint: ["apps/web-admin/src/place/**"] },
    { id: "MESITA-2", priority: 1, footprint: ["apps/web-admin/src/place/Header.tsx"] },
    { id: "MESITA-3", priority: 4, footprint: ["apps/web-landing/"] },
  ]);
  assertEquals(tree.waves, [["MESITA-2", "MESITA-3"], ["MESITA-1"]]);
  assertEquals(tree.edges.map((e) => [e.before, e.after, e.why]), [["MESITA-2", "MESITA-1", "overlap"]]);
});

Deno.test("backend issues form one lane, whatever their paths", () => {
  const tree = buildTree([
    { id: "MESITA-1", priority: 2, footprint: ["supabase/supabase/migrations/a.sql"] },
    { id: "MESITA-2", priority: 2, footprint: ["supabase/supabase/functions/admin-x-get"] },
    { id: "MESITA-3", priority: 2, footprint: ["docs/apps/home.md"], backend: true },
  ]);
  assertEquals(tree.waves, [["MESITA-1"], ["MESITA-2"], ["MESITA-3"]]);
  assertEquals(tree.edges.every((e) => e.why === "backend"), true);
});

Deno.test("a blocker goes first, and the issue that unblocks the most leads the order", () => {
  const tree = buildTree([
    { id: "MESITA-1", priority: 1, footprint: ["a"] },
    { id: "MESITA-2", priority: 4, footprint: ["b"] },
    { id: "MESITA-3", priority: 1, blockedBy: ["MESITA-2"], footprint: ["c"] },
    { id: "MESITA-4", priority: 1, blockedBy: ["MESITA-3"], footprint: ["d"] },
  ]);
  assertEquals(tree.order, ["MESITA-2", "MESITA-1", "MESITA-3", "MESITA-4"]);
  assertEquals(tree.waves, [["MESITA-2", "MESITA-1"], ["MESITA-3"], ["MESITA-4"]]);
});

Deno.test("a cycle is skipped with everything behind it, and the rest still builds", () => {
  const tree = buildTree([
    { id: "MESITA-1", blockedBy: ["MESITA-2"] },
    { id: "MESITA-2", blockedBy: ["MESITA-1"] },
    { id: "MESITA-3", blockedBy: ["MESITA-2"] },
    { id: "MESITA-4" },
  ]);
  assertEquals(tree.order, ["MESITA-4"]);
  assertEquals(tree.skipped.map((s) => s.id), ["MESITA-1", "MESITA-2", "MESITA-3"]);
});

Deno.test("a blocker outside the queue skips the issue and what waits on it", () => {
  const tree = buildTree([
    { id: "MESITA-1", blockedBy: ["MESITA-99"] },
    { id: "MESITA-2", blockedBy: ["MESITA-1"] },
    { id: "MESITA-3" },
  ]);
  assertEquals(tree.order, ["MESITA-3"]);
  assertEquals(tree.skipped.map((s) => s.id), ["MESITA-1", "MESITA-2"]);
});

Deno.test("a malformed input is named, never coerced", () => {
  assertThrows(() => parseIssues('{"id":"MESITA-1"}'), Error, "not a JSON array");
  assertThrows(() => parseIssues('[{"id":"MESITA-1","footprint":"apps/x"}]'), Error, "footprint");
});

// With several builders running, the lock that matters is other sessions' work: a builder started
// on top of a live claim is two agents in one file, which the claim line alone does not prevent.
Deno.test("a live claim is never built, and what conflicts with it or waits on it is skipped", () => {
  const tree = buildTree([
    { id: "MESITA-1", claimed: true, footprint: ["apps/web-admin/src/place"] },
    { id: "MESITA-2", claimed: true, footprint: ["supabase/supabase/migrations"] },
    { id: "MESITA-3", footprint: ["apps/web-admin/src/place/Header.tsx"] },
    { id: "MESITA-4", footprint: ["supabase/supabase/functions/admin-x-get"] },
    { id: "MESITA-5", blockedBy: ["MESITA-1"], footprint: ["docs/apps/home.md"] },
    { id: "MESITA-6", blockedBy: ["MESITA-5"], footprint: ["render/"] },
    { id: "MESITA-7", footprint: ["apps/web-landing"] },
  ]);
  assertEquals(tree.order, ["MESITA-7"]);
  assertEquals(tree.skipped.map((s) => s.id), ["MESITA-3", "MESITA-4", "MESITA-5", "MESITA-6"]);
});

Deno.test("the footprint check names only the files outside the Footprint", () => {
  const footprint = ["apps/web-admin/src/place/**", "docs/apps/home.md"];
  assertEquals(outsideFootprint(footprint, ["apps/web-admin/src/place/Header.tsx", "docs/apps/home.md", ""]), []);
  assertEquals(outsideFootprint(footprint, ["apps/web-admin/src/places.ts", "docs/apps/home.md.bak", "pnpm-lock.yaml"]), [
    "apps/web-admin/src/places.ts",
    "docs/apps/home.md.bak",
    "pnpm-lock.yaml",
  ]);
  assertEquals(outsideFootprint([], ["a.ts"]), ["a.ts"]);
});

Deno.test("the arguments are one file and at most one mode", () => {
  assertEquals(parseArgs(["q.json"]), { file: "q.json", json: false, outside: null });
  assertEquals(parseArgs(["q.json", "--json"]), { file: "q.json", json: true, outside: null });
  assertEquals(parseArgs(["q.json", "--outside", "MESITA-1"]), { file: "q.json", json: false, outside: "MESITA-1" });
  assertEquals(parseArgs([]), null);
  assertEquals(parseArgs(["q.json", "--outside"]), null);
  assertEquals(parseArgs(["q.json", "--json", "--outside", "MESITA-1"]), null);
});
