// main-health.test.ts — the one promise a build cannot check (MESITA-7668): a target that
// cannot be read says `unknown: <why>` and fails nothing; only a FAIL line exits 1.
//
// Run: deno task test:rules   (CI: .github/workflows/rules.yml)

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { health, type HealthIo, pushPaths, renderHealth, renderReader } from "./main-health.ts";

const NOW = new Date("2026-12-25T03:00:00Z");
const refused = () => Promise.resolve({ ok: false as const, status: 401, message: "Bad credentials" });

Deno.test("with no gh, no supabase login and no Render key, every line is unknown and nothing fails", async () => {
  const io: HealthIo = {
    github: refused,
    functions: refused,
    sql: () => Promise.resolve({ ok: false as const, status: null, message: "Access token not provided" }),
    // git answers: the checkout is all main-health is promised.
    git: (args) => {
      const a = args.join(" ");
      if (a.startsWith("log -1 --format=%H %ct")) return Promise.resolve({ code: 0, stdout: `${"a".repeat(40)} 1798000000\n`, stderr: "" });
      if (a.startsWith("ls-tree")) return Promise.resolve({ code: 0, stdout: "supabase/supabase/migrations/20270101000000_a.sql\n", stderr: "" });
      if (a.includes("supabase-deploy.yml")) return Promise.resolve({ code: 0, stdout: 'on:\n  push:\n    paths:\n      - "supabase/supabase/functions/**"\n', stderr: "" });
      return Promise.resolve({ code: 128, stdout: "", stderr: "fatal: not here" });
    },
    render: renderReader(undefined),
    now: NOW,
  };
  const lines = await health(io);
  assertEquals(lines.map((l) => l.target), ["edge functions", "migrations", "vercel", "render", "elevenlabs", "alerts"]);
  assertEquals(lines.map((l) => l.state), Array(6).fill("unknown"), JSON.stringify(lines, null, 2));
  const out = renderHealth("abc1234", lines);
  assertStringIncludes(out, "no target fails, 6 unknown");
  assertStringIncludes(out, "render          unknown: no RENDER_API_KEY in the environment");
  assertStringIncludes(out, "migrations      unknown: the ledger could not be read (Access token not provided)");
  assert(!out.includes("FAIL"));
});

Deno.test("a workflow's push paths become pathspecs; a workflow with none is unreadable", () => {
  assertEquals(pushPaths('on:\n  push:\n    paths:\n      - "a/b/**"\n      - "c.toml"\n'), ["a/b", "c.toml"]);
  let threw = false;
  try {
    pushPaths("on:\n  schedule: []\n");
  } catch {
    threw = true;
  }
  assert(threw);
});
