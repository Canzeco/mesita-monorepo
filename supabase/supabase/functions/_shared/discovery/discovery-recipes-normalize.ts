// The tolerant reads of `params` (MESITA-4454): the signal numbers, the
// recipe rows and the mix, each value clamped to its bounds and reported
// through `onClamp` (DX-f, L-1). Split from discovery-config.ts
// (MESITA-7032); the table they read is discovery-recipes.ts.

import { asRecord, num } from "../core/config-coerce.ts";
import { TIMING_EXP_DEFAULT } from "./pipeline-signals-score.ts";
import { type RankMode } from "./pipeline-signals-weave.ts";
import {
  DEFAULT_MIX,
  DEFAULT_RECIPES,
  DEFAULT_SIGNAL_PARAMS,
  isOrganicRow,
  isPaymentRow,
  isPremierRow,
  MIX_BOUNDS,
  type MixParams,
  offersOpen,
  RECIPE_BOUNDS,
  RECIPE_ROWS,
  type RecipeRow,
  type Recipes,
  SIGNAL_PARAM_BOUNDS,
  type SignalParams,
} from "./discovery-recipes.ts";

/** Told about every stored value the normalizer could not keep as is: out
 *  of bounds (clamped), not a number, or null where a number is required
 *  (DX-f, L-1). `key` is the dotted path. */
export type OnClamp = (key: string, raw: unknown) => void;

/** Round to the field's own decimals so a float cannot leave the page dirty. */
function boundedParam(
  raw: unknown,
  fallback: number,
  b: { min: number; max: number; decimals: number },
): number {
  const factor = 10 ** b.decimals;
  return Math.round(num(raw, fallback, b.min, b.max) * factor) / factor;
}

/**
 * The signal numbers. Rebuilt field by field, so a stored bag
 * from the retired deck (maxKm, kneeKm, timing, category, priorRating, …)
 * or the retired calibration (proximity.halfDistanceKm,
 * popularity.referenceRating/referenceReviews, MESITA-2347), the linear
 * `balance` (MESITA-2428), the weights table `modes` (MESITA-2687) or
 * `proximity.reachKm` / `selected` (MESITA-2703) is dropped on the next
 * save. `proximity.halfKm` (the half distance, MESITA-2909) and
 * `proximity.exponent` (MESITA-3083) are the proximity fields read;
 * `radiusDivisor` (MESITA-2720, retired by MESITA-2909) and
 * `catalogRadiusDivisor` (MESITA-2727/2776) drop. `popularity.root` is the
 * one popularity field (MESITA-3083); `halfReviews`, read by nothing,
 * drops with it. A missing key reads its default: a row stored before a
 * knob existed never resets the others (keys are added, never renamed).
 */
/** One bounded value that reports: absent → the fallback, silently; not a
 *  number (null included) → the fallback, reported; out of bounds →
 *  clamped, reported. Rounded to the field's decimals either way. */
function reportedParam(
  raw: unknown,
  fallback: number,
  b: { min: number; max: number; decimals: number },
  key: string,
  onClamp?: OnClamp,
): number {
  const factor = 10 ** b.decimals;
  if (raw === undefined) return Math.round(fallback * factor) / factor;
  const n = typeof raw === "number" ? raw : (raw === null || raw === "" ? Number.NaN : Number(raw));
  if (!Number.isFinite(n)) {
    onClamp?.(key, raw);
    return Math.round(fallback * factor) / factor;
  }
  if (n < b.min || n > b.max) onClamp?.(key, raw);
  return Math.round(Math.min(b.max, Math.max(b.min, n)) * factor) / factor;
}

/** The stored row a missing lane reads before its migration or the next
 *  save writes it: a pre-MESITA-5176 `premier` row for the Premier lanes,
 *  and the live Popular pair for the Map's two lanes (MESITA-5202), so the
 *  Map never reorders on deploy. */
function fallbackRow(r: Record<string, unknown>, row: RecipeRow): unknown {
  if (row === "map") return r.popular;
  if (row === "mapPremier") return r.popularPremier ?? r.premier;
  // Buy Credits split from Pay Bill (MESITA-5312): it reads Pay's row
  // until its migration or the next save writes its own.
  if (row === "credits") return r.pay;
  // Home's Places pair (MESITA-6958) has no older row: it reads the table.
  if (row === "places" || row === "placesPremier") return undefined;
  return isPremierRow(row) ? r.premier : undefined;
}

/**
 * The recipe rows (MESITA-4454, MESITA-4517, MESITA-5162). A missing row or
 * field reads the recipe table; a retired row is dropped. A null distance
 * number reads its default and is reported (L-1). Every organic row's
 * Premier exponent is 0 whatever is stored (C1): a plan never moves the
 * organic list. The Map leaves distance out at ranking time (`recipeFor`).
 * Pay and Credits keep PAYMENT_ROW_FIELDS (MESITA-6911): the rest is the table's.
 */
export function normalizeRecipes(raw: unknown, onClamp?: OnClamp): Recipes {
  const r = asRecord(raw);
  const out = {} as Recipes;
  for (const row of RECIPE_ROWS) {
    const v = asRecord(r[row] ?? fallbackRow(r, row));
    const d = DEFAULT_RECIPES[row];
    const key = (f: string) => `params.recipes.${row}.${f}`;
    if (isPaymentRow(row)) {
      out[row] = {
        ...d,
        halfKm: reportedParam(v.halfKm, d.halfKm as number, RECIPE_BOUNDS.halfKm, key("halfKm"), onClamp),
        distanceExp: reportedParam(v.distanceExp, d.distanceExp as number, RECIPE_BOUNDS.distanceExp, key("distanceExp"), onClamp),
        premierExp: reportedParam(v.premierExp, d.premierExp, RECIPE_BOUNDS.premierExp, key("premierExp"), onClamp),
        offersExp: reportedParam(v.offersExp, d.offersExp, RECIPE_BOUNDS.offersExp, key("offersExp"), onClamp),
        batch: reportedParam(v.batch, d.batch as number, RECIPE_BOUNDS.batch, key("batch"), onClamp),
      };
      continue;
    }
    out[row] = {
      halfKm: reportedParam(v.halfKm, d.halfKm as number, RECIPE_BOUNDS.halfKm, key("halfKm"), onClamp),
      distanceExp: reportedParam(v.distanceExp, d.distanceExp as number, RECIPE_BOUNDS.distanceExp, key("distanceExp"), onClamp),
      googleExp: reportedParam(v.googleExp, d.googleExp, RECIPE_BOUNDS.googleExp, key("googleExp"), onClamp),
      starsExp: reportedParam(v.starsExp, d.starsExp ?? 0, RECIPE_BOUNDS.starsExp, key("starsExp"), onClamp),
      foursquareExponent: reportedParam(
        v.foursquareExponent,
        d.foursquareExponent,
        RECIPE_BOUNDS.foursquareExponent,
        key("foursquareExponent"),
        onClamp,
      ),
      premierExp: isOrganicRow(row)
        ? 0
        : reportedParam(v.premierExp, d.premierExp, RECIPE_BOUNDS.premierExp, key("premierExp"), onClamp),
      offersExp: offersOpen(row)
        ? reportedParam(v.offersExp, d.offersExp, RECIPE_BOUNDS.offersExp, key("offersExp"), onClamp)
        : 0,
      // Every lane (MESITA-5250). A row with no timingExp reads the table's
      // seed; a legacy timingFactor (MESITA-5242, 1–20) is not read and is
      // dropped on the next save.
      timingExp: v.timingExp === undefined
        ? d.timingExp ?? TIMING_EXP_DEFAULT
        : reportedParam(v.timingExp, d.timingExp ?? TIMING_EXP_DEFAULT, RECIPE_BOUNDS.timingExp, key("timingExp"), onClamp),
      batch: reportedParam(v.batch, d.batch as number, RECIPE_BOUNDS.batch, key("batch"), onClamp),
    };
  }
  return out;
}

/** `params.mix` (MESITA-4454); a missing key reads its default. */
export function normalizeMix(raw: unknown, onClamp?: OnClamp): MixParams {
  const r = asRecord(raw);
  const t = asRecord(r.temperature);
  const temp = (mode: RankMode) =>
    reportedParam(t[mode], DEFAULT_MIX.temperature[mode], MIX_BOUNDS.temperature, `params.mix.temperature.${mode}`, onClamp);
  return {
    // A stored `temperature.family` (Home Family, removed by MESITA-5181)
    // is not read; the next admin save drops it.
    temperature: { nearby: temp("nearby"), popular: temp("popular") },
    adEvery: reportedParam(r.adEvery, DEFAULT_MIX.adEvery, MIX_BOUNDS.adEvery, "params.mix.adEvery", onClamp),
    growthWeightCap: reportedParam(
      r.growthWeightCap,
      DEFAULT_MIX.growthWeightCap,
      MIX_BOUNDS.growthWeightCap,
      "params.mix.growthWeightCap",
      onClamp,
    ),
    premierMultiplier: reportedParam(
      r.premierMultiplier,
      DEFAULT_MIX.premierMultiplier,
      MIX_BOUNDS.premierMultiplier,
      "params.mix.premierMultiplier",
      onClamp,
    ),
  };
}

export function normalizeSignalParams(raw: unknown, onClamp?: OnClamp): SignalParams {
  const r = (raw ?? {}) as Record<string, unknown>;
  const prox = (r.proximity ?? {}) as Record<string, unknown>;
  const pop = (r.popularity ?? {}) as Record<string, unknown>;
  const shuffle = (r.shuffle ?? {}) as Record<string, unknown>;
  const d = DEFAULT_SIGNAL_PARAMS;
  return {
    proximity: {
      halfKm: boundedParam(
        prox.halfKm,
        d.proximity.halfKm,
        SIGNAL_PARAM_BOUNDS.halfKm,
      ),
      exponent: boundedParam(
        prox.exponent,
        d.proximity.exponent,
        SIGNAL_PARAM_BOUNDS.exponent,
      ),
    },
    popularity: {
      root: boundedParam(
        pop.root,
        d.popularity.root,
        SIGNAL_PARAM_BOUNDS.root,
      ),
      starsPower: boundedParam(
        pop.starsPower,
        d.popularity.starsPower,
        SIGNAL_PARAM_BOUNDS.starsPower,
      ),
    },
    shuffle: {
      temperature: boundedParam(
        shuffle.temperature,
        d.shuffle.temperature,
        SIGNAL_PARAM_BOUNDS.temperature,
      ),
    },
    recipes: normalizeRecipes(asRecord(raw).recipes, onClamp),
    mix: normalizeMix(asRecord(raw).mix, onClamp),
  };
}
