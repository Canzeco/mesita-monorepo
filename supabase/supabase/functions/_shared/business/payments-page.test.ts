// Business › Payments' request box (MESITA-5577): blocked_by names the step
// the request door would refuse on. Moved here from
// loyalty-cards-contract.test.ts (MESITA-5633): the rule is the page's.
//
// MESITA-5695 (money shown to the owner): the Offers page's "?" panel reads
// how one sale divides from here. The place's share and Mesita's fee add up
// to what the guest pays, at the place's own fee, and equal the fee the buy
// stores (voucherFeeCents) for the same voucher.

import { assertEquals } from "jsr:@std/assert@1";
import { creditLineBlock, voucherSplits } from "./payments-page.ts";
import { catalogLines } from "../wallet/vouchers.ts";
import { placeFeeBps, voucherFeeCents } from "../wallet/fee.ts";
import { MONEY_VOUCHER_KEYS } from "../wallet/money-state.ts";

Deno.test("blocked_by: the first missing step, in the request's own order", () => {
  const ready = { canEdit: true, charging: true, contractSigned: true, supported: true, pending: false, requestsOpen: true, fxError: null };
  assertEquals(creditLineBlock(ready), null);
  assertEquals(creditLineBlock({ ...ready, canEdit: false, charging: false, contractSigned: false }), "not_owner");
  assertEquals(creditLineBlock({ ...ready, charging: false, contractSigned: false }), "stripe_not_charging", "Stripe before the Commerce agreement");
  assertEquals(creditLineBlock({ ...ready, contractSigned: false, supported: false, pending: true, fxError: "fx_stale" }), "needs_contract", "the Commerce agreement before currency, pending and the rate");
  assertEquals(creditLineBlock({ ...ready, requestsOpen: false, supported: false, pending: true }), "requests_closed", "MESITA-7239");
  assertEquals(creditLineBlock({ ...ready, requestsOpen: false, contractSigned: false }), "needs_contract");
  assertEquals(creditLineBlock({ ...ready, supported: false, pending: true }), "currency_unsupported");
  assertEquals(creditLineBlock({ ...ready, pending: true, fxError: "fx_stale" }), "pending_exists");
  assertEquals(creditLineBlock({ ...ready, fxError: "fx_stale" }), "fx_stale");
  assertEquals(creditLineBlock({ ...ready, supported: null, fxError: "fx_unavailable" }), "fx_unavailable", "no catalog read");
});

Deno.test("voucherSplits: fee + place = price at the place's fee; an unknown fee splits nothing", () => {
  const lines = catalogLines("mxn");
  const at5 = voucherSplits(lines, 500);
  assertEquals(at5.voucher_1000.price_cents, 1_000_00);
  assertEquals(at5.voucher_1000.fee_cents, 50_00);
  assertEquals(at5.voucher_1000.place_cents, 950_00);
  assertEquals(at5.voucher_1000.credit_cents, lines.voucher_1000.credit_cents, "the catalog line is kept whole");
  for (const k of MONEY_VOUCHER_KEYS) {
    assertEquals(at5[k].fee_cents! + at5[k].place_cents!, lines[k].price_cents, k);
    assertEquals(at5[k].fee_cents, voucherFeeCents(k, "mxn", 500), `${k}: the buy's own fee`);
  }
  // A place whose signed range gives another fee reads its own, rounded down.
  const at333 = voucherSplits(lines, 333);
  assertEquals(at333.voucher_200.fee_cents, 6_66);
  assertEquals(at333.voucher_200.place_cents, 193_34);
  const unknown = voucherSplits(lines, null);
  assertEquals([unknown.voucher_1000.fee_cents, unknown.voucher_1000.place_cents], [null, null]);
});

Deno.test("placeFeeBps (MESITA-6725): 5% everywhere, whatever the place's line recorded", () => {
  for (const raw of [700, "300", 0, null, undefined, 2001, 12.5]) assertEquals(placeFeeBps(raw), 500, String(raw));
});
