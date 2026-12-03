// Visiting hours (MESITA-5287, MESITA-5364): the conversions into hourly shares.
//   deno test supabase/functions/_shared/discovery/visiting-hours.test.ts

import { assertEquals } from "jsr:@std/assert@1";
import {
  parseVisitingHours,
  sharesFromGoogle,
  sharesFromModel,
  shouldReplace,
  visitingTable,
} from "./visiting-hours.ts";
import { rushUnits } from "../core/local-time.ts";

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
  // Google's Saturday chart's 01:00 is Sunday 01:00 (MESITA-5370).
  assertEquals([share.saturday[1], share.sunday[1]], [0, 33.33]);
  assertEquals(sharesFromGoogle(null), null);
  assertEquals(sharesFromGoogle({ Mo: [{ hour: 9, occupancyPercent: 0 }] }), null);
});

Deno.test("Google: a night's after-midnight hours are the next calendar day, in either list order (MESITA-5370)", () => {
  // A club: Google's Friday chart runs 20:00 → Saturday 03:00.
  const fr = [20, 21, 22, 23, 0, 1, 2].map((hour) => ({ hour, occupancyPercent: 50 }));
  const share = sharesFromGoogle({ Fr: fr })!;
  assertEquals([share.friday[23], share.saturday[1], share.friday[1]], [share.saturday[0], share.saturday[0], 0]);
  // Sorted 0..23 instead: hours before 05:00 still move to Saturday.
  const sorted = sharesFromGoogle({ Fr: [...fr].sort((a, b) => a.hour - b.hour) })!;
  assertEquals(sorted, share);
  // A breakfast hour at 05:00 or later stays on its own day.
  assertEquals(sharesFromGoogle({ Mo: [{ hour: 5, occupancyPercent: 10 }] })!.monday[5], 100);
  // Sunday night spills into Monday.
  assertEquals(sharesFromGoogle({ Su: [{ hour: 1, occupancyPercent: 10 }] })!.monday[1], 100);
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

Deno.test("Rush table: all 1680 units land on the open hours; closed hours 0; no table splits evenly (MESITA-5364, MESITA-5371)", () => {
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const allDay = Object.fromEntries(days.map((d) => [d, [{ open: "00:00", close: "00:00" }]]));
  const total = (r: Record<string, number[]>) => Object.values(r).flat().reduce((a, b) => a + b, 0);
  const flat = { share: Object.fromEntries(days.map((d) => [d, new Array(24).fill(1)])) };
  // 24/7: a flat table and no table both read 10 an hour.
  assertEquals(rushUnits(allDay, flat)!.wednesday, new Array(24).fill(10));
  assertEquals(rushUnits(allDay, null)!.wednesday, new Array(24).fill(10));
  // A club open Friday 22:00 → Saturday 02:00 (4 hours): no table, 420 each.
  const club = { friday: [{ open: "22:00", close: "02:00" }] };
  const even = rushUnits(club, null)!;
  assertEquals([even.friday[22], even.friday[23], even.saturday[0], even.saturday[1], even.saturday[2], even.friday[1]], [420, 420, 420, 420, 0, 0]);
  // Google's signal at closed hours moves onto the open ones.
  const google = structuredClone(flat);
  google.share.saturday[1] = 9; // busiest open hour
  const r = rushUnits(club, google)!;
  assertEquals(Math.round(total(r)), 1680);
  assertEquals(r.friday[12], 0); // closed: nothing, whatever Google said
  assertEquals(r.saturday[1], 1680 * 9 / 12);
  // An old 8-a-day table reads as no table: even over the open hours.
  assertEquals(rushUnits(club, { share: Object.fromEntries(days.map((d) => [d, new Array(8).fill(1)])) }), even);
  // A table with nothing at the open hours: even too.
  const dead = { share: Object.fromEntries(days.map((d) => [d, new Array(24).fill(0)])) };
  dead.share.monday[9] = 5;
  assertEquals(rushUnits(club, dead), even);
  // No open hour at all: null.
  assertEquals(rushUnits({}, flat), null);
});
