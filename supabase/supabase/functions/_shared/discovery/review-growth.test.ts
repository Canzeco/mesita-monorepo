import { assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import {
  blendPopularity,
  establishedBase,
  growthTermsFromRows,
  growthWeight,
} from "./review-growth.ts";

const COLD = { kind: "missing" as const, elapsedDays: null, growthBase: null };

Deno.test("cold start is the established base, for every Google exponent the caller applies later", () => {
  assertEquals(establishedBase(4.5, 1000), 4500);
  assertEquals(establishedBase(4, 0), 0);
  assertEquals(establishedBase(null, 50), 0);
  assertEquals(establishedBase(4, null), 0);
  assertEquals(blendPopularity(4500, undefined), 4500);
  assertEquals(blendPopularity(4500, COLD), 4500);
  assertEquals(blendPopularity(4500, { kind: "short", elapsedDays: 3, growthBase: 9000 }), 4500);
  assertEquals(blendPopularity(4500, { kind: "fallback", elapsedDays: 40, growthBase: null }), 4500);
});

Deno.test("growth weight: 0 under 7 days, then 0.20 + 0.60 × min(days / 30, 1)", () => {
  assertEquals(growthWeight(6.9, "grow"), 0);
  // 0.20 + 0.60 × 7/30 = 0.34.
  assertAlmostEquals(growthWeight(7, "grow"), 0.34, 1e-12);
  assertAlmostEquals(growthWeight(18.5, "grow"), 0.57, 1e-12);
  assertAlmostEquals(growthWeight(30, "flat"), 0.8, 1e-12);
  assertAlmostEquals(growthWeight(90, "grow"), 0.8, 1e-12);
  assertEquals(growthWeight(30, "missing"), 0);
  assertEquals(growthWeight(30, "fallback"), 0);
  assertEquals(growthWeight(30, "short"), 0);
});

Deno.test("a watched flat place mixes in a zero growth base; a growing place mixes its base", () => {
  const flat = blendPopularity(1000, { kind: "flat", elapsedDays: 30, growthBase: 0 });
  assertAlmostEquals(flat, 200, 1e-9);
  const grew = blendPopularity(1000, { kind: "grow", elapsedDays: 30, growthBase: 3000 });
  assertAlmostEquals(grew, 2600, 1e-9);
  // Day 7 is 34% recent: 0.66 × 1000 + 0.34 × 3000.
  const week = blendPopularity(1000, { kind: "grow", elapsedDays: 7, growthBase: 3000 });
  assertAlmostEquals(week, 0.66 * 1000 + 0.34 * 3000, 1e-9);
});

Deno.test("growth rows: a bad kind is dropped, numbers pass through", () => {
  const map = growthTermsFromRows([
    { place_id: "a", kind: "grow", elapsed_days: 12, growth_base: 40 },
    { place_id: "b", kind: "nope", elapsed_days: 12, growth_base: 1 },
    { place_id: 3, kind: "flat", elapsed_days: 10, growth_base: 0 },
  ]);
  assertEquals(map.size, 1);
  assertEquals(map.get("a"), { kind: "grow", elapsedDays: 12, growthBase: 40 });
});
