// MESITA-5145 (money): the Pay Bill offer's Prepay status and the guest's
// "Pay by card instead". The cancel goes to Stripe FIRST; "already
// succeeded" is credited (both times) and answers credited, never a second
// charge for the bill.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { cancelPurchase, intentStatus, purchaseStatus, purchaseTicketStatus, storedPurchaseStatus, storedStatus } from "./voucher-purchase.ts";
import { replayStatus } from "./voucher-card-gates.ts";
import { STORED_STATUSES } from "../tickets/catalog.ts";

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
  assertEquals(["paid", "refunded", "partly_refunded", "failed", "expired", "open", "opening"].map((status) => storedStatus({ status })), [
    "paid", "paid", "paid", "failed", "expired", null, null,
  ]);
  // MESITA-5611: under review is paid only once it was paid.
  assertEquals(storedStatus({ status: "needs_review", paid_at: PAID_AT }), "paid");
  assertEquals(storedStatus({ status: "needs_review", paid_at: null }), "processing");
  assertEquals(storedStatus({ status: "needs_review" }), "processing");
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

Deno.test("get-voucher-purchase: a Stripe read that fails answers processing and writes nothing (MESITA-5848)", async () => {
  for (const err of [
    new Error("fetch failed"),
    new StripeError("payment_intents/pi_1", "api_error", "", 500, "Stripe is down"),
  ]) {
    const s = fakeStore(row());
    const { stripe, calls } = fakeStripe(() => {
      throw err;
    });
    assertEquals(await purchaseStatus(s.store, stripe, row(), NOW), "processing");
    assertEquals(calls, ["GET payment_intents/pi_1 acct_place"]);
    assertEquals(s.log, [], "no credit and no release on a failed read");
  }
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

// MESITA-5611 (money): a purchase the settle gave up on was never paid. The
// poll says processing, as the catalog does, and moves nothing.
Deno.test("get-voucher-purchase: under review and never paid reads processing, never paid; no Stripe call, no credit, no release", async () => {
  const review = row({ status: "needs_review", paid_at: null });
  const s = fakeStore(review);
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_1", status: "succeeded" }));
  // Two polls at once (two tabs, or the 5-second poll over a slow one): the same word, nothing written.
  const answers = await Promise.all([purchaseStatus(s.store, stripe, review, NOW), purchaseStatus(s.store, stripe, review, NOW)]);
  assertEquals(answers, ["processing", "processing"]);
  assertEquals(calls, []);
  assertEquals(s.log, []);
  assertEquals(purchaseTicketStatus("processing", { status: "needs_review", paid_at: null }, null, NOW), "processing");
  // The stored-row read failed: the fallback agrees too.
  assertEquals(purchaseTicketStatus("processing", null, null, NOW), "processing");
  // Under review after it was paid (a refund the credit could not cover) is still paid.
  const refunded = row({ status: "needs_review", paid_at: PAID_AT });
  assertEquals(await purchaseStatus(fakeStore(refunded).store, stripe, refunded, NOW), "paid");
  assertEquals(calls, []);
});

Deno.test("get-voucher-purchase: the poll's word and the catalog's status never contradict, for every stored status", async () => {
  const agrees: Record<string, readonly string[]> = {
    paid: ["paid_bonus_pending", "completed", "disputed", "refunded"],
    processing: ["processing"],
    requires_action: ["processing"],
    failed: ["failed"],
    expired: ["failed"],
  };
  for (const status of STORED_STATUSES.voucher) {
    for (const paid_at of [null, PAID_AT]) {
      // No PaymentIntent: an open row answers from the row alone.
      const r = row({ status, paid_at, stripe_payment_intent_id: null });
      const poll = await purchaseStatus(fakeStore(r).store, fakeStripe(() => ({})).stripe, r, NOW);
      const ticket = purchaseTicketStatus(poll, { status, paid_at }, null, NOW);
      assert(agrees[poll].includes(ticket), `${status} paid_at=${paid_at}: poll ${poll}, ticket ${ticket}`);
    }
  }
});

Deno.test("cancel-voucher: under review and never paid is in_progress, neither credited nor released", async () => {
  const review = row({ status: "needs_review", paid_at: null });
  const s = fakeStore(review);
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_1", status: "succeeded" }));
  assertEquals(await Promise.all([cancelPurchase(s.store, stripe, review, NOW), cancelPurchase(s.store, stripe, review, NOW)]), [
    { result: "in_progress" },
    { result: "in_progress" },
  ]);
  assertEquals(calls, []);
  assertEquals(s.log, []);
  // Paid, then under review: the credit stands, as before.
  const paid = row({ status: "needs_review", paid_at: PAID_AT });
  assertEquals(await cancelPurchase(fakeStore(paid).store, stripe, paid, NOW), { result: "credited" });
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
  // MESITA-5643: the bank ruled against a purchase still stored paid: never Completed or Paid, bonus pending.
  assertEquals(purchaseTicketStatus("paid", { ...paid, dispute_status: "lost" }, BONUS_AT, NOW), "disputed");
  assertEquals(purchaseTicketStatus("paid", { ...paid, dispute_status: "lost" }, null, NOW), "disputed");
  assertEquals(purchaseTicketStatus("paid", { status: "needs_review", paid_at: PAID_AT, dispute_status: "needs_response" }, null, NOW), "disputed");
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

// MESITA-5645 (money): a basket is one purchase with one answer. The poll and
// the cancel read EVERY row by the replay's rule, so an open lead with a
// follower under review that was never paid is processing on every door, and
// nothing is read at Stripe, credited or released.
const F1 = "44444444-4444-4444-8444-444444444444";
const F2 = "55555555-5555-4555-8555-555555555555";
const follower = (id: string, over: Partial<PurchaseCardRow> = {}) => row({ id, voucher: "voucher_200", amount_cents: 10000, bonus_cents: 1000, ...over });

function basketStore(lead: PurchaseCardRow, followers: PurchaseCardRow[]) {
  const log: string[] = [];
  const store: PurchaseStore = {
    read: () => Promise.resolve({ ...lead }),
    followers: () => Promise.resolve(followers.map((f) => ({ ...f }))),
    openPi: () => Promise.resolve(false),
    release: (id, code) => {
      log.push(`release:${id}:${code}`);
      return Promise.resolve();
    },
    credit: (id, pi) => {
      log.push(`credit:${id}:${pi}`);
      return Promise.resolve("credited");
    },
  };
  return { store, log };
}

Deno.test("basket poll: an open lead with a follower under review and never paid reads processing, as the replay does; no Stripe call, no credit, no release", async () => {
  const lead = row();
  const rest = [follower(F1, { status: "open" }), follower(F2, { status: "needs_review", paid_at: null })];
  const s = basketStore(lead, rest);
  // Stripe would say succeeded: the poll must not ask it.
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_1", status: "succeeded" }));
  // Two polls and a cancel at once (two tabs, and "Pay by card instead").
  const [a, b, c] = await Promise.all([
    purchaseStatus(s.store, stripe, lead, NOW),
    purchaseStatus(s.store, stripe, lead, NOW),
    cancelPurchase(s.store, stripe, lead, NOW),
  ]);
  assertEquals([a, b], ["processing", "processing"]);
  assertEquals(c, { result: "in_progress" });
  assertEquals(calls, []);
  assertEquals(s.log, []);
  // The replay's own word for the same rows (voucher-card-gates.ts, MESITA-5629).
  assertEquals(replayStatus([lead, ...rest]), "processing");
  assertEquals(storedPurchaseStatus([lead, ...rest]), "processing");
});

Deno.test("basket poll: a paid lead with a follower under review and never paid reads processing, never paid", async () => {
  const lead = row({ status: "paid", paid_at: PAID_AT });
  const s = basketStore(lead, [follower(F1, { status: "paid", paid_at: PAID_AT }), follower(F2, { status: "needs_review", paid_at: null })]);
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_1", status: "succeeded" }));
  assertEquals(await purchaseStatus(s.store, stripe, lead, NOW), "processing");
  assertEquals(await cancelPurchase(s.store, stripe, lead, NOW), { result: "in_progress" });
  assertEquals(calls, []);
  assertEquals(s.log, []);
});

Deno.test("basket poll: a paid basket still reads paid with no Stripe call; an open one is read at Stripe and every row credited or released", async () => {
  const paidLead = row({ status: "paid", paid_at: PAID_AT });
  const paid = basketStore(paidLead, [follower(F1, { status: "paid", paid_at: PAID_AT }), follower(F2, { status: "needs_review", paid_at: PAID_AT })]);
  const none = fakeStripe(() => ({}));
  assertEquals(await purchaseStatus(paid.store, none.stripe, paidLead, NOW), "paid");
  assertEquals(none.calls, []);
  assertEquals(paid.log, []);

  const open = basketStore(row(), [follower(F1), follower(F2)]);
  assertEquals(await purchaseStatus(open.store, fakeStripe(() => ({ status: "succeeded" })).stripe, row(), NOW), "paid");
  assertEquals(open.log, [`credit:${ID}:pi_1`, `credit:${F1}:pi_1`, `credit:${F2}:pi_1`]);
  const gone = basketStore(row(), [follower(F1)]);
  assertEquals(await purchaseStatus(gone.store, fakeStripe(() => ({ status: "canceled" })).stripe, row(), NOW), "failed");
  assertEquals(gone.log, [`release:${ID}:pi_canceled`, `release:${F1}:pi_canceled`]);

  // A paid lead with a follower still open (a credit cut short): Stripe
  // decides, and a succeeded PaymentIntent credits the rows, as the replay does.
  const half = basketStore(paidLead, [follower(F1, { status: "open" })]);
  const st = fakeStripe(() => ({ status: "succeeded" }));
  assertEquals(await purchaseStatus(half.store, st.stripe, paidLead, NOW), "paid");
  assertEquals(st.calls, ["GET payment_intents/pi_1 acct_place"]);
  assertEquals(half.log, [`credit:${ID}:pi_1`, `credit:${F1}:pi_1`]);
});

Deno.test("storedPurchaseStatus and replayStatus never disagree: processing and paid are the same rows on both", () => {
  const states = [
    { status: "opening" }, { status: "open" }, { status: "paid", paid_at: PAID_AT }, { status: "refunded", paid_at: PAID_AT },
    { status: "needs_review", paid_at: null }, { status: "needs_review", paid_at: PAID_AT }, { status: "failed" }, { status: "expired" },
  ];
  for (const lead of states) {
    for (const f of [null, ...states]) {
      const rows = f ? [lead, f] : [lead];
      const replay = replayStatus(rows);
      const poll = storedPurchaseStatus(rows);
      const where = JSON.stringify(rows);
      // The replay's two stored answers are the poll's.
      if (replay) assertEquals(poll, replay, where);
      // And the poll never says processing where the replay does not.
      if (poll === "processing") assertEquals(replay, "processing", where);
    }
  }
  assertEquals(storedPurchaseStatus([]), null);
});
