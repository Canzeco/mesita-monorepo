// redeye-tree.test.ts — the planner's arithmetic. A wrong tree is silent until two builders write
// the same file or two migrations race the one backend, so the cases are the three ways it could
// put two issues side by side that must not be, and the two inputs it must refuse to guess.
//
// Run: deno task test:redeye   (CI: .github/workflows/rules.yml)

import { assertEquals, assertThrows } from "@std/assert";

import { buildTree, parseIssues } from "./redeye-tree.ts";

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
