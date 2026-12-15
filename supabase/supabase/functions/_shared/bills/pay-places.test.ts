// MESITA-3457 — the Pay tab's list: who is listed and in what order.
// MESITA-4708: no card places; rows list by credit, outside or offers.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { checkoutOk, NEAR_RADIUS_M, OPEN_ALL_BELOW, orderForDoor, pageOf, PAY_PLACES_LIMIT, type PayPlaceInput, payPlaces, readLocation } from "./pay-places.ts";
import { payBillOffBy, readPayBillOff } from "./pay-bill-refusals.ts";

const AT = { lat: 25.6866, lng: -100.3161 };

function row(id: string, over: Partial<PayPlaceInput> = {}): PayPlaceInput {
  return {
    place_id: id, name: id, lat: AT.lat, lng: AT.lng, tier: null, mesita_pay: true, currency: "mxn",
    available_cents: 0, pending_cents: 0, outside_ok: true, checkout_ok: true, offers_ok: false, paid_recent: null, photo: null, address: null, ...over,
  };
}
// ~1 km and ~5 km north of AT.
const north = (km: number) => ({ lat: AT.lat + km / 111.2, lng: AT.lng });

Deno.test("every row carries the mode and the marks; never a card part (MESITA-4708)", () => {
  const [p] = payPlaces([row("a")], { at: AT, outsidePlaceCount: 1, testMode: true });
  assertEquals("card_ok" in p || "card_min_cents" in p, false);
  assertEquals(p.test_mode, true);
  assertEquals(p.marks, { tier: null, mesita_pay: true });
});

Deno.test("a row keeps on_mesita: the EF's Prepay flag reads it (MESITA-5245)", () => {
  const [on, off] = payPlaces([row("on", { on_mesita: true }), row("off", { on_mesita: false, ...north(1) })], { at: AT, outsidePlaceCount: 1, testMode: true });
  assertEquals([on.on_mesita, off.on_mesita], [true, false]);
});

Deno.test("nearest first, credit or not (MESITA-3536); places with neither are dropped", () => {
  const rows = [
    row("far-outside", north(5)),
    row("near-outside", north(1)),
    row("credit-far", { ...north(9), outside_ok: false, available_cents: 100_00 }),
    row("nothing", { outside_ok: false }),
  ];
  const ids = payPlaces(rows, { at: AT, outsidePlaceCount: 2, testMode: false }).map((p) => p.place_id);
  assertEquals(ids, ["near-outside", "far-outside", "credit-far"]);
});

Deno.test("pending-only credit still lists the place", () => {
  const ids = payPlaces([row("p", { outside_ok: false, pending_cents: 220_00 })], { at: null, outsidePlaceCount: 0, testMode: false })
    .map((p) => p.place_id);
  assertEquals(ids, ["p"]);
});

Deno.test(`below ${OPEN_ALL_BELOW} outside places every one is listed; from ${OPEN_ALL_BELOW} on, only within ${NEAR_RADIUS_M} m`, () => {
  const rows = [row("near", north(1)), row("far", north(5)), row("credit-far", { ...north(9), available_cents: 1 })];
  const young = payPlaces(rows, { at: AT, outsidePlaceCount: OPEN_ALL_BELOW - 1, testMode: false }).map((p) => p.place_id);
  assertEquals(young, ["near", "far", "credit-far"]);
  const grown = payPlaces(rows, { at: AT, outsidePlaceCount: OPEN_ALL_BELOW, testMode: false }).map((p) => p.place_id);
  assertEquals(grown, ["near", "credit-far"]);
  const blind = payPlaces(rows, { at: null, outsidePlaceCount: OPEN_ALL_BELOW, testMode: false }).map((p) => p.place_id);
  assertEquals(blind, ["credit-far"]);
});

Deno.test("the answer is capped", () => {
  const rows = Array.from({ length: PAY_PLACES_LIMIT + 10 }, (_, i) => row(`p${i}`));
  assertEquals(payPlaces(rows, { at: AT, outsidePlaceCount: 1, testMode: false }).length, PAY_PLACES_LIMIT);
});

Deno.test("location: both or neither, a bad one names its field", () => {
  assertEquals(readLocation({}), { ok: true, coords: null });
  assertEquals(readLocation({ lat: 25.687, lng: -100.316 }), { ok: true, coords: { lat: 25.687, lng: -100.316 } });
  assertEquals(readLocation({ lat: "25", lng: -100 }), { ok: false, field: "lat" });
  assertEquals(readLocation({ lat: 25 }), { ok: false, field: "lng" });
  assertEquals(readLocation({ lat: 25, lng: 200 }), { ok: false, field: "lng" });
});

// MESITA-3545: a place with a place code is listed (the guest
// types the waiter's code there) and counts toward the radius rule;
// with neither, it is not listed.
Deno.test("an active Mesita place with no offer is listed, past the radius (MESITA-4986)", () => {
  const plain = row("plain", { outside_ok: false, offers_ok: false, on_mesita: true, ...north(9) });
  const ids = payPlaces([plain, row("nothing", { outside_ok: false })], { at: AT, outsidePlaceCount: OPEN_ALL_BELOW, testMode: false })
    .map((p) => p.place_id);
  assertEquals(ids, ["plain"]);
});

Deno.test("payPlaces: an outside-only place is listed and obeys the radius", () => {
  const out = row("o", { outside_ok: true, ...north(0.5) });
  const none = row("n", { outside_ok: false, ...north(0.5) });
  const far = row("f", { outside_ok: true, ...north(9) });
  const small = payPlaces([out, none, far], { at: AT, outsidePlaceCount: 2, testMode: true });
  assertEquals(small.map((p) => [p.place_id, p.outside_ok]), [["o", true], ["f", true]]);
  const big = payPlaces([out, none, far], { at: AT, outsidePlaceCount: 25, testMode: true });
  assertEquals(big.map((p) => p.place_id), ["o"]);
});

// ── Checkout (MESITA-5732) ─────────────────────────────────────────────────

Deno.test("checkout_ok: the owner's Pay Bill switch off is false; Mesita's override is false whatever the owner's says", () => {
  const ok = (row: Record<string, unknown> | null, active = true) => checkoutOk(active, payBillOffBy(row));
  assertEquals(ok({ cash_payments: true, admin_pay_off: false }), true);
  assertEquals(ok({ cash_payments: false, admin_pay_off: false }), false);
  assertEquals(ok({ cash_payments: true, admin_pay_off: true }), false);
  assertEquals(ok({ cash_payments: false, admin_pay_off: true }), false);
  // No row, or a row that names no switch: nobody switched it off.
  assertEquals(ok(null), true);
  assertEquals(ok({}), true);
  // A place that is not active takes no bill, whatever its switches say.
  assertEquals(ok({ cash_payments: true, admin_pay_off: false }, false), false);
});

Deno.test("checkout_ok and service-bill-open agree: no place lists as payable that refuses a bill, and none the reverse", async () => {
  const admin = (row: Record<string, unknown> | null) =>
    ({
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }) }),
      }),
    }) as unknown as SupabaseClient;
  // service-bill-open's own steps, in its order: `gone` unless the place is
  // active, then `pay_off` when readPayBillOff names who switched it off;
  // otherwise it opens the bill.
  const doorOpens = async (state: string | null, row: Record<string, unknown> | null) => {
    if (state !== "active") return false;
    return (await readPayBillOff(admin(row), "p")) === null;
  };
  const switches = [true, false, null, undefined];
  const rows: Array<Record<string, unknown> | null> = [null];
  for (const cash_payments of switches) for (const admin_pay_off of switches) rows.push({ cash_payments, admin_pay_off });
  let payable = 0;
  for (const state of ["active", "paused", "closed", null]) {
    for (const r of rows) {
      const listed = checkoutOk(state === "active", payBillOffBy(r));
      assertEquals(listed, await doorOpens(state, r), `state=${state} row=${JSON.stringify(r)}`);
      if (listed) payable++;
    }
  }
  // The matrix holds both answers, so the agreement is not an empty one.
  assertEquals(payable !== 0 && payable !== 4 * rows.length, true);
});

Deno.test("payPlaces carries checkout_ok beside outside_ok, each its own answer", () => {
  const list = payPlaces(
    [row("on", { checkout_ok: true, outside_ok: false, on_mesita: true }), row("off", { checkout_ok: false, outside_ok: true, ...north(1) })],
    { at: AT, outsidePlaceCount: 1, testMode: true },
  );
  assertEquals(list.map((p) => [p.place_id, p.checkout_ok, p.outside_ok]), [["on", true, false], ["off", false, true]]);
});

Deno.test("door pay: every checkout place is listed before every place without it, across pages; credit leads inside each group", () => {
  // Nearest first out of payPlaces: a place every 100 m, checkout and credit mixed.
  const rows: PayPlaceInput[] = [];
  for (let i = 0; i !== 23; i++) {
    rows.push(row(`p${String(i).padStart(2, "0")}`, { ...north(i / 10), on_mesita: true, checkout_ok: i % 3 !== 0, available_cents: i % 4 === 0 ? 500 : 0 }));
  }
  const all = payPlaces(rows, { at: AT, outsidePlaceCount: 1, testMode: true });
  const ordered = orderForDoor(all, "pay", new Map());
  // Read it the way the list does: page after page from next_offset.
  const seen: typeof all = [];
  let pages = 0;
  for (let offset: number | null = 0; offset !== null; pages++) {
    const next: { page: typeof all; next_offset: number | null } = pageOf(ordered, offset, 5);
    seen.push(...next.page);
    offset = next.next_offset;
  }
  assertEquals(pages, 5);
  assertEquals(seen.length, 23);
  const firstWithout = seen.findIndex((p) => !p.checkout_ok);
  assertEquals(firstWithout, seen.filter((p) => p.checkout_ok).length);
  assertEquals(seen.slice(firstWithout).some((p) => p.checkout_ok), false);
  // Inside each group: credit first, then the list's own order (nearest).
  for (const group of [seen.slice(0, firstWithout), seen.slice(firstWithout)]) {
    const credit = group.filter((p) => p.available_cents !== 0);
    const rest = group.filter((p) => p.available_cents === 0);
    assertEquals(credit.length !== 0 && rest.length !== 0, true);
    assertEquals(group.map((p) => p.place_id), [...credit, ...rest].map((p) => p.place_id));
    for (const part of [credit, rest]) {
      assertEquals(part.map((p) => p.place_id), [...part].sort((a, b) => (a.distance_m ?? 0) - (b.distance_m ?? 0)).map((p) => p.place_id));
    }
  }
});

Deno.test("a door orders by the lane's score after the lead: held credit first on both pages, checkout first on Pay Bill (MESITA-6911)", () => {
  const rows = [
    row("a", { ...north(0.1), on_mesita: true, checkout_ok: false }),
    row("b", { ...north(0.2), on_mesita: true, checkout_ok: true, available_cents: 900 }),
    row("c", { ...north(0.3), on_mesita: true, checkout_ok: false }),
    row("d", { ...north(0.4), on_mesita: true, checkout_ok: true }),
  ];
  const all = payPlaces(rows, { at: AT, outsidePlaceCount: 1, testMode: true });
  const scores = new Map([["a", 1], ["b", 0.5], ["c", 8], ["d", 8]]);
  // Buy Credits: b holds credit, so it leads whatever its score; then the
  // score, and c before d on the tie because it is nearer.
  assertEquals(orderForDoor(all, "credits", scores).map((p) => p.place_id), ["b", "c", "d", "a"]);
  // No score at all: held credit, then the list's own order.
  assertEquals(orderForDoor(all, "credits", new Map()).map((p) => p.place_id), ["b", "a", "c", "d"]);
  // Pay Bill: checkout first, held credit first inside it, then the score.
  assertEquals(orderForDoor(all, "pay", scores).map((p) => p.place_id), ["b", "d", "c", "a"]);
});
