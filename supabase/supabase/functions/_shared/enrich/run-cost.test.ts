import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { recordRunCost, type RunCost, succeededRunRecorded } from "./run-cost.ts";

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

// A stop that landed while the commit was still finishing recorded the run
// failed; the finished commit must turn that row into the success, not add one.
function writableLedger(rows: Record<string, unknown>[]) {
  return {
    from: () => {
      let patch: Record<string, unknown> | null = null;
      const filters: Record<string, unknown> = {};
      const match = () => rows.filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v));
      const q = {
        update: (value: Record<string, unknown>) => ((patch = value), q),
        eq: (col: string, value: unknown) => ((filters[col] = value), q),
        select: () => {
          const hit = match();
          for (const r of hit) Object.assign(r, patch);
          return Promise.resolve({ data: hit, error: null });
        },
        insert: (value: Record<string, unknown>) => (rows.push(value), Promise.resolve({ error: null })),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

Deno.test("a commit that lands after a stop replaces the failed row", async () => {
  const rows: Record<string, unknown>[] = [];
  await recordRunCost(writableLedger(rows), "p1", COST, "failed", "The Render task failed");
  await recordRunCost(writableLedger(rows), "p1", COST, "succeeded");
  assertEquals(rows.length, 1);
  assertEquals(rows[0].outcome, "succeeded");
});

Deno.test("a succeeded commit with no failed row inserts one", async () => {
  const rows: Record<string, unknown>[] = [];
  await recordRunCost(writableLedger(rows), "p1", COST, "succeeded");
  await recordRunCost(writableLedger(rows), "p1", { ...COST, startedAt: "2026-12-05T11:00:00.000Z" }, "succeeded");
  assertEquals(rows.map((r) => r.outcome), ["succeeded", "succeeded"]);
});

Deno.test("a succeeded row for the same run means the stop records nothing", async () => {
  const done = [{ place_id: "p1", started_at: COST.startedAt, outcome: "succeeded" }];
  assertEquals(await succeededRunRecorded(ledger(done), "p1", COST), true);
  assertEquals(await succeededRunRecorded(ledger(done), "p2", COST), false);
  assertEquals(await succeededRunRecorded(ledger([]), "p1", COST), false);
  assertEquals(await succeededRunRecorded(ledger(done), "p1", { ...COST, startedAt: "2026-12-05T11:00:00.000Z" }), false);
  assertEquals(await succeededRunRecorded(ledger(done), "p1", null), false);
});
