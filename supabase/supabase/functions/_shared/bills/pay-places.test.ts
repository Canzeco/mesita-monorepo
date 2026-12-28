// MESITA-3457 — the Pay tab's list: who is listed and in what order.
// MESITA-4708: no card places; rows list by credit, outside or offers.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { checkoutOk, NEAR_RADIUS_M, OPEN_ALL_BELOW, orderForDoor, pageOf, PAY_PLACES_LIMIT, type PayPlaceInput, payPlaces, readLocation } from "./pay-places.ts";
import { payBillOffBy, readPayBillClosed } from "./pay-bill-refusals.ts";
import { DEFAULT_FEEDS } from "../discovery/discovery-feed-params.ts";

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

Deno.test("checkout_ok: Mesita's switch off is false; a stored owner Off no longer counts (MESITA-7661)", () => {
  const ok = (row: Record<string, unknown> | null, active = true, commerce = true) => checkoutOk(active, payBillOffBy(row), commerce);
  assertEquals(ok({ cash_payments: true, admin_pay_off: false }), true);
  assertEquals(ok({ cash_payments: false, admin_pay_off: false }), true);
  assertEquals(ok({ cash_payments: true, admin_pay_off: true }), false);
  assertEquals(ok({ cash_payments: false, admin_pay_off: true }), false);
  // No row, or a row that names no switch: nobody switched it off.
  assertEquals(ok(null), true);
  assertEquals(ok({}), true);
  // A place that is not active takes no bill, whatever its switches say.
  assertEquals(ok({ cash_payments: true, admin_pay_off: false }, false), false);
  // MESITA-7240: nor does one with no Merchant account, switches on or never set.
  assertEquals(ok({ cash_payments: true, admin_pay_off: false }, true, false), false);
  assertEquals(ok(null, true, false), false);
});

Deno.test("checkout_ok and service-bill-open agree: no place lists as payable that refuses a bill, and none the reverse", async () => {
  // The two reads of the door's gate: the place's switches, and the accepted
  // lines of its open Merchant account.
  const admin = (row: Record<string, unknown> | null, commerce: boolean) =>
    ({
      from: (table: string) => {
        if (table === "place_settings") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }) }) };
        }
        assertEquals(table, "place_credit_lines");
        const asked: Record<string, unknown> = {};
        const chain: Record<string, unknown> = { select: () => chain, not: (c: string) => ((asked[c] = "set"), chain), eq: (c: string, v: unknown) => ((asked[c] = v), chain) };
        chain.limit = () => {
          assertEquals(asked, { "commerce_accounts.status": "open", livemode: false, status: "approved", accepted_at: "set", place_id: "p" });
          return Promise.resolve({ data: commerce ? [{ place_id: "p" }] : [], error: null });
        };
        return chain;
      },
    }) as unknown as SupabaseClient;
  // service-bill-open's own steps, in its order: `gone` unless the place is
  // active, then `pay_off` when readPayBillClosed names what closes it.
  const doorOpens = async (state: string | null, row: Record<string, unknown> | null, commerce: boolean) => {
    if (state !== "active") return false;
    return (await readPayBillClosed(admin(row, commerce), "p", false)) === null;
  };
  const switches = [true, false, null, undefined];
  const rows: Array<Record<string, unknown> | null> = [null];
  for (const cash_payments of switches) for (const admin_pay_off of switches) rows.push({ cash_payments, admin_pay_off });
  let payable = 0;
  for (const state of ["active", "paused", "closed", null]) {
    for (const r of rows) {
      for (const commerce of [true, false]) {
        const listed = checkoutOk(state === "active", payBillOffBy(r), commerce);
        assertEquals(listed, await doorOpens(state, r, commerce), `state=${state} commerce=${commerce} row=${JSON.stringify(r)}`);
        if (listed) payable++;
      }
    }
  }
  // The matrix holds both answers, so the agreement is not an empty one.
  assertEquals(payable !== 0 && payable !== 8 * rows.length, true);
});

Deno.test("payPlaces carries checkout_ok beside outside_ok, each its own answer", () => {
  const list = payPlaces(
    [row("on", { checkout_ok: true, outside_ok: false, on_mesita: true }), row("off", { checkout_ok: false, outside_ok: true, ...north(1) })],
    { at: AT, outsidePlaceCount: 1, testMode: true },
  );
  assertEquals(list.map((p) => [p.place_id, p.checkout_ok, p.outside_ok]), [["on", true, false], ["off", false, true]]);
});

Deno.test("door pay lists every place, the guest's own first, then the ones with checkout, across pages (MESITA-7257, MESITA-8099)", () => {
  const rows: PayPlaceInput[] = [];
  for (let i = 0; i !== 23; i++) {
    rows.push(row(`p${String(i).padStart(2, "0")}`, { ...north(i / 10), on_mesita: true, checkout_ok: i % 3 !== 0, available_cents: i % 4 === 0 ? 500 : 0 }));
  }
  const all = payPlaces(rows, { at: AT, outsidePlaceCount: 1, testMode: true });
  const ordered = orderForDoor(all, new Map(), "pay", DEFAULT_FEEDS.pay, 1, new Set());
  // Read it the way the list does: page after page from next_offset.
  const seen: typeof all = [];
  for (let offset: number | null = 0; offset !== null;) {
    const next: { page: typeof all; next_offset: number | null } = pageOf(ordered, offset, 5);
    seen.push(...next.page);
    offset = next.next_offset;
  }
  assertEquals(seen.length, 23);
  // Nobody's place is lost or listed twice, and the guest's own lead,
  // nearest first, the ones that take no bill included.
  assertEquals(new Set(seen.map((p) => p.place_id)).size, 23);
  const own = all.filter((p) => p.available_cents !== 0);
  assertEquals(seen.slice(0, own.length), own);
  const rest = seen.slice(own.length).map((p) => p.checkout_ok);
  assertEquals(rest, [...rest].sort((a, b) => Number(b) - Number(a)));
});

Deno.test("a door orders by its row's score after the lead: held credit first (MESITA-6911)", () => {
  const rows = [
    row("a", { ...north(0.1), on_mesita: true, checkout_ok: false }),
    row("b", { ...north(0.2), on_mesita: true, checkout_ok: true, available_cents: 900 }),
    row("c", { ...north(0.3), on_mesita: true, checkout_ok: false }),
    row("d", { ...north(0.4), on_mesita: true, checkout_ok: true }),
  ];
  const all = payPlaces(rows, { at: AT, outsidePlaceCount: 1, testMode: true });
  const score = (n: number, premier = false) => ({ regular: n, slot: premier ? n * 10 : n, premier });
  const scores = new Map([["a", score(1)], ["b", score(0.5)], ["c", score(8)], ["d", score(8)]]);
  const row_ = DEFAULT_FEEDS.credits;
  // Buy Credits: b holds credit, so it leads whatever its score; then the
  // score, and c before d on the tie because it is nearer.
  assertEquals(orderForDoor(all, scores, "credits", row_, 1, new Set()).map((p) => p.place_id), ["b", "c", "d", "a"]);
  // No score at all: held credit, then the list's own order.
  assertEquals(orderForDoor(all, new Map(), "credits", row_, 1, new Set()).map((p) => p.place_id), ["b", "a", "c", "d"]);
  // Premier slots and Temperature work here too (MESITA-7432): a Premier
  // place takes the slot after c, and never jumps the credit lead.
  const paid = new Map([...scores, ["a", score(1, true)]]);
  assertEquals(orderForDoor(all, paid, "credits", { ...row_, premier: 10, premierEvery: 1 }, 1, new Set()).map((p) => p.place_id), ["b", "c", "a", "d"]);
  const orders = new Set(Array.from({ length: 12 }, (_, s) => orderForDoor(all, scores, "credits", { ...row_, temperature: 5 }, s, new Set()).map((p) => p.place_id).join("")));
  assertEquals([...orders].every((o) => o.startsWith("b")) && orders.size > 1, true);
});

Deno.test("a guest's own places lead nearest first, whatever the score, Premier or credit (MESITA-8099)", () => {
  const rows = [
    row("far", { ...north(4), on_mesita: true, available_cents: 900 }),
    row("best", { ...north(0.1), on_mesita: true }),
    row("spent", { ...north(2), on_mesita: true }),
    row("off", { ...north(1), on_mesita: true, checkout_ok: false }),
    row("lost", { on_mesita: true, lat: null, lng: null, pending_cents: 50 }),
  ];
  const all = payPlaces(rows, { at: AT, outsidePlaceCount: 1, testMode: true });
  const scores = new Map([["best", { regular: 9, slot: 90, premier: true }]]);
  const order = (own: string[]) => orderForDoor(all, scores, "pay", { ...DEFAULT_FEEDS.pay, temperature: 5 }, 3, new Set(own)).map((p) => p.place_id);
  assertEquals(order(["spent", "off"]), ["off", "spent", "far", "lost", "best"]);
  // The own-places read failed: held credit still leads.
  assertEquals(order([]).slice(0, 2), ["far", "lost"]);
});
