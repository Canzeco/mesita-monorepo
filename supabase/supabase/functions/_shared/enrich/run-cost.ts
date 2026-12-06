// What a Render run spent, stored as one closed place_enrichment_runs row
// (MESITA-2806). Render estimates each step's vendor cost (render/src/cost.ts)
// and sends it, with the trigger that queued the run, with the commit or the stop; a body without `cost` (an older
// task, or a wave stopping a place it never started) records nothing.
// Recording only: nothing reads cost_usd to cap a run. A failed insert is
// logged and never fails the write.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { RUN_TRIGGERS, type RunTrigger } from "./enrich-triggers.ts";

export type RunCostStep = { step: string; vendor: string; usd: number; calls: number };
export type RunCost = {
  startedAt: string;
  pricesReadOn: string | null;
  usd: number;
  steps: RunCostStep[];
  /** What queued the run; Render echoes the job's. A body without one is a Run now. */
  trigger: RunTrigger;
};
export type RunOutcome = "succeeded" | "failed" | "abandoned";

// numeric(8,4) holds at most 9999.9999.
const MAX_USD = 9999.9999;

export function readRunCost(body: unknown): RunCost | null {
  const raw = (body as { cost?: unknown } | null)?.cost;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const cost = raw as { startedAt?: unknown; pricesReadOn?: unknown; usd?: unknown; steps?: unknown; trigger?: unknown };
  const usd = usdOf(cost.usd);
  if (usd === null) return null;
  const startedAt = typeof cost.startedAt === "string" && !Number.isNaN(Date.parse(cost.startedAt))
    ? cost.startedAt
    : new Date().toISOString();
  const steps = (Array.isArray(cost.steps) ? cost.steps : []).slice(0, 50).flatMap((row) => {
    const r = row as Partial<Record<keyof RunCostStep, unknown>> | null;
    const stepUsd = usdOf(r?.usd);
    if (!r || typeof r.step !== "string" || typeof r.vendor !== "string" || stepUsd === null) return [];
    const calls = typeof r.calls === "number" && Number.isFinite(r.calls) ? Math.max(0, Math.floor(r.calls)) : 0;
    return [{ step: r.step.slice(0, 40), vendor: r.vendor.slice(0, 40), usd: stepUsd, calls }];
  });
  const pricesReadOn = typeof cost.pricesReadOn === "string" ? cost.pricesReadOn.slice(0, 20) : null;
  const trigger = (RUN_TRIGGERS as readonly unknown[]).includes(cost.trigger) ? cost.trigger as RunTrigger : "manual";
  return { startedAt, pricesReadOn, usd, steps, trigger };
}

export function runCostRow(placeId: string, cost: RunCost, outcome: RunOutcome, endReason: string | null) {
  return {
    place_id: placeId,
    // What queued the run, from the job (a Run now is 'manual'). Only the
    // wrong-number refetch opens runs under a cooldown, so none of these
    // rows holds another trigger back.
    trigger_key: cost.trigger,
    seeded_by: "render",
    entry_stage: "first",
    started_at: cost.startedAt,
    ended_at: new Date().toISOString(),
    outcome,
    end_reason: endReason,
    stage_reached: outcome === "succeeded" ? "done" : "failed",
    cost_usd: cost.usd,
    cost_charges: cost.steps,
    meta: { source: "render", estimated: true, prices_read_on: cost.pricesReadOn },
  };
}

export async function recordRunCost(
  admin: SupabaseClient,
  placeId: string,
  cost: RunCost | null,
  outcome: RunOutcome,
  endReason: string | null = null,
): Promise<void> {
  if (!cost) return;
  const row = runCostRow(placeId, cost, outcome, endReason);
  if (outcome === "succeeded") {
    // A stop can land while the commit is still finishing (MESITA-6260): it
    // found no succeeded row and recorded the run failed. The finished commit
    // turns that row into the success instead of adding a second one.
    const { data, error } = await admin
      .from("place_enrichment_runs")
      .update(row)
      .eq("place_id", placeId)
      .eq("started_at", cost.startedAt)
      .eq("seeded_by", "render")
      .eq("outcome", "failed")
      .select("place_id");
    if (!error && (data ?? []).length > 0) {
      console.log(`[enrich] ${placeId}: run cost $${cost.usd.toFixed(4)} (succeeded, replaced a failed row)`);
      return;
    }
    if (error) console.error(`[enrich] ${placeId}: failed run row not checked: ${error.message}`);
  }
  const { error } = await admin.from("place_enrichment_runs").insert(row);
  if (error) console.error(`[enrich] ${placeId}: run cost not stored: ${error.message}`);
  else console.log(`[enrich] ${placeId}: run cost $${cost.usd.toFixed(4)} (${outcome})`);
}

/** True when this run already has its succeeded row: the commit landed and
 *  only its response was lost, so Render's retry stops a run that finished.
 *  Recording the stop too would bill the one run twice. A failed lookup reads
 *  false: a missed cost is the lesser error only when nothing was recorded. */
export async function succeededRunRecorded(
  admin: SupabaseClient,
  placeId: string,
  cost: RunCost | null,
): Promise<boolean> {
  if (!cost) return false;
  const { data, error } = await admin
    .from("place_enrichment_runs")
    .select("place_id")
    .eq("place_id", placeId)
    .eq("started_at", cost.startedAt)
    .eq("outcome", "succeeded")
    .limit(1);
  if (error) return false;
  return (data ?? []).length > 0;
}

function usdOf(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.min(MAX_USD, Math.round(value * 10000) / 10000);
}
