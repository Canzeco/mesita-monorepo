// MESITA-7726 — business-payments-get's `special` block: the money a place
// reads about its Special vouchers.
//
// What a failure here would cost: a place shown a share that is not the one
// the sale stores (Mesita's share + Your share must be the price, by the
// sale's own split), a Mesita Capital bar that hides credit in use, or a
// Mesita Capital purchase's bank reference leaving Admin.

import { assertEquals } from "jsr:@std/assert@1";
import { advanceState, specialOfferViews, specialStoppedFrom, specialUseFrom } from "./payments-special.ts";
import type { PaymentSettings } from "./payments-settings.ts";
import { specialShareCents } from "../wallet/fee.ts";
import { SPECIAL_VOUCHER_KEYS } from "../wallet/money-state.ts";
import { SPECIAL_CONFIG_DEFAULT } from "../wallet/money.ts";
import { specialLines } from "../wallet/vouchers.ts";
import { withVoucherKind } from "./monitor.ts";

const PLACE = "33333333-3333-4333-8333-333333333333";

Deno.test("special offers: the two shares add up to the price and are the sale's own", () => {
  const lines = specialLines("mxn", { special: SPECIAL_CONFIG_DEFAULT });
  const offers = specialOfferViews(lines, SPECIAL_CONFIG_DEFAULT, { special_small: 75, special_big: 7 });
  assertEquals(offers.map((o) => o.voucher), [...SPECIAL_VOUCHER_KEYS]);
  for (const o of offers) {
    assertEquals(o.your_share_cents + o.mesita_share_cents, o.price_cents, o.voucher);
    assertEquals(o.mesita_share_cents, specialShareCents(o.price_cents, SPECIAL_CONFIG_DEFAULT.place_share_bps), `${o.voucher}: what the purchase row stores`);
  }
  // The worked example of docs/vouchers/special.md: MX$200, MX$266.66 of credit, MX$20 and MX$180.
  assertEquals(offers[0], { voucher: "special_small", price_cents: 200_00, bonus_cents: 66_66, credit_cents: 266_66, your_share_cents: 20_00, mesita_share_cents: 180_00, left_count: 75 });
  assertEquals(offers[1].left_count, 7);
});

Deno.test("special offers: an unread count is null, never 0", () => {
  const lines = specialLines("mxn", { special: SPECIAL_CONFIG_DEFAULT });
  assertEquals(specialOfferViews(lines, SPECIAL_CONFIG_DEFAULT, null).map((o) => o.left_count), [null, null]);
});

Deno.test("special use: capacity in use is everything that takes it, and only numbers leave", () => {
  const answer = {
    ok: true,
    places: [
      { place_id: "other", limit_cents: 1, linked_owed_cents: 1, in_flight_cents: 1, open_face_cents: 1 },
      { place_id: PLACE, limit_cents: 40_000_00, linked_owed_cents: 5_000_00, in_flight_cents: 266_66, open_face_cents: 14_000_00, stop: null },
    ],
    advances: [
      { place_id: PLACE, status: "closed", paid_reference: "SPEI 123" },
      { place_id: PLACE, status: "paused", paid_reference: "SPEI 456" },
      { place_id: "other", status: "selling" },
    ],
  };
  const use = specialUseFrom(answer, PLACE, "mxn");
  assertEquals(use, { capacity: { limit_cents: 40_000_00, used_cents: 19_266_66, currency: "MXN" }, advance: "paused", stop: null });
  assertEquals(JSON.stringify(use).includes("SPEI"), false, "no bank reference");
  assertEquals(specialUseFrom({ places: [], advances: [] }, PLACE, "mxn"), null);
  assertEquals(specialUseFrom(null, PLACE, "mxn"), null);
});

Deno.test("special stopped: a selling advance never hides why guests are refused", () => {
  const ON: PaymentSettings = {
    stripe_payments: true, pay_cards: true, prepayments: true, loyalty_cards: true, cash_payments: true,
    voucher_200: true, voucher_1000: false, voucher_5000: true, bids: true,
  };
  const base = { stop: null, settings: ON, charging: true, paused: false, currency: "mxn", config: SPECIAL_CONFIG_DEFAULT };
  assertEquals(specialStoppedFrom(base), null);
  // The place's own stop, read beside an advance that still says selling.
  const use = specialUseFrom({ places: [{ place_id: PLACE, stop: "owner_not_current" }], advances: [{ place_id: PLACE, status: "selling" }] }, PLACE, "mxn")!;
  assertEquals([use.advance, use.stop], ["selling", "owner_not_current"]);
  for (const [stop, stopped] of [["owner_not_current", "owner"], ["guarantor_missing", "guarantor"], ["place_closing", "closing"], ["no_special_capacity", "no_capacity"], ["a_new_stop", "other"]] as const) {
    assertEquals(specialStoppedFrom({ ...base, stop }), stopped, stop);
  }
  // The guest's own refusals.
  assertEquals(specialStoppedFrom({ ...base, charging: false }), "stripe");
  assertEquals(specialStoppedFrom({ ...base, paused: true }), "mesita");
  assertEquals(specialStoppedFrom({ ...base, settings: { ...ON, admin_vouchers_off: true } }), "mesita");
  // Both Standard vouchers off turns Prepayments off: never told as Mesita's pause.
  const bothOff = { ...ON, prepayments: false, voucher_200: false, voucher_5000: false };
  assertEquals(specialStoppedFrom({ ...base, settings: bothOff }), "vouchers_off");
  // With another stop beside it, turning one on would not sell.
  assertEquals(specialStoppedFrom({ ...base, settings: bothOff, paused: true }), "mesita");
  assertEquals(specialStoppedFrom({ ...base, settings: bothOff, charging: false }), "stripe");
});

Deno.test("advance state: the best open advance names it", () => {
  assertEquals(advanceState([]), "none");
  assertEquals(advanceState(["closed"]), "none");
  assertEquals(advanceState(["closed", "paused"]), "paused");
  assertEquals(advanceState(["paused", "sold_out"]), "sold_out");
  assertEquals(advanceState(["sold_out", "selling", "paused"]), "selling");
});

Deno.test("voucher kind on Activity rows: named by the key, the breakdown untouched", () => {
  const rows: Array<{ id: string; payload: Record<string, unknown> }> = [
    { id: "a", payload: { voucher: "voucher_200", place_share_cents: 190_00, mesita_share_cents: 10_00 } },
    { id: "b", payload: { voucher: "special_big", place_share_cents: 200_00, mesita_share_cents: 1_800_00 } },
    { id: "c", payload: { voucher: "bid" } },
    { id: "d", payload: { voucher: null } },
  ];
  const out = withVoucherKind(rows);
  assertEquals(out.map((r) => r.payload.voucher_kind), ["standard", "special", "bid", "standard"]);
  assertEquals(out[1].payload.place_share_cents, 200_00);
  assertEquals(out[1].payload.mesita_share_cents, 1_800_00);
});
