// MESITA-6542 (money): the charge behind a place's Accept on a guest's bid.
// One purchase row → one clone, one PaymentIntent, one off-session confirm,
// keyed by the bid (two Accept presses are one charge); the PaymentIntent is
// stored before it is confirmed; a success credits what was paid at once and
// the bonus 3 hours later; a decline or a bank check the absent guest cannot
// pass cancels it and fails the row, with no credit; a twin still talking to
// Stripe releases nothing; a row already paid answers without Stripe.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import { type BidChargeArgs, chargeBidPurchase } from "./bid-charge.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { BONUS_WAIT_SEC } from "./money.ts";

type Call = { method: string; path: string; params?: Record<string, unknown>; opts?: Record<string, unknown> };

const PURCHASE = "33333333-3333-4333-8333-333333333333";
const BID = "44444444-4444-4444-8444-444444444444";
const NOW = Date.parse("2026-12-09T20:00:00Z");

function row(over: Partial<PurchaseCardRow> = {}): PurchaseCardRow {
  return {
    id: PURCHASE,
    status: "opening",
    consumer_id: "c",
    place_id: "p",
    voucher: "bid",
    amount_cents: 100000,
    bonus_cents: 70400,
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: null,
    created_at: new Date(NOW).toISOString(),
    ...over,
  };
}

function fakeStore(initial: PurchaseCardRow) {
  let r = { ...initial };
  const log: string[] = [];
  const store: PurchaseStore = {
    read: () => Promise.resolve({ ...r }),
    followers: () => Promise.resolve([]),
    openPi: (_id, pi) => {
      log.push(`openPi:${pi}`);
      if (r.status === "opening" && !r.stripe_payment_intent_id) r = { ...r, status: "open", stripe_payment_intent_id: pi };
      return Promise.resolve(r.stripe_payment_intent_id === pi);
    },
    release: (_id, code, opts) => {
      log.push(`release:${code}`);
      if (opts?.onlyUncharged && r.stripe_payment_intent_id) return Promise.resolve();
      if (r.status === "opening" || r.status === "open") r = { ...r, status: "failed" };
      return Promise.resolve();
    },
    credit: (_id, pi, at, bonusAt) => {
      log.push(`credit:${pi}:${at}:${bonusAt}`);
      const already = r.status === "paid";
      r = { ...r, status: "paid", stripe_payment_intent_id: pi };
      return Promise.resolve(already ? "already_paid" : "credited");
    },
  };
  return { store, log, now: () => r };
}

function fakeStripe(answer: (c: Call) => Record<string, unknown>) {
  const calls: Call[] = [];
  const stripe: StripeCall = (method, path, params, opts) => {
    const c = { method, path, params, opts: opts as Record<string, unknown> | undefined };
    calls.push(c);
    try {
      return Promise.resolve(answer(c));
    } catch (err) {
      return Promise.reject(err);
    }
  };
  return { stripe, calls };
}

const ARGS: BidChargeArgs = {
  purchaseId: PURCHASE,
  bidId: BID,
  guestCustomer: () => Promise.resolve("cus_guest"),
  platformPm: "pm_platform123",
  currency: "mxn",
  placeId: "p",
  placeName: "Cuerno",
  consumerId: "c",
  nowMs: NOW,
};

Deno.test("bid charge: clone, create unconfirmed, store, confirm off-session, keyed by the bid; credited now and the bonus in 3 hours", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_1", status: "requires_confirmation" };
    return { id: "pi_1", status: "succeeded" };
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "succeeded", payment_intent_id: "pi_1" });
  assertEquals(calls.map((c) => c.path), ["payment_methods", "payment_intents", "payment_intents/pi_1/confirm"]);
  assertEquals(calls.map((c) => c.opts?.idempotencyKey), [
    `bid-accept-clone:${PURCHASE}`,
    `bid-accept-pi:${BID}`,
    `bid-accept-confirm:${BID}`,
  ]);
  assert(calls.every((c) => c.opts?.stripeAccount === "acct_place"));
  const create = calls[1].params!;
  assertEquals(create.amount, 100000);
  assertEquals(create.payment_method, "pm_cloned");
  assertEquals("application_fee_amount" in create, false);
  assertEquals((create.metadata as Record<string, string>).mesita_kind, "wallet_voucher");
  assertEquals((create.metadata as Record<string, string>).bid_id, BID);
  assertEquals((create.metadata as Record<string, string>).bonus_cents, "70400");
  assertEquals(calls[2].params, { off_session: true });
  // The PaymentIntent is on the row before it is confirmed.
  assertEquals(s.log[0], "openPi:pi_1");
  const paidAt = new Date(NOW).toISOString();
  const bonusAt = new Date(NOW + BONUS_WAIT_SEC * 1000).toISOString();
  assertEquals(s.log[1], `credit:pi_1:${paidAt}:${bonusAt}`);
  assertEquals(s.now().status, "paid");
});

Deno.test("bid charge: a decline cancels the PaymentIntent, fails the row and credits nothing", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_2", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "card_error", "card_declined", 402, "declined");
    if (c.method === "GET") return { id: "pi_2", status: "requires_payment_method", last_payment_error: { decline_code: "insufficient_funds" } };
    return { id: "pi_2", status: "canceled" };
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "failed", code: "insufficient_funds" });
  assert(calls.some((c) => c.path === "payment_intents/pi_2/cancel"));
  assertEquals(s.log.filter((l) => l.startsWith("credit")), []);
  assertEquals(s.log.at(-1), "release:card_declined:insufficient_funds");
  assertEquals(s.now().status, "failed");
});

Deno.test("bid charge: a bank check the absent guest cannot pass is a failure, never a step for the place", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_3", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) return { id: "pi_3", status: "requires_action", client_secret: "secret" };
    return { id: "pi_3", status: "canceled" };
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "failed", code: "authentication_required" });
  assert(calls.some((c) => c.path === "payment_intents/pi_3/cancel"));
  assertEquals(s.now().status, "failed");
});

Deno.test("bid charge: a twin still talking to Stripe under the same key releases nothing", async () => {
  const s = fakeStore(row());
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    throw new StripeError(c.path, "idempotency_error", "idempotency_key_in_use", 409, "in use");
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "in_progress" });
  assertEquals(s.log, []);
  assertEquals(s.now().status, "opening");
});

Deno.test("bid charge: Stripe unreachable throws and leaves the row for the next press", async () => {
  const s = fakeStore(row());
  const { stripe } = fakeStripe(() => {
    throw new TypeError("fetch failed");
  });
  let threw = false;
  try {
    await chargeBidPurchase(s.store, stripe, ARGS);
  } catch {
    threw = true;
  }
  assert(threw);
  assertEquals(s.log, []);
  assertEquals(s.now().status, "opening");
});

Deno.test("bid charge: a row already paid answers succeeded without asking Stripe; a failed row answers failed", async () => {
  const paid = fakeStore(row({ status: "paid", stripe_payment_intent_id: "pi_9", paid_at: new Date(NOW).toISOString() }));
  const { stripe, calls } = fakeStripe(() => ({}));
  assertEquals(await chargeBidPurchase(paid.store, stripe, ARGS), { outcome: "succeeded", payment_intent_id: "pi_9" });
  const failed = fakeStore(row({ status: "failed" }));
  assertEquals(await chargeBidPurchase(failed.store, stripe, ARGS), { outcome: "failed", code: "purchase_failed" });
  assertEquals(calls, []);
});

Deno.test("bid charge: the second press reads the stored PaymentIntent and never creates another", async () => {
  const s = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_4" }));
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_4", status: "succeeded" }));
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "succeeded", payment_intent_id: "pi_4" });
  assertEquals(calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_4"]);
  assertEquals(s.now().status, "paid");
});

// MESITA-6590 (money): the saved card is checked on a first charge only. A
// replay whose row already names a PaymentIntent reads that charge on Stripe;
// a card the guest removed afterwards never fails a row that was charged.
const CARD_GONE: BidChargeArgs = { ...ARGS, guestCustomer: () => Promise.resolve(null) };

Deno.test("bid charge: a replay after the guest removed the card reads the succeeded PaymentIntent and credits it", async () => {
  const s = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_6" }));
  let asked = 0;
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_6", status: "succeeded" }));
  const res = await chargeBidPurchase(s.store, stripe, { ...CARD_GONE, guestCustomer: () => (asked++, Promise.resolve(null)) });
  assertEquals(res, { outcome: "succeeded", payment_intent_id: "pi_6" });
  assertEquals(asked, 0);
  assertEquals(calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_6"]);
  assertEquals(s.log.filter((l) => l.startsWith("release")), []);
  assertEquals(s.now().status, "paid");
});

Deno.test("bid charge: a replay after the card was removed while Stripe is still processing waits, never fails the row", async () => {
  const s = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_7" }));
  const { stripe } = fakeStripe(() => ({ id: "pi_7", status: "processing" }));
  const res = await chargeBidPurchase(s.store, stripe, CARD_GONE);
  assertEquals(res, { outcome: "processing", payment_intent_id: "pi_7" });
  assertEquals(s.log, []);
  assertEquals(s.now().status, "open");
});

Deno.test("bid charge: a first charge with the card gone fails the row as card_missing, without Stripe", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe(() => ({}));
  const res = await chargeBidPurchase(s.store, stripe, CARD_GONE);
  assertEquals(res, { outcome: "failed", code: "card_missing" });
  assertEquals(calls, []);
  assertEquals(s.log, ["release:bid_card_missing"]);
  assertEquals(s.now().status, "failed");
});

Deno.test("bid charge: the card-missing release never fails a row a twin press named a PaymentIntent on meanwhile", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_8", status: "succeeded" }));
  // The twin names and confirms its PaymentIntent while this press reads the card.
  const res = await chargeBidPurchase(s.store, stripe, {
    ...ARGS,
    guestCustomer: async () => {
      await s.store.openPi(PURCHASE, "pi_8");
      return null;
    },
  });
  assertEquals(res, { outcome: "succeeded", payment_intent_id: "pi_8" });
  assertEquals(calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_8"]);
  assertEquals(s.now().status, "paid");
});
