// MESITA-5145 (money): the Pay Bill offer's Prepay status and the guest's
// "Pay by card instead". The cancel goes to Stripe FIRST; "already
// succeeded" is credited (both times) and answers credited, never a second
// charge for the bill.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { cancelPurchase, intentStatus, purchaseStatus, purchaseTicketStatus, storedStatus } from "./voucher-purchase.ts";

const ID = "33333333-3333-4333-8333-333333333333";
const NOW = Date.parse("2026-11-29T20:00:00Z");
const PAID_AT = new Date(NOW).toISOString();
const BONUS_AT = new Date(NOW + 10_800_000).toISOString();

function row(over: Partial<PurchaseCardRow> = {}): PurchaseCardRow {
  return {
    id: ID,
    status: "open",
    consumer_id: "c",
    place_id: "p",
    voucher: "voucher_1000",
    amount_cents: 100000,
    bonus_cents: 15000,
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: "pi_1",
    created_at: new Date(NOW - 70_000).toISOString(),
    ...over,
  };
}

function fakeStore(initial: PurchaseCardRow) {
  let r = { ...initial };
  const log: string[] = [];
  const store: PurchaseStore = {
    read: () => Promise.resolve({ ...r }),
    followers: () => Promise.resolve([]),
    openPi: () => Promise.resolve(false),
    release: (_id, code) => {
      log.push(`release:${code}`);
      if (r.status === "opening" || r.status === "open") r = { ...r, status: "failed" };
      return Promise.resolve();
    },
    credit: (_id, pi, paidAt, bonusAt) => {
      log.push(`credit:${pi}:${paidAt}:${bonusAt}`);
      const already = r.status === "paid";
      r = { ...r, status: "paid" };
      return Promise.resolve(already ? "already_paid" : "credited");
    },
  };
  return { store, log };
}

function fakeStripe(answer: (method: string, path: string) => Record<string, unknown>) {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path, _params, opts) => {
    calls.push(`${method} ${path} ${(opts as { stripeAccount?: string } | undefined)?.stripeAccount ?? ""}`);
    try {
      return Promise.resolve(answer(method, path));
    } catch (err) {
      return Promise.reject(err);
    }
  };
  return { stripe, calls };
}

Deno.test("stored and Stripe states map to the screen's five statuses", () => {
  assertEquals(["paid", "refunded", "partly_refunded", "needs_review", "failed", "expired", "open", "opening"].map(storedStatus), [
    "paid", "paid", "paid", "paid", "failed", "expired", null, null,
  ]);
  assertEquals(["succeeded", "requires_action", "requires_confirmation", "canceled", "processing", "requires_payment_method"].map(intentStatus), [
    "paid", "requires_action", "requires_action", "failed", "processing", "processing",
  ]);
});

Deno.test("get-voucher-purchase: each status; a stored state never calls Stripe", async () => {
  for (const [status, want] of [["paid", "paid"], ["failed", "failed"], ["expired", "expired"]] as const) {
    const { stripe, calls } = fakeStripe(() => ({}));
    assertEquals(await purchaseStatus(fakeStore(row({ status })).store, stripe, row({ status }), NOW), want);
    assertEquals(calls, []);
  }
  // Opening, no PaymentIntent yet: processing.
  const { stripe } = fakeStripe(() => ({}));
  assertEquals(await purchaseStatus(fakeStore(row({ status: "opening", stripe_payment_intent_id: null })).store, stripe, row({ status: "opening", stripe_payment_intent_id: null }), NOW), "processing");
  for (const [pi, want] of [["processing", "processing"], ["requires_action", "requires_action"]] as const) {
    const s = fakeStore(row());
    const { stripe: st, calls } = fakeStripe(() => ({ id: "pi_1", status: pi }));
    assertEquals(await purchaseStatus(s.store, st, row(), NOW), want);
    assertEquals(calls, ["GET payment_intents/pi_1 acct_place"]);
    assertEquals(s.log, []);
  }
});

Deno.test("get-voucher-purchase: a succeeded PaymentIntent is credited with both times; a canceled one released", async () => {
  const ok = fakeStore(row());
  assertEquals(await purchaseStatus(ok.store, fakeStripe(() => ({ status: "succeeded" })).stripe, row(), NOW), "paid");
  assertEquals(ok.log, [`credit:pi_1:${PAID_AT}:${BONUS_AT}`]);
  const gone = fakeStore(row());
  assertEquals(await purchaseStatus(gone.store, fakeStripe(() => ({ status: "canceled" })).stripe, row(), NOW), "failed");
  assertEquals(gone.log, ["release:pi_canceled"]);
});

Deno.test("cancel-voucher: Stripe cancels first, then the row is released", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_1", status: "canceled" }));
  assertEquals(await cancelPurchase(s.store, stripe, row(), NOW), { result: "cancelled" });
  assertEquals(calls, ["POST payment_intents/pi_1/cancel acct_place"]);
  assertEquals(s.log, ["release:guest_cancelled"]);
});

Deno.test("cancel-voucher: \"already succeeded\" maps to credited, with the credit written once", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((method) => {
    if (method === "POST") throw new StripeError("payment_intents/pi_1/cancel", "invalid_request_error", "payment_intent_unexpected_state", 400, "You cannot cancel this PaymentIntent because it has a status of succeeded.");
    return { id: "pi_1", status: "succeeded" };
  });
  assertEquals(await cancelPurchase(s.store, stripe, row(), NOW), { result: "credited" });
  assertEquals(calls, ["POST payment_intents/pi_1/cancel acct_place", "GET payment_intents/pi_1 acct_place"]);
  assertEquals(s.log, [`credit:pi_1:${PAID_AT}:${BONUS_AT}`]);
  // Already paid on the row: credited, no Stripe call.
  const paid = fakeStripe(() => ({}));
  assertEquals(await cancelPurchase(fakeStore(row({ status: "paid" })).store, paid.stripe, row({ status: "paid" }), NOW), { result: "credited" });
  assertEquals(paid.calls, []);
});

Deno.test("cancel-voucher: still processing at the bank is in_progress and nothing is released", async () => {
  const s = fakeStore(row());
  const { stripe } = fakeStripe((method) => {
    if (method === "POST") throw new StripeError("x", "invalid_request_error", "payment_intent_unexpected_state", 400, "processing");
    return { id: "pi_1", status: "processing" };
  });
  assertEquals(await cancelPurchase(s.store, stripe, row(), NOW), { result: "in_progress" });
  assertEquals(s.log, []);
});

Deno.test("cancel-voucher: a row with no PaymentIntent yet is released; a 5xx from Stripe throws", async () => {
  const s = fakeStore(row({ status: "opening", stripe_payment_intent_id: null }));
  assertEquals(await cancelPurchase(s.store, fakeStripe(() => ({})).stripe, row({ status: "opening", stripe_payment_intent_id: null }), NOW), { result: "cancelled" });
  assertEquals(s.log, ["release:guest_cancelled"]);
  const boom = fakeStripe(() => {
    throw new StripeError("x", "api_error", "", 500, "down");
  });
  let threw = false;
  try {
    await cancelPurchase(fakeStore(row()).store, boom.stripe, row(), NOW);
  } catch {
    threw = true;
  }
  assert(threw);
});

// MESITA-5545: the poll's answer also carries the ticket catalog's status.
Deno.test("purchaseTicketStatus: the stored row read after the poll decides, through the catalog's mapper", () => {
  const paid = { status: "paid", paid_at: PAID_AT };
  // The bonus still on its hold, then landed.
  assertEquals(purchaseTicketStatus("paid", paid, BONUS_AT, NOW), "paid_bonus_pending");
  assertEquals(purchaseTicketStatus("paid", paid, BONUS_AT, NOW + 10_800_001), "completed");
  assertEquals(purchaseTicketStatus("paid", paid, null, NOW), "completed");
  // A purchase with an open dispute reads disputed, whatever its bonus; a refund outranks it.
  assertEquals(purchaseTicketStatus("paid", { ...paid, dispute_status: "needs_response" }, BONUS_AT, NOW), "disputed");
  assertEquals(purchaseTicketStatus("paid", { status: "refunded", paid_at: PAID_AT, dispute_status: "lost" }, null, NOW), "refunded");
  assertEquals(purchaseTicketStatus("paid", { status: "partly_refunded", paid_at: PAID_AT }, null, NOW), "refunded");
  // Still at the bank, or waiting on the guest's bank check.
  assertEquals(purchaseTicketStatus("processing", { status: "open" }, null, NOW), "processing");
  assertEquals(purchaseTicketStatus("requires_action", { status: "open" }, null, NOW), "processing");
  assertEquals(purchaseTicketStatus("failed", { status: "failed" }, null, NOW), "failed");
  assertEquals(purchaseTicketStatus("expired", { status: "expired" }, null, NOW), "failed");
});

Deno.test("purchaseTicketStatus: with no stored row, or a status the catalog does not know, the poll's answer stands in", () => {
  assertEquals(
    (["processing", "requires_action", "paid", "failed", "expired"] as const).map((s) => purchaseTicketStatus(s, null, null, NOW)),
    ["processing", "processing", "completed", "failed", "failed"],
  );
  assertEquals(purchaseTicketStatus("paid", null, BONUS_AT, NOW), "paid_bonus_pending");
  assertEquals(purchaseTicketStatus("paid", { status: "something_new" }, null, NOW), "completed");
});
