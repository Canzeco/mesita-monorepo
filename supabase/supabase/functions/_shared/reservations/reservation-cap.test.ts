// Run: deno test --allow-read supabase/functions/_shared/reservations/reservation-cap.test.ts
//
// The monthly reservation cap: it gates every reservation a guest makes, and
// each one is a paid call. The number is app_limits' (MESITA-7158); what
// counts against it is pinned in reservation_insert_capped.test.sql.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { monthlyReservationCap, readCapOverride, RESERVATION_CAP_OVERRIDE_MAX } from "./reservation-cap.ts";
import { readCreateInput } from "./reservation-book-input.ts";

const limits = (row: { max: number; enabled: boolean } | null) =>
  fakeAdmin({ table: (op) => ({ data: op.table === "app_limits" && op.filters.key === "reservations_per_guest_month" ? row : null }) }).client;

Deno.test("the cap is the number on Admin › System › Limits; off or no row is no cap", async () => {
  assertEquals(await monthlyReservationCap(limits({ max: 10, enabled: true }), {}), 10);
  assertEquals(await monthlyReservationCap(limits({ max: 25, enabled: true }), null), 25);
  assertEquals(await monthlyReservationCap(limits({ max: 10, enabled: false }), {}), null);
  assertEquals(await monthlyReservationCap(limits(null), {}), null);
});

Deno.test("an operator's override wins both ways, and 0 blocks", async () => {
  const admin = limits({ max: 10, enabled: true });
  assertEquals(await monthlyReservationCap(admin, { reservation_cap_override: 50 }), 50);
  assertEquals(await monthlyReservationCap(admin, { reservation_cap_override: 0 }), 0);
  assertEquals(await monthlyReservationCap(admin, { reservation_cap_override: null }), 10);
});

Deno.test("a malformed override is ignored, never a bigger cap", async () => {
  for (const bad of [-1, 1001, 2.5, "50", Number.NaN, Infinity]) {
    assertEquals(await monthlyReservationCap(limits({ max: 10, enabled: true }), { reservation_cap_override: bad }), 10);
    assertEquals(readCapOverride(bad), null);
  }
  assertEquals(readCapOverride(RESERVATION_CAP_OVERRIDE_MAX), RESERVATION_CAP_OVERRIDE_MAX);
});

Deno.test("a number that cannot be read throws: no paid call past an unread cap", async () => {
  const { client } = fakeAdmin({ table: () => ({ error: { message: "boom" } }) });
  await assertRejects(() => monthlyReservationCap(client, {}));
});

// Mesita calls no guest (MESITA-7295): an older build that still asks for a
// call books all the same, and the choice is not kept.
Deno.test("an older build's notify choice books and is ignored", () => {
  const read = (over: Record<string, unknown>) => {
    const r = readCreateInput({ project_id: "p", reserved_at: new Date(Date.now() + 86_400_000).toISOString(), party_size: 2, ...over } as never);
    if (r instanceof Response) throw new Error(`refused ${r.status}`);
    return [r.callbackPhone, "guestNotify" in r, "confirmNotify" in r];
  };
  assertEquals(read({}), [undefined, false, false]);
  assertEquals(read({ consumer_notify: "call", confirm_notify: "call" }), [undefined, false, false]);
  assertEquals(read({ consumer_notify: "call", confirm_notify: "call", consumer_phone: "" }), [null, false, false]);
});
