// MESITA-4538: the Monitor lists never hand a place a guest's email, and the
// payouts read answers a missing account or a Stripe failure instead of
// failing the page (money surfaces; MVP test rule: money, auth, data loss).
import { assertEquals } from "jsr:@std/assert@1";
import { maskMonitorRow, payoutBank, readPayouts, voucherBreakdown, withVisitRefs, withVoucherBreakdown } from "./monitor.ts";
import { StripeError, type StripeCall } from "../integrations/stripe/stripe.ts";

// MESITA-5585 (Genesis D3): a voucher row's money breakdown is read from the
// purchase row, never recomputed from a rate.
const MEDIUM = { id: "v1", amount_cents: 100_000, bonus_cents: 15_000, application_fee_cents: 5_000, pay_source: "card", pay_with: null, stripe_payment_intent_id: "pi_1" };

Deno.test("a voucher answers the split: the place's share plus Mesita's is what the guest paid", () => {
  const b = voucherBreakdown(MEDIUM, "2026-12-04T21:00:00+00:00");
  assertEquals(b, {
    paid_cents: 100_000,
    place_share_cents: 95_000,
    mesita_share_cents: 5_000,
    credits_now_cents: 100_000,
    bonus_cents: 15_000,
    bonus_available_at: "2026-12-04T21:00:00+00:00",
    credit_line_cents: 115_000,
    payment_method: "card",
    payment_ref: "pi_1",
  });
  assertEquals(b.credits_now_cents + b.bonus_cents, b.credit_line_cents);
});

Deno.test("Mesita's share is the stored fee to the centavo, whatever the rate was", () => {
  // 333 is no round rate of 9 999: the stored number is the answer.
  for (const [amount, fee] of [[9_999, 333], [10_000, 200], [1_000_000, 100_000], [501, 1]]) {
    const b = voucherBreakdown({ ...MEDIUM, amount_cents: amount, application_fee_cents: fee }, null);
    assertEquals(b.mesita_share_cents, fee);
    assertEquals(b.place_share_cents! + b.mesita_share_cents!, b.paid_cents);
  }
});

Deno.test("a purchase stored before fees were recorded answers nulls, not zeros", () => {
  const b = voucherBreakdown({ ...MEDIUM, application_fee_cents: 0 }, null);
  assertEquals(b.place_share_cents, null);
  assertEquals(b.mesita_share_cents, null);
  assertEquals(b.paid_cents, 100_000);
  assertEquals(b.credit_line_cents, 115_000);
});

Deno.test("a voucher with no bonus has no release time and draws its price", () => {
  const b = voucherBreakdown({ ...MEDIUM, bonus_cents: 0 }, null);
  assertEquals(b.bonus_available_at, null);
  assertEquals(b.credit_line_cents, b.paid_cents);
});

Deno.test("the payment method is the wallet on an express purchase, else the card", () => {
  assertEquals(voucherBreakdown({ ...MEDIUM, pay_source: "express", pay_with: "apple_pay" }, null).payment_method, "apple_pay");
  assertEquals(voucherBreakdown({ ...MEDIUM, pay_source: "express", pay_with: "express" }, null).payment_method, "express");
  assertEquals(voucherBreakdown(MEDIUM, null).payment_method, "card");
});

Deno.test("the breakdown is added to the row; what the list reads stays as it was", () => {
  const payload = { status: "paid", ticket_status: "paid_bonus_pending", voucher: "voucher_2000", amount_cents: 100_000, bonus_cents: 15_000, refunded_cents: 0, currency: "mxn" };
  const rows = [
    { id: "v1", at: "2026-12-04T18:00:00+00:00", payload, links: [] },
    { id: "gone", at: "2026-12-03T18:00:00+00:00", payload, links: [] },
  ];
  const out = withVoucherBreakdown(rows, [MEDIUM], [
    { purchase_id: "v1", available_at: "2026-12-04T20:00:00+00:00" },
    { purchase_id: "v1", available_at: "2026-12-04T21:00:00+00:00" },
    { purchase_id: "other", available_at: "2027-01-01T00:00:00+00:00" },
  ]);
  const p = out[0].payload as Record<string, unknown>;
  for (const [k, v] of Object.entries(payload)) assertEquals(p[k], v);
  assertEquals(p.mesita_share_cents, 5_000);
  assertEquals(p.place_share_cents, 95_000);
  assertEquals(p.bonus_available_at, "2026-12-04T21:00:00+00:00");
  assertEquals(out[0].at, rows[0].at);
  // A row whose purchase was not read is returned untouched.
  assertEquals(out[1], rows[1]);
});

Deno.test("a list row never carries an email", () => {
  const row = maskMonitorRow({
    id: "r1",
    customer: "a".repeat(32),
    other_customer: "b".repeat(32),
    guest_name: null,
    guest_email: "pato@example.com",
    other_name: "Ana",
    other_email: "ana@example.com",
  });
  assertEquals(row.guest, "pa•••");
  assertEquals(row.other, "Ana");
  assertEquals(JSON.stringify(row).includes("@"), false);
});

Deno.test("a deleted guest has no name", () => {
  const row = maskMonitorRow({ id: "r1", customer: null, guest_name: "Gone", guest_email: "x@y.z" });
  assertEquals(row.guest, null);
});

Deno.test("no connected account answers no_account without calling Stripe", async () => {
  let called = false;
  const stripe: StripeCall = () => {
    called = true;
    return Promise.resolve({});
  };
  assertEquals(await readPayouts(stripe, null, null), { state: "no_account" });
  assertEquals(called, false);
});

Deno.test("a Stripe failure answers stripe_error", async () => {
  const stripe: StripeCall = () => Promise.reject(new StripeError("payouts", "api_error", "", 500, "down"));
  assertEquals(await readPayouts(stripe, "acct_1", null), { state: "stripe_error" });
});

Deno.test("payouts read on the connected account with the bank expanded", async () => {
  let seen: { params?: Record<string, unknown>; account?: string } = {};
  const stripe: StripeCall = (_m, _p, params, opts) => {
    seen = { params, account: opts?.stripeAccount };
    return Promise.resolve({
      has_more: true,
      data: [{ id: "po_1", amount: 18066, currency: "mxn", status: "in_transit", arrival_date: 1795300000, destination: { bank_name: "STRIPE TEST BANK", last4: "7897" } }],
    });
  };
  const r = await readPayouts(stripe, "acct_1", null);
  assertEquals(seen.account, "acct_1");
  assertEquals(seen.params?.expand, ["data.destination"]);
  assertEquals(r.state === "ok" && r.payouts[0].bank, "STRIPE TEST BANK ••7897");
  assertEquals(r.state === "ok" && r.next, "po_1");
  assertEquals(payoutBank(null), null);
});

Deno.test("a yen payout from Stripe reads in hundredths like every amount, so ¥2,500 is 250000", async () => {
  const stripe: StripeCall = () =>
    Promise.resolve({ has_more: false, data: [{ id: "po_jp", amount: 2500, currency: "jpy", status: "paid" }, { id: "po_mx", amount: 18066, currency: "mxn", status: "paid" }] });
  const r = await readPayouts(stripe, "acct_1", null);
  assertEquals(r.state === "ok" && r.payouts.map((p) => p.amount_cents), [250000, 18066]);
});

Deno.test("MESITA-8051: a visit names Stripe's reference of each card payment, and only its own", () => {
  const rows = [{ id: "b1", payload: { bill_cents: 500 } }, { id: "b2", payload: { bill_cents: 900 } }];
  const out = withVisitRefs(rows, [
    { bill_id: "b1", stripe_payment_intent_id: "pi_1" },
    { bill_id: "b1", stripe_payment_intent_id: "pi_2" },
    { bill_id: "b1", stripe_payment_intent_id: "pi_1" },
    { bill_id: "b3", stripe_payment_intent_id: "pi_9" },
    { bill_id: null, stripe_payment_intent_id: "pi_8" },
  ]);
  assertEquals(out[0].payload as Record<string, unknown>, { bill_cents: 500, payment_refs: ["pi_1", "pi_2"] });
  // A visit no card paid goes out as the list read it.
  assertEquals(out[1], rows[1]);
});
