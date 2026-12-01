// Visiting hours (MESITA-5287, MESITA-5364): the conversions into hourly shares.
//   deno test supabase/functions/_shared/visiting-hours.test.ts

import { assertEquals } from "jsr:@std/assert@1";
import {
  parseVisitingHours,
  sharesFromGoogle,
  sharesFromModel,
  shouldReplace,
  visitingTable,
} from "./visiting-hours.ts";
import { rushUnits } from "./local-time.ts";

const sum = (share: Record<string, number[]>) => Object.values(share).flat().reduce((a, b) => a + b, 0);
/** Shares are rounded to 2 decimals, so the week sums to 100 ± 0.5. */
const near100 = (share: Record<string, number[]>) => Math.abs(sum(share) - 100) <= 0.5;

Deno.test("Google Popular Times → hourly shares summing to 100", () => {
  const share = sharesFromGoogle({
    Mo: [{ hour: 13, occupancyPercent: 50 }, { hour: 14, occupancyPercent: 50 }, { hour: 21, occupancyPercent: 100 }],
    Sa: [{ hour: 1, occupancyPercent: 100 }],
  })!;
  assertEquals(near100(share), true);
  assertEquals([share.monday[13], share.monday[14], share.monday[21], share.monday[12]], [16.67, 16.67, 33.33, 0]);
  assertEquals(share.monday.length, 24);
  assertEquals(share.saturday[1], 33.33); // 01:00 on Saturday is saturday[1]
  assertEquals(sharesFromGoogle(null), null);
  assertEquals(sharesFromGoogle({ Mo: [{ hour: 9, occupancyPercent: 0 }] }), null);
});

Deno.test("model reply: 24 integers a day, else a failed build", () => {
  const day = [0, 0, 0, 0, 0, 0, 0, 5, 10, 20, 30, 40, 60, 80, 80, 60, 30, 30, 40, 60, 80, 100, 60, 20];
  const ok = Object.fromEntries(["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((d) => [d, day]));
  assertEquals(near100(sharesFromModel(ok)!), true);
  assertEquals(sharesFromModel({ ...ok, monday: day.slice(1) }), null);
  assertEquals(sharesFromModel({ ...ok, monday: [...day.slice(1), 1.5] }), null);
  assertEquals(sharesFromModel({ ...ok, monday: [...day.slice(1), 101] }), null);
  const zero = Object.fromEntries(Object.keys(ok).map((d) => [d, new Array(24).fill(0)]));
  assertEquals(sharesFromModel(zero), null);
});

Deno.test("a lower source never replaces a higher one; the same source refreshes", () => {
  const google = parseVisitingHours(visitingTable("google", sharesFromGoogle({ Mo: [{ hour: 20, occupancyPercent: 80 }] })!));
  assertEquals(google?.source, "google");
  assertEquals(shouldReplace(google, "model"), false);
  assertEquals(shouldReplace(google, "google"), true);
  assertEquals(shouldReplace(null, "model"), true);
});

Deno.test("Rush table: 1680 units a week; a flat week is 10 an hour; one hour can hold all 1680; an old 8-a-day table is no table (MESITA-5364)", () => {
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const flat = { share: Object.fromEntries(days.map((d) => [d, new Array(24).fill(1)])) };
  assertEquals(rushUnits(flat)!.wednesday, new Array(24).fill(10));
  assertEquals(rushUnits({ share: Object.fromEntries(days.map((d) => [d, new Array(8).fill(1)])) }), null);
  const zero = { share: Object.fromEntries(days.map((d) => [d, new Array(24).fill(0)])) };
  assertEquals(rushUnits(zero), null);
  const one = structuredClone(zero);
  one.share.friday[0] = 7;
  const r = rushUnits(one)!;
  assertEquals(r.friday[0], 1680);
  assertEquals(Object.values(r).flat().reduce((a, b) => a + b, 0), 1680);
  assertEquals(rushUnits(null), null);
});
