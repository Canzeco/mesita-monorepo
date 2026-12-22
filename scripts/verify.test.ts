// Tests for scripts/verify.ts (MESITA-5664): each lane reads its path filter
// from the workflow that owns the check, and a test file routes to its lane.
//
// Run: deno task test:rules   (CI: .github/workflows/rules.yml)

import { assert, assertEquals, assertThrows } from "@std/assert";
import { filterGlobs, LANES, lanesFor, matches, route } from "./verify.ts";

const workflow = (name: string) => Deno.readTextFileSync(new URL(`../.github/workflows/${name}`, import.meta.url));
const globsOf = (lane: (typeof LANES)[number]) => filterGlobs(workflow(lane.workflow), lane.filter);
const names = (touched: string[]) => lanesFor(touched, globsOf).map((l) => l.name);

Deno.test("verify: every lane reads a path filter that exists in its workflow", () => {
  for (const lane of LANES) assert(globsOf(lane).length > 0, lane.name);
  assertThrows(() => filterGlobs(workflow("web.yml"), "no-such-app"));
});

Deno.test("verify: a change runs the lanes CI would run for it and no other", () => {
  assertEquals(names([]), []);
  // render/src also runs the rules suite: ci-filters.test.ts scans it (MESITA-7664).
  assertEquals(names(["render/src/index.ts"]), ["render · test", "instruction files in sync"]);
  assertEquals(names(["render/package.json"]), ["render · test"]);
  // A file an app's tests read from outside its folder runs that app's check (#7220).
  const shared = names(["supabase/supabase/functions/_shared/wallet/checkout-copy.ts"]);
  for (const app of ["web-admin", "web-landing", "web-business"]) assert(shared.includes(`${app} · lint · typecheck · test`), app);
  assert(!shared.includes("web-service · lint · typecheck · test"));
  assertEquals(names(["apps/web-landing/package.json"]), ["web-landing · lint · typecheck · test"]);
  const business = names(["apps/web-business/src/app/(console)/places/[id]/page.tsx"]);
  assert(business.includes("web-business · lint · typecheck · test"));
  assert(business.includes("deno lint · test"), "the Deno suite string-scans the apps");
  assert(!business.includes("web-admin · lint · typecheck · test"));
  assert(names(["supabase/supabase/migrations/1_x.sql"]).includes("pgTAP · schema invariants"));
});

Deno.test("verify: a glob crosses directories and matches a root file", () => {
  assert(matches("**/*.md", "CLAUDE.md"));
  assert(matches("apps/*/src/**", "apps/web-admin/src/app/(app)/logs/page.tsx"));
  assert(!matches("apps/web-admin/**", "apps/web-admin-old/x.ts"));
});

Deno.test("verify: a test file goes to the package that owns it, never to a guessed runner", () => {
  const r = route([
    "apps/web-admin/src/lib/a.test.ts",
    "supabase/supabase/functions/_shared/wallet/b.test.ts",
    "supabase/supabase/tests/database/c.test.sql",
    "elsewhere/d.test.ts",
  ]);
  assertEquals(r.groups.map((g) => [g.lane.tests!.cmd.join(" "), g.files.length]), [["pnpm run test", 1], ["deno test --allow-all", 1]]);
  assertEquals(r.unchecked.map((u) => u.file), ["supabase/supabase/tests/database/c.test.sql"]);
  assertEquals(r.unowned, ["elsewhere/d.test.ts"]);
});

Deno.test("verify: every test file under scripts/ is in a suite that test:scripts runs", () => {
  // The scripts lane runs `test:scripts` whole and counts each file it owns as
  // passed, so a file no suite names would be reported green without running.
  const { tasks } = JSON.parse(Deno.readTextFileSync(new URL("../deno.json", import.meta.url))) as { tasks: Record<string, string> };
  const suites = [...tasks["test:scripts"].matchAll(/deno task (\S+)/g)].map((m) => tasks[m[1]]);
  assert(suites.length > 0 && suites.every((s) => typeof s === "string"), "test:scripts names tasks that exist");
  for (const entry of Deno.readDirSync(new URL(".", import.meta.url))) {
    if (!entry.name.endsWith(".test.ts")) continue;
    assert(suites.some((s) => s.split(" ").includes(`scripts/${entry.name}`)), `scripts/${entry.name} is in no suite test:scripts runs`);
  }
});

Deno.test("verify: the brand lane runs every command of its required check", () => {
  const ran = [...workflow("brand.yml").matchAll(/run: deno task (\S+)/g)].map((m) => m[1]).sort();
  const lane = LANES.find((l) => l.workflow === "brand.yml")!;
  assertEquals(lane.steps.map((s) => s.cmd[2]).sort(), ran);
});
