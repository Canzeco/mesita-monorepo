// The sub-schema catalog (MESITA-1247, "Mesita as documents" §C).
//
// Recurring shapes, defined ONCE and composed into the aggregate validators
// this issue's follow-ups build (MESITA-1248-1251). This file does not
// change how anything is written today — it names shapes that already exist
// scattered across the codebase, so the validators that come next compose
// them instead of re-typing them per aggregate.
//
// The enrichment ladder's key set is ALREADY-LAW code (crenup-ladder.ts), on
// purpose: reinventing it here would be exactly the kind of
// duplicate-source-of-truth this catalog exists to prevent. Import the real
// thing; do not re-type it.

import {
  CRENUP_LADDER,
  CRENUP_TOTAL,
  crenupBlockedAt,
  crenupHighWater,
  type CrenupBlock,
  type CrenupEvent,
  type CrenupStep,
} from "../enrich/crenup-ladder.ts";
import { enumOf, nullable, num, object, refine, str, type Schema } from "../core/doc-schema.ts";

// ── FunctionState ────────────────────────────────────────────────────────
//
// "{state, at, detail} x the enrichment functions" — their count is not a round
// number, it is CRENUP_LADDER.length (Details through Description), the exact
// closed set crenup-ladder.ts already defines and crenup-report.ts already
// writes through StampableCrenupStep. FunctionState formalizes the PER-STEP
// record that MESITA-1249 (materializing the enrichment state map onto the
// place) will need to store; today that state lives only in the append-only
// event log crenup-ladder.ts folds over. Defining the type here does not
// materialize anything — it gives 1249 a name to build against instead of
// inventing its own shape.
// KNOWN GAP (MESITA-1247 survey, deliberately left for MESITA-1249, which
// owns materializing this map): the DB event log's `started` and `skipped`
// statuses (place_enrichment_events.state CHECK) have no home in this
// three-value enum, and the write-side StepOutcome (crenup-report.ts) is
// narrower still (`completed | failed`, no `pending`). Whether `skipped`
// projects as `completed` (skipped but fine), needs a fourth state, or
// something else, is 1249's call — don't let it get decided by accident
// when this map's first real writer lands. `detail` being nullable here
// while StepOutcome.detail is not is correct as designed, not a bug: this
// type has to represent `pending` (never run, no detail to report), a state
// StepOutcome structurally cannot hold since a piece that hasn't run never
// gets a StepOutcome written at all.
export type FunctionState = {
  state: "pending" | "completed" | "failed";
  /** ISO timestamp of the latest event for this step, or null if never run. */
  at: string | null;
  detail: string | null;
};

/** The closed key set FunctionState is indexed by — every CRENUP step, no other. */
export type FunctionStateMap = Partial<Record<CrenupStep, FunctionState>>;

/**
 * The closed set of keys FunctionState may be indexed by, re-derived from
 * crenup-ladder.ts rather than hand-typed — the same derivation discipline
 * CRENUP_STEP_META already enforces (MESITA-1222: an index written down
 * beside its source drifts; one derived from it cannot).
 */
export const FUNCTION_STATE_KEYS: readonly CrenupStep[] = CRENUP_LADDER;

const FunctionStateSchema: Schema<FunctionState> = object({
  state: enumOf(["pending", "completed", "failed"] as const),
  at: nullable(str()),
  detail: nullable(str()),
});

/**
 * A `FunctionStateMap` is a PARTIAL record — most places have not run every
 * one of the steps yet, and an absent key means exactly that, not
 * `{state:"pending",...}`. `object()` iterates every key of its shape
 * regardless of presence, which is the right behavior for a fixed-shape
 * document (place-row-shape.ts's own PlaceProfilePatch keys) but wrong here: a place
 * that has only run `details` must round-trip as `{details: {...}}`, not as
 * every key with fabricated `pending` entries. Bespoke, small, and
 * kept local rather than promoted into doc-schema.ts's core until a SECOND
 * partial-record shape needs it too.
 */
/**
 * Pre-MESITA-1542 maps spell the per-function field `status`. The identifier
 * rename did not rewrite stored `place_enrichment.enrichment` JSONB, so the fold
 * absorbs the old spelling on read. The next successful write
 * re-materializes the map in the new spelling.
 */
function foldLegacyStateSpelling(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const rec = raw as Record<string, unknown>;
  if ("state" in rec || !("status" in rec)) return raw;
  const { status: legacy, ...rest } = rec;
  return { ...rest, state: legacy };
}

/**
 * The stored map with only the ladder's keys: a rung that left the ladder
 * (an old `pulse`, or the search vector's, MESITA-8248) is dropped. Legacy
 * `status`-spelled records fold first.
 */
export function foldFunctionStateMap(
  map: Partial<Record<string, FunctionState>>,
): FunctionStateMap {
  const out: FunctionStateMap = {};
  for (const key of CRENUP_LADDER) {
    const rec = map[key];
    if (rec) out[key] = foldLegacyStateSpelling(rec) as FunctionState;
  }
  return out;
}


/**
 * The Enrich operator functions (1–7), every key present
 * so State can list them without inventing a second ladder.
 */
export function operatorFunctionStates(
  map: Partial<Record<string, FunctionState>>,
): Record<string, FunctionState> {
  const folded = foldFunctionStateMap(map);
  const out: Record<string, FunctionState> = {};
  for (const key of FUNCTION_STATE_KEYS) {
    out[key] = folded[key] ?? { state: "pending", at: null, detail: null };
  }
  return out;
}

export const FunctionStateMapSchema: Schema<FunctionStateMap> = {
  parse(raw) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return { ok: false, error: `expected object, got ${typeof raw}` };
    }
    const rawObj = raw as Record<string, unknown>;
    const unknownKeys = Object.keys(rawObj).filter(
      (k) => !(FUNCTION_STATE_KEYS as readonly string[]).includes(k),
    );
    if (unknownKeys.length > 0) {
      return { ok: false, error: `unknown pulse step(s): ${unknownKeys.join(", ")}` };
    }
    const value: Record<string, FunctionState> = {};
    for (const key of Object.keys(rawObj)) {
      const r = FunctionStateSchema.parse(foldLegacyStateSpelling(rawObj[key]));
      if (!r.ok) return { ok: false, error: `${key}: ${r.error}` };
      value[key] = r.value;
    }
    return { ok: true, value: foldFunctionStateMap(value) };
  },
};

const PulseBlockSchema: Schema<CrenupBlock> = object({
  key: enumOf(CRENUP_LADDER),
  index: refine(num(), (v) => Number.isInteger(v) && v >= 1 && v <= CRENUP_TOTAL ? null : `index must be an integer between 1 and ${CRENUP_TOTAL}`),
  state: enumOf(["failed", "missing"] as const),
});

// ── The materialized enrichment state map (MESITA-1249) ────────────────────
//
// `place_enrichment.enrichment`: the ONE-READ replacement for "RPC + fold over
// place_enrichment_events on every request" (admin-places-search through
// place-search.ts, business-place-get through place-overview.ts). `functions`/`highWater`/`blockedAt` are the
// exact three values `crenupHighWater`/`crenupBlockedAt` already compute from
// the event log — this materializes their OUTPUT, kept current by
// crenup-report.ts's `reportCrenupSteps` merging into it on every write,
// instead of re-deriving it from scratch on every read.
//
// DELIBERATELY NOT in this shape: `everyDays`/`mode`/`nextAt`/`lastRunAt`
// (the schedule). The issue that named this map asked for those too, but the
// per-place schedule has no writer (MESITA-2090) and no reader (MESITA-2144).
// A schedule key here is an unknown key the schema refuses.
export type EnrichmentMap = {
  functions: FunctionStateMap;
  highWater: number;
  blockedAt: CrenupBlock | null;
};

export const EnrichmentMapSchema: Schema<EnrichmentMap> = object({
  functions: FunctionStateMapSchema,
  highWater: refine(num(), (v) => Number.isInteger(v) && v >= 0 && v <= CRENUP_TOTAL ? null : `highWater must be an integer between 0 and ${CRENUP_TOTAL}`),
  blockedAt: nullable(PulseBlockSchema),
});

/**
 * `crenupHighWater`/`crenupBlockedAt` (crenup-ladder.ts) walk a raw
 * `CrenupEvent[]` fetched fresh from `place_enrichment_events`. These two
 * walk the SAME logic over an already-materialized `FunctionStateMap`
 * instead, by converting the map back into the event shape those two
 * functions (and their 28 pinned tests) already handle — not a second walk
 * implementation to keep in sync by hand.
 */
function functionStateMapToEvents(map: FunctionStateMap): CrenupEvent[] {
  return CRENUP_LADDER.flatMap((piece) => {
    const rec = map[piece];
    if (!rec) return [];
    return [{ step_name: piece, state: rec.state, created_at: rec.at ?? "" }];
  });
}

export function crenupHighWaterFromMap(map: FunctionStateMap): number {
  return crenupHighWater(functionStateMapToEvents(map));
}

export function crenupBlockedAtFromMap(map: FunctionStateMap): CrenupBlock | null {
  return crenupBlockedAt(functionStateMapToEvents(map));
}

/**
 * A stored map as today's ladder reads it. The number and the reason are
 * counted again from the functions, never taken from the row: a map written
 * under a longer ladder holds a number past this one's end. A map with no
 * function in it has no reason to give.
 */
export function storedEnrichment(raw: unknown): EnrichmentMap {
  const stored = (raw as { functions?: unknown } | null)?.functions;
  const functions = stored && typeof stored === "object"
    ? foldFunctionStateMap(stored as Partial<Record<string, FunctionState>>)
    : {};
  return {
    functions,
    highWater: crenupHighWaterFromMap(functions),
    blockedAt: Object.keys(functions).length > 0 ? crenupBlockedAtFromMap(functions) : null,
  };
}
