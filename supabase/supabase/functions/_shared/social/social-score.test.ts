import { assert, assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import { socialScore, userRelevance } from "./activity-feed.ts";

const SOCIAL = { feedRelevanceExp: 1, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24 };

Deno.test("User Relevance: no count reads 1, more followers count more, exponent 0 is off (MESITA-7448)", () => {
  for (const none of [null, undefined, 0, -5, Number.NaN, "9"]) assertEquals(userRelevance(none, 2), 1);
  assertEquals(userRelevance(90, 1), 2);
  assertEquals(userRelevance(90, 3), 8);
  assertEquals(userRelevance(1_000_000, 0), 1);
});

Deno.test("Social's score is Relevance × Distance × Time; with no point distance does not count", () => {
  const e = { ageHours: 24, distanceKm: 10, followers: null };
  assertAlmostEquals(socialScore(e, SOCIAL, true), 0.25, 1e-12);
  assertAlmostEquals(socialScore(e, SOCIAL, false), 0.5, 1e-12);
  assert(socialScore({ ...e, followers: 5000 }, SOCIAL, true) > socialScore(e, SOCIAL, true));
  // A place with no coordinates sinks at a point, and only while distance counts.
  assertEquals(socialScore({ ...e, distanceKm: null }, SOCIAL, true), 0);
  assertAlmostEquals(socialScore({ ...e, distanceKm: null }, { ...SOCIAL, feedDistanceExp: 0 }, true), 0.5, 1e-12);
});
