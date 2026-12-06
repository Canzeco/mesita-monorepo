// Writing CRENUP step outcomes (MESITA-1172).
//
// The read side is crenup-ladder.ts; this is how a stage stamps one. It replaces
// enrich-subprocess-report.ts, which recorded the SUBPROCESS vocabulary — that
// is what a run may buy, not what an operator is told. Pieces are the operator's
// ladder, and the meter reads how far it got.
//
// THE RULES, all of them load-bearing:
//
//   1. A stage reports ONCE, at its end, from outcomes it already observed —
//      never a beacon at each success line. These functions spend real money
//      and every added statement is a chance to change control flow.
//
//   2. `completed` means THE EFFECT LANDED. Rules I-9 says to judge
//      enrichment by DB effects and never by green beacons, so every caller
//      passes an observed value (`basics.hours`, a `sources.X.ok`, a persisted
//      description). A literal `true` here rebuilds the exact failure mode that
//      warning exists for — it already happened once in review, when a draft
//      read `sources.discovery.ok`, a HARDCODED flag meaning "attempted".
//
//   3. A piece this run did NOT BUY writes NOTHING. Not `skipped` — nothing.
//      The trigger matrix lets a cheap refresh buy a subset, so if a partial
//      run stamped the pieces it skipped, it would knock the high-water back
//      down to whatever that run happened to cover. Writing nothing lets the
//      previous run's result stand, so state accumulates instead of being reset
//      by the cheapest run that touched the place (MESITA-1172 blocker 2).
//
//   4. ABSENCE IS A RESULT, NOT A FAILURE. A place with no Instagram must be
//      able to reach 10. The function ran, resolved "there is nothing here", and
//      is `completed`. Only a function that had something to do and could not
//      do it fails. Callers must make that distinction explicitly — it is the
//      one place where a wrong call quietly punishes a place for a fact about
//      the world.
//
//   5. SEED IS NEVER STAMPED — it is not an enrich function at all
//      (seed is FUNCTION 0 and the row existing IS the seed). It is not in
//      CRENUP_LADDER, so a `seed:` key fails to compile and an unknown-string
//      cast falls through the META/label check below and writes nothing.
//
//   6. CREATE IS A CALLER OF THIS REPORTER TOO. Since MESITA-2027 there is
//      ONE ladder, so create stamps the same numbers enrich does — it simply
//      runs a subset (0, 1, 7, 8). A fresh place that queues Enrich reads 1/8
//      immediately; one that does not reads 8 with 2–6 still a gap, because
//      the high-water is how far the queue GOT, not how many functions ran.
//      State accumulates across create and every later run under one rule.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  CRENUP_STEP_META,
  type CrenupStep,
} from "./crenup-ladder.ts";
import {
  foldFunctionStateMap,
  crenupBlockedAtFromMap,
  crenupHighWaterFromMap,
  type EnrichmentMap,
  type FunctionStateMap,
} from "../places/schema-catalog.ts";
import { swapEnrichmentMap, writePlace } from "../places/place-doc.ts";
import { readPlaces } from "../places/place-read.ts";

// Direct INSERT into place_enrichment_events (the admin feed). Best-effort: a
// beacon failure never breaks the caller. Moved here from the retired
// enrich-pipeline.ts (MESITA-2424).
export async function reportEnrichmentStep(
  admin: SupabaseClient,
  placeId: string,
  // `SX` is kept in the union for historical rows. New stamps are `S<n>`.
  step: `S${number}` | "SX",
  stepName: string,
  state: "started" | "completed" | "failed" | "skipped",
  detail: string,
  meta: Record<string, unknown> = {},
): Promise<void> {
  try {
    const { error } = await admin.from("place_enrichment_events").insert({
      place_id: placeId,
      step,
      step_name: stepName.slice(0, 80),
      state,
      detail: detail.slice(0, 500),
      meta,
    });
    if (error) console.error(`[crenup-report] beacon ${step}:`, error.message);
  } catch (err) {
    console.error(`[crenup-report] beacon ${step}:`, err instanceof Error ? err.message : err);
  }
}

/**
 * What a caller may stamp: any ladder step. `seed` is not among them by
 * construction — it is step 0 and the row existing IS the seed, so it is not
 * in CRENUP_LADDER at all. The alias survives because call sites read better
 * naming what they hold.
 */
export type StampableCrenupStep = CrenupStep;

export type StepOutcome = {
  state: "completed" | "failed";
  detail: string;
  meta?: Record<string, unknown>;
};

/** The effect landed. */
export function stepDone(
  detail: string,
  meta?: Record<string, unknown>,
): StepOutcome {
  return { state: "completed", detail, meta };
}

/** It had something to do and could not do it. NOT for absence — see rule 4. */
export function stepFailed(
  detail: string,
  meta?: Record<string, unknown>,
): StepOutcome {
  return { state: "failed", detail, meta };
}

/**
 * Stamp one stage's pieces. Best-effort by construction: reportEnrichmentStep
 * swallows its own errors, so a logging failure can never fail a run that
 * already did the work.
 *
 * `step_name` is the FUNCTION key and `step` its S-number. The reader matches
 * on the KEY and treats the number as decorative, which is what makes a
 * renumbering survivable — see crenup-ladder.ts.
 */
export async function reportCrenupSteps(
  admin: SupabaseClient,
  placeId: string,
  //   7. THE KEY IS `StampableCrenupStep`, NOT `string`. A misspelled key used to
  //      compile, write nothing, and cap the ladder at the rung before it — with
  //      the run reporting success. `socail` for `social` pinned every place at
  //      3 and nothing in the type system, the tests or CI said a word
  //      (MESITA-1219). The unknown-key check below stays as the belt.
  //   8. EMBEDDING IS FUNCTION 8. It stamps `S8` like every other function.
  //      Create also stamps it; the high-water stays at 1 until 2–7 land,
  //      because 8 cannot skip a gap.
  //   9. PULSE AND MENU ARE NOT STAMPABLE (MESITA-2027). Liveness is
  //      a subprocess of `details` and reports through ITS outcome; the menu
  //      is operator input the Enricher does not derive. Both keys fail to
  //      compile here and fall out of the walk on read.
  pieces: Partial<Record<StampableCrenupStep, StepOutcome>>,
): Promise<void> {
  const stamped: Partial<Record<StampableCrenupStep, StepOutcome>> = {};
  for (const [key, outcome] of Object.entries(pieces)) {
    if (!outcome) continue;
    const meta = CRENUP_STEP_META[key as CrenupStep];
    if (!meta) continue;
    await reportEnrichmentStep(
      admin,
      placeId,
      `S${meta.index}`,
      key,
      outcome.state,
      outcome.detail,
      { piece: key, index: meta.index, ...(outcome.meta ?? {}) },
    );
    stamped[key as StampableCrenupStep] = outcome;
  }
  if (Object.keys(stamped).length > 0) {
    await mergeEnrichmentMap(admin, placeId, stamped);
  }
}

/**
 * MESITA-1249: keep `place_profiles.enrichment` current alongside the event log this
 * function already writes. Read-merge-write rather than a blind overwrite —
 * `stamped` only carries the pieces THIS stage bought (rule 3 above: a piece
 * a run didn't buy writes nothing), so the merge must preserve every other
 * piece's prior state, the same accumulation rule the append-only event log
 * already gives every reader for free.
 *
 * The write is compare-and-swap (MESITA-6176): it lands only when the stored
 * map is still the one this merge read, so two stages stamping at once cannot
 * drop each other's pieces; a lost race re-reads and merges again, and after
 * MERGE_TRIES lost races the last merge is written plainly.
 *
 * Best-effort like `reportEnrichmentStep` itself: the event log (this
 * function's caller, just above) is still the durable source of truth, so a
 * failure here degrades the read-path shortcut, not correctness — the next
 * successful write self-heals it.
 */
const MERGE_TRIES = 4;

async function mergeEnrichmentMap(
  admin: SupabaseClient,
  placeId: string,
  stamped: Partial<Record<StampableCrenupStep, StepOutcome>>,
): Promise<void> {
  let next: EnrichmentMap | null = null;
  for (let attempt = 0; attempt < MERGE_TRIES; attempt++) {
    const { data, error: readError } = await readPlaces(admin, "enrichment", { raw: true })
      .eq("id", placeId)
      .maybeSingle();
    if (readError) {
      console.error("[crenup-report] enrichment map read:", readError.message);
      return;
    }
    const stored = (data?.enrichment as EnrichmentMap | null | undefined) ?? null;
    const current = stored ?? { functions: {}, highWater: 0, blockedAt: null };
    // Fold legacy keys first (renamed `semantic` -> `embedding`, pre-merge
    // extras) — recomputing over a raw legacy map would rewrite a stored 10
    // as blocked-at-Embedding the moment any other piece stamps.
    const functions: FunctionStateMap = foldFunctionStateMap(current.functions);
    const now = new Date().toISOString();
    for (const [key, outcome] of Object.entries(stamped)) {
      if (!outcome) continue;
      // outcome.state is "completed" | "failed" — already a valid
      // FunctionState.state, no translation needed.
      functions[key as CrenupStep] = {
        state: outcome.state,
        at: now,
        detail: outcome.detail,
      };
    }
    next = {
      functions,
      highWater: crenupHighWaterFromMap(functions),
      blockedAt: crenupBlockedAtFromMap(functions),
    };
    const swap = await swapEnrichmentMap(admin, placeId, stored, next);
    if (!swap.ok) {
      console.error("[crenup-report] enrichment map write:", swap.error);
      return;
    }
    if (swap.swapped) return;
  }
  const res = await writePlace(admin, { mode: "update", id: placeId, patch: { enrichment: next } });
  if (!res.ok) {
    console.error("[crenup-report] enrichment map write:", res.error);
  }
}
