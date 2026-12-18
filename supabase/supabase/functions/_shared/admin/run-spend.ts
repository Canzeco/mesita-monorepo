// What builds really cost (MESITA-7329), for Admin › Settings › Cost: the
// place_enrichment_runs rows Render closed in the last 30 days, summed. The
// money is Render's own estimate (render/src/cost.ts): it leaves out Google
// Places and the write's OpenAI calls. Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const DAYS = 30;
const PAGE = 1000;
/** The most rows summed; past it the answer says it is partial. */
const MAX_ROWS = 10_000;

type Row = { cost_usd: number | string | null; outcome: string | null; trigger_key: string | null; started_at: string };

export type RunSpend = {
  days: number;
  /** Runs with a recorded cost, whatever their outcome. */
  runs: number;
  succeeded: number;
  totalUsd: number;
  /** Average of the runs that finished; null when none did. */
  avgSucceededUsd: number | null;
  byTrigger: { trigger: string; runs: number; totalUsd: number }[];
  /** True when more than MAX_ROWS rows exist: the sums cover the newest. */
  partial: boolean;
};

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Pure: the sums of the rows read. */
export function sumRunSpend(rows: Row[], partial: boolean): RunSpend {
  let total = 0, succeeded = 0, succeededTotal = 0, runs = 0;
  const by = new Map<string, { runs: number; totalUsd: number }>();
  for (const r of rows) {
    const usd = Number(r.cost_usd);
    if (r.cost_usd === null || !Number.isFinite(usd)) continue;
    runs += 1;
    total += usd;
    if (r.outcome === "succeeded") {
      succeeded += 1;
      succeededTotal += usd;
    }
    const key = r.trigger_key ?? "manual";
    const t = by.get(key) ?? { runs: 0, totalUsd: 0 };
    t.runs += 1;
    t.totalUsd += usd;
    by.set(key, t);
  }
  return {
    days: DAYS,
    runs,
    succeeded,
    totalUsd: round4(total),
    avgSucceededUsd: succeeded > 0 ? round4(succeededTotal / succeeded) : null,
    byTrigger: [...by.entries()]
      .map(([trigger, t]) => ({ trigger, runs: t.runs, totalUsd: round4(t.totalUsd) }))
      .sort((a, b) => b.totalUsd - a.totalUsd),
    partial,
  };
}

/** The last 30 days of recorded run costs, or the error that stopped the read. */
export async function readRunSpend(admin: SupabaseClient, now: number = Date.now()): Promise<RunSpend | { error: string }> {
  const since = new Date(now - DAYS * 86_400_000).toISOString();
  const rows: Row[] = [];
  let before: string | null = null;
  while (rows.length < MAX_ROWS) {
    let q = admin
      .from("place_enrichment_runs")
      .select("cost_usd, outcome, trigger_key, started_at")
      .not("cost_usd", "is", null)
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .limit(PAGE);
    if (before) q = q.lt("started_at", before);
    const { data, error } = await q;
    if (error) return { error: error.message };
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < PAGE) return sumRunSpend(rows, false);
    before = page[page.length - 1].started_at;
  }
  return sumRunSpend(rows, true);
}
