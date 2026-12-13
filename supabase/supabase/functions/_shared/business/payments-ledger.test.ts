// Business › Payments' fee breakdown (MESITA-6649): money shown to the
// owner. Each row's Stripe fee is the one Stripe reported (never a rate),
// Mesita's fee follows the model (bills and vouchers 0, bids 10% as stored),
// and every period's total is its three kinds added up.

import { assertEquals } from "jsr:@std/assert@1";
import {
  billRow,
  feesToBackfill,
  LEDGER_FEE_BACKFILL_MAX,
  ledgerStarts,
  ledgerSums,
  ledgerView,
  mesitaFee,
  placeStripeFee,
  type PurchaseLedgerRaw,
  purchaseRow,
} from "./payments-ledger.ts";
import { recordStripeFee, type StripeFeeStore, type StoredStripeFee } from "../wallet/stripe-fee.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";

const base: PurchaseLedgerRaw = {
  id: "p1",
  voucher: "voucher_1000",
  amount_cents: 1_000_00,
  refunded_cents: 0,
  application_fee_cents: 0,
  fee_refunded_cents: 0,
  fee_collected: "invoice",
  stripe_fee_cents: 45_00,
  stripe_fee_currency: "mxn",
  stripe_fee_payer: "account",
  currency: "mxn",
  paid_at: "2026-12-07T02:00:00Z",
};

Deno.test("a MX$1,000 voucher: Stripe ~MX$45, Mesita MX$0, the place gets MX$955", () => {
  const r = purchaseRow(base);
  assertEquals(r.kind, "voucher");
  assertEquals([r.paid_cents, r.stripe_fee_cents, r.mesita_fee_cents, r.net_cents], [1_000_00, 45_00, 0, 955_00]);
});

Deno.test("a MX$1,000 bid (MESITA-6768): Mesita's MX$100 taken at the charge; Stripe ~MX$45 is the place's line today; the place gets MX$855", () => {
  const r = purchaseRow({ ...base, id: "b1", voucher: "bid", application_fee_cents: 100_00, fee_collected: "application_fee" });
  assertEquals(r.kind, "bid");
  assertEquals(r.voucher, null);
  assertEquals([r.paid_cents, r.stripe_fee_cents, r.mesita_fee_cents, r.net_cents], [1_000_00, 45_00, 100_00, 855_00]);
  const off = purchaseRow({ ...base, id: "b2", voucher: "bid", application_fee_cents: 100_00, fee_collected: "invoice" });
  assertEquals(off.mesita_fee_cents, 0, "collection off: the charge took no fee and nothing bills it later");
});

Deno.test("Mesita's fee (MESITA-6768): only what the charge carried, less what a refund returned; nothing is billed later", () => {
  const taken = { application_fee_cents: 50_00, fee_refunded_cents: 0, fee_collected: "application_fee", created_at: "2026-12-20T10:00:00Z" };
  assertEquals(mesitaFee("voucher", taken), 50_00, "taken at the charge");
  assertEquals(mesitaFee("voucher", { ...taken, fee_refunded_cents: 20_00 }), 30_00, "a refund returns its share");
  assertEquals(mesitaFee("voucher", { ...taken, fee_refunded_cents: 50_00 }), 0, "a full refund returns all of it");
  assertEquals(mesitaFee("voucher", { ...taken, fee_collected: "invoice" }), 0, "the charge carried none: no monthly bill");
  assertEquals(mesitaFee("bill", { application_fee_cents: 32_00, fee_refunded_cents: 0, fee_collected: "application_fee" }), 32_00);
  assertEquals(mesitaFee("bill", { application_fee_cents: 32_00, fee_refunded_cents: 0, fee_collected: "invoice" }), 0);
  assertEquals(mesitaFee("bid", { application_fee_cents: 100_00, fee_refunded_cents: 40_00, fee_collected: "application_fee" }), 60_00);
  assertEquals(mesitaFee("bid", { application_fee_cents: 100_00, fee_refunded_cents: 900_00, fee_collected: "application_fee" }), 0, "never below 0");
});

Deno.test("Stripe's fee: as reported; Mesita's when it paid; unknown when not reported or in another currency", () => {
  assertEquals(placeStripeFee(base), 45_00);
  assertEquals(placeStripeFee({ ...base, stripe_fee_payer: "application" }), 0, "Mesita paid Stripe: not the place's");
  assertEquals(placeStripeFee({ ...base, stripe_fee_cents: null, stripe_fee_currency: null, stripe_fee_payer: null }), null);
  assertEquals(placeStripeFee({ ...base, stripe_fee_currency: "usd" }), null);
  const unknown = purchaseRow({ ...base, stripe_fee_cents: null, stripe_fee_currency: null, stripe_fee_payer: null });
  assertEquals([unknown.stripe_fee_cents, unknown.net_cents], [null, null], "no guess: You get waits for Stripe");
});

Deno.test("a refund lowers what the guest paid, never Stripe's fee", () => {
  const r = purchaseRow({ ...base, refunded_cents: 400_00 });
  assertEquals([r.paid_cents, r.stripe_fee_cents, r.net_cents, r.refunded], [600_00, 45_00, 555_00, true]);
});

const bill = {
  id: "w1",
  card_cents: 640_00,
  tip_cents: 0,
  refunded_cents: 0,
  application_fee_cents: 0,
  fee_refunded_cents: 0,
  fee_collected: "invoice",
  stripe_fee_cents: null,
  stripe_fee_currency: null,
  stripe_fee_payer: null,
  currency: "mxn",
  paid_at: base.paid_at,
};

Deno.test("a bill's card charge with no Stripe fee reported yet: Mesita 0, You get waits", () => {
  const r = billRow(bill);
  assertEquals([r.kind, r.paid_cents, r.stripe_fee_cents, r.mesita_fee_cents, r.net_cents], ["bill", 640_00, null, 0, null]);
});

Deno.test("a bill's guest paid is the card part plus the tip less the refund, with Stripe's stored fee and MX$0 Mesita (MESITA-6656)", () => {
  const r = billRow({ ...bill, card_cents: 600_00, tip_cents: 60_00, stripe_fee_cents: 31_04, stripe_fee_currency: "mxn", stripe_fee_payer: "account" });
  assertEquals([r.paid_cents, r.stripe_fee_cents, r.mesita_fee_cents, r.net_cents], [660_00, 31_04, 0, 628_96]);
  const refunded = billRow({ ...bill, card_cents: 600_00, tip_cents: 60_00, refunded_cents: 100_00, stripe_fee_cents: 31_04, stripe_fee_currency: "mxn", stripe_fee_payer: "account" });
  assertEquals([refunded.paid_cents, refunded.net_cents, refunded.refunded], [560_00, 528_96, true]);
  // A tip-only card charge (credit covered the bill) is read and counted.
  const tipOnly = billRow({ ...bill, card_cents: 0, tip_cents: 50_00, stripe_fee_cents: 4_31, stripe_fee_currency: "mxn", stripe_fee_payer: "account" });
  assertEquals([tipOnly.paid_cents, tipOnly.net_cents], [50_00, 45_69]);
  const s = ledgerSums([r, tipOnly], 0);
  assertEquals(s.bill, { count: 2, sales_cents: 710_00, stripe_fee_cents: 35_35, stripe_fee_missing: 0, mesita_fee_cents: 0, net_cents: 674_65, free_count: 2 });
  assertEquals(s.total, s.bill);
});

Deno.test("the sums: each kind, a total that is the three added up, unknown Stripe fees counted apart", () => {
  const rows = [
    purchaseRow(base),
    purchaseRow({ ...base, id: "p2", amount_cents: 200_00, stripe_fee_cents: 12_00 }),
    purchaseRow({ ...base, id: "b1", voucher: "bid", application_fee_cents: 100_00, fee_collected: "application_fee" }),
    purchaseRow({ ...base, id: "p3", stripe_fee_cents: null, stripe_fee_currency: null, stripe_fee_payer: null }),
    billRow(bill),
  ];
  const s = ledgerSums(rows, 0);
  assertEquals(s.voucher, { count: 3, sales_cents: 2_200_00, stripe_fee_cents: 57_00, stripe_fee_missing: 1, mesita_fee_cents: 0, net_cents: 2_143_00, free_count: 3 });
  assertEquals(s.bid, { count: 1, sales_cents: 1_000_00, stripe_fee_cents: 45_00, stripe_fee_missing: 0, mesita_fee_cents: 100_00, net_cents: 855_00, free_count: 0 });
  assertEquals(s.bill.count, 1);
  for (const k of ["count", "sales_cents", "stripe_fee_cents", "stripe_fee_missing", "mesita_fee_cents", "net_cents", "free_count"] as const) {
    assertEquals(s.total[k], s.bill[k] + s.voucher[k] + s.bid[k], k);
  }
  assertEquals(s.total.net_cents, s.total.sales_cents - s.total.stripe_fee_cents - s.total.mesita_fee_cents);
});

Deno.test("the periods start at local midnight: today, Monday, the 1st (Mexico City)", () => {
  // Wednesday 2026-12-09 21:30 in Mexico City (UTC−6) = 2026-12-10 03:30Z.
  const s = ledgerStarts(new Date("2026-12-10T03:30:00Z"), "America/Mexico_City");
  assertEquals(s.day.toISOString(), "2026-12-09T06:00:00.000Z");
  assertEquals(s.week.toISOString(), "2026-12-07T06:00:00.000Z");
  assertEquals(s.month.toISOString(), "2026-12-01T06:00:00.000Z");
  // A Sunday's week began six days before.
  assertEquals(ledgerStarts(new Date("2026-12-13T18:00:00Z"), "America/Mexico_City").week.toISOString(), "2026-12-07T06:00:00.000Z");
});

Deno.test("the view: each period sums only its own rows; rows newest first since the earliest start", () => {
  const starts = ledgerStarts(new Date("2026-12-02T18:00:00Z"), "America/Mexico_City"); // Wed Dec 2: week from Mon Nov 30
  const rows = [
    purchaseRow({ ...base, id: "nov30", paid_at: "2026-11-30T20:00:00Z" }), // this week, last month
    purchaseRow({ ...base, id: "dec1", paid_at: "2026-12-01T20:00:00Z" }),
    purchaseRow({ ...base, id: "dec2", paid_at: "2026-12-02T17:00:00Z" }),
    purchaseRow({ ...base, id: "nov20", paid_at: "2026-11-20T20:00:00Z" }), // before every period
  ];
  const v = ledgerView(rows, starts, "mxn");
  assertEquals(v.currency, "MXN");
  assertEquals([v.periods.day.total.count, v.periods.week.total.count, v.periods.month.total.count], [1, 3, 2]);
  assertEquals(v.rows.map((r) => r.id), ["dec2", "dec1", "nov30"]);
  assertEquals(v.rows_total, 3);
});

Deno.test("backfill: one ask per charge with no stored fee, newest first, capped", () => {
  const raw = (id: string, pi: string | null, at: string, fee: number | null) => ({
    ...base,
    id,
    paid_at: at,
    stripe_fee_cents: fee,
    stripe_payment_intent_id: pi,
    stripe_account_id: "acct_1",
  });
  const asks = feesToBackfill([
    raw("a", "pi_a", "2026-12-01T00:00:00Z", null),
    raw("a2", "pi_a", "2026-12-01T00:00:00Z", null), // a basket follower: same charge
    raw("b", "pi_b", "2026-12-03T00:00:00Z", null),
    raw("c", "pi_c", "2026-12-04T00:00:00Z", 10_00), // stored already
    raw("d", null, "2026-12-05T00:00:00Z", null), // no charge
  ]);
  assertEquals(asks.map((a) => a.paymentIntent), ["pi_b", "pi_a"]);
  const many = Array.from({ length: 9 }, (_, i) => raw(`x${i}`, `pi_${i}`, `2026-12-0${i + 1}T00:00:00Z`, null));
  assertEquals(feesToBackfill(many).length, LEDGER_FEE_BACKFILL_MAX);
});

Deno.test("Stripe's fee is read from the charge's balance transaction on the place's account and stored on the row", async () => {
  // Test mode only: a fake Stripe answering what a test-mode PaymentIntent
  // with its expanded charge looks like. No live call.
  const calls: Array<{ path: string; account?: string }> = [];
  const stripe: StripeCall = (_method, path, _params, opts) => {
    calls.push({ path, account: opts?.stripeAccount });
    return Promise.resolve({
      id: "pi_test_1",
      livemode: false,
      latest_charge: {
        id: "ch_test_1",
        balance_transaction: {
          currency: "mxn",
          fee_details: [
            { type: "stripe_fee", amount: 3900, currency: "mxn" },
            { type: "tax", amount: 624, currency: "mxn" },
          ],
        },
      },
    });
  };
  const written: Array<{ id: string; fee: StoredStripeFee }> = [];
  const store: StripeFeeStore = {
    rows: () => Promise.resolve([{ id: "b1", amount_cents: 1_000_00, stripe_fee_cents: null }]),
    write: (id, fee) => {
      written.push({ id, fee });
      return Promise.resolve();
    },
  };
  assertEquals(await recordStripeFee(store, stripe, { paymentIntent: "pi_test_1", account: "acct_place" }), "recorded");
  assertEquals(calls[0].account, "acct_place", "read on the place's own account");
  assertEquals(written, [{ id: "b1", fee: { cents: 45_24, currency: "mxn", payer: "account" } }], "Stripe's fee and the IVA on it");
  const row = purchaseRow({ ...base, voucher: "bid", application_fee_cents: 100_00, fee_collected: "application_fee", stripe_fee_cents: written[0].fee.cents });
  assertEquals(row.net_cents, 1_000_00 - 45_24 - 100_00);
});

Deno.test("ledgerSums splits the vouchers by size and they add up to the voucher sum (MESITA-6713)", () => {
  const base = { stripe_fee_cents: 0, stripe_fee_currency: "mxn", stripe_fee_payer: "account", currency: "mxn", refunded_cents: 0, application_fee_cents: 0, fee_refunded_cents: 0, fee_collected: "invoice" };
  const rows = [
    purchaseRow({ ...base, id: "a", voucher: "voucher_200", amount_cents: 20_000, paid_at: "2026-12-10T12:00:00Z" }),
    purchaseRow({ ...base, id: "b", voucher: "voucher_200", amount_cents: 20_000, paid_at: "2026-12-10T13:00:00Z" }),
    purchaseRow({ ...base, id: "c", voucher: "voucher_5000", amount_cents: 200_000, paid_at: "2026-12-10T14:00:00Z" }),
    purchaseRow({ ...base, id: "d", voucher: "bid", amount_cents: 60_000, application_fee_cents: 6_000, paid_at: "2026-12-10T15:00:00Z" }),
  ];
  const s = ledgerSums(rows, 0);
  assertEquals(s.vouchers.voucher_200.count, 2);
  assertEquals(s.vouchers.voucher_200.sales_cents, 40_000);
  assertEquals(s.vouchers.voucher_5000.sales_cents, 200_000);
  assertEquals(Object.keys(s.vouchers).sort(), ["voucher_200", "voucher_5000"]);
  assertEquals(s.vouchers.voucher_200.sales_cents + s.vouchers.voucher_5000.sales_cents, s.voucher.sales_cents);
});
