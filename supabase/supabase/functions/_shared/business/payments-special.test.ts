// MESITA-7726 — business-payments-get's `special` block: the money a place
// reads about its Special vouchers.
//
// What a failure here would cost: a place shown a share that is not the one
// the sale stores (Mesita's share + Your share must be the price, by the
// sale's own split), a Mesita Capital bar that hides credit in use, or a
// Mesita Capital purchase's bank reference leaving Admin.

import { assertEquals } from "jsr:@std/assert@1";
import { advanceState, specialLeftShown, specialOfferViews, specialStoppedFrom, specialUseFrom } from "./payments-special.ts";
import type { PaymentSettings } from "./payments-settings.ts";
import { specialShareCents } from "../wallet/fee.ts";
import { SPECIAL_VOUCHER_KEYS } from "../wallet/money-state.ts";
import { SPECIAL_CONFIG_DEFAULT } from "../wallet/money.ts";
import { specialLines } from "../wallet/vouchers.ts";
import { withVoucherKind } from "./monitor.ts";

const PLACE = "33333333-3333-4333-8333-333333333333";
const OWNER = "44444444-4444-4444-8444-444444444444";
const FORMER = "55555555-5555-4555-8555-555555555555";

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
      { place_id: PLACE, status: "closed", paid_reference: "SPEI 123", payee_owner_id: FORMER, remaining_face_cents: 9_000_00 },
      { place_id: PLACE, status: "paused", paid_reference: "SPEI 456", payee_owner_id: OWNER, remaining_face_cents: 14_000_00 },
      { place_id: "other", status: "selling" },
    ],
  };
  const use = specialUseFrom(answer, PLACE, "mxn", OWNER);
  // The closed advance paid to a former owner sells nothing: it hides nothing.
  assertEquals(use, { capacity: { limit_cents: 40_000_00, used_cents: 19_266_66, currency: "MXN" }, capacity_partial: null, former_owner: false, advance: "paused", stop: null });
  assertEquals(JSON.stringify(use).includes("SPEI"), false, "no bank reference");
  assertEquals(specialUseFrom({ places: [], advances: [] }, PLACE, "mxn", OWNER), null);
  assertEquals(specialUseFrom(null, PLACE, "mxn", OWNER), null);
});

// MESITA-7792. What a failure here would cost: a new owner working out what
// Mesita paid the former one. The face an open advance may still sell is
// twice what was paid by default, and it was inside "in use" and "N left".
Deno.test("special use: an open advance paid to another owner leaves no figure it can be worked out from", () => {
  // Mesita paid the former owner MX$7,000 for a face of MX$14,000; MX$3,000.14
  // of it sold. The owner now has one of their own with MX$2,000 left.
  const place = { place_id: PLACE, limit_cents: 40_000_00, linked_owed_cents: 5_000_00, in_flight_cents: 266_66, open_face_cents: 12_999_86, stop: null };
  const theirs = { place_id: PLACE, status: "selling", payee_owner_id: FORMER, paid_cents: 7_000_00, face_cents: 14_000_00, sold_cents: 3_000_14, remaining_face_cents: 10_999_86 };
  const mine = { place_id: PLACE, status: "selling", payee_owner_id: OWNER, paid_cents: 1_000_00, face_cents: 2_000_00, sold_cents: 0, remaining_face_cents: 2_000_00 };
  const answer = { places: [place], advances: [theirs, mine] };

  const use = specialUseFrom(answer, PLACE, "mxn", OWNER)!;
  assertEquals(use.capacity, null, "no whole figure");
  // The food owed, the credit being paid for and the owner's own advance: nothing else.
  assertEquals(use.capacity_partial, { limit_cents: 40_000_00, used_cents: 5_000_00 + 266_66 + 2_000_00, currency: "MXN" });
  assertEquals(use.former_owner, true);
  assertEquals(use.advance, "selling", "the place still sells it");
  const sent = JSON.stringify(use);
  for (const secret of [10_999_86, 12_999_86, 14_000_00, 7_000_00, 3_000_14, 5_266_66 + 12_999_86]) {
    assertEquals(sent.includes(String(secret)), false, `${secret} never leaves`);
  }
  // The count is that open face in vouchers: unknown, never a number.
  const left = { special_small: 48, special_big: 4 };
  assertEquals(specialLeftShown(use, left), null);
  const lines = specialLines("mxn", { special: SPECIAL_CONFIG_DEFAULT });
  assertEquals(specialOfferViews(lines, SPECIAL_CONFIG_DEFAULT, specialLeftShown(use, left)).map((o) => o.left_count), [null, null]);

  // To the owner who was paid, everything, as before.
  const paid = specialUseFrom(answer, PLACE, "mxn", FORMER)!;
  assertEquals(paid.capacity_partial, { limit_cents: 40_000_00, used_cents: 5_000_00 + 266_66 + 10_999_86, currency: "MXN" }, "the other advance is not theirs either");
  const own = specialUseFrom({ places: [place], advances: [{ ...theirs, payee_owner_id: OWNER }, mine] }, PLACE, "mxn", OWNER)!;
  assertEquals([own.capacity, own.capacity_partial, own.former_owner], [{ limit_cents: 40_000_00, used_cents: 18_266_52, currency: "MXN" }, null, false]);
  assertEquals(specialLeftShown(own, left), left);

  // Nobody's: a place with no owner (or an owner that could not be read), and
  // an advance whose payee is missing. Paused and sold out still count as open.
  assertEquals(specialUseFrom(answer, PLACE, "mxn", null)!.capacity_partial?.used_cents, 5_266_66);
  for (const status of ["paused", "sold_out"]) {
    const u = specialUseFrom({ places: [place], advances: [{ ...theirs, status, payee_owner_id: undefined }] }, PLACE, "mxn", OWNER)!;
    assertEquals([u.capacity, u.former_owner], [null, true], status);
  }
  // A failed read of the use shows no count either.
  assertEquals(specialLeftShown(null, left), null);
});

Deno.test("special stopped: a selling advance never hides why guests are refused", () => {
  const ON: PaymentSettings = {
    stripe_payments: true, pay_cards: true, prepayments: true, loyalty_cards: true, cash_payments: true,
    voucher_200: true, voucher_1000: false, voucher_5000: true, bids: true,
  };
  const base = { stop: null, settings: ON, charging: true, paused: false, currency: "mxn", config: SPECIAL_CONFIG_DEFAULT };
  assertEquals(specialStoppedFrom(base), null);
  // The place's own stop, read beside an advance that still says selling.
  const use = specialUseFrom({ places: [{ place_id: PLACE, stop: "owner_not_current" }], advances: [{ place_id: PLACE, status: "selling", payee_owner_id: OWNER }] }, PLACE, "mxn", OWNER)!;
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
