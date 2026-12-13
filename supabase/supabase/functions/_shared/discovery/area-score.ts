// The gates and the score of the Map and Catalog pipelines (Area,
// MESITA-2327, split in two by MESITA-2909; one pool since MESITA-2379;
// points only since Territory was retired, MESITA-2500, MESITA-2603).
//
// DISCOVERY RANKING v2 (MESITA-4454): one formula on every screen, the
// numbers from a recipe row (`params.recipes`, discovery-config.ts):
//
//   final = Proximity × Popularity × premierFactor ^ PremierExp
//   Popularity = ((1 − w) × stars × reviews + w × growth) ^ GoogleExp
//   w = 0 with no usable review history                   (pipeline-signals.ts)
//
// The Map's rows have no Proximity (distance is a SCREEN there, MESITA-2909:
// the Radius gate decides who is in, the score orders them); with no
// location Proximity abstains at 1. premierFactor is the plan, 1 · 2 · 3
// (`places.boost_tier`), and an Organic row's PremierExp is 0, so a plan
// never moves the organic list; the Inorganic (ad) lane ranks every place
// (MESITA-5150), a plan winning by its factor ^ PremierExp, with its own row (area-pipeline.ts merges the two). The product is never
// clamped or normalized (MESITA-2710). A place with 0 reviews or no stars
// scores 0 and ranks last.
//
// Gates are binary eligibility (0 or 1) and stay separate from the score, so
// diagnostics can say WHY a place is out (a gate) apart from why it is low.
// A place a gate closes is dropped, not ranked at 0. Gates: Family (every
// location) and Radius (a point with a radius: the Map, and Chat's read).
// Ties break on distance then id (Catalog, Chat) or on id alone (the Map).

import { foursquareBoost, googlePopularity, type Recipe, recipeScore, starsMultiplier } from "./pipeline-signals.ts";
import { GROWTH_CAP_DEFAULT, type GrowthTerm } from "./review-growth.ts";
import { haversineKm } from "../core/geo.ts";
import { premierFactorOf } from "../premier/boost.ts";

/** Where a candidate's card comes from: `mesita` = a ready Mesita row,
 *  `google` = a Google-only stub (never Premier). Selected is gone
 *  (MESITA-2925). */
export type AreaSource = "mesita" | "google";

export type LatLng = { lat: number; lng: number };
/** A rectangle: the Map's visible box, read only to measure the screen
 *  radius (MESITA-2511). Never a location: no view searches a rectangle. */
export type AreaBounds = { low: LatLng; high: LatLng };

/** Where the guest asked from: a point, or nowhere (Popularity alone). A
 *  point's `radiusKm` is the Radius gate (the Map's screen radius, Chat's
 *  read); null is no gate (the Catalog, MESITA-2909). Saved areas died with
 *  Territory (MESITA-2500). */
export type AreaLocation =
  | { kind: "point"; anchor: LatLng; radiusKm: number | null }
  | { kind: "none" };

/** What the guest asked of the Map or Catalog pipeline. */
export type AreaContext = {
  location: AreaLocation;
  /** Requested families; empty = no Family gate (every family passes). */
  families: readonly string[];
  /** The recipe row the score reads (MESITA-4454, `recipeFor`). A null
   *  `halfKm` is no Proximity: the Map's rows. */
  recipe: Recipe;
  /** Tie-break after the score: distance then id (the default: Catalog,
   *  Chat), or id alone (the Map, MESITA-4454). */
  ties?: "distance" | "id";
  /** Review-growth terms from `discovery_growth_bases`, keyed by place id.
   *  Absent: every place scores on its established base. */
  growth?: ReadonlyMap<string, GrowthTerm>;
  /** Shared cap from `params.mix.growthWeightCap`. */
  growthWeightCap?: number;
  /** Premier's rank multiplier, `params.mix.premierMultiplier` (MESITA-6694);
   *  absent = the default 2. */
  premierMultiplier?: number;
};

/** One candidate, normalized from whichever source produced it. */
export type AreaCandidate = {
  id: string;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  reviewCount: number | null;
  familyKeys: readonly string[];
  source: AreaSource;
  /** Operational gates the source already applied: 1 passed, null not
   *  applicable (`ready` for a Google stub, `reviews` for a Mesita row with
   *  no Google hit). Carried into the diagnostics, never re-judged here. */
  ready?: 1 | null;
  reviews?: 1 | null;
  /** Premier (MESITA-2925, was Boost MESITA-2789): the paid tier,
   *  `places.boost_tier` (0 · 1 · 2 = none · Pro · Max, factors 1·2·3); absent = 0. */
  premierTier?: number;
  /** Raw Foursquare popularity, 0–1. Null is a missing score, a 1× boost. */
  foursquarePopularity?: number | null;
  /** Rush now (MESITA-5421; local-time.ts availability), in the place's own zone
   *  (MESITA-5250 Timing); null or absent = no hours, read as the 0.01 floor. */
  timingX?: number | null;
};

/**
 * Family gate: a candidate with no guest family (none, or only "undefined")
 * is always OUT (MESITA-2382). Many Google categories sit in no family — a
 * mechanic, a church, a hotel — and they are not Mesita places with or
 * without a pill. With no family requested, any guest family passes; with
 * one, the candidate must belong to a requested family. Sources may push the
 * family down into their query (Nearby's primary types and exclusions,
 * Mesita's family_keys); this gate re-checks so every source obeys the rule.
 */
export function familyGate(
  candidateFamilies: readonly string[],
  requested: readonly string[],
): 0 | 1 {
  const known = knownFamilies(candidateFamilies);
  if (known.length === 0) return 0;
  if (requested.length === 0) return 1;
  return known.some((f) => requested.includes(f)) ? 1 : 0;
}

export function knownFamilies(families: readonly string[]): string[] {
  return families.filter((f) => typeof f === "string" && f && f !== "undefined");
}

/** True when the rectangle wraps the antimeridian (low.lng > high.lng). */
function inLng(lng: number, low: number, high: number): boolean {
  return low <= high ? lng >= low && lng <= high : lng >= low || lng <= high;
}

/** True iff the point sits inside the rectangle, edges included: the screen
 *  radius's "is the cross on screen" check. Geometry, not a gate. */
export function insideBounds(
  c: { lat: number | null; lng: number | null },
  bounds: AreaBounds,
): boolean {
  if (typeof c.lat !== "number" || typeof c.lng !== "number") return false;
  if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return false;
  return c.lat >= bounds.low.lat && c.lat <= bounds.high.lat &&
    inLng(c.lng, bounds.low.lng, bounds.high.lng);
}

/** A signal as a factor (MESITA-2710: "don't try to normalize … it's just
 *  a clean multiplication"): never clamped above, so Popularity past 1
 *  keeps its size; a negative or non-finite signal reads 0. */
function factor(x: number): number {
  return Number.isFinite(x) ? Math.max(0, x) : 0;
}

/** The Premier factor a candidate's score is multiplied by (MESITA-2925,
 *  was Boost MESITA-2789): a Premier place's tier at the operator's Premier
 *  multiplier (MESITA-6694, `premierFactorOf`; default 2, old Max days
 *  max(3, it)); 1 for every other place and for a Google stub. */
export function premierFactor(
  c: Pick<AreaCandidate, "source" | "premierTier">,
  multiplier?: number,
): number {
  const tier = c.source === "google" ? 0 : c.premierTier ?? 0;
  // A tier outside 0..2 (impossible past the DB check) earns no paid reach
  // (MESITA-3041): it reads 1, never the top rung.
  return premierFactorOf(tier, multiplier);
}

/** Popularity, or null (n/a) when the place has no rating or no review
 *  count; 0 reviews is 0 (MESITA-4454). */
function popularityOrNull(c: AreaCandidate, ctx: AreaContext): number | null {
  const google = googleOrNull(c, ctx);
  if (google === null) return null;
  return google * foursquareBoost(c.foursquarePopularity, ctx.recipe.foursquareExponent) *
    starsMultiplier(c.rating, ctx.recipe.starsExp);
}

/** Google popularity before the Foursquare boost, or null (n/a). */
function googleOrNull(c: AreaCandidate, ctx: AreaContext): number | null {
  const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (!ok(c.rating) || !ok(c.reviewCount)) return null;
  return googlePopularity(
    c,
    ctx.recipe.googleExp,
    ctx.growth?.get(c.id),
    ctx.growthWeightCap ?? GROWTH_CAP_DEFAULT,
  );
}

/** One candidate's breakdown — the wire's `area` object (MESITA-2379).
 *  `null` is "n/a", never 0. */
export type AreaDiagnostics = {
  /** The families the Family gate read. */
  familyKeys: string[];
  gates: {
    family: 0 | 1;
    radius: 0 | 1 | null;
    active: 1;
    ready: 1 | null;
    reviews: 1 | null;
    // `popularity` (the Area floor gate, MESITA-2714) retired in MESITA-3086.
  };
  signals: { proximity: number | null; popularity: number | null };
  /** Popularity's two halves (MESITA-4517, the dev score tag): Google
   *  popularity before the boost (null = n/a), and Foursquare's raw 0–1
   *  score (null = missing) with the multiplier it gave. */
  google: number | null;
  foursquare: { raw: number | null; boost: number };
  source: AreaSource;
  /** premierFactor, the raw plan value (DX-e): 2 or 3 for a Premier place,
   *  1 for every other. The wire key predates Premier and is kept so the
   *  score tags read on. */
  selectedFactor: number;
  /** premierFactor ^ PremierExp, the scored value (DX-e): 1 on every
   *  Organic row (MESITA-4454). */
  premierBoost: number;
  /** max(0.01, Rush now)^Timing exponent (MESITA-5250): 1 when the exponent is 0. */
  timing: number;
  /** Timing's x, Rush now (MESITA-5421); null when the
   *  place has no hours (MESITA-5253, the score tags). */
  timingX: number | null;
  /** Proximity (1 when n/a) × Popularity × premierBoost × timing. No Offers
   *  factor: the offer-points count is read only in SQL (`catalog_rank_lanes`),
   *  which orders Home; this score orders the Map and Chat's Area lane, and
   *  is the card's diagnostic on Home. Do not multiply `offers` in without
   *  loading `offerPoints` (it is 0 for no points). */
  final: number;
  formula: "point" | "none";
};

export type AreaScore = AreaDiagnostics & { distanceKm: number | null };

export function areaScore(c: AreaCandidate, ctx: AreaContext): AreaScore {
  const loc = ctx.location;
  const pop = popularityOrNull(c, ctx);
  let km: number | null = null;
  if (loc.kind === "point" && typeof c.lat === "number" && typeof c.lng === "number") {
    const d = haversineKm(loc.anchor.lat, loc.anchor.lng, c.lat, c.lng);
    km = Number.isFinite(d) ? d : null;
  }
  const family = familyGate(c.familyKeys, ctx.families);
  const radius = loc.kind === "point" && loc.radiusKm !== null
    ? (km !== null && km <= loc.radiusKm ? 1 : 0)
    : null;
  const sel = premierFactor(c, ctx.premierMultiplier);
  // The Map's rows carry no half distance: distance screens, never sorts
  // (MESITA-2909). A place that cannot be measured from a point (no
  // coordinates) has Proximity 0.
  const score = recipeScore(c, km, loc.kind === "point", sel, ctx.recipe, {
    term: ctx.growth?.get(c.id),
    cap: ctx.growthWeightCap ?? GROWTH_CAP_DEFAULT,
  });
  const final = factor(score.proximity ?? 1) * factor(score.popularity) * score.premierBoost * score.timing;
  const open = family === 1 && radius !== 0;
  return {
    familyKeys: knownFamilies(c.familyKeys),
    gates: {
      family,
      radius,
      active: 1,
      ready: c.ready ?? null,
      reviews: c.reviews ?? null,
    },
    signals: { proximity: score.proximity, popularity: pop },
    google: googleOrNull(c, ctx),
    foursquare: {
      raw: typeof c.foursquarePopularity === "number" && Number.isFinite(c.foursquarePopularity)
        ? c.foursquarePopularity
        : null,
      boost: foursquareBoost(c.foursquarePopularity, ctx.recipe.foursquareExponent),
    },
    source: c.source,
    selectedFactor: sel,
    premierBoost: score.premierBoost,
    timing: score.timing,
    timingX: typeof c.timingX === "number" && Number.isFinite(c.timingX) ? c.timingX : null,
    final: open && Number.isFinite(final) ? final : 0,
    formula: loc.kind,
    distanceKm: km,
  };
}

/** Every gate open: Family, and Radius when the point has one. */
export function areaGatesOpen(a: AreaDiagnostics): boolean {
  return a.gates.family === 1 && a.gates.radius !== 0;
}

/**
 * Rank candidates: gate, score, then sort by final score, distance (a point
 * location, unless `ties` is "id") and id. Returns each eligible candidate with its breakdown, best
 * first.
 */
export function rankArea<T>(
  items: readonly T[],
  toCandidate: (item: T) => AreaCandidate,
  ctx: AreaContext,
): Array<{ item: T; area: AreaScore }> {
  const byId = ctx.ties === "id";
  return items
    .map((item) => ({ item, candidate: toCandidate(item) }))
    .map(({ item, candidate }) => ({ item, id: candidate.id, area: areaScore(candidate, ctx) }))
    .filter(({ area }) => areaGatesOpen(area))
    .sort((a, b) =>
      b.area.final - a.area.final ||
      (byId ? 0 : (a.area.distanceKm ?? Infinity) - (b.area.distanceKm ?? Infinity)) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    )
    .map(({ item, area }) => ({ item, area }));
}
