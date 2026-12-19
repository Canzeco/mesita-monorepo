import { assert, assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import { socialScore, userRelevance } from "./activity-feed.ts";

const SOCIAL = { feedHalfFollowers: 1000, feedRelevanceExp: 1, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24, feedTimeExp: 2 };

Deno.test("User Relevance: no count reads 1, the half reads 1.5, never past 2, exponent 0 is off (MESITA-7452)", () => {
  for (const none of [null, undefined, 0, -5, Number.NaN, "9"]) assertEquals(userRelevance(none, 1000, 2), 1);
  assertEquals(userRelevance(1000, 1000, 1), 1.5);
  assertEquals(userRelevance(1000, 1000, 5), 1.5);
  assert(userRelevance(5000, 1000, 1) > 1.5);
  assert(userRelevance(1e9, 1, 10) <= 2);
  assertEquals(userRelevance(1_000_000, 1000, 0), 1);
});

Deno.test("Social's score is Relevance × Distance × Time; with no point distance does not count", () => {
  const e = { ageHours: 24, distanceKm: 10, followers: null };
  assertAlmostEquals(socialScore(e, SOCIAL, true), 0.25, 1e-12);
  assertAlmostEquals(socialScore(e, SOCIAL, false), 0.5, 1e-12);
  assertAlmostEquals(socialScore({ ...e, ageHours: 48 }, SOCIAL, false), 0.2, 1e-12);
  assertAlmostEquals(socialScore({ ...e, ageHours: 480 }, { ...SOCIAL, feedTimeExp: 0 }, false), 1, 1e-12);
  assert(socialScore({ ...e, followers: 5000 }, SOCIAL, true) > socialScore(e, SOCIAL, true));
  // A place with no coordinates sinks at a point, and only while distance counts.
  assertEquals(socialScore({ ...e, distanceKm: null }, SOCIAL, true), 0);
  assertAlmostEquals(socialScore({ ...e, distanceKm: null }, { ...SOCIAL, feedDistanceExp: 0 }, true), 0.5, 1e-12);
});
