import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type RunCost, succeededRunRecorded } from "./run-cost.ts";

// Money: a lost commit response makes Render stop a run that already finished.
// The stop must not record the run's cost a second time.

const COST: RunCost = { startedAt: "2026-12-05T10:00:00.000Z", pricesReadOn: null, usd: 0.4, steps: [], trigger: "manual" };

function ledger(rows: { place_id: string; started_at: string; outcome: string }[]) {
  return {
    from: () => {
      const filters: Record<string, string> = {};
      const q = {
        select: () => q,
        eq: (col: string, value: string) => {
          filters[col] = value;
          return q;
        },
        limit: () => Promise.resolve({
          data: rows.filter((r) => Object.entries(filters).every(([k, v]) => (r as Record<string, string>)[k] === v)),
          error: null,
        }),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

Deno.test("a succeeded row for the same run means the stop records nothing", async () => {
  const done = [{ place_id: "p1", started_at: COST.startedAt, outcome: "succeeded" }];
  assertEquals(await succeededRunRecorded(ledger(done), "p1", COST), true);
  assertEquals(await succeededRunRecorded(ledger(done), "p2", COST), false);
  assertEquals(await succeededRunRecorded(ledger([]), "p1", COST), false);
  assertEquals(await succeededRunRecorded(ledger(done), "p1", { ...COST, startedAt: "2026-12-05T11:00:00.000Z" }), false);
  assertEquals(await succeededRunRecorded(ledger(done), "p1", null), false);
});
