// Visiting hours (MESITA-5287): the conversions into 3-hour block shares.
//   deno test supabase/functions/_shared/visiting-hours.test.ts

import { assertEquals } from "jsr:@std/assert@1";
import {
  parseVisitingHours,
  sharesFromGoogle,
  sharesFromModel,
  shouldReplace,
  visitingTable,
} from "./visiting-hours.ts";
import { visitsWeights } from "./local-time.ts";

const sum = (share: Record<string, number[]>) => Object.values(share).flat().reduce((a, b) => a + b, 0);
/** Shares are rounded to 2 decimals, so the week sums to 100 ± 0.5. */
const near100 = (share: Record<string, number[]>) => Math.abs(sum(share) - 100) <= 0.5;

Deno.test("Google Popular Times → 3-hour block shares summing to 100", () => {
  const share = sharesFromGoogle({
    Mo: [{ hour: 13, occupancyPercent: 50 }, { hour: 14, occupancyPercent: 50 }, { hour: 21, occupancyPercent: 100 }],
    Sa: [{ hour: 1, occupancyPercent: 100 }],
  })!;
  assertEquals(near100(share), true);
  assertEquals(share.monday, [0, 0, 0, 0, 33.33, 0, 0, 33.33]);
  assertEquals(share.saturday[0], 33.33); // 01:00 on Saturday is saturday's 00–03 block
  assertEquals(sharesFromGoogle(null), null);
  assertEquals(sharesFromGoogle({ Mo: [{ hour: 9, occupancyPercent: 0 }] }), null);
});

Deno.test("model reply: 8 integers a day, else a failed build", () => {
  const day = [0, 0, 10, 40, 80, 30, 60, 100];
  const ok = Object.fromEntries(["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((d) => [d, day]));
  assertEquals(near100(sharesFromModel(ok)!), true);
  assertEquals(sharesFromModel({ ...ok, monday: day.slice(1) }), null);
  assertEquals(sharesFromModel({ ...ok, monday: [...day.slice(1), 1.5] }), null);
  assertEquals(sharesFromModel({ ...ok, monday: [...day.slice(1), 101] }), null);
  const zero = Object.fromEntries(Object.keys(ok).map((d) => [d, new Array(8).fill(0)]));
  assertEquals(sharesFromModel(zero), null);
});

Deno.test("a lower source never replaces a higher one; the same source refreshes", () => {
  const google = parseVisitingHours(visitingTable("google", sharesFromGoogle({ Mo: [{ hour: 20, occupancyPercent: 80 }] })!));
  assertEquals(google?.source, "google");
  assertEquals(shouldReplace(google, "model"), false);
  assertEquals(shouldReplace(google, "google"), true);
  assertEquals(shouldReplace(null, "model"), true);
});

Deno.test("Timing weights: a flat week is ½ at every open block; a dead open block is 0", () => {
  const hours = { wednesday: [{ open: "12:00", close: "22:00" }] }; // open blocks 12–15, 15–18, 18–21, 21–24
  const flat = { share: Object.fromEntries(["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((d) => [d, new Array(8).fill(1)])) };
  assertEquals(visitsWeights(hours, flat)!.wednesday.slice(4), [0.5, 0.5, 0.5, 0.5]);
  const peaked = structuredClone(flat);
  peaked.share.wednesday = [0, 0, 0, 0, 0, 1, 3, 4];
  const w = visitsWeights(hours, peaked)!;
  assertEquals(w.wednesday[4], 0);
  assertEquals(w.wednesday[7], 1);
  // Open blocks get no visits at all → no usable table.
  const empty = structuredClone(flat);
  empty.share.wednesday = [1, 1, 1, 1, 0, 0, 0, 0];
  assertEquals(visitsWeights({ wednesday: [{ open: "12:00", close: "22:00" }] }, { share: { ...empty.share, sunday: new Array(8).fill(0), monday: new Array(8).fill(0), tuesday: new Array(8).fill(0), thursday: new Array(8).fill(0), friday: new Array(8).fill(0), saturday: new Array(8).fill(0) } }), null);
});
