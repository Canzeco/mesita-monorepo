import { assertEquals } from "jsr:@std/assert@1";
import { sumRunSpend } from "./run-spend.ts";

Deno.test("run spend: the average counts finished runs only, and a row with no cost is left out", () => {
  const at = "2026-12-01T00:00:00Z";
  const out = sumRunSpend([
    { cost_usd: "0.2000", outcome: "succeeded", trigger_key: "on_create", started_at: at },
    { cost_usd: 0.1, outcome: "succeeded", trigger_key: "manual", started_at: at },
    { cost_usd: 0.05, outcome: "failed", trigger_key: "on_create", started_at: at },
    { cost_usd: null, outcome: "succeeded", trigger_key: "on_create", started_at: at },
  ], false);
  assertEquals(out.runs, 3);
  assertEquals(out.succeeded, 2);
  assertEquals(out.totalUsd, 0.35);
  assertEquals(out.avgSucceededUsd, 0.15);
  assertEquals(out.byTrigger, [
    { trigger: "on_create", runs: 2, totalUsd: 0.25 },
    { trigger: "manual", runs: 1, totalUsd: 0.1 },
  ]);
});
