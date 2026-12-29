// MESITA-3552 (money): a voucher bought with a saved card. One purchase row →
// one clone, one PaymentIntent, one confirm, each keyed by the purchase id
// (a double tap is one charge); the PI is stored before it is confirmed; no
// application fee; the Checkout's metadata; a decline cancels the PI and
// fails the row with no credit; a replay only reads; the settle paths credit
// by PI, and a PI left unfinished is cancelled before the row is released.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type PurchaseCardRow, type PurchaseStore, settlePurchaseByPaymentIntent } from "./purchase-pi.ts";
import { ownCard } from "../bills/tab-card.ts";
import { runVoucherCard } from "./voucher-card.ts";
import { browserGate, channelGate, replayStatus, threeDSecureFor, voucherBuyGate } from "./voucher-card-gates.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";

type Call = { method: string; path: string; params?: Record<string, unknown>; opts?: Record<string, unknown> };

const PURCHASE = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-11-09T20:00:00Z");

function row(over: Partial<PurchaseCardRow> = {}): PurchaseCardRow {
  return {
    id: PURCHASE,
    status: "opening",
    consumer_id: "c",
    place_id: "p",
    voucher: "voucher_1000",
    amount_cents: 100000,
    bonus_cents: 15000,
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: null,
    created_at: new Date(NOW).toISOString(),
    ...over,
  };
}

/** The lead and (MESITA-3841) a basket's followers. A follower's log lines
 *  carry its id after an @; the lead's read as before. */
function fakeStore(initial: PurchaseCardRow, followers: PurchaseCardRow[] = []) {
  const rows = new Map<string, PurchaseCardRow>([[initial.id, { ...initial }], ...followers.map((f) => [f.id, { ...f, basket_lead_id: initial.id }] as const)]);
  const log: string[] = [];
  const tag = (id: string) => (id === initial.id ? "" : `@${id}`);
  const store: PurchaseStore = {
    read: (id) => Promise.resolve(rows.has(id) ? { ...rows.get(id)! } : null),
    followers: (leadId) => Promise.resolve([...rows.values()].filter((r) => r.basket_lead_id === leadId).map((r) => ({ ...r }))),
    openPi: (id, pi) => {
      log.push(`openPi:${pi}`);
      const mine = [...rows.values()].filter((r) => r.id === id || r.basket_lead_id === id);
      for (const r of mine) {
        if (r.status === "opening" && !r.stripe_payment_intent_id) rows.set(r.id, { ...r, status: "open", stripe_payment_intent_id: pi });
      }
      return Promise.resolve(mine.every((r) => rows.get(r.id)!.stripe_payment_intent_id === pi));
    },
    release: (id, code) => {
      log.push(`release${tag(id)}:${code}`);
      const r = rows.get(id)!;
      if (r.status === "opening" || r.status === "open") rows.set(id, { ...r, status: "failed" });
      return Promise.resolve();
    },
    credit: (id, pi, at, bonusAt) => {
      log.push(`credit${tag(id)}:${pi}:${at}:${bonusAt}`);
      const r = rows.get(id)!;
      const already = r.status === "paid";
      rows.set(id, { ...r, status: "paid", stripe_payment_intent_id: pi });
      return Promise.resolve(already ? "already_paid" : "credited");
    },
  };
  return { store, log, now: () => rows.get(initial.id)!, row: (id: string) => rows.get(id)! };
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

const ARGS = {
  purchaseId: PURCHASE,
  customer: "cus_guest",
  platformPm: "pm_platform123",
  currency: "mxn",
  placeId: "p",
  placeName: "Cuerno",
  consumerId: "c",
  voucher: "voucher_1000" as const,
  publishableKey: "pk_test_abc",
  nowMs: NOW,
};

Deno.test("voucher card: clone, create unconfirmed, store, confirm — keyed by the purchase; no fee; the Checkout's metadata; credited", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_1", status: "requires_confirmation" };
    return { id: "pi_1", status: "succeeded" };
  });
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(res.ok && "card" in res);
  assertEquals(res.purchase_id, PURCHASE);
  assertEquals(res.card, { status: "succeeded", payment_intent_id: "pi_1" });
  assertEquals(calls.map((c) => c.path), ["payment_methods", "payment_intents", "payment_intents/pi_1/confirm"]);
  assertEquals(calls.map((c) => c.opts?.idempotencyKey), [
    `vouchercard-clone:${PURCHASE}`,
    `vouchercard-pi:${PURCHASE}`,
    `vouchercard-confirm:${PURCHASE}`,
  ]);
  assert(calls.every((c) => c.opts?.stripeAccount === "acct_place"));
  assertEquals(calls[0].params, { customer: "cus_guest", payment_method: "pm_platform123" });
  const create = calls[1].params!;
  assertEquals(create.amount, 100000);
  assertEquals(create.payment_method, "pm_cloned");
  assertEquals(create.payment_method_types, ["card"]);
  assertEquals("application_fee_amount" in create, false);
  assertEquals("confirm" in create, false);
  assertEquals(create.metadata, {
    mesita_kind: "wallet_voucher",
    purchase_id: PURCHASE,
    place_id: "p",
    consumer_id: "c",
    voucher: "voucher_1000",
    amount_cents: "100000",
    bonus_cents: "15000",
  });
  assertEquals(calls[2].params, { use_stripe_sdk: true });
  // Stored before confirmed; credited once with the voucher's hour.
  // MESITA-5145: what was paid lands now, the bonus 3 hours later.
  assertEquals(s.log, ["openPi:pi_1", `credit:pi_1:${new Date(NOW).toISOString()}:${new Date(NOW + 10_800_000).toISOString()}`]);
});

Deno.test("voucher card: a decline cancels the PI and fails the row; nothing is credited", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_2", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "card_error", "card_declined", 402, "Your card was declined.");
    if (c.path.endsWith("/cancel")) return { id: "pi_2", status: "canceled" };
    return { id: "pi_2", status: "requires_payment_method", last_payment_error: { code: "card_declined", decline_code: "generic_decline" } };
  });
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(!res.ok);
  assertEquals(res.code, "card_declined");
  assertEquals(res.detail, { decline_code: "generic_decline" });
  assertEquals(s.log, ["openPi:pi_2", "release:card_declined:generic_decline"]);
  assertEquals(s.now().status, "failed");
  const cancel = calls.find((c) => c.path === "payment_intents/pi_2/cancel");
  assertEquals(cancel?.opts?.idempotencyKey, `vouchercard-cancel:${PURCHASE}:pi_2`);
});

Deno.test("voucher card: 3-D Secure hands Stripe.js the secret and the account; without a publishable key it cancels and releases", async () => {
  const answer = (c: Call) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_3", status: "requires_confirmation" };
    if (c.path.endsWith("/cancel")) return { id: "pi_3", status: "canceled" };
    return { id: "pi_3", status: "requires_action", client_secret: "pi_3_secret_x" };
  };
  const a = fakeStore(row());
  const ok = await runVoucherCard(a.store, fakeStripe(answer).stripe, ARGS);
  assert(ok.ok && "card" in ok);
  assertEquals(ok.card, { status: "requires_action", payment_intent_id: "pi_3", client_secret: "pi_3_secret_x", stripe_account: "acct_place", publishable_key: "pk_test_abc" });
  assertEquals(a.log, ["openPi:pi_3"]);

  const b = fakeStore(row());
  const no = await runVoucherCard(b.store, fakeStripe(answer).stripe, { ...ARGS, publishableKey: null });
  assert(!no.ok);
  assertEquals(no.code, "card_needs_auth");
  assertEquals(b.log, ["openPi:pi_3", "release:needs_auth_unavailable"]);
});

Deno.test("voucher card: a double tap (the same row again) only reads its PI: no second clone, PI or confirm", async () => {
  const s = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_4" }));
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_4", status: "succeeded" }));
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(res.ok && "card" in res);
  assertEquals(res.card.status, "succeeded");
  assertEquals(calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_4"]);

  const paid = fakeStore(row({ status: "paid", stripe_payment_intent_id: "pi_4" }));
  const none = fakeStripe(() => {
    throw new Error("no stripe call expected");
  });
  const again = await runVoucherCard(paid.store, none.stripe, ARGS);
  assert(again.ok);
  assertEquals(none.calls.length, 0);
});

// MESITA-5629 (money): the same tap again on a purchase under review. A
// `needs_review` row with `paid_at` null was never paid: the step answers
// processing, never succeeded, and only answers.
const noStripe = () =>
  fakeStripe(() => {
    throw new Error("no stripe call expected");
  });

Deno.test("replay under review: needs_review with paid_at null answers processing on the card path and the express path; nothing charged, credited or released", async () => {
  const card = fakeStore(row({ status: "needs_review", paid_at: null, stripe_payment_intent_id: "pi_r" }));
  const none = noStripe();
  const res = await runVoucherCard(card.store, none.stripe, ARGS);
  assert(res.ok && "card" in res);
  assertEquals(res.card, { status: "processing", payment_intent_id: "pi_r" });

  const express = fakeStore(row({ status: "needs_review", paid_at: null, stripe_payment_intent_id: "pi_r", pay_source: "express", pay_with: "apple_pay" }));
  const ex = await runVoucherCard(express.store, none.stripe, ARGS);
  assert(ex.ok && "express" in ex);
  assertEquals(ex.express, { status: "processing", payment_intent_id: "pi_r" });

  assertEquals(none.calls.length, 0);
  assertEquals([...card.log, ...express.log], []);
  assertEquals(card.now().status, "needs_review");
  assertEquals(express.now().status, "needs_review");
});

Deno.test("replay under review: two taps at once both answer processing and write nothing", async () => {
  const s = fakeStore(row({ status: "needs_review", stripe_payment_intent_id: "pi_r" }));
  const none = noStripe();
  const both = await Promise.all([runVoucherCard(s.store, none.stripe, ARGS), runVoucherCard(s.store, none.stripe, ARGS)]);
  for (const res of both) {
    assert(res.ok && "card" in res);
    assertEquals(res.card.status, "processing");
  }
  assertEquals(none.calls.length, 0);
  assertEquals(s.log, []);
  assertEquals(s.now().status, "needs_review");
});

Deno.test("replay: paid, refunded, partly refunded, and needs_review with paid_at set still answer succeeded, on both paths, with no Stripe call", async () => {
  const paidAt = new Date(NOW).toISOString();
  const none = noStripe();
  for (const status of ["paid", "refunded", "partly_refunded", "needs_review"]) {
    const s = fakeStore(row({ status, paid_at: paidAt, stripe_payment_intent_id: "pi_p" }));
    const res = await runVoucherCard(s.store, none.stripe, ARGS);
    assert(res.ok && "card" in res);
    assertEquals(res.card, { status: "succeeded", payment_intent_id: "pi_p" });
    assertEquals(s.log, []);
  }
  const e = fakeStore(row({ status: "needs_review", paid_at: paidAt, stripe_payment_intent_id: "pi_p", pay_source: "express", pay_with: "google_pay" }));
  const ex = await runVoucherCard(e.store, none.stripe, ARGS);
  assert(ex.ok && "express" in ex);
  assertEquals(ex.express, { status: "succeeded", payment_intent_id: "pi_p", pay_with: "google_pay" });
  assertEquals(none.calls.length, 0);
});

Deno.test("replay under review, basket: one row never paid makes the whole purchase processing, whatever the others say", async () => {
  const paidAt = new Date(NOW).toISOString();
  const follower = (id: string, over: Partial<PurchaseCardRow>) => row({ id, voucher: "voucher_200", amount_cents: 10000, bonus_cents: 1000, stripe_payment_intent_id: "pi_b", ...over });
  const none = noStripe();
  // The lead paid, a follower under review.
  const a = fakeStore(row({ status: "paid", paid_at: paidAt, stripe_payment_intent_id: "pi_b" }), [follower(F1, { status: "paid", paid_at: paidAt }), follower(F2, { status: "needs_review", paid_at: null })]);
  // The lead under review, a follower still open: no Stripe read either.
  const b = fakeStore(row({ status: "needs_review", paid_at: null, stripe_payment_intent_id: "pi_b" }), [follower(F1, { status: "open" })]);
  for (const s of [a, b]) {
    const res = await runVoucherCard(s.store, none.stripe, ARGS);
    assert(res.ok && "card" in res);
    assertEquals(res.card, { status: "processing", payment_intent_id: "pi_b" });
    assertEquals(s.log, []);
  }
  assertEquals(none.calls.length, 0);
});

Deno.test("replayStatus: the stored rows of one purchase, by the poll's rule", () => {
  assertEquals(replayStatus([{ status: "paid" }, { status: "refunded" }, { status: "partly_refunded" }]), "paid");
  assertEquals(replayStatus([{ status: "needs_review", paid_at: "2026-11-09T20:00:00Z" }]), "paid");
  assertEquals(replayStatus([{ status: "needs_review", paid_at: null }]), "processing");
  assertEquals(replayStatus([{ status: "needs_review" }]), "processing");
  assertEquals(replayStatus([{ status: "paid" }, { status: "needs_review", paid_at: null }]), "processing");
  assertEquals(replayStatus([{ status: "open" }]), null);
  assertEquals(replayStatus([{ status: "paid" }, { status: "open" }]), null);
  assertEquals(replayStatus([{ status: "paid" }, { status: "failed" }]), null);
});

Deno.test("voucher card: the twin request still talking to Stripe answers in_progress and never releases the row", async () => {
  const s = fakeStore(row());
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods") throw new StripeError(c.path, "idempotency_error", "idempotency_key_in_use", 409, "in use");
    return {};
  });
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(!res.ok);
  assertEquals(res.code, "in_progress");
  assertEquals(s.log, []);
});

Deno.test("voucher card: a PI the row cannot name is cancelled and the row released", async () => {
  const s = fakeStore(row());
  s.store.openPi = () => Promise.resolve(false);
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_5", status: "requires_confirmation" };
    return { id: "pi_5", status: "canceled" };
  });
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(!res.ok);
  assertEquals(res.code, "card_failed");
  assertEquals(calls.some((c) => c.path.endsWith("/confirm")), false);
  assertEquals(s.log, ["release:pi_write"]);
});

Deno.test("own card: a card on another customer, a missing card or no customer is refused", async () => {
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods/pm_mine") return { id: "pm_mine", customer: "cus_guest", type: "card" };
    if (c.path === "payment_methods/pm_theirs") return { id: "pm_theirs", customer: "cus_other", type: "card" };
    throw new StripeError(c.path, "invalid_request_error", "resource_missing", 404, "No such payment_method");
  });
  assertEquals(await ownCard(stripe, "cus_guest", "pm_mine"), true);
  assertEquals(await ownCard(stripe, "cus_guest", "pm_theirs"), false);
  assertEquals(await ownCard(stripe, "cus_guest", "pm_missing"), false);
  assertEquals(await ownCard(stripe, null, "pm_mine"), false);
});

// ── Settling by PaymentIntent (the cron and the Wallet read) ───────────────

const OPEN = { id: PURCHASE, stripe_account_id: "acct_place", stripe_payment_intent_id: "pi_6", available_at: null, bonus_available_at: null };

Deno.test("settle by PI: succeeded credits once; canceled fails the row", async () => {
  const s = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_6" }));
  const ok = fakeStripe(() => ({ id: "pi_6", status: "succeeded", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE } }));
  assertEquals(await settlePurchaseByPaymentIntent(s.store, ok.stripe, { ...OPEN, created_at: new Date(NOW).toISOString() }, NOW), "credited");
  assertEquals(await settlePurchaseByPaymentIntent(s.store, ok.stripe, { ...OPEN, created_at: new Date(NOW).toISOString() }, NOW), "already_paid");

  const c = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_6" }));
  const gone = fakeStripe(() => ({ id: "pi_6", status: "canceled" }));
  assertEquals(await settlePurchaseByPaymentIntent(c.store, gone.stripe, { ...OPEN, created_at: new Date(NOW).toISOString() }, NOW), "expired");
  assertEquals(c.log, ["release:pi_canceled"]);
});

Deno.test("settle by PI: unfinished waits ten minutes, then cancels FIRST; a PI that succeeded meanwhile is credited, never failed", async () => {
  const fresh = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_7" }));
  const waiting = fakeStripe(() => ({ id: "pi_7", status: "requires_action" }));
  assertEquals(await settlePurchaseByPaymentIntent(fresh.store, waiting.stripe, { ...OPEN, stripe_payment_intent_id: "pi_7", created_at: new Date(NOW - 60_000).toISOString() }, NOW), "pending");
  assertEquals(waiting.calls.length, 1);

  const stale = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_7" }));
  const cancels = fakeStripe((c) => c.path.endsWith("/cancel") ? { id: "pi_7", status: "canceled" } : { id: "pi_7", status: "requires_action" });
  assertEquals(await settlePurchaseByPaymentIntent(stale.store, cancels.stripe, { ...OPEN, stripe_payment_intent_id: "pi_7", created_at: new Date(NOW - 11 * 60_000).toISOString() }, NOW), "expired");
  assertEquals(cancels.calls.map((c) => c.path), ["payment_intents/pi_7", "payment_intents/pi_7/cancel"]);
  assertEquals(cancels.calls[1].opts?.idempotencyKey, `vouchercard-cancel:${PURCHASE}:pi_7`);
  assertEquals(stale.log, ["release:pi_canceled"]);

  const raced = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_7" }));
  let reads = 0;
  const won = fakeStripe((c) => {
    if (c.path.endsWith("/cancel")) throw new StripeError(c.path, "invalid_request_error", "payment_intent_unexpected_state", 400, "succeeded");
    reads += 1;
    return { id: "pi_7", status: reads === 1 ? "requires_action" : "succeeded" };
  });
  assertEquals(await settlePurchaseByPaymentIntent(raced.store, won.stripe, { ...OPEN, stripe_payment_intent_id: "pi_7", created_at: new Date(NOW - 11 * 60_000).toISOString() }, NOW), "credited");
  assertEquals(raced.log, ["credit:pi_7:null:null"]);
});

Deno.test("settle by PI: a PI whose metadata names another purchase is a mismatch, nothing written", async () => {
  const s = fakeStore(row({ status: "open", stripe_payment_intent_id: "pi_8" }));
  const other = fakeStripe(() => ({ id: "pi_8", status: "succeeded", metadata: { purchase_id: "someone-else" } }));
  assertEquals(await settlePurchaseByPaymentIntent(s.store, other.stripe, { ...OPEN, stripe_payment_intent_id: "pi_8", created_at: new Date(NOW).toISOString() }, NOW), "mismatch");
  assertEquals(s.log, []);
});

// ── A basket (MESITA-3841): several rows, one PaymentIntent ────────────────

const F1 = "33333333-3333-4333-8333-333333333333";
const F2 = "44444444-4444-4444-8444-444444444444";
/** 1× Medium (the lead) + 2× Small: three rows (MESITA-5134 prices). */
function basket(status = "opening", pi: string | null = null) {
  return fakeStore(row({ status, stripe_payment_intent_id: pi }), [
    row({ id: F1, voucher: "voucher_200", amount_cents: 10000, bonus_cents: 1000, status, stripe_payment_intent_id: pi }),
    row({ id: F2, voucher: "voucher_200", amount_cents: 10000, bonus_cents: 1000, status, stripe_payment_intent_id: pi }),
  ]);
}

Deno.test("basket: three rows, ONE PaymentIntent for the sum, stored on every row; succeeded credits all three", async () => {
  const s = basket();
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_b", status: "requires_confirmation" };
    return { id: "pi_b", status: "succeeded" };
  });
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(res.ok);
  assertEquals(res.purchase_id, PURCHASE);
  assertEquals(calls.map((c) => c.path), ["payment_methods", "payment_intents", "payment_intents/pi_b/confirm"]);
  const create = calls[1].params!;
  assertEquals(create.amount, 120000);
  // No Big in it: no 3-D Secure asked (MESITA-5134).
  assertEquals("payment_method_options" in create, false);
  const meta = create.metadata as Record<string, string>;
  assertEquals(meta.purchase_id, PURCHASE);
  assertEquals(meta.basket, "3");
  assertEquals(meta.amount_cents, "120000");
  assertEquals(meta.bonus_cents, "17000");
  assertEquals(meta.basket_items, "voucher_1000x1,voucher_200x2");
  const both = `${new Date(NOW).toISOString()}:${new Date(NOW + 10_800_000).toISOString()}`;
  assertEquals(s.log, ["openPi:pi_b", `credit:pi_b:${both}`, `credit@${F1}:pi_b:${both}`, `credit@${F2}:pi_b:${both}`]);
  assertEquals([s.row(PURCHASE), s.row(F1), s.row(F2)].map((r) => [r.status, r.stripe_payment_intent_id]), [
    ["paid", "pi_b"],
    ["paid", "pi_b"],
    ["paid", "pi_b"],
  ]);
});

Deno.test("basket: a decline releases all three rows; nothing is credited", async () => {
  const s = basket();
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_d", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "card_error", "card_declined", 402, "declined");
    if (c.path.endsWith("/cancel")) return { id: "pi_d", status: "canceled" };
    return { id: "pi_d", status: "requires_payment_method", last_payment_error: { decline_code: "generic_decline" } };
  });
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(!res.ok);
  assertEquals(res.code, "card_declined");
  assertEquals(s.log.filter((l) => l.startsWith("credit")), []);
  assertEquals([s.row(PURCHASE), s.row(F1), s.row(F2)].map((r) => r.status), ["failed", "failed", "failed"]);
});

Deno.test("basket: the same tap again on a canceled PI releases all three rows", async () => {
  const s = basket("open", "pi_c");
  const { stripe } = fakeStripe(() => ({ id: "pi_c", status: "canceled" }));
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(!res.ok);
  assertEquals(s.log, ["release:pi_canceled", `release@${F1}:pi_canceled`, `release@${F2}:pi_canceled`]);
});

Deno.test("basket: a follower the cron failed closes the whole basket before any Stripe call", async () => {
  const s = fakeStore(row(), [row({ id: F1, voucher: "voucher_200", amount_cents: 20000, status: "failed" })]);
  const none = fakeStripe(() => {
    throw new Error("no stripe call expected");
  });
  const res = await runVoucherCard(s.store, none.stripe, ARGS);
  assert(!res.ok);
  assertEquals(res.code, "closed");
  assertEquals(none.calls.length, 0);
  assertEquals(s.row(PURCHASE).status, "failed");
});

Deno.test("settle by PI: a follower whose PI names its lead settles itself, never a mismatch", async () => {
  const s = basket("open", "pi_s");
  const ok = fakeStripe(() => ({ id: "pi_s", status: "succeeded", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE, basket: "3" } }));
  // The cron and the Wallet read pass no basket_lead_id: the row is read.
  const follower = { id: F1, stripe_account_id: "acct_place", stripe_payment_intent_id: "pi_s", available_at: null, bonus_available_at: null, created_at: new Date(NOW).toISOString() };
  assertEquals(await settlePurchaseByPaymentIntent(s.store, ok.stripe, follower, NOW), "credited");
  assertEquals(s.log, [`credit@${F1}:pi_s:null:null`]);

  const gone = basket("open", "pi_s");
  const canceled = fakeStripe(() => ({ id: "pi_s", status: "canceled", metadata: { purchase_id: PURCHASE } }));
  assertEquals(await settlePurchaseByPaymentIntent(gone.store, canceled.stripe, { ...follower, id: F2 }, NOW), "expired");
  assertEquals(gone.log, [`release@${F2}:pi_canceled`]);
});

// MESITA-4065: no Stripe page. A buy without a saved card is refused before
// any row or Stripe call; an old bundle's return_url changes nothing.
Deno.test("voucherBuyGate: no card answers 409 card_required", () => {
  for (const body of [{}, { card_pm_id: null }, { card_pm_id: "" }, { return_url: "https://mesita.ai/place/x" }]) {
    const r = voucherBuyGate(body);
    assertEquals(r.ok, false);
    if (!r.ok) {
      assertEquals(r.status, 409);
      assertEquals(r.code, "card_required");
    }
  }
});

Deno.test("voucherBuyGate: a malformed card id is not the guest's card", () => {
  const r = voucherBuyGate({ card_pm_id: "tok_visa" });
  assertEquals(r.ok, false);
  if (!r.ok) assertEquals(r.code, "card_not_found");
});

Deno.test("voucherBuyGate: a saved card passes, return_url ignored", () => {
  assertEquals(voucherBuyGate({ card_pm_id: "pm_1AbCdEfGh", return_url: "https://mesita.ai/x" }), { ok: true, cardPmId: "pm_1AbCdEfGh" });
});

// MESITA-5134: a basket with a Big asks the bank for 3-D Secure, on the
// saved-card path and the express path alike. MESITA-8092: so does a basket
// with no Big whose total reaches Big's price (five Smalls and five Mediums
// are MX$3,500); any smaller basket does not.
Deno.test("3-D Secure: a basket with a Big, or one whose total reaches Big's price, asks for it on its PaymentIntent; a smaller one does not", async () => {
  const ASK = { payment_method_options: { card: { request_three_d_secure: "any" as const } } };
  assertEquals(threeDSecureFor(["voucher_5000"]), ASK);
  assertEquals(threeDSecureFor(["voucher_200", "voucher_5000"]), ASK);
  assertEquals(threeDSecureFor(["voucher_1000", "voucher_200"]), {});
  // By total: Big's price is the line; exactly Big's price asks.
  const at = (totalCents: number) => threeDSecureFor(["voucher_1000", "voucher_200"], { totalCents, bigPriceCents: 2_000_00 });
  assertEquals(at(700_00), {});
  assertEquals(at(1_999_99), {});
  assertEquals(at(2_000_00), ASK);
  assertEquals(at(3_500_00), ASK);
  // No known Big price never switches the ask off for a Big, and never invents one.
  assertEquals(threeDSecureFor(["voucher_5000"], { totalCents: 1, bigPriceCents: null }), ASK);
  assertEquals(threeDSecureFor(["voucher_200"], { totalCents: 9_999_99, bigPriceCents: null }), {});
  assertEquals(threeDSecureFor(["voucher_200"], { totalCents: 9_999_99, bigPriceCents: 0 }), {});

  // Four Mediums are MX$2,000: the PaymentIntent asks, with no Big in the basket.
  const medium = (n: number) => row({ id: `00000000-0000-4000-8000-00000000m80${n}`, voucher: "voucher_1000", amount_cents: 50_000, bonus_cents: 5_000 });
  const mediums = fakeStore(row({ voucher: "voucher_1000", amount_cents: 50_000, bonus_cents: 5_000 }), [medium(1), medium(2), medium(3)]);
  const four = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_m", status: "requires_confirmation" };
    return { id: "pi_m", status: "requires_action", client_secret: "pi_m_secret" };
  });
  await runVoucherCard(mediums.store, four.stripe, { ...ARGS, voucher: "voucher_1000", bigPriceCents: 200_000 });
  const fourCreate = four.calls.find((c) => c.path === "payment_intents")!.params!;
  assertEquals([fourCreate.amount, fourCreate.payment_method_options], [200_000, ASK.payment_method_options]);
  // The Big price the buy door did not pass (a replay) is the code's own: still asked.
  const replayed = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_r", status: "requires_confirmation" };
    return { id: "pi_r", status: "requires_action", client_secret: "pi_r_secret" };
  });
  await runVoucherCard(fakeStore(row({ voucher: "voucher_1000", amount_cents: 50_000, bonus_cents: 5_000 }), [medium(1), medium(2), medium(3)]).store, replayed.stripe, { ...ARGS, voucher: "voucher_1000" });
  assertEquals(replayed.calls.find((c) => c.path === "payment_intents")!.params!.payment_method_options, ASK.payment_method_options);
  // Three are MX$1,500: no ask.
  const three = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_m3", status: "requires_confirmation" };
    return { id: "pi_m3", status: "succeeded" };
  });
  await runVoucherCard(fakeStore(row({ voucher: "voucher_1000", amount_cents: 50_000, bonus_cents: 5_000 }), [medium(1), medium(2)]).store, three.stripe, { ...ARGS, voucher: "voucher_1000", bigPriceCents: 200_000 });
  const threeCreate = three.calls.find((c) => c.path === "payment_intents")!.params!;
  assertEquals([threeCreate.amount, "payment_method_options" in threeCreate], [150_000, false]);

  const big = fakeStore(row({ voucher: "voucher_5000", amount_cents: 1_000_000, bonus_cents: 500_000 }));
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_big", status: "requires_confirmation" };
    return { id: "pi_big", status: "requires_action", client_secret: "pi_big_secret" };
  });
  await runVoucherCard(big.store, stripe, { ...ARGS, voucher: "voucher_5000" });
  const create = calls.find((c) => c.path === "payment_intents")!.params!;
  assertEquals(create.payment_method_options, { card: { request_three_d_secure: "any" } });
  assertEquals(create.amount, 1_000_000);

  const small = fakeStore(row({ voucher: "voucher_200", amount_cents: 10000, bonus_cents: 1000 }));
  const plain = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_s", status: "requires_confirmation" };
    return { id: "pi_s", status: "succeeded" };
  });
  await runVoucherCard(small.store, plain.stripe, { ...ARGS, voucher: "voucher_200" });
  assertEquals("payment_method_options" in plain.calls.find((c) => c.path === "payment_intents")!.params!, false);
});

// MESITA-8140 (money): app.mesita.ai pays with a saved card from a browser.
Deno.test("a buy from the browser: a Small on a saved card asks the bank for 3-D Secure; the phone's does not; a wrong `browser` never buys", async () => {
  const askOf = async (browser?: boolean) => {
    const { stripe, calls } = fakeStripe((c) => {
      if (c.path === "payment_methods") return { id: "pm_cloned" };
      if (c.path === "payment_intents") return { id: "pi_b", status: "requires_confirmation" };
      return { id: "pi_b", status: "requires_action", client_secret: "pi_b_secret" };
    });
    await runVoucherCard(fakeStore(row({ voucher: "voucher_200", amount_cents: 20_000, bonus_cents: 1_000 })).store, stripe, { ...ARGS, voucher: "voucher_200", browser });
    return calls.find((c) => c.path === "payment_intents")!.params!.payment_method_options;
  };
  assertEquals(await askOf(true), { card: { request_three_d_secure: "any" } });
  assertEquals(await askOf(), undefined);
  assertEquals(browserGate({}), { ok: true, browser: false });
  assertEquals(browserGate({ browser: true, card_pm_id: "pm_1AbCdEfGh" }), { ok: true, browser: true });
  for (const body of [{ browser: "true" }, { browser: false }, { browser: true, channel: "web" }, { browser: true, express: true }]) {
    assertEquals(browserGate(body).ok, false, JSON.stringify(body));
  }
});

// MESITA-7978 (money): the cancel of a purchase that cannot go on, as Stripe
// and the logs see it.
Deno.test("voucher card: a decline cancels on the place's account, keyed by the purchase; a cancel Stripe refuses is logged, never thrown", async () => {
  const s = fakeStore(row());
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_2", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "card_error", "card_declined", 402, "Your card was declined.");
    if (c.path.endsWith("/cancel")) throw new StripeError(c.path, "api_error", "", 503, "down");
    return { id: "pi_2", status: "requires_payment_method", last_payment_error: { code: "card_declined", decline_code: "generic_decline" } };
  });
  const logged: unknown[][] = [];
  const real = console.error;
  console.error = (...a: unknown[]) => void logged.push(a);
  let res;
  try {
    res = await runVoucherCard(s.store, stripe, ARGS);
  } finally {
    console.error = real;
  }
  assert(!res.ok);
  assertEquals(res.code, "card_declined");
  assertEquals(s.now().status, "failed");
  assertEquals(calls.filter((c) => c.path.endsWith("/cancel")), [{
    method: "POST",
    path: "payment_intents/pi_2/cancel",
    params: {},
    opts: { stripeAccount: "acct_place", idempotencyKey: `vouchercard-cancel:${PURCHASE}:pi_2` },
  }]);
  assertEquals(logged.filter((l) => String(l[0]).includes("cancel_failed")), [
    ["[voucher-card] cancel_failed", `{"purchase_id":"${PURCHASE}","code":"api_error"}`],
  ]);
});

// MESITA-8078 (money, auth): a purchase started on the web. The card is typed
// into Stripe's form in the browser, so the server opens one PaymentIntent it
// never confirms, with no saved card, always behind the bank's 3-D Secure;
// and one purchase is not a way to try card after card.
const WEB_ROW = { voucher: "voucher_200", amount_cents: 20000, bonus_cents: 1000, pay_source: "express", channel: "web" };
const WEB_ARGS = { ...ARGS, customer: undefined, platformPm: undefined, voucher: "voucher_200" as const };

Deno.test("web buy body: channel is web or absent; web sends no saved card, no express, no origin, and only Small", () => {
  const small = ["voucher_200"];
  assertEquals(channelGate({}, ["voucher_5000"]), { ok: true, channel: null });
  assertEquals(channelGate({ channel: "web" }, small), { ok: true, channel: "web" });
  const field = (body: Record<string, unknown>, v = small) => {
    const r = channelGate(body, v);
    return r.ok ? null : `${r.status}:${r.field}`;
  };
  assertEquals(field({ channel: "WEB" }), "400:channel");
  assertEquals(field({ channel: "app" }), "400:channel");
  assertEquals(field({ channel: "web", card_pm_id: "pm_1" }), "400:card_pm_id");
  assertEquals(field({ channel: "web", express: true }), "400:express");
  assertEquals(field({ channel: "web", express: false }), "400:express");
  assertEquals(field({ channel: "web", origin: "pay_bill" }), "400:origin");
  assertEquals(field({ channel: "web" }, ["voucher_200", "voucher_5000"]), "400:items");
  assertEquals(field({ channel: "web" }, ["special_small"]), "400:items");
});

Deno.test("web buy: one PaymentIntent, card only, never confirmed by the server, no saved card, 3-D Secure asked even for a Small", async () => {
  const s = fakeStore(row(WEB_ROW));
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_w", status: "requires_payment_method", client_secret: "pi_w_secret", amount: 20000 }));
  const res = await runVoucherCard(s.store, stripe, WEB_ARGS);
  assert(res.ok && "express" in res);
  assertEquals(res.express.status, "requires_payment_method");
  assertEquals(calls.map((c) => `${c.method} ${c.path}`), ["POST payment_intents"]);
  const create = calls[0].params!;
  assertEquals(create.payment_method_types, ["card"]);
  assertEquals(create.payment_method_options, { card: { request_three_d_secure: "any" } });
  for (const k of ["payment_method", "confirm", "customer", "setup_future_usage"]) assertEquals(k in create, false, k);
  const meta = create.metadata as Record<string, unknown>;
  assertEquals([meta.mesita_channel, meta.mesita_pay_with], ["web", "card"]);
  assertEquals(calls[0].opts?.stripeAccount, "acct_place");
  assertEquals(s.now().status, "open");
});

const declined = (charges: number, cancel: () => Record<string, unknown>) =>
  fakeStripe((c) => {
    if (c.path === "charges") return { data: Array.from({ length: charges }, () => ({ status: "failed" })) };
    if (c.path.endsWith("/cancel")) return cancel();
    return { id: "pi_w", status: "requires_payment_method", client_secret: "pi_w_secret", amount: 20000, last_payment_error: { code: "card_declined", decline_code: "generic_decline" } };
  });

Deno.test("web buy: a card declined twice may try again; the third decline cancels the purchase and frees its rows", async () => {
  const two = fakeStore(row({ ...WEB_ROW, status: "open", stripe_payment_intent_id: "pi_w" }));
  const a = declined(2, () => ({ id: "pi_w", status: "canceled" }));
  const again = await runVoucherCard(two.store, a.stripe, WEB_ARGS);
  assert(again.ok && "express" in again);
  assertEquals(again.express.status, "requires_payment_method");
  assertEquals(a.calls.some((c) => c.path.endsWith("/cancel")), false);
  assertEquals(two.now().status, "open");

  const three = fakeStore(row({ ...WEB_ROW, status: "open", stripe_payment_intent_id: "pi_w" }));
  const b = declined(3, () => ({ id: "pi_w", status: "canceled" }));
  const stop = await runVoucherCard(three.store, b.stripe, WEB_ARGS);
  assert(!stop.ok);
  assertEquals([stop.status, stop.code], [409, "closed"]);
  assertEquals(b.calls.filter((c) => c.path.endsWith("/cancel")).length, 1);
  assertEquals(three.now().status, "failed");
  assertEquals(three.log, ["release:web_declines"]);
});

Deno.test("web buy: a charge that went through while the third decline was being cancelled is credited, never failed", async () => {
  const s = fakeStore(row({ ...WEB_ROW, status: "open", stripe_payment_intent_id: "pi_w" }));
  const { stripe } = declined(3, () => ({ id: "pi_w", status: "succeeded" }));
  const res = await runVoucherCard(s.store, stripe, WEB_ARGS);
  assert(res.ok && "express" in res);
  assertEquals(res.express, { status: "succeeded", payment_intent_id: "pi_w", pay_with: "card" });
  assertEquals(s.now().status, "paid");
});

Deno.test("web buy: the decline limit is the web's alone; a wallet purchase is never counted or cancelled by it", async () => {
  const s = fakeStore(row({ ...WEB_ROW, channel: null, pay_with: "express", status: "open", stripe_payment_intent_id: "pi_w" }));
  const { stripe, calls } = declined(9, () => ({ id: "pi_w", status: "canceled" }));
  const res = await runVoucherCard(s.store, stripe, WEB_ARGS);
  assert(res.ok && "express" in res);
  assertEquals(calls.some((c) => c.path === "charges" || c.path.endsWith("/cancel")), false);
  assertEquals("payment_method_options" in ((await (async () => {
    const fresh = fakeStore(row({ ...WEB_ROW, channel: null, pay_with: "express" }));
    const f = fakeStripe(() => ({ id: "pi_x", status: "requires_payment_method", client_secret: "x" }));
    await runVoucherCard(fresh.store, f.stripe, WEB_ARGS);
    return f.calls[0].params!;
  })())), false);
});
