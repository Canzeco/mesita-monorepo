// MESITA-6542 (money): the charge behind a place's Accept on a guest's bid.
// One purchase row → one clone, one PaymentIntent, one off-session confirm,
// keyed by the purchase row (two Accept presses are one charge); the PaymentIntent is
// stored before it is confirmed; a success credits what was paid at once and
// the bonus 3 hours later; a decline or a bank check the absent guest cannot
// pass cancels it and fails the row, with no credit; a twin still talking to
// Stripe releases nothing; a row already paid answers without Stripe.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import { ACCEPT_TIMEOUT, type BidChargeArgs, chargeBidPurchase, PLACE_SIDE, timeOutBidAccept } from "./bid-charge.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { BID_BONUS_WAIT_SEC } from "./money.ts";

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

Deno.test("bid charge: clone, create unconfirmed, store, confirm off-session, keyed by the purchase row; credited now and the bonus in 3 hours", async () => {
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
    `bid-accept-pi:${PURCHASE}`,
    `bid-accept-confirm:${PURCHASE}`,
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
  const bonusAt = new Date(NOW + BID_BONUS_WAIT_SEC * 1000).toISOString();
  assertEquals(s.log[1], `credit:pi_1:${paidAt}:${bonusAt}`);
  assertEquals(s.now().status, "paid");
});

// MESITA-6773 (money): a bid in dollars is charged in dollars, in cents, on
// the place's own account: US$50 is 5000 usd, never 5000 mxn.
Deno.test("bid charge: a US$ bid charges in usd cents", async () => {
  const s = fakeStore(row({ amount_cents: 5000, bonus_cents: 2000 }));
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_us", status: "requires_confirmation" };
    return { id: "pi_us", status: "succeeded" };
  });
  const res = await chargeBidPurchase(s.store, stripe, { ...ARGS, currency: "usd" });
  assertEquals(res, { outcome: "succeeded", payment_intent_id: "pi_us" });
  const create = calls[1].params!;
  assertEquals([create.amount, create.currency], [5000, "usd"]);
  assertEquals("application_fee_amount" in create, false);
  assertEquals(calls[1].opts?.stripeAccount, "acct_place");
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

// MESITA-6591 (money): a refusal from the place's own Stripe account that is
// not a card error, or Mesita's own abort before confirming, is the place's,
// not the guest's: the row is released `bid_place:*` (the bid goes back to
// live, wallet_bid_accept_release) and the answer is place_refused. A card
// error still fails the row as the guest's decline.

Deno.test("bid charge: the place's account refusing the PaymentIntent releases the row place-side, uncharged", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    throw new StripeError(c.path, "invalid_request_error", "account_invalid", 400, "The account is restricted");
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "place_refused", code: "account_invalid" });
  assertEquals(calls.map((c) => c.path), ["payment_methods", "payment_intents"]);
  assertEquals(s.log, [`release:${PLACE_SIDE}account_invalid`]);
  assertEquals(s.now().status, "failed");
});

Deno.test("bid charge: a disconnected account (403) refusing the clone is place-side too", async () => {
  const s = fakeStore(row());
  const { stripe } = fakeStripe((c) => {
    throw new StripeError(c.path, "permission_error", "", 403, "No such account access");
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "place_refused", code: "permission_error" });
  assertEquals(s.log, [`release:${PLACE_SIDE}permission_error`]);
});

Deno.test("bid charge: a card error at the start still fails the row as the guest's", async () => {
  const s = fakeStore(row());
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    throw new StripeError(c.path, "card_error", "card_declined", 402, "declined");
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "failed", code: "card_declined" });
  assertEquals(s.log, ["release:bid_start:card_declined"]);
});

Deno.test("bid charge: the place's account refusing the confirm cancels the PaymentIntent and releases place-side", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_10", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "invalid_request_error", "account_invalid", 400, "restricted");
    if (c.method === "GET") return { id: "pi_10", status: "requires_confirmation" };
    return { id: "pi_10", status: "canceled" };
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "place_refused", code: "account_invalid" });
  assert(calls.some((c) => c.path === "payment_intents/pi_10/cancel"));
  assertEquals(s.log, ["openPi:pi_10", `release:${PLACE_SIDE}account_invalid`]);
  assertEquals(s.now().status, "failed");
});

Deno.test("bid charge: a confirm refused place-side on a PaymentIntent that already succeeded credits it, never releases", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_11", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "invalid_request_error", "payment_intent_unexpected_state", 400, "state");
    return { id: "pi_11", status: "succeeded" };
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "succeeded", payment_intent_id: "pi_11" });
  assertEquals(calls.some((c) => c.path.endsWith("/cancel")), false);
  assertEquals(s.log.filter((l) => l.startsWith("release")), []);
  assertEquals(s.now().status, "paid");
});

Deno.test("bid charge: Mesita's own aborts before confirming (pi_write, fee_moved) are place-side", async () => {
  const s = fakeStore(row());
  s.store.openPi = () => Promise.resolve(false);
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_12", status: "requires_confirmation" };
    return { id: "pi_12", status: "canceled" };
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "place_refused", code: "pi_write" });
  assertEquals(s.log, [`release:${PLACE_SIDE}pi_write`]);
});

Deno.test("bid charge: a confirm refused place-side on a PaymentIntent a twin press already cancelled stays place-side", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_13", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "invalid_request_error", "payment_intent_unexpected_state", 400, "canceled");
    return { id: "pi_13", status: "canceled" };
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "place_refused", code: "payment_intent_unexpected_state" });
  assertEquals(calls.some((c) => c.path.endsWith("/cancel")), false);
  assertEquals(s.log, ["openPi:pi_13", `release:${PLACE_SIDE}payment_intent_unexpected_state`]);
});

Deno.test("bid charge: a confirm and its read both refused by a disconnected account release place-side, no throw", async () => {
  const s = fakeStore(row());
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_14", status: "requires_confirmation" };
    throw new StripeError(c.path, "permission_error", "", 403, "No such account access");
  });
  const res = await chargeBidPurchase(s.store, stripe, ARGS);
  assertEquals(res, { outcome: "place_refused", code: "permission_error" });
  assertEquals(s.log, ["openPi:pi_14", `release:${PLACE_SIDE}permission_error`]);
});

// ── MESITA-6765: an Accept that never finished ─────────────────────────────

Deno.test("bid timeout: a PaymentIntent already canceled with no card error (a place-side cancel whose press died) is released place-side", async () => {
  const s = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_1" }));
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_1", status: "canceled" }));
  assertEquals(await timeOutBidAccept(s.store, stripe, PURCHASE), "released");
  assertEquals(calls.map((c) => c.method), ["GET"]);
  assertEquals(s.log, [`release:${ACCEPT_TIMEOUT}`]);
});

Deno.test("bid timeout: a bank check the absent guest cannot pass is cancelled, then the guest's (card_declined)", async () => {
  const s = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_1" }));
  const { stripe, calls } = fakeStripe((c) => ({ id: "pi_1", status: c.method === "POST" ? "canceled" : "requires_action" }));
  assertEquals(await timeOutBidAccept(s.store, stripe, PURCHASE), "declined");
  assertEquals(calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_1", "POST payment_intents/pi_1/cancel"]);
  assertEquals(calls[1].opts?.idempotencyKey, `bid-accept-timeout-cancel:${PURCHASE}:pi_1`);
  assertEquals(s.log, ["release:card_declined:authentication_required"]);
});

Deno.test("bid timeout: an opening row a twin press named a PaymentIntent on meanwhile is not released", async () => {
  const s = fakeStore(row());
  const inner = s.store.release;
  s.store.release = async (id, code, opts) => {
    await s.store.openPi(id, "pi_twin");
    return inner(id, code, opts);
  };
  const { stripe, calls } = fakeStripe(() => ({}));
  assertEquals(await timeOutBidAccept(s.store, stripe, PURCHASE), "pending");
  assertEquals(calls, []);
  assertEquals(s.now().status, "open");
});

Deno.test("bid timeout: a row already decided is left alone", async () => {
  const s = fakeStore(row({ status: "paid", stripe_payment_intent_id: "pi_1" }));
  const { stripe, calls } = fakeStripe(() => ({}));
  assertEquals(await timeOutBidAccept(s.store, stripe, PURCHASE), "pending");
  assertEquals([calls, s.log], [[], []]);
});

// MESITA-6768 (money): with collection on, Mesita's 5% is taken at the
// charge: a MX$1,000 bid leaves MX$950 with the place and MX$50 to Mesita.
// Off, the charge carries no fee and no row is marked.
Deno.test("bid charge: collection on carries the stored 5% to Mesita at the charge; off carries none", async () => {
  for (const collectFee of [true, false]) {
    const s = fakeStore(row({ application_fee_cents: 5000, fee_collected: "invoice" }));
    let marked = false;
    s.store.markFee = () => {
      marked = true;
      return Promise.resolve(true);
    };
    const { stripe, calls } = fakeStripe((c) => {
      if (c.path === "payment_methods") return { id: "pm_cloned" };
      if (c.path === "payment_intents") return { id: "pi_f", status: "requires_confirmation" };
      return { id: "pi_f", status: "succeeded" };
    });
    const res = await chargeBidPurchase(s.store, stripe, { ...ARGS, collectFee });
    assertEquals(res, { outcome: "succeeded", payment_intent_id: "pi_f" });
    const create = calls.find((c) => c.path === "payment_intents")!.params!;
    assertEquals(create.amount, 100000);
    if (collectFee) {
      assertEquals(create.application_fee_amount, 5000, "Mesita's MX$50");
      assertEquals(Number(create.amount) - Number(create.application_fee_amount), 95000, "the place receives MX$950");
      assert(marked, "the row says the fee was taken at the charge");
    } else {
      assertEquals("application_fee_amount" in create, false);
      assert(!marked);
    }
  }
});

// MESITA-7978 (money): the cancel of a bid charge that cannot go on, as
// Stripe and the logs see it.
Deno.test("bid charge: a decline cancels on the place's account, keyed by the bid; a cancel Stripe refuses is logged, never thrown", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_2", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "card_error", "card_declined", 402, "declined");
    if (c.path.endsWith("/cancel")) throw new StripeError(c.path, "api_error", "", 503, "down");
    return { id: "pi_2", status: "requires_payment_method", last_payment_error: { decline_code: "insufficient_funds" } };
  });
  const logged: unknown[][] = [];
  const real = console.error;
  console.error = (...a: unknown[]) => void logged.push(a);
  let res;
  try {
    res = await chargeBidPurchase(s.store, stripe, ARGS);
  } finally {
    console.error = real;
  }
  assertEquals(res, { outcome: "failed", code: "insufficient_funds" });
  assertEquals(s.now().status, "failed");
  assertEquals(calls.filter((c) => c.path.endsWith("/cancel")), [{
    method: "POST",
    path: "payment_intents/pi_2/cancel",
    params: {},
    opts: { stripeAccount: "acct_place", idempotencyKey: `bid-accept-cancel:${BID}:pi_2` },
  }]);
  assertEquals(logged.filter((l) => String(l[0]).includes("cancel_failed")), [
    ["[bid-charge] cancel_failed", `{"bid_id":"${BID}","code":"api_error"}`],
  ]);
});
