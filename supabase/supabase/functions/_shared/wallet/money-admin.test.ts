// MESITA-3307 (W3): money guards under the MVP test rule. The owner never
// sees a guest's email; an operator refund carries the attempt id as the
// Idempotency-Key and the place's account as Stripe-Account, so a retry
// never refunds twice and the money leaves the right account; a credit-only
// refund never calls Stripe; a close-out never refunds more cash than the
// unspent credit stands for.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { maskGuest, paymentNeedsStripe, type PaymentRow, type PurchaseRow, refundPayment, refundPurchase, splitPaymentRefund } from "./money-admin.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import { FEE_AT_CHARGE } from "./fee.ts";

Deno.test("maskGuest: the name when set, else two characters of the email's local part, never the email", () => {
  assertEquals(maskGuest("Ana Ruiz", "ana@example.com"), "Ana Ruiz");
  assertEquals(maskGuest("  ", "maria.lopez@example.com"), "ma•••");
  assertEquals(maskGuest(null, null), "Guest");
  assertEquals(maskGuest(null, "x@y.z"), "x•••");
});

type Call = { fn: string; args: Record<string, unknown> };

/** `basket`: the rows a PaymentIntent pays (MESITA-3841); [] reads as a
 *  single purchase. */
function fakeAdmin(calls: Call[], basket: PurchaseRow[] = []): SupabaseClient {
  let n = 0;
  return {
    from(table: string) {
      return {
        select() {
          const chain = {
            eq: () => chain,
            order: () => chain,
            then: (ok: (v: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: basket, error: null }).then(ok),
          };
          return chain;
        },
        insert(row: Record<string, unknown>) {
          calls.push({ fn: `insert:${table}`, args: row });
          const id = `att-${++n}`;
          return { select: () => ({ single: () => Promise.resolve({ data: { id }, error: null }) }) };
        },
        update(patch: Record<string, unknown>) {
          calls.push({ fn: `update:${table}`, args: patch });
          return { eq: () => Promise.resolve({ error: null }) };
        },
        upsert(row: Record<string, unknown>, opts: Record<string, unknown>) {
          calls.push({ fn: `upsert:${table}`, args: { ...row, on_conflict: opts?.onConflict } });
          return Promise.resolve({ error: null });
        },
        delete() {
          const filters: Record<string, unknown> = {};
          calls.push({ fn: `delete:${table}`, args: filters });
          const chain = {
            eq: (k: string, v: unknown) => (filters[k] = v, chain),
            then: (ok: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(ok),
          };
          return chain;
        },
      };
    },
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      // wallet_refund_begin (MESITA-6199): the attempt claimed for its target.
      if (fn === "wallet_refund_begin") return Promise.resolve({ data: { ok: true, attempt_id: `att-${++n}`, tries: 0 }, error: null });
      return Promise.resolve({ data: { ok: true, status: "refunded" }, error: null });
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

const PURCHASE: PurchaseRow = {
  id: "pu-1", consumer_id: "c-1", place_id: "pl-1", amount_cents: 20000, bonus_cents: 2000, refunded_cents: 0,
  application_fee_cents: 1000, fee_collected: FEE_AT_CHARGE, stripe_account_id: "acct_place", stripe_payment_intent_id: "pi_1", voucher: "voucher_200",
  status: "paid", paid_at: "2026-11-01T00:00:00Z", livemode: false, currency: "mxn",
  created_at: "2026-11-01T00:00:00Z",
};

Deno.test("refundPurchase: one Stripe refund keyed by the attempt, on the place's account, fee returned", async () => {
  const calls: Call[] = [];
  const seen: { params?: Record<string, unknown>; opts?: Record<string, unknown> }[] = [];
  const stripe: StripeCall = (_m, _p, params, opts) => {
    seen.push({ params, opts });
    return Promise.resolve({ id: "re_1" });
  };
  const r = await refundPurchase({ admin: fakeAdmin(calls), stripe, actor: "op" }, PURCHASE, 5000);
  assertEquals(r.ok, true);
  assertEquals(seen.length, 1);
  assertEquals(seen[0].opts?.idempotencyKey, "refund:pu-1:5000:0");
  assertEquals(seen[0].opts?.stripeAccount, "acct_place");
  assertEquals(seen[0].params?.refund_application_fee, true);
  assertEquals(seen[0].params?.amount, 5000);
  const ledger = calls.find((c) => c.fn === "wallet_refund_purchase");
  assertEquals(ledger?.args, { p_purchase_id: "pu-1", p_amount_refunded: 5000 });
});

Deno.test("refundPurchase: a billed-fee charge (MESITA-3461) asks Stripe for no application fee refund", async () => {
  const calls: Call[] = [];
  const seen: Record<string, unknown>[] = [];
  const stripe: StripeCall = (_m, _p, params) => {
    seen.push(params ?? {});
    return Promise.resolve({ id: "re_2" });
  };
  const r = await refundPurchase({ admin: fakeAdmin(calls), stripe, actor: "op" }, { ...PURCHASE, fee_collected: "invoice" });
  assertEquals(r.ok, true);
  assertEquals("refund_application_fee" in seen[0], false);
  assertEquals(calls.some((c) => c.fn === "wallet_note_fee_refund"), false);
});

// MESITA-5609 (money): Mesita's own refund returns its share of the fee, and
// the row records what Stripe says it returned, never a share worked out here.
function feeRefundStripe(seen: { path: string; account: unknown }[], feeReturned: number | Error): StripeCall {
  return (_m, path, _p, opts) => {
    seen.push({ path, account: opts?.stripeAccount });
    if (path === "refunds") return Promise.resolve({ id: "re_f", charge: "ch_1" });
    if (path === "charges/ch_1") return Promise.resolve({ id: "ch_1", application_fee: "fee_1" });
    if (path === "application_fees/fee_1") {
      return feeReturned instanceof Error
        ? Promise.reject(feeReturned)
        : Promise.resolve({ id: "fee_1", amount: 1000, amount_refunded: feeReturned, currency: "mxn" });
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  };
}

Deno.test("refundPurchase: after its own refund the row records the fee Stripe returned, read from the charge's application fee", async () => {
  const calls: Call[] = [];
  const seen: { path: string; account: unknown }[] = [];
  const r = await refundPurchase({ admin: fakeAdmin(calls), stripe: feeRefundStripe(seen, 250), actor: "op" }, PURCHASE, 5000);
  assertEquals(r.ok, true);
  // The refund and the charge on the place's account; the fee on Mesita's own.
  assertEquals(seen, [
    { path: "refunds", account: "acct_place" },
    { path: "charges/ch_1", account: "acct_place" },
    { path: "application_fees/fee_1", account: undefined },
  ]);
  assertEquals(calls.filter((c) => c.fn.startsWith("wallet_") && c.fn !== "wallet_refund_begin").map((c) => [c.fn, c.args]), [
    ["wallet_refund_purchase", { p_purchase_id: "pu-1", p_amount_refunded: 5000 }],
    ["wallet_fee_returned", { p_purchase_id: "pu-1", p_fee_returned: 250 }],
  ]);
});

Deno.test("refundPurchase: a fee read that fails after the refund never fails the refund; the Connect receiver records it later", async () => {
  const calls: Call[] = [];
  const r = await refundPurchase({ admin: fakeAdmin(calls), stripe: feeRefundStripe([], new Error("stripe down")), actor: "op" }, PURCHASE, 5000);
  assertEquals(r, { ok: true, card_refunded_cents: 5000, credit_refunded_cents: 0, status: "refunded" });
  assertEquals(calls.some((c) => c.fn === "wallet_refund_purchase"), true);
  assertEquals(calls.some((c) => c.fn === "wallet_fee_returned"), false);
  // MESITA-5839: and Pato sees it on Money issues, not only in a log line.
  const finding = calls.find((c) => c.fn === "wallet_note_finding");
  assertEquals(
    [finding?.args.p_check, finding?.args.p_subject_kind, finding?.args.p_subject_id],
    ["fee_returned_failed", "purchase", "pu-1"],
  );
  assertEquals((finding?.args.p_detail as Record<string, unknown>).charge, "ch_1");
});

Deno.test("refundPurchase: a fee read that succeeds clears an earlier fee_returned_failed finding and writes none", async () => {
  const calls: Call[] = [];
  await refundPurchase({ admin: fakeAdmin(calls), stripe: feeRefundStripe([], 250), actor: "op" }, PURCHASE, 5000);
  assertEquals(calls.some((c) => c.fn === "wallet_note_finding"), false);
  assertEquals(calls.find((c) => c.fn === "delete:wallet_reconcile_findings")?.args, {
    check_key: "fee_returned_failed",
    subject_kind: "purchase",
    subject_id: "pu-1",
  });
});

Deno.test("refundPurchase: a charge that carried no fee (collect_fee off) makes the one refund call and no fee read or write", async () => {
  const calls: Call[] = [];
  const seen: { path: string; account: unknown }[] = [];
  const r = await refundPurchase({ admin: fakeAdmin(calls), stripe: feeRefundStripe(seen, 250), actor: "op" }, { ...PURCHASE, fee_collected: "invoice" }, 5000);
  assertEquals(r.ok, true);
  assertEquals(seen.map((s) => s.path), ["refunds"]);
  assertEquals(calls.some((c) => c.fn === "wallet_fee_returned"), false);
  assertEquals(calls.some((c) => c.fn.endsWith(":wallet_reconcile_findings") || c.fn === "wallet_note_finding"), false);
});

Deno.test("refundPayment: a credit-only payment makes no Stripe call and goes through wallet_refund_credit", async () => {
  const calls: Call[] = [];
  let stripeCalls = 0;
  const stripe: StripeCall = () => {
    stripeCalls++;
    return Promise.resolve({});
  };
  const row: PaymentRow = {
    id: "py-1", consumer_id: "c-1", place_id: "pl-1", credit_cents: 10000, card_cents: 0, tip_cents: 0, refunded_cents: 0,
    credit_refunded_cents: 0, application_fee_cents: 0, fee_collected: "invoice", stripe_account_id: null, stripe_payment_intent_id: null,
    status: "paid", paid_at: "2026-11-01T00:00:00Z", livemode: false,
  };
  const r = await refundPayment({ admin: fakeAdmin(calls), stripe, actor: "op" }, row);
  assertEquals(r.ok, true);
  assertEquals(stripeCalls, 0);
  assertEquals(calls.map((c) => c.fn), ["insert:wallet_refund_attempts", "wallet_refund_credit"]);
});

Deno.test("splitPaymentRefund: card + tip first, then credit", () => {
  const row = {
    card_cents: 10000, tip_cents: 2000, credit_cents: 5000, refunded_cents: 0, credit_refunded_cents: 0, stripe_payment_intent_id: "pi_1",
  } as PaymentRow;
  assertEquals(splitPaymentRefund(row), { card: 12000, credit: 5000 });
  assertEquals(splitPaymentRefund(row, 13000), { card: 12000, credit: 1000 });
  assertEquals(splitPaymentRefund(row, 99999), { card: 12000, credit: 5000 });
});

// MESITA-5419: a waiter-led bill paid in credits keeps its table tip in
// tip_cents with no Stripe charge. Refunding it is credit only, never
// "The card part has no Stripe charge".
Deno.test("refundPayment: credits + a table tip, no charge, refunds the credits without Stripe", async () => {
  const calls: Call[] = [];
  let stripeCalls = 0;
  const stripe: StripeCall = () => {
    stripeCalls++;
    return Promise.resolve({});
  };
  const row: PaymentRow = {
    id: "py-2", consumer_id: "c-1", place_id: "pl-1", credit_cents: 8000, card_cents: 0, tip_cents: 1000, refunded_cents: 0,
    credit_refunded_cents: 0, application_fee_cents: 0, fee_collected: "invoice", stripe_account_id: null, stripe_payment_intent_id: null,
    status: "paid", paid_at: "2026-12-02T00:00:00Z", livemode: false, outside_cents: 0,
  };
  assertEquals(paymentNeedsStripe(row), false);
  assertEquals(splitPaymentRefund(row), { card: 0, credit: 8000 });
  const r = await refundPayment({ admin: fakeAdmin(calls), stripe, actor: "op" }, row);
  assertEquals(r.ok, true);
  assertEquals(stripeCalls, 0);
  assertEquals(calls.map((c) => c.fn), ["insert:wallet_refund_attempts", "wallet_refund_credit"]);
});

// MESITA-3545: a bill paid to the waiter refunds whole through
// wallet_refund_outside: no Stripe (its tip was paid at the table), and
// never the card-part path, even with a tip and no card part.
Deno.test("refundPayment: an outside bill goes to wallet_refund_outside, never Stripe; its tip never needs Stripe", async () => {
  const calls: Call[] = [];
  let stripeCalls = 0;
  const stripe: StripeCall = () => {
    stripeCalls++;
    return Promise.resolve({});
  };
  const row: PaymentRow = {
    id: "py-2", consumer_id: "c-1", place_id: "pl-1", credit_cents: 15000, card_cents: 0, tip_cents: 4500, refunded_cents: 0,
    credit_refunded_cents: 0, application_fee_cents: 0, fee_collected: "invoice", stripe_account_id: null, stripe_payment_intent_id: null,
    status: "paid", paid_at: "2026-11-01T00:00:00Z", livemode: false, outside_cents: 30000,
  };
  assertEquals(paymentNeedsStripe(row), false);
  assertEquals(paymentNeedsStripe({ ...row, outside_cents: 0, stripe_payment_intent_id: "pi_1" }), true);
  const r = await refundPayment({ admin: fakeAdmin(calls), stripe, actor: "op" }, row, 100);
  assertEquals(r.ok, true);
  assertEquals(stripeCalls, 0);
  assertEquals(calls.map((c) => c.fn), ["wallet_refund_outside"]);
  assertEquals(calls[0].args, { p_payment_id: "py-2" });
  const done = await refundPayment({ admin: fakeAdmin([]), stripe, actor: "op" }, { ...row, status: "refunded" });
  assertEquals(done.ok, false);
});

// ── A basket (MESITA-3841): several rows on one PaymentIntent ──────────────

const BASKET: PurchaseRow[] = [
  { ...PURCHASE, id: "lead", fee_collected: "invoice" },
  { ...PURCHASE, id: "f-1", fee_collected: "invoice" },
  { ...PURCHASE, id: "f-2", amount_cents: 100000, bonus_cents: 20000, voucher: "voucher_1000", fee_collected: "invoice" },
];

Deno.test("refundPurchase on a basket row refunds the whole basket's charge once, spread over its rows in order", async () => {
  const calls: Call[] = [];
  const seen: Record<string, unknown>[] = [];
  const stripe: StripeCall = (_m, _p, params) => {
    seen.push(params ?? {});
    return Promise.resolve({ id: "re_b" });
  };
  const r = await refundPurchase({ admin: fakeAdmin(calls, BASKET), stripe, actor: "op" }, BASKET[1]);
  assertEquals(r.ok && r.card_refunded_cents, 140000);
  assertEquals(seen.length, 1);
  assertEquals(seen[0].payment_intent, "pi_1");
  assertEquals(seen[0].amount, 140000);
  assertEquals(calls.filter((c) => c.fn === "wallet_refund_purchase").map((c) => c.args), [
    { p_purchase_id: "lead", p_amount_refunded: 20000 },
    { p_purchase_id: "f-1", p_amount_refunded: 20000 },
    { p_purchase_id: "f-2", p_amount_refunded: 100000 },
  ]);
});

Deno.test("refundPurchase on a basket: a partial amount fills the rows in order, after what was already refunded", async () => {
  const calls: Call[] = [];
  const stripe: StripeCall = () => Promise.resolve({ id: "re_p" });
  // MX$100 already back on the lead; MX$250 more.
  const rows = [{ ...BASKET[0], refunded_cents: 10000 }, BASKET[1], BASKET[2]];
  const r = await refundPurchase({ admin: fakeAdmin(calls, rows), stripe, actor: "op" }, rows[2], 25000);
  assertEquals(r.ok && r.card_refunded_cents, 25000);
  assertEquals(calls.filter((c) => c.fn === "wallet_refund_purchase").map((c) => c.args), [
    { p_purchase_id: "lead", p_amount_refunded: 20000 },
    { p_purchase_id: "f-1", p_amount_refunded: 15000 },
  ]);
});
