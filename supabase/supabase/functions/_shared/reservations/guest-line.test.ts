// _shared/reservations/guest-line.test.ts — Mesita Line's guest lane
// (MESITA-7188). Who a caller is decides whose tables a phone call books and
// cancels (auth), and the hour read decides what the place is asked for.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { isSlot, lineRequestId, pickLineGuest, resolveSlot } from "./guest-line.ts";

const TAIL = "8112345678";
const ana = { id: "a", first_name: "Ana", last_name: "López", phone: "+528112345678", auth_phone: "528112345678" };

Deno.test("pickLineGuest: only the verified phone of exactly one account is a guest", () => {
  assertEquals(pickLineGuest(TAIL, [ana]), {
    kind: "guest",
    guest: { id: "a", first_name: "Ana", last_name: "López", phone: "+528112345678" },
  });
  // Saved but never proved by SMS: a caller id anyone can fake reaches nobody.
  assertEquals(pickLineGuest(TAIL, [{ ...ana, auth_phone: null }]).kind, "none");
  assertEquals(pickLineGuest(TAIL, [{ ...ana, auth_phone: "528199999999" }]).kind, "none");
  // A shared number is nobody.
  assertEquals(pickLineGuest(TAIL, [ana, { ...ana, id: "b", first_name: "Luis" }]).kind, "shared");
  // Another number entirely.
  assertEquals(pickLineGuest("8100000000", [ana]).kind, "none");
  assertEquals(pickLineGuest(TAIL, []).kind, "none");
});

// Gran Central: Monterrey, open 13:00–23:00 every day.
const shift = [{ open: "13:00", close: "23:00" }];
const PLACE = {
  timezone: "America/Monterrey",
  hours: Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((d) => [d, shift])),
};
// Tuesday 2026-12-15, 12:00 in Monterrey.
const NOW = new Date("2026-12-15T18:00:00Z");

Deno.test("resolveSlot: a spoken hour inside the hours is the one asked for", () => {
  const s = resolveSlot(PLACE, "el viernes", "a las 8 de la noche", NOW);
  assert(isSlot(s), JSON.stringify(s));
  assertEquals([s.date, s.time], ["2026-12-18", "20:00"]);
  // The tool's own 24-hour time is exact.
  const exact = resolveSlot(PLACE, "2026-12-18", "08:00", NOW);
  assert(!isSlot(exact));
  assertEquals(exact.code, "closed");
  // "a las 2": 2:00 is never booked, so it is 14:00.
  const two = resolveSlot(PLACE, "el viernes", "a las 2", NOW);
  assert(isSlot(two), JSON.stringify(two));
  assertEquals(two.time, "14:00");
});

Deno.test("resolveSlot: a past day or an unread hour asks, never guesses", () => {
  assertEquals((resolveSlot(PLACE, "hoy", "a las 11 de la mañana", NOW) as { code: string }).code, "passed");
  assertEquals((resolveSlot(PLACE, "", "20:00", NOW) as { code: string }).code, "no_day");
  assertEquals((resolveSlot(PLACE, "mañana", "temprano", NOW) as { code: string }).code, "no_hour");
});

Deno.test("lineRequestId: one call, one table — a retried tool call is the same request", async () => {
  const a = await lineRequestId("conv_1", "p", "2026-12-19T02:00:00.000Z");
  assertEquals(a, await lineRequestId("conv_1", "p", "2026-12-19T02:00:00.000Z"));
  assert(a !== await lineRequestId("conv_2", "p", "2026-12-19T02:00:00.000Z"));
  assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(a));
});
