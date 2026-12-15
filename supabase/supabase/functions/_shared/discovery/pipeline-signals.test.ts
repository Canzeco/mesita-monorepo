// The four Discovery signals (MESITA-2327): formulas and missing-data policy.
import { assert, assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import { growthWeight } from "./review-growth.ts";
import {
  clearsPopularityFloor,
  descriptionSimilarity,
  popularity,
  POPULARITY_HALF_REVIEWS_DEFAULT,
  POPULARITY_ROOT_DEFAULT,
  proximity,
  PROXIMITY_EXPONENT_DEFAULT,
  PROXIMITY_HALF_KM_DEFAULT,
  proximityFromDistance,
  rootPopularity,
} from "./pipeline-signals.ts";
import {
  googleStarsFactor,
  foursquareBoost,
  googlePopularity,
  offersMultiplier,
  paymentLaneScore,
  paymentPoints,
  premierBoost,
  recipeScore,
  timingMultiplier,
} from "./pipeline-signals-score.ts";
import { cutAndShuffle, rankModeForChip } from "./pipeline-signals-weave.ts";

const K = POPULARITY_HALF_REVIEWS_DEFAULT;
const D = 10;

Deno.test("proximity: 1 ÷ (1 + d ÷ D) — 1 at the point, ½ at D, ⅓ at 2D, never 0 (MESITA-3015)", () => {
  assertEquals(PROXIMITY_HALF_KM_DEFAULT, 1);
  assertEquals(PROXIMITY_EXPONENT_DEFAULT, 1);
  assertEquals(proximityFromDistance(0, D), 1);
  assertAlmostEquals(proximityFromDistance(D, D), 0.5, 1e-12);
  assertAlmostEquals(proximityFromDistance(2 * D, D), 1 / 3, 1e-12);
  const at = (k: number) => proximityFromDistance(k * D, D);
  // Falls fast near the guest, ever slower after.
  assert(1 - at(0.5) > at(1) - at(2));
  assert(at(1) - at(2) > at(2) - at(4));
  // Past D only ratios matter: twice as far is half the credit, at any D.
  assertAlmostEquals(at(20) / at(10), 0.5, 0.03);
  assertAlmostEquals(proximityFromDistance(200, 1) / proximityFromDistance(100, 1), 0.5, 0.01);
  // A far place is lowered, never cut.
  assert(proximityFromDistance(10_000, D) > 0);
  assert(proximityFromDistance(1, D) < 1);
  // The money case (Pato, 2026-10-28): the best place in the catalog
  // (≈ 1.8× Popularity under ln) 36 km away no longer beats an average one
  // 5 km away. Under the log curve it did.
  assert(1.8 * proximityFromDistance(36, 5) < proximityFromDistance(5, 5));
});

Deno.test("proximity: the exponent shapes the curve past D, ½ at D whatever it is (MESITA-3083)", () => {
  // ½ at D for every exponent.
  for (const e of [0.5, 1, 1.5, 2, 4]) assertAlmostEquals(proximityFromDistance(D, D, e), 0.5, 1e-12, `e = ${e}`);
  // At 2D: ⅓ at e = 1, ⅕ at e = 2, and 1 ÷ (1 + √2) at e = 0.5.
  assertAlmostEquals(proximityFromDistance(2 * D, D, 2), 0.2, 1e-12);
  assertAlmostEquals(proximityFromDistance(2 * D, D, 0.5), 1 / (1 + Math.SQRT2), 1e-12);
  // Over 1 the curve is flat inside D and a cliff past it; under 1 the far keeps its credit.
  assert(proximityFromDistance(D / 2, D, 2) > proximityFromDistance(D / 2, D, 1));
  assert(proximityFromDistance(10 * D, D, 2) < proximityFromDistance(10 * D, D, 1));
  assert(proximityFromDistance(10 * D, D, 0.5) > proximityFromDistance(10 * D, D, 1));
  // Past D the ratio is (d₂ ÷ d₁)^e: twice as far is a quarter at e = 2.
  assertAlmostEquals(proximityFromDistance(40 * D, D, 2) / proximityFromDistance(20 * D, D, 2), 0.25, 0.01);
  // The default reads 1; a negative exponent or one that is not a number reads it too.
  assertEquals(proximityFromDistance(2 * D, D), proximityFromDistance(2 * D, D, 1));
  assertEquals(proximityFromDistance(2 * D, D, -1), proximityFromDistance(2 * D, D, 1));
  // 0 ignores distance: ½ for every placed distance (MESITA-5172).
  for (const d of [D / 2, 2 * D, 50 * D]) assertEquals(proximityFromDistance(d, D, 0), 0.5);
  assertEquals(proximityFromDistance(2 * D, D, Number.NaN), proximityFromDistance(2 * D, D, 1));
  assertEquals(proximityFromDistance(0, D, 3), 1);
});

Deno.test("proximity: a non-positive D cannot place a distance", () => {
  assertEquals(proximityFromDistance(0, 0), 1);
  assertEquals(proximityFromDistance(D, 0), 0);
  assertEquals(proximityFromDistance(D, Number.NaN), 0);
  assertEquals(proximityFromDistance(D, -3), 0);
});

Deno.test("proximity missing data: no anchor abstains at 1; no coordinates is 0", () => {
  assertEquals(proximity({ lat: 1, lng: 1 }, null, 4), 1);
  assertEquals(proximity({ lat: null, lng: null }, { lat: 0, lng: 0 }, 4), 0);
  // The exponent reaches the placed case.
  const near = { lat: 0, lng: 0.018 }; // ≈ 2 km east of the anchor
  assertAlmostEquals(proximity(near, { lat: 0, lng: 0 }, 1, 2), 1 / (1 + 4), 0.01);
});

Deno.test("Popularity: (1 + reviews × stars)^root, the cube root by default, never normalized (MESITA-3083)", () => {
  assertEquals(POPULARITY_ROOT_DEFAULT, 0.33);
  // 4.6★ × 1,000 ≈ 16.2, 4.0★ × 30 ≈ 4.9: above 1 and never clamped.
  assertAlmostEquals(rootPopularity({ rating: 4.6, reviewCount: 1000 }), Math.pow(4601, 0.33), 1e-12);
  assertAlmostEquals(rootPopularity({ rating: 4.0, reviewCount: 30 }), Math.pow(121, 0.33), 1e-12);
  assert(rootPopularity({ rating: 4.6, reviewCount: 1000 }) > 16);
  // At exactly the cube root 8× the reviews doubles the factor, 1,000× is 10×.
  const cube = (n: number) => rootPopularity({ rating: 4, reviewCount: n }, 1 / 3);
  assertAlmostEquals(cube(8000) / cube(1000), 2, 0.01);
  assertAlmostEquals(cube(10_000) / cube(10), 10, 0.1);
  // So a ×2 plan is worth 8× the reviews and a ×5 plan 125×.
  assertAlmostEquals(2 * cube(100), cube(800), 0.05);
  assertAlmostEquals(5 * cube(100), cube(12_500), 0.3);
  // The root is the operator's: the square root makes reviews count more.
  assert(rootPopularity({ rating: 4, reviewCount: 1000 }, 0.5) > rootPopularity({ rating: 4, reviewCount: 1000 }, 0.33));
  // Stars count: more reviews at the same stars always rank higher, and so do more stars.
  assert(rootPopularity({ rating: 4.2, reviewCount: 3000 }) > rootPopularity({ rating: 4.9, reviewCount: 30 }));
  assert(rootPopularity({ rating: 4.8, reviewCount: 100 }) > rootPopularity({ rating: 3.0, reviewCount: 100 }));
  // A place with no reviews is a factor of 1, never 0: distance and the plan still rank it.
  assertEquals(rootPopularity({ rating: 4.8, reviewCount: 0 }), 1);
  // A root that is not a positive number reads the default.
  assertEquals(rootPopularity({ rating: 4, reviewCount: 100 }, 0), rootPopularity({ rating: 4, reviewCount: 100 }));
  assertEquals(rootPopularity({ rating: 4, reviewCount: 100 }, Number.NaN), rootPopularity({ rating: 4, reviewCount: 100 }));
});

Deno.test("Popularity missing data: no rating or no review count is 0; NaN or infinite numbers too", () => {
  assertEquals(rootPopularity({ rating: null, reviewCount: 300 }), 0);
  assertEquals(rootPopularity({ rating: 4.8, reviewCount: null }), 0);
  assertEquals(rootPopularity({ rating: Number.NaN, reviewCount: 100 }), 0);
  assertEquals(rootPopularity({ rating: 4.5, reviewCount: Number.POSITIVE_INFINITY }), 0);
});

Deno.test("the Popularity floor reads the root's units: 2.7 ≈ 4★ × 5 reviews at the cube root (MESITA-2714, MESITA-3083)", () => {
  assertEquals(clearsPopularityFloor({ rating: 4, reviewCount: 5 }, 2.7), true);
  assertEquals(clearsPopularityFloor({ rating: 4, reviewCount: 4 }, 2.7), false);
  assertEquals(clearsPopularityFloor({ rating: null, reviewCount: null }, 2.7), false);
  // Off at 0 or less.
  assertEquals(clearsPopularityFloor({ rating: null, reviewCount: null }, 0), true);
  // The root moves the reading: at the square root 4★ × 4 reviews is 4.1, over 2.7.
  assertEquals(clearsPopularityFloor({ rating: 4, reviewCount: 4 }, 2.7, 0.5), true);
});

Deno.test("popularity (0..1, the Map floor's): (rating ÷ 5) × reviews ÷ (reviews + K) (MESITA-2347)", () => {
  // Half credit at K reviews, at any rating.
  assertAlmostEquals(popularity({ rating: 5, reviewCount: K }, K), 0.5, 1e-12);
  assertAlmostEquals(popularity({ rating: 4.0, reviewCount: K }, K), 0.4, 1e-12);
  // Rating counts linearly: a 3★ place is 60% of a 5★ one at the same volume.
  assertAlmostEquals(
    popularity({ rating: 3, reviewCount: 500 }, K) / popularity({ rating: 5, reviewCount: 500 }, K),
    0.6,
    1e-12,
  );
  // Volume saturates: never 1, and 50,000 reviews are barely above 5,000.
  assert(popularity({ rating: 5, reviewCount: 50_000 }, K) < 1);
  assert(popularity({ rating: 5, reviewCount: 50_000 }, K) - popularity({ rating: 5, reviewCount: 5_000 }, K) < 0.02);
  // Volume still matters: a 5.0 from three people scores below a 4.6 from nine hundred.
  assert(popularity({ rating: 5, reviewCount: 3 }, K) < popularity({ rating: 4.6, reviewCount: 900 }, K));
  // Quality outranks raw volume (the reason for MESITA-2347).
  assert(popularity({ rating: 4.8, reviewCount: 50 }, K) > popularity({ rating: 3.0, reviewCount: 100 }, K));
});

Deno.test("popularity (0..1): K is the caller's; a non-positive K reads the constant 100 (the knob retired, MESITA-3083)", () => {
  assertEquals(K, 100);
  assertAlmostEquals(popularity({ rating: 5, reviewCount: 10 }, 10), 0.5, 1e-12);
  assertAlmostEquals(popularity({ rating: 5, reviewCount: K }, 0), 0.5, 1e-12);
  assertAlmostEquals(popularity({ rating: 5, reviewCount: K }, Number.NaN), 0.5, 1e-12);
});

Deno.test("popularity (0..1) missing data: no rating or no review count is 0 (no new-place prior)", () => {
  assertEquals(popularity({ rating: null, reviewCount: 300 }, K), 0);
  assertEquals(popularity({ rating: 4.8, reviewCount: null }, K), 0);
  assertEquals(popularity({ rating: 4.8, reviewCount: 0 }, K), 0);
  assertEquals(popularity({ rating: Number.NaN, reviewCount: 100 }, K), 0);
  assertEquals(popularity({ rating: 4.5, reviewCount: Number.POSITIVE_INFINITY }, K), 0);
});

Deno.test("description: cosine of the request against the summary; no summary vector cannot judge", () => {
  assertAlmostEquals(descriptionSimilarity([1, 0], [1, 0])!, 1, 1e-12);
  assertEquals(descriptionSimilarity([1, 0], null), null);
  assertEquals(descriptionSimilarity([1, 0, 0], [1, 0]), null);
});

// ── MESITA-2338: non-finite inputs ───────────────────────────────────────

Deno.test("proximity: an unplaceable distance scores 0, never 1", () => {
  assertEquals(proximityFromDistance(Number.NaN, 10), 0);
  assertEquals(proximityFromDistance(Number.POSITIVE_INFINITY, 10), 0);
  // The point itself is 1 whatever D is.
  assertEquals(proximityFromDistance(0, Number.NaN), 1);
  assertEquals(proximityFromDistance(0, 0), 1);
});

// ── MESITA-4153: stars weight and the shuffle after the sort ───────────────

Deno.test("the stars weight lifts the better-rated place; 0 is today's Popularity", () => {
  const a = { rating: 4.9, reviewCount: 1000 };
  const b = { rating: 4.4, reviewCount: 1000 };
  assertEquals(rootPopularity(a, 0.33, 0), rootPopularity(a, 0.33));
  const ratio = rootPopularity(a, 0.33, 6) / rootPopularity(b, 0.33, 6);
  assert(ratio > 1.9 && ratio < 2.1, `4.9★ vs 4.4★ at k 6 was ×${ratio}`);
});

// ── MESITA-4454: one formula, two lanes, three modes ────────────────────────
//
// The same six places and recipe rows as catalog_rank_lanes.test.sql (M-e):
// Organic {1 km, 2, 2, 0.5, 0}, Inorganic {1 km, 2, 2, 0.5, 1}, so
// Popularity = stars × √reviews and Proximity = 1 ÷ (1 + km²).

const ORG = { halfKm: 1, distanceExp: 2, googleExp: 0.5, foursquareExponent: 20, premierExp: 0, offersExp: 0 };
const INORG = { ...ORG, premierExp: 1 };

Deno.test("v2 score: Proximity × (stars × reviews)^GoogleExp × premierFactor^PremierExp, by hand", () => {
  assertAlmostEquals(recipeScore({ rating: 4.5, reviewCount: 1000 }, 0, true, 1, ORG).final, Math.sqrt(4500), 1e-3);
  const d = recipeScore({ rating: 4, reviewCount: 100 }, 1, true, 2, ORG);
  assertEquals([d.proximity, d.popularity, d.premierFactor, d.premierBoost, d.final], [0.5, 20, 2, 1, 10]);
  assertAlmostEquals(recipeScore({ rating: 4, reviewCount: 100 }, 1, true, 2, INORG).final, 20, 1e-9);
  assertAlmostEquals(recipeScore({ rating: 4.8, reviewCount: 500 }, 2, true, 5, ORG).final, 0.2 * Math.sqrt(2400), 1e-3);
  assertAlmostEquals(recipeScore({ rating: 4.8, reviewCount: 500 }, 2, true, 5, INORG).final, Math.sqrt(2400), 1e-3);
  // No anchor: Proximity abstains (null, counted as 1).
  const none = recipeScore({ rating: 4, reviewCount: 100 }, null, false, 2, INORG);
  assertEquals([none.proximity, none.final], [null, 40]);
  // A Map row has no Proximity even with an anchor.
  assertEquals(recipeScore({ rating: 4, reviewCount: 100 }, 9, true, 1, { ...ORG, halfKm: null, distanceExp: null }).final, 20);
  // Measured from an anchor without coordinates: Proximity 0.
  assertEquals(recipeScore({ rating: 4, reviewCount: 100 }, null, true, 1, ORG).final, 0);
});

Deno.test("payment points are 0 to 3: one each for Small, Big and Bids (MESITA-6911)", () => {
  assertEquals(paymentPoints({ small: false, big: false, bids: false }), 0);
  assertEquals(paymentPoints({ small: true, big: false, bids: false }), 1);
  assertEquals(paymentPoints({ small: true, big: true, bids: false }), 2);
  assertEquals(paymentPoints({ small: true, big: true, bids: true }), 3);
  assertEquals(paymentPoints({ small: false, big: false, bids: true }), 1);
});

Deno.test("Payments = (1 + points) ^ exponent: exponent 0 is 1, and a place that sells nothing still scores", () => {
  assertEquals(offersMultiplier(0, 0), 1);
  assertEquals(offersMultiplier(3, 0), 1);
  assertEquals(offersMultiplier(0, 1), 1);
  assertEquals(offersMultiplier(3, 1), 4);
  assertEquals(offersMultiplier(3, 10), 1048576);
  assertAlmostEquals(offersMultiplier(3, 0.5), 2, 1e-9);
  const row = { ...ORG, halfKm: null, distanceExp: null, offersExp: 1 };
  assertEquals(recipeScore({ rating: 4, reviewCount: 100, offerPoints: 0 }, 0, true, 1, row).final, 20);
  assertEquals(recipeScore({ rating: 4, reviewCount: 100, offerPoints: 3 }, 0, true, 1, row).final, 80);
  // Home and the Map send exponent 0: the points move nothing there.
  for (const lane of [ORG, INORG]) {
    assertEquals(
      recipeScore({ rating: 4, reviewCount: 100, offerPoints: 3 }, 2, true, 2, lane).final,
      recipeScore({ rating: 4, reviewCount: 100, offerPoints: 0 }, 2, true, 2, lane).final,
    );
  }
});

Deno.test("the payment lanes score Premier × Payments × Proximity, nothing else (MESITA-6911)", () => {
  const lane = { halfKm: 0.5, distanceExp: 5, premierExp: 2, offersExp: 10 };
  const at = (points: number, premierFactor: number, distanceKm: number | null, r = lane) =>
    paymentLaneScore({ points, premierFactor, distanceKm }, true, r);
  // At the guest, no plan, nothing sold: 1 × 1 × 1.
  assertEquals(at(0, 1, 0), 1);
  // At Half distance Proximity is one half.
  assertAlmostEquals(at(0, 1, 0.5), 0.5, 1e-12);
  // Each part multiplies: Premier 2^2, Payments (1 + 3)^10.
  assertEquals(at(0, 2, 0), 4);
  assertEquals(at(3, 1, 0), 1048576);
  assertAlmostEquals(at(3, 2, 0.5), 4 * 1048576 * 0.5, 1e-6);
  // A higher Payments exponent lifts the place that sells more: at 1 the
  // seller 2 km away loses to the near place that sells nothing, at 10 it wins.
  const weak = { ...lane, offersExp: 1 };
  assertEquals(at(3, 1, 2, weak) < at(0, 1, 0.1, weak), true);
  assertEquals(at(3, 1, 2) > at(0, 1, 0.1), true);
  // Premier lifts, and the same points and plan order by distance.
  assertEquals(at(1, 2, 1) > at(1, 1, 1), true);
  assertEquals(at(1, 1, 0.2) > at(1, 1, 0.3), true);
  // Exponents at 0 leave Proximity alone.
  assertAlmostEquals(at(3, 2, 0.5, { ...lane, premierExp: 0, offersExp: 0 }), 0.5, 1e-12);
  // No coordinates from an anchor: Proximity 0. No anchor: Proximity abstains.
  assertEquals(at(3, 2, null), 0);
  assertEquals(paymentLaneScore({ points: 1, premierFactor: 1, distanceKm: null }, false, lane), 1024);
});

Deno.test("growth blend keeps GoogleExp once, and cold start is the linear-stars formula", () => {
  const cold = googlePopularity({ rating: 4, reviewCount: 100 }, 0.33);
  assertAlmostEquals(cold, Math.pow(400, 0.33), 1e-9);
  const grow = googlePopularity(
    { rating: 4, reviewCount: 100 },
    0.5,
    { elapsedDays: 30, growthBase: 3000, kind: "grow" },
    0.5,
  );
  // Day 30 is 80% recent: 0.2 × 400 + 0.8 × 3000 = 2480. The exponent is applied once.
  assertAlmostEquals(grow, Math.sqrt(2480), 1e-9);
  const flat = googlePopularity(
    { rating: 4, reviewCount: 100 },
    0.5,
    { elapsedDays: 30, growthBase: 0, kind: "flat" },
  );
  assertAlmostEquals(flat, Math.sqrt(80), 1e-9);
  const missing = googlePopularity(
    { rating: 4, reviewCount: 100 },
    0.25,
    { elapsedDays: null, growthBase: null, kind: "missing" },
    0.8,
  );
  assertAlmostEquals(missing, Math.pow(400, 0.25), 1e-9);
});

Deno.test("v2 score: 0 reviews or no stars scores 0; Premier exponent 0 ignores the plan", () => {
  assertEquals(googlePopularity({ rating: 4, reviewCount: 0 }, 0.33), 0);
  assertEquals(googlePopularity({ rating: null, reviewCount: 50 }, 0.33), 0);
  assertEquals(googlePopularity({ rating: 4, reviewCount: null }, 0.33), 0);
  assertEquals(recipeScore({ rating: 4, reviewCount: 0 }, 0, true, 5, INORG).final, 0);
  assertEquals(premierBoost(5, 0), 1);
  assertEquals(premierBoost(2, 1), 2);
  assertAlmostEquals(premierBoost(5, 0.5), Math.sqrt(5), 1e-12);
  assertEquals(
    recipeScore({ rating: 4, reviewCount: 100 }, 1, true, 5, ORG).final,
    recipeScore({ rating: 4, reviewCount: 100 }, 1, true, 1, ORG).final,
  );
  assertAlmostEquals(googlePopularity({ rating: 3, reviewCount: 100 }, 1), 300, 1e-12);
});

Deno.test("cutAndShuffle: keyed by (seed, id); T 0 is the identity; seed 0 valid; the tail is exact", () => {
  const order = Array.from({ length: 60 }, (_, i) => `id${String(i).padStart(2, "0")}`);
  assertEquals(cutAndShuffle(order, 20, 0, 123), order);
  const a = cutAndShuffle(order, 20, 1, 123);
  assertEquals(cutAndShuffle(order, 20, 1, 123), a);
  assertEquals([...a.slice(0, 20)].sort(), order.slice(0, 20));
  assertEquals(a.slice(20), order.slice(20));
  assert(a.slice(0, 20).join() !== order.slice(0, 20).join(), "T 1 kept the first page exactly");
  assert(cutAndShuffle(order, 20, 1, 124).join() !== a.join(), "another seed drew the same page");
  const zero = cutAndShuffle(order, 20, 1, 0);
  assertEquals(cutAndShuffle(order, 20, 1, 0), zero);
  assertEquals([...zero.slice(0, 20)].sort(), order.slice(0, 20));
  // One place entering the page shifts the rest only locally: the places
  // ranked above it keep their relative order (their keys are unchanged).
  const entered = [...order.slice(0, 15), "new", ...order.slice(15)];
  const b = cutAndShuffle(entered, 21, 1, 123);
  const above = new Set(order.slice(0, 15));
  assertEquals(
    b.filter((id) => above.has(id)),
    cutAndShuffle(order, 20, 1, 123).filter((id) => above.has(id)),
  );
  // Low temperature: the head barely moves on average across seeds.
  let moved = 0;
  for (let seed = 0; seed < 200; seed++) moved += cutAndShuffle(order, 20, 0.3, seed).indexOf("id00");
  assert(moved / 200 < 2, `rank 1 drifted to ${moved / 200} on average at T 0.3`);
});

Deno.test("foursquare boost: null and 0 are 1×, 0.95 is about 1.36×, 1 is 2×", () => {
  assertEquals(foursquareBoost(null, 20), 1);
  assertEquals(foursquareBoost(0, 20), 1);
  assertAlmostEquals(foursquareBoost(0.95, 20), 1 + Math.pow(0.95, 20), 1e-12);
  assertEquals(foursquareBoost(1, 20), 2);
  assertEquals(foursquareBoost(0.5, 0), 2);
  assertEquals(foursquareBoost(1, 0), 2);
  assertEquals(foursquareBoost(null, 0), 1);
  assertEquals(foursquareBoost(0, 0), 1);
  const google = googlePopularity({ rating: 4, reviewCount: 100 }, 0.5);
  const scored = recipeScore(
    { rating: 4, reviewCount: 100, foursquarePopularity: 1 },
    null,
    false,
    1,
    ORG,
  );
  assertAlmostEquals(scored.popularity, google * 2, 1e-9);
  assertAlmostEquals(scored.final, google * 2, 1e-9);
  const none = recipeScore({ rating: 4, reviewCount: 100 }, null, false, 1, ORG);
  assertAlmostEquals(none.popularity, google, 1e-9);
});

Deno.test("rankModeForChip: near is nearby; all and any family key are popular (MESITA-5181)", () => {
  assertEquals(rankModeForChip("near"), "nearby");
  assertEquals(rankModeForChip("all"), "popular");
  assertEquals(rankModeForChip("tacos"), "popular");
  assertEquals(rankModeForChip("coffee"), "popular");
});

Deno.test("Timing: R^exp, uncapped; exponent 0 is off; no hours reads the floor (MESITA-5421, MESITA-5318)", () => {
  // R = 1 reads like an average hour (1); a peak is above 1; closed-for-days is below.
  assertEquals([timingMultiplier(1, 3), timingMultiplier(2, 3), timingMultiplier(0.25, 0.5)], [1, 8, 0.5]);
  // No hours (null) and 0 read the floor, 0.01: last, never a 0 score.
  assertAlmostEquals(timingMultiplier(null, 2), 1e-4, 1e-15);
  assertAlmostEquals(timingMultiplier(0, 0.5), 0.1, 1e-12);
  assertEquals([timingMultiplier(0, 0), timingMultiplier(0, undefined), timingMultiplier(null, 0)], [1, 1, 1]);
  const c = { rating: 4, reviewCount: 100 };
  const open = recipeScore({ ...c, timingX: 1 }, null, false, 1, { ...ORG, timingExp: 1 }).final;
  assertAlmostEquals(recipeScore({ ...c, timingX: 0.5 }, null, false, 1, { ...ORG, timingExp: 1 }).final, open / 2, 1e-9);
});

// MESITA-6911: stars act only inside Google, stars^S × reviews; no outer Stars factor.
Deno.test("the Google Stars exponent is the power of stars inside Google (MESITA-6911)", () => {
  assertEquals(googleStarsFactor(4, 1), 1);
  assertEquals(googleStarsFactor(4, 2), 4);
  assertAlmostEquals(googleStarsFactor(4, 0), 0.25, 1e-12);
  assertEquals(googleStarsFactor(4, undefined), 1);
  assertEquals(googleStarsFactor(null, 2), 0);
  assertEquals(googleStarsFactor(0, 0), 0);
  // Above 5 reads 5.
  assertEquals(googleStarsFactor(7, 2), 5);
  const recipe = { halfKm: null, distanceExp: null, googleExp: 0.33, starsExp: 2, foursquareExponent: 0, premierExp: 0, offersExp: 0 };
  // Google = (stars^2 × reviews)^0.33, and no other stars term.
  const one = recipeScore({ rating: 4.8, reviewCount: 1600 }, null, false, 1, recipe).final;
  assertAlmostEquals(one, Math.pow(4.8 * 4.8 * 1600, 0.33), 1e-9);
  // S = 1 is the base as it was: stars × reviews. S = 0 leaves stars out.
  assertAlmostEquals(recipeScore({ rating: 4.8, reviewCount: 1600 }, null, false, 1, { ...recipe, starsExp: 1 }).final, Math.pow(4.8 * 1600, 0.33), 1e-9);
  assertAlmostEquals(recipeScore({ rating: 4.8, reviewCount: 1600 }, null, false, 1, { ...recipe, starsExp: 0 }).final, Math.pow(1600, 0.33), 1e-9);
  // Squared, reviews still matter: 4.3★ × 8,000 beats 4.8★ × 1,600 (it lost at the old outer 12).
  const loved = recipeScore({ rating: 4.8, reviewCount: 1600 }, null, false, 1, recipe).final;
  const busy = recipeScore({ rating: 4.3, reviewCount: 8000 }, null, false, 1, recipe).final;
  assert(busy > loved, `4.3★ × 8,000 (${busy}) should beat 4.8★ × 1,600 (${loved}) at S = 2`);
  // Growth is scaled by the same stars: (1 − w) × s^S × r + w × s^(S−1) × g.
  const term = { kind: "grow" as const, elapsedDays: 30, growthBase: 2000 };
  const w = growthWeight(30, null, "grow");
  assertAlmostEquals(
    googlePopularity({ rating: 4, reviewCount: 1000 }, 1, term, undefined, 2),
    (1 - w) * 16 * 1000 + w * 4 * 2000,
    1e-6,
  );
});
