// MESITA-3305 — the settle cron's bounds: a 60-row fixture drains in two
// ticks, nothing starts past the deadline, the 49th tick gives up, a
// Stripe 404 gives up at once, a stale `opening` row is failed, and the
// config overrides the defaults.

import { assertEquals } from "jsr:@std/assert@1";
import { type BatchRow, REVIEW_LOOKBACK_MS, type ReviewRow, runSettleTick, SETTLE_DEFAULTS, settleConfigFrom, settleReviewRow, settleRow } from "./settle-cron.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";

const T0 = Date.parse("2026-11-08T12:00:00Z");

function row(i: number, over: Partial<BatchRow> = {}): BatchRow {
  return {
    kind: i % 2 === 0 ? "payment" : "purchase",
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    consumer_id: "c",
    place_id: "p",
    // A bill's payment may name a Checkout session; a voucher purchase never
    // does (MESITA-4065, MESITA-7962): it is paid by PaymentIntent pi_<i>.
    stripe_checkout_session_id: i % 2 === 0 ? `cs_${i}` : null,
    stripe_account_id: "acct_place",
    created_at: new Date(T0 - 60_000).toISOString(),
    expires_at: null,
    settle_tries: 1,
    status: "open",
    voucher: i % 2 === 0 ? null : "voucher_200",
    livemode: false,
    ...over,
  };
}

/** Stripe says paid: a payment's Checkout session cs_<i>, a purchase's
 *  PaymentIntent pi_<i> (carrying the fee, so the settle reads no fee row). */
const paidStripe: StripeCall = (_m, path) => {
  const last = path.split("/").pop() ?? "";
  if (path.startsWith("payment_intents/")) {
    const idx = Number(last.replace("pi_", ""));
    return Promise.resolve({ id: last, status: "succeeded", application_fee_amount: 1000, metadata: { purchase_id: row(idx).id } });
  }
  const idx = Number(last.replace("cs_", ""));
  return Promise.resolve({ metadata: { payment_id: row(idx).id }, payment_status: "paid", payment_intent: `pi_${idx}` });
};

/** The fake's table answer for the tick: a purchase row names its
 *  PaymentIntent pi_<i> (the cron's one read before it settles); every other
 *  read is empty. */
const tickTable = (op: FakeOp): FakeResult => {
  if (op.table === "wallet_purchases" && op.kind === "select" && typeof op.filters.id === "string") {
    return { data: { stripe_payment_intent_id: `pi_${Number(op.filters.id.slice(-12))}` } };
  }
  return { data: null, count: 0 };
};

Deno.test("config: defaults stand in for a missing or bad key; a valid key overrides", () => {
  assertEquals(settleConfigFrom(null), SETTLE_DEFAULTS);
  assertEquals(settleConfigFrom({ buying_paused: true, settle_rows: "many", settle_concurrency: 0 }), SETTLE_DEFAULTS);
  assertEquals(settleConfigFrom({ settle_rows: 10, settle_deadline_ms: 1000 }), { ...SETTLE_DEFAULTS, settle_rows: 10, settle_deadline_ms: 1000 });
});

Deno.test("a 60-row fixture drains in two ticks of 50 and 10; every row settled once", async () => {
  let open = Array.from({ length: 60 }, (_, i) => row(i + 1));
  const settled: string[] = [];
  const fake = fakeAdmin({
    rpc: (name, args) => {
      if (name === "wallet_settle_batch") {
        const take = open.slice(0, Number(args.p_limit));
        open = open.slice(take.length);
        return { data: take };
      }
      if (name === "wallet_settle_payment") settled.push(String(args.p_payment_id));
      if (name === "wallet_credit_purchase") settled.push(String(args.p_purchase_id));
      if (name === "wallet_expire_outside") return { data: 0 };
      return { data: { ok: true, outcome: name === "wallet_credit_purchase" ? "credited" : "paid" } };
    },
    table: tickTable,
  });
  const deps = { admin: fake.client, stripe: paidStripe, livemode: false, now: () => T0 };
  const first = await runSettleTick(deps, SETTLE_DEFAULTS);
  assertEquals(first.rows, 50);
  assertEquals(first.outcomes.paid + first.outcomes.credited, 50);
  const second = await runSettleTick(deps, SETTLE_DEFAULTS);
  assertEquals(second.rows, 10);
  assertEquals(second.outcomes.paid + second.outcomes.credited, 10);
  assertEquals(new Set(settled).size, 60);
  const third = await runSettleTick(deps, SETTLE_DEFAULTS);
  assertEquals(third.rows, 0);
});

Deno.test("no row starts past the deadline; those left are counted, not touched", async () => {
  let clock = T0;
  const fake = fakeAdmin({
    rpc: (name) => {
      if (name === "wallet_settle_batch") return { data: Array.from({ length: 6 }, (_, i) => row(i + 1)) };
      if (name === "wallet_expire_outside") return { data: 0 };
      return { data: { ok: true, outcome: "paid" } };
    },
    table: tickTable,
  });
  // Each Stripe read costs 400 ms of the 1 000 ms deadline; one worker.
  const slowStripe: StripeCall = (m, p, a, o) => {
    clock += 400;
    return paidStripe(m, p, a, o);
  };
  const r = await runSettleTick({ admin: fake.client, stripe: slowStripe, livemode: false, now: () => clock }, { ...SETTLE_DEFAULTS, settle_concurrency: 1, settle_deadline_ms: 1000 });
  assertEquals(r.rows, 6);
  assertEquals(r.outcomes.skipped_deadline > 0, true);
  assertEquals(r.outcomes.skipped_deadline + r.outcomes.paid + r.outcomes.credited, 6);
});

Deno.test("the 49th tick gives up: needs_review with give_up, Stripe not asked", async () => {
  const fake = fakeAdmin({ rpc: () => ({ data: { ok: true } }) });
  const deps = { admin: fake.client, stripe: () => Promise.reject(new Error("not asked")), livemode: false, now: () => T0 };
  assertEquals(await settleRow(deps, SETTLE_DEFAULTS, row(2, { settle_tries: 49 })), "needs_review");
  assertEquals(fake.rpcs, [{ name: "wallet_give_up", args: { p_kind: "payment", p_row_id: row(2).id, p_error: "give_up" } }]);
  // The 48th still reads.
  const fake2 = fakeAdmin({ rpc: () => ({ data: { ok: true, outcome: "paid" } }) });
  assertEquals(await settleRow({ ...deps, admin: fake2.client, stripe: paidStripe }, SETTLE_DEFAULTS, row(2, { settle_tries: 48 })), "paid");
});

Deno.test("a Stripe 404 gives up at once with Stripe's code; any other Stripe error stays open for the next tick", async () => {
  const gone: StripeCall = () => Promise.reject(new StripeError("payment_intents/pi_3", "invalid_request_error", "resource_missing", 404, "No such payment_intent"));
  const fake = fakeAdmin({ rpc: () => ({ data: { ok: true } }), table: tickTable });
  assertEquals(await settleRow({ admin: fake.client, stripe: gone, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, row(3)), "needs_review");
  assertEquals(fake.rpcs[0], { name: "wallet_give_up", args: { p_kind: "purchase", p_row_id: row(3).id, p_error: "resource_missing" } });

  const down: StripeCall = () => Promise.reject(new StripeError("checkout/sessions/cs_x", "api_error", "", 503, "down"));
  const fake2 = fakeAdmin({
    rpc: (name) => name === "wallet_settle_batch" ? { data: [row(4)] } : name === "wallet_expire_outside" ? { data: 0 } : { data: { ok: true } },
    table: () => ({ data: null, count: 0 }),
  });
  const r = await runSettleTick({ admin: fake2.client, stripe: down, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(r.outcomes.error, 1);
  assertEquals(fake2.rpcs.filter((x) => x.name === "wallet_give_up").length, 0);
});

Deno.test("an opening row older than 10 minutes never got its Checkout: failed, no Stripe read", async () => {
  const fake = fakeAdmin({ table: () => ({ data: null }), rpc: () => ({ data: { ok: true } }) });
  const deps = { admin: fake.client, stripe: () => Promise.reject(new Error("not asked")), livemode: false, now: () => T0 };
  const stale = row(2, { status: "opening", stripe_checkout_session_id: null, created_at: new Date(T0 - 11 * 60_000).toISOString() });
  assertEquals(await settleRow(deps, SETTLE_DEFAULTS, stale), "failed_stale");
  assertEquals(fake.rpcs, [{ name: "wallet_release_payment", args: { p_payment_id: stale.id, p_status: "failed", p_error: "no_session" } }]);
  // A young opening row is left alone.
  const young = row(2, { status: "opening", stripe_checkout_session_id: null, created_at: new Date(T0 - 60_000).toISOString() });
  assertEquals(await settleRow(deps, SETTLE_DEFAULTS, young), "pending");
});

Deno.test("an expired session releases a payment's hold once", async () => {
  const expired: StripeCall = (_m, path) => {
    const idx = Number((path.split("/").pop() ?? "").replace("cs_", ""));
    return Promise.resolve({ metadata: { payment_id: row(idx).id }, status: "expired", payment_status: "unpaid" });
  };
  const fake = fakeAdmin({ table: () => ({ data: null }), rpc: () => ({ data: { ok: true } }) });
  const deps = { admin: fake.client, stripe: expired, livemode: false, now: () => T0 };
  assertEquals(await settleRow(deps, SETTLE_DEFAULTS, row(2)), "expired");
  assertEquals(fake.rpcs, [{ name: "wallet_release_payment", args: { p_payment_id: row(2).id, p_status: "expired", p_error: null } }]);
});

Deno.test("the tick expires outside bills and reports the needs_review count", async () => {
  const fake = fakeAdmin({
    rpc: (name) => name === "wallet_settle_batch" ? { data: [] } : name === "wallet_expire_outside" ? { data: 3 } : { data: { ok: true } },
    table: (op) => ({ data: null, count: op.table === "wallet_payments" ? 2 : 1 }),
  });
  const r = await runSettleTick({ admin: fake.client, stripe: paidStripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(r.outside_expired, 3);
  assertEquals(r.needs_review_total, 3);
  // Only this key's universe is counted.
  const counts = fake.ops.filter((o) => o.count && o.filters.status === "needs_review");
  assertEquals(counts.map((o) => o.filters.livemode), [false, false]);
});

Deno.test("a failed needs_review count is reported, not read as zero", async () => {
  const fake = fakeAdmin({
    rpc: (name) => name === "wallet_settle_batch" ? { data: [] } : name === "wallet_expire_outside" ? { data: 0 } : { data: { ok: true } },
    table: (op) => op.table === "wallet_payments" ? { data: null, error: { message: "boom" } } : { data: null, count: 1 },
  });
  const seen: string[] = [];
  const { error } = console;
  console.error = (...a: unknown[]) => void seen.push(a.join(" "));
  try {
    const r = await runSettleTick({ admin: fake.client, stripe: paidStripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
    assertEquals(r.needs_review_total, 1);
  } finally {
    console.error = error;
  }
  assertEquals(seen.some((l) => l.includes("needs_review count wallet_payments") && l.includes("boom")), true);
});

// MESITA-5720: the bill sweep left the money tick for its own one-minute job
// (sweep-cron.ts). The tick's money work above is unchanged.
Deno.test("the tick ends no visit ticket: it never reads pay_bills and never calls pay_bill_end", async () => {
  const fake = fakeAdmin({
    rpc: (name) => {
      if (name === "wallet_settle_batch") return { data: [row(1), row(2)] };
      if (name === "wallet_expire_outside") return { data: 0 };
      return { data: { ok: true, outcome: name === "wallet_credit_purchase" ? "credited" : "paid" } };
    },
    table: tickTable,
  });
  const r = await runSettleTick({ admin: fake.client, stripe: paidStripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(r.outcomes.paid + r.outcomes.credited, 2);
  assertEquals(fake.ops.filter((o) => o.table === "pay_bills"), []);
  assertEquals(fake.rpcs.filter((c) => c.name.startsWith("pay_bill_")), []);
  assertEquals(Object.keys(r).sort(), ["credit_ready_notified", "emails_failed", "emails_sent", "ms", "needs_review_total", "outcomes", "outside_expired", "quick_settled", "review", "rows"]);
});

// ── An in-app card part settles by its PaymentIntent (MESITA-3568) ─────────

function piRow(createdAgoMs: number): BatchRow {
  return row(2, { stripe_checkout_session_id: null, created_at: new Date(T0 - createdAgoMs).toISOString() });
}

function piAdmin(rpcs: string[]) {
  return fakeAdmin({
    rpc: (name, args) => {
      rpcs.push(`${name}:${String(args.p_status ?? args.p_payment_intent ?? "")}`);
      return { data: { ok: true, outcome: name === "wallet_settle_payment" ? "paid" : "released" } };
    },
    table: (op) => op.table === "wallet_payments" ? { data: { stripe_payment_intent_id: "pi_tab" } } : { data: null },
  }).client;
}

Deno.test("pi: a succeeded PaymentIntent settles, even long past its ten minutes; never fails", async () => {
  const rpcs: string[] = [];
  const stripe: StripeCall = (method, path) => {
    assertEquals([method, path], ["GET", "payment_intents/pi_tab"]);
    return Promise.resolve({ id: "pi_tab", status: "succeeded", metadata: { payment_id: row(2).id } });
  };
  const out = await settleRow({ admin: piAdmin(rpcs), stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, piRow(60 * 60_000));
  assertEquals(out, "paid");
  assertEquals(rpcs, ["wallet_settle_payment:pi_tab"]);
});

Deno.test("pi: requires_action inside ten minutes waits; past them it is cancelled first, then released", async () => {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    return Promise.resolve({ id: "pi_tab", status: method === "POST" ? "canceled" : "requires_action", metadata: { payment_id: row(2).id } });
  };
  const young: string[] = [];
  assertEquals(await settleRow({ admin: piAdmin(young), stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, piRow(5 * 60_000)), "pending");
  assertEquals(young, []);
  const old: string[] = [];
  assertEquals(await settleRow({ admin: piAdmin(old), stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, piRow(11 * 60_000)), "expired");
  assertEquals(calls.slice(-2), ["GET payment_intents/pi_tab", "POST payment_intents/pi_tab/cancel"]);
  assertEquals(old, ["wallet_release_payment:failed"]);
});

Deno.test("pi: a cancel refused because the PI just succeeded settles instead", async () => {
  const rpcs: string[] = [];
  let reads = 0;
  const stripe: StripeCall = (method) => {
    if (method === "POST") return Promise.reject(new StripeError("payment_intents/pi_tab/cancel", "invalid_request_error", "payment_intent_unexpected_state", 400, "succeeded"));
    reads++;
    return Promise.resolve({ id: "pi_tab", status: reads === 1 ? "requires_action" : "succeeded", metadata: { payment_id: row(2).id } });
  };
  assertEquals(await settleRow({ admin: piAdmin(rpcs), stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, piRow(20 * 60_000)), "paid");
  assertEquals(rpcs, ["wallet_settle_payment:pi_tab"]);
});

// ── An Accept that never finished frees the bid (MESITA-6765, money) ──────

type BidPurchase = {
  id: string;
  status: string;
  voucher: string;
  stripe_account_id: string;
  stripe_checkout_session_id: null;
  stripe_payment_intent_id: string | null;
  stripe_error: string | null;
  paid_at: string | null;
  created_at: string;
  amount_cents: number;
  bonus_cents: number;
};

/** A bid's purchase row, `agoMs` old, behind a fake that applies the
 *  release's guarded update (opening/open → failed; onlyUncharged also needs
 *  no PaymentIntent) and records every RPC. */
function bidFixture(agoMs: number, over: Partial<BidPurchase> = {}) {
  const id = row(3).id;
  const created = new Date(T0 - agoMs).toISOString();
  let r: BidPurchase = {
    id,
    status: "open",
    voucher: "bid",
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: "pi_bid",
    stripe_error: null,
    paid_at: null,
    created_at: created,
    amount_cents: 100000,
    bonus_cents: 70400,
    ...over,
  };
  const fake = fakeAdmin({
    table: (op) => {
      if (op.table !== "wallet_purchases") return { data: null };
      if (op.kind === "update") {
        const p = op.payload as { status: string; stripe_error: string };
        const statusOk = (op.filters["status:in"] as string[] | undefined)?.includes(r.status) ?? false;
        const unchargedOk = !("stripe_payment_intent_id:is" in op.filters) || r.stripe_payment_intent_id === null;
        if (statusOk && unchargedOk) r = { ...r, status: p.status, stripe_error: p.stripe_error };
        return { data: null };
      }
      return { data: { ...r } };
    },
    rpc: (name) => {
      if (name === "wallet_credit_purchase") {
        r = { ...r, status: "paid", paid_at: new Date(T0).toISOString() };
        return { data: { ok: true, outcome: "credited" } };
      }
      return { data: { ok: true } };
    },
  });
  const batch = row(3, {
    stripe_checkout_session_id: null,
    created_at: created,
    status: over.status ?? "open",
    voucher: "bid",
  });
  return { fake, batch, now: () => r };
}

function piStripe(statusOf: (method: string, path: string) => Record<string, unknown>) {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    try {
      return Promise.resolve({ id: "pi_bid", metadata: { purchase_id: row(3).id }, ...statusOf(method, path) });
    } catch (err) {
      return Promise.reject(err);
    }
  };
  return { stripe, calls };
}

Deno.test("bid timeout: a requires_confirmation PaymentIntent at 2 minutes is cancelled first, then released place-side", async () => {
  const f = bidFixture(2 * 60_000 + 1);
  const { stripe, calls } = piStripe((method) => ({ status: method === "POST" ? "canceled" : "requires_confirmation" }));
  const out = await settleRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, f.batch);
  assertEquals(out, "bid_released");
  assertEquals(calls, ["GET payment_intents/pi_bid", "POST payment_intents/pi_bid/cancel"]);
  assertEquals([f.now().status, f.now().stripe_error], ["failed", "bid_place:accept_timeout"]);
  assertEquals(f.fake.rpcs.filter((c) => c.name === "wallet_credit_purchase"), []);
});

Deno.test("bid timeout: never released while Stripe has not answered canceled", async () => {
  // The cancel lost to a late confirm that is now processing: nothing is released.
  const f = bidFixture(3 * 60_000);
  let reads = 0;
  const { stripe, calls } = piStripe((method) => {
    if (method === "POST") {
      throw new StripeError("payment_intents/pi_bid/cancel", "invalid_request_error", "payment_intent_unexpected_state", 400, "processing");
    }
    return { status: ++reads === 1 ? "requires_confirmation" : "processing" };
  });
  assertEquals(await settleRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, f.batch), "pending");
  assertEquals(calls, ["GET payment_intents/pi_bid", "POST payment_intents/pi_bid/cancel", "GET payment_intents/pi_bid"]);
  assertEquals(f.now().status, "open");
  // Stripe unreachable on the cancel: the row stays as it is for the next tick.
  const g = bidFixture(3 * 60_000);
  const down = piStripe((method) => {
    if (method === "POST") throw new StripeError("payment_intents/pi_bid/cancel", "api_error", "", 503, "down");
    return { status: "requires_confirmation" };
  });
  let threw = false;
  try {
    await settleRow({ admin: g.fake.client, stripe: down.stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, g.batch);
  } catch {
    threw = true;
  }
  assertEquals([threw, g.now().status], [true, "open"]);
});

Deno.test("bid timeout: a succeeded PaymentIntent is credited, never released", async () => {
  const f = bidFixture(30 * 60_000);
  const { stripe, calls } = piStripe(() => ({ status: "succeeded", application_fee_amount: 0 }));
  const out = await settleRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, { ...f.batch, settle_tries: 60 });
  assertEquals(out, "credited");
  assertEquals(calls.some((c) => c.startsWith("POST")), false);
  assertEquals(f.now().status, "paid");
  assertEquals(f.fake.rpcs.filter((c) => c.name === "wallet_give_up"), []);
});

Deno.test("bid timeout: processing waits, and is never given up while Stripe still says processing", async () => {
  const f = bidFixture(30 * 60_000);
  const { stripe, calls } = piStripe(() => ({ status: "processing" }));
  assertEquals(await settleRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, { ...f.batch, settle_tries: 60 }), "pending");
  assertEquals(calls, ["GET payment_intents/pi_bid"]);
  assertEquals(f.now().status, "open");
  assertEquals(f.fake.rpcs, []);
});

Deno.test("bid timeout: a card error is the only failure: cancelled, then released card_declined", async () => {
  const f = bidFixture(3 * 60_000);
  const { stripe } = piStripe((method) =>
    method === "POST"
      ? { status: "canceled" }
      : { status: "requires_payment_method", last_payment_error: { type: "card_error", code: "card_declined", decline_code: "insufficient_funds" } }
  );
  assertEquals(await settleRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, f.batch), "expired");
  assertEquals([f.now().status, f.now().stripe_error], ["failed", "card_declined:insufficient_funds"]);
});

Deno.test("bid timeout: an opening bid row with no PaymentIntent is released place-side at 2 minutes, without Stripe", async () => {
  const f = bidFixture(2 * 60_000 + 1, { status: "opening", stripe_payment_intent_id: null });
  const stripe: StripeCall = () => Promise.reject(new Error("not asked"));
  assertEquals(await settleRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, f.batch), "bid_released");
  assertEquals([f.now().status, f.now().stripe_error], ["failed", "bid_place:accept_timeout"]);
  const upd = f.fake.ops.find((o) => o.kind === "update");
  assertEquals(upd?.filters["stripe_payment_intent_id:is"], null);
  // Inside its 2 minutes it is left alone.
  const young = bidFixture(90_000, { status: "opening", stripe_payment_intent_id: null });
  assertEquals(await settleRow({ admin: young.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, young.batch), "pending");
  assertEquals(young.now().status, "opening");
});

Deno.test("bid timeout: a voucher's opening row is not a bid: still pending at 3 minutes, failed at 10", async () => {
  const fake = fakeAdmin({ table: () => ({ data: null }), rpc: () => ({ data: { ok: true } }) });
  const stripe: StripeCall = () => Promise.reject(new Error("not asked"));
  const deps = { admin: fake.client, stripe, livemode: false, now: () => T0 };
  const at = (ms: number) => row(3, { status: "opening", stripe_checkout_session_id: null, created_at: new Date(T0 - ms).toISOString() });
  assertEquals(await settleRow(deps, SETTLE_DEFAULTS, at(3 * 60_000)), "pending");
  assertEquals(fake.ops.filter((o) => o.kind === "update"), []);
  assertEquals(await settleRow(deps, SETTLE_DEFAULTS, at(11 * 60_000)), "failed_stale");
  const upd = fake.ops.find((o) => o.kind === "update");
  assertEquals((upd?.payload as { stripe_error: string }).stripe_error, "no_session");
});

// ── An unpaid needs_review purchase ends on its own (MESITA-6776, money) ──

type ReviewPurchase = {
  id: string;
  status: string;
  voucher: string;
  stripe_account_id: string;
  stripe_checkout_session_id: null;
  stripe_payment_intent_id: string;
  basket_lead_id: null;
  stripe_error: string | null;
  paid_at: string | null;
  uncovered_cents: number;
  created_at: string;
  amount_cents: number;
  bonus_cents: number;
  pay_source: string;
  fee_collected: string;
  application_fee_cents: number;
  pay_window_minutes: number;
};

/** One unpaid needs_review purchase behind a fake that applies the review
 *  close's guarded update (needs_review, unpaid, nothing uncovered, this
 *  PaymentIntent → failed) and the credit RPC (→ paid, entries written). */
function reviewFixture(over: Partial<ReviewPurchase> = {}) {
  let r: ReviewPurchase = {
    id: row(5).id,
    status: "needs_review",
    voucher: "voucher_200",
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: "pi_rev",
    basket_lead_id: null,
    stripe_error: "give_up",
    paid_at: null,
    uncovered_cents: 0,
    created_at: new Date(T0 - 5 * 60 * 60_000).toISOString(),
    amount_cents: 20000,
    bonus_cents: 4000,
    pay_source: "card",
    fee_collected: "invoice",
    application_fee_cents: 0,
    pay_window_minutes: 10,
    ...over,
  };
  const entries: string[] = [];
  const fake = fakeAdmin({
    table: (op) => {
      if (op.table !== "wallet_purchases") return { data: null, count: 0 };
      if (op.kind === "update") {
        const p = op.payload as { status: string; stripe_error: string };
        const f = op.filters;
        const ok = f.id === r.id && f.status === r.status && f["paid_at:is"] === null && r.paid_at === null &&
          f.uncovered_cents === r.uncovered_cents && f.stripe_payment_intent_id === r.stripe_payment_intent_id;
        if (ok) r = { ...r, status: p.status, stripe_error: p.stripe_error };
        return { data: ok ? [{ id: r.id }] : [] };
      }
      if (op.count) return { data: null, count: r.status === "needs_review" ? 1 : 0 };
      // The review pass's list read.
      if (op.filters.status === "needs_review") {
        const listed = r.status === "needs_review" && r.paid_at === null && r.uncovered_cents === 0 &&
          Date.parse(r.created_at) >= Date.parse(String(op.filters["created_at:gte"]));
        return { data: listed ? [{ ...r }] : [] };
      }
      return { data: { ...r } };
    },
    rpc: (name, args) => {
      if (name === "wallet_settle_batch") return { data: [] };
      if (name === "wallet_expire_outside") return { data: 0 };
      if (name === "wallet_credit_purchase") {
        // As the RPC (MESITA-6205): an unpaid needs_review row is credited.
        if (r.paid_at) return { data: { ok: true, outcome: "already_paid" } };
        assertEquals(args.p_payment_intent, r.stripe_payment_intent_id);
        r = { ...r, status: "paid", paid_at: new Date(T0).toISOString() };
        entries.push("voucher", "bonus");
        return { data: { ok: true, outcome: "credited", consumer_id: "c", place_id: "p" } };
      }
      return { data: null };
    },
  });
  const reviewRow: ReviewRow = {
    id: r.id,
    stripe_account_id: r.stripe_account_id,
    stripe_payment_intent_id: r.stripe_payment_intent_id,
    basket_lead_id: null,
    created_at: r.created_at,
    voucher: r.voucher,
  };
  return { fake, reviewRow, now: () => r, entries };
}

function reviewStripe(statusOf: (method: string) => string | Error) {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    const s = statusOf(method);
    if (s instanceof Error) return Promise.reject(s);
    return Promise.resolve({ id: "pi_rev", status: s, amount: 20000, application_fee_amount: null, metadata: { purchase_id: row(5).id } });
  };
  return { stripe, calls };
}

Deno.test("review: the tick closes an unpaid needs_review purchase whose PaymentIntent Stripe reports canceled; no cancel, no credit", async () => {
  const f = reviewFixture();
  const { stripe, calls } = reviewStripe(() => "canceled");
  const r = await runSettleTick({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(r.review.failed, 1);
  assertEquals(f.now().status, "failed");
  assertEquals(f.now().stripe_error, "pi_canceled");
  assertEquals(calls, ["GET payment_intents/pi_rev"]);
  assertEquals(f.entries, []);
  assertEquals(f.fake.rpcs.filter((c) => c.name === "wallet_credit_purchase"), []);
  // Only this key's universe, only unpaid rows with nothing uncovered.
  const list = f.fake.ops.find((o) => o.table === "wallet_purchases" && o.filters.status === "needs_review" && !o.count && o.kind === "select");
  assertEquals([list?.filters.livemode, list?.filters["paid_at:is"], list?.filters.uncovered_cents], [false, null, 0]);
  // A second tick finds nothing left to read.
  const again = await runSettleTick({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(again.review, { credited: 0, already_paid: 0, failed: 0, kept: 0, error: 0 });
  assertEquals(calls.length, 1);
});

Deno.test("review: the tick credits an unpaid needs_review purchase whose PaymentIntent succeeded, once", async () => {
  const f = reviewFixture();
  const { stripe, calls } = reviewStripe(() => "succeeded");
  const r = await runSettleTick({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(r.review.credited, 1);
  assertEquals(f.now().status, "paid");
  assertEquals(f.entries, ["voucher", "bonus"]);
  assertEquals(calls.every((c) => c.startsWith("GET ")), true);
  // Never closed failed on the way.
  assertEquals(f.fake.ops.filter((o) => o.kind === "update" && (o.payload as { status?: string }).status === "failed"), []);
  const again = await runSettleTick({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(again.review.credited, 0);
  assertEquals(f.entries, ["voucher", "bonus"]);
});

Deno.test("review: requires_payment_method is cancelled first, then closed; never closed while Stripe has not answered canceled", async () => {
  const f = reviewFixture();
  const { stripe, calls } = reviewStripe((m) => (m === "POST" ? "canceled" : "requires_payment_method"));
  assertEquals(await settleReviewRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, f.reviewRow), "failed");
  assertEquals(calls, ["GET payment_intents/pi_rev", "POST payment_intents/pi_rev/cancel"]);
  assertEquals(f.now().status, "failed");

  const g = reviewFixture();
  const s2 = reviewStripe((m) => (m === "POST" ? new StripeError("x", "api_error", "", 500, "boom") : "requires_payment_method"));
  let threw = false;
  try {
    await settleReviewRow({ admin: g.fake.client, stripe: s2.stripe, livemode: false, now: () => T0 }, g.reviewRow);
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
  assertEquals(g.now().status, "needs_review");
});

Deno.test("review: a cancel refused because the PaymentIntent just succeeded credits instead", async () => {
  const f = reviewFixture();
  let reads = 0;
  const { stripe } = reviewStripe((m) => {
    if (m === "POST") return new StripeError("cancel", "invalid_request_error", "payment_intent_unexpected_state", 400, "succeeded");
    reads++;
    return reads === 1 ? "requires_payment_method" : "succeeded";
  });
  assertEquals(await settleReviewRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, f.reviewRow), "credited");
  assertEquals(f.now().status, "paid");
  assertEquals(f.entries, ["voucher", "bonus"]);
});

Deno.test("review: the truly unknown stay for staff: processing, a bank check, a PaymentIntent Stripe does not know", async () => {
  for (const status of ["processing", "requires_action", "requires_confirmation", "requires_capture"]) {
    const f = reviewFixture();
    const { stripe, calls } = reviewStripe(() => status);
    assertEquals(await settleReviewRow({ admin: f.fake.client, stripe, livemode: false, now: () => T0 }, f.reviewRow), "kept", status);
    assertEquals(calls, ["GET payment_intents/pi_rev"], status);
    assertEquals(f.now().status, "needs_review", status);
  }
  const g = reviewFixture();
  const gone = reviewStripe(() => new StripeError("x", "invalid_request_error", "resource_missing", 404, "gone"));
  assertEquals(await settleReviewRow({ admin: g.fake.client, stripe: gone.stripe, livemode: false, now: () => T0 }, g.reviewRow), "kept");
  assertEquals(g.now().status, "needs_review");
});

Deno.test("review: a paid needs_review row (a refund shortfall) is never closed, and an old one is left to staff", async () => {
  const paid = reviewFixture({ paid_at: new Date(T0 - 60_000).toISOString(), uncovered_cents: 500 });
  const { stripe, calls } = reviewStripe(() => "canceled");
  const r = await runSettleTick({ admin: paid.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(r.review.failed, 0);
  assertEquals(paid.now().status, "needs_review");
  // Even handed straight to the row, the guarded update refuses it.
  assertEquals(await settleReviewRow({ admin: paid.fake.client, stripe, livemode: false, now: () => T0 }, paid.reviewRow), "kept");
  assertEquals(paid.now().status, "needs_review");

  const old = reviewFixture({ created_at: new Date(T0 - REVIEW_LOOKBACK_MS - 60_000).toISOString() });
  const o = await runSettleTick({ admin: old.fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS);
  assertEquals(o.review.failed, 0);
  assertEquals(old.now().status, "needs_review");
  assertEquals(calls.length, 1);
});

// ── Quick Checkout (MESITA-8110) ───────────────────────────────────────────

const Q = "00000000-0000-4000-8000-000000008110";
const LATE = "00000000-0000-4000-8000-000000008111";
const quickRow = (id: string) => ({ id, place_id: "p", paid_by: "quick_checkout", status: "open", voucher: "voucher_200", amount_cents: 20000, currency: "mxn", livemode: false, stripe_account_id: "acct_place", stripe_checkout_session_id: `cs_${id}` });

function quickTick(o: { batch: BatchRow[]; late?: string[]; paid?: boolean; http?: number; email?: "fails" }) {
  const fake = fakeAdmin({
    table: (op) => {
      if (op.table !== "wallet_purchases" || op.kind !== "select") return { data: op.kind === "update" ? [{ id: Q }] : op.single ? null : [], count: 0 };
      if (op.single) return { data: typeof op.filters.id === "string" && op.columns?.includes("paid_by") ? quickRow(op.filters.id) : null };
      // The second look asks only for unpaid Quick purchases that name a session.
      if (op.filters.paid_by === "quick_checkout") {
        assertEquals([op.filters["paid_at:is"], op.filters["stripe_checkout_session_id:not"], op.filters.livemode], [null, "is:null", false]);
        return { data: (op.filters["status:in"] as string[]).includes("needs_review") ? (o.late ?? []).map((id) => ({ id })) : [] };
      }
      return { data: [], count: 0 };
    },
    rpc: (name) => {
      if (name === "wallet_settle_batch") return { data: o.batch };
      if (name === "wallet_expire_outside") return { data: 0 };
      if (name === "wallet_quick_settle") return { data: { ok: true, outcome: "credited", state: "ready" } };
      if (name === "voucher_link_email_take") return o.email === "fails" ? { error: { message: "queue down" } } : { data: [] };
      return { data: { ok: true } };
    },
  });
  const stripe: StripeCall = (_m, path) => {
    if (o.http) return Promise.reject(new StripeError(path, "invalid_request_error", "resource_missing", o.http, "no such session"));
    const id = path.split("cs_")[1];
    return Promise.resolve(
      !id ? {} : {
        id: `cs_${id}`, metadata: { purchase_id: id }, amount_total: 20000, currency: "mxn", livemode: false,
        status: o.paid === false ? "open" : "complete", payment_status: o.paid === false ? "unpaid" : "paid",
        payment_intent: { id: "pi_q", latest_charge: { id: "ch_q", created: T0 / 1000, amount: 20000, currency: "mxn", amount_refunded: 0, disputed: false } },
      },
    );
  };
  const env = (k: string) => (k.startsWith("EMAIL_") ? "set" : undefined);
  return { fake, run: () => runSettleTick({ admin: fake.client, stripe, livemode: false, now: () => T0, email: { env, secret: "s" } }, SETTLE_DEFAULTS) };
}
const quickBatch = (over: Partial<BatchRow> = {}) => row(1, { id: Q, consumer_id: null, stripe_checkout_session_id: `cs_${Q}`, ...over });

Deno.test("quick: the tick credits a paid one, and a late one under review; the emails are asked for after", async () => {
  const t = quickTick({ batch: [quickBatch()], late: [LATE] });
  const r = await t.run();
  assertEquals([r.outcomes.credited, r.quick_settled], [1, 1]);
  assertEquals(t.fake.rpcs.filter((c) => c.name === "wallet_quick_settle").map((c) => c.args.p_purchase_id), [Q, LATE]);
  assertEquals(t.fake.rpcs.at(-1)?.name === "voucher_link_email_take" || t.fake.rpcs.some((c) => c.name === "voucher_link_email_take" && c.args.p_purchase_id === null), true);
});

Deno.test("quick: unpaid waits until its tries run out; a session Stripe does not know goes to a person", async () => {
  const waiting = quickTick({ batch: [quickBatch()], paid: false });
  assertEquals((await waiting.run()).outcomes.pending, 1);
  const spent = quickTick({ batch: [quickBatch({ settle_tries: SETTLE_DEFAULTS.settle_give_up_ticks + 1 })], paid: false });
  assertEquals((await spent.run()).outcomes.needs_review, 1);
  const unknown = quickTick({ batch: [quickBatch()], http: 404 });
  assertEquals((await unknown.run()).outcomes.needs_review, 1);
  assertEquals(unknown.fake.rpcs.some((c) => c.name === "wallet_quick_settle"), false);
});

Deno.test("quick: an email queue that is down never stops the money", async () => {
  const r = await quickTick({ batch: [quickBatch()], email: "fails" }).run();
  assertEquals([r.outcomes.credited, r.emails_sent, r.emails_failed], [1, 0, 0]);
});
