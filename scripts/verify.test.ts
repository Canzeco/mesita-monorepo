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
  assertEquals(names(["render/src/index.ts"]), ["render · test"]);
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
    "prototypes/checkout/src/flow.test.ts",
    "elsewhere/d.test.ts",
  ]);
  assertEquals(r.groups.map((g) => [g.lane.tests!.cmd.join(" "), g.files.length]), [["pnpm run test", 1], ["deno test --allow-all", 1]]);
  assertEquals(r.unchecked.map((u) => u.file), ["supabase/supabase/tests/database/c.test.sql", "prototypes/checkout/src/flow.test.ts"]);
  assertEquals(r.unowned, ["elsewhere/d.test.ts"]);
});
