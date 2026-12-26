// MESITA-3097 / MESITA-3302 — the money rules of the Wallet: which Stripe
// answer credits a balance, that a purchase is read on its own connected
// account, and how entries sum into Available and Pending.

import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { availableAtFor, balancesOf, type OpenPurchase, settleAll, settlePurchase, ticketStatusesOf, withTicketStatus } from "./wallet.ts";
import { classifySession } from "./checkout-session.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";

const PURCHASE = "00000000-0000-4000-8000-0000000a3097";

Deno.test("classifySession: only a paid session of THIS purchase credits", () => {
  const meta = { purchase_id: PURCHASE };
  assertEquals(classifySession({ metadata: meta, payment_status: "paid", payment_intent: "pi_1" }, PURCHASE), {
    kind: "paid",
    paymentIntent: "pi_1",
  });
  assertEquals(classifySession({ metadata: { purchase_id: "other" }, payment_status: "paid" }, PURCHASE).kind, "mismatch");
  assertEquals(classifySession({ metadata: meta, status: "open", payment_status: "unpaid" }, PURCHASE).kind, "pending");
  assertEquals(classifySession({ metadata: meta, status: "complete", payment_status: "unpaid" }, PURCHASE).kind, "pending");
  assertEquals(classifySession({ metadata: meta, status: "expired", payment_status: "unpaid" }, PURCHASE).kind, "expired");
});

/** A fake that answers the credit RPC and no purchase row (the settle then
 *  reads the row as paid by card). */
function creditingAdmin() {
  return fakeAdmin({
    rpc: (name) => ({ data: { ok: true, outcome: name === "wallet_credit_purchase" ? "credited" : undefined } }),
    table: () => ({ data: null }),
  });
}

Deno.test("settlePurchase reads the PaymentIntent on the purchase's connected account and credits with its available_at", async () => {
  const calls: Array<{ path: string; opts?: Record<string, unknown> }> = [];
  const stripe: StripeCall = (_m, path, _p, opts) => {
    calls.push({ path, opts: opts as Record<string, unknown> });
    return Promise.resolve({ id: "pi_1", status: "succeeded", application_fee_amount: 1000, metadata: { purchase_id: PURCHASE } });
  };
  const fake = creditingAdmin();
  const purchase: OpenPurchase = {
    id: PURCHASE,
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: "pi_1",
    stripe_account_id: "acct_place",
    created_at: "2026-11-07T00:00:00Z",
    available_at: "2026-11-07T01:00:00Z",
  };
  const signal = new AbortController().signal;
  assertEquals(await settlePurchase(fake.client, stripe, purchase, Date.parse("2026-11-07T00:05:00Z"), { signal }), "credited");
  assertEquals(calls.length, 1);
  assertEquals(calls[0].path, "payment_intents/pi_1");
  assertEquals(calls[0].opts?.stripeAccount, "acct_place");
  assertEquals(calls[0].opts?.signal, signal);
  assertEquals(fake.rpcs.filter((c) => c.name === "wallet_credit_purchase"), [{
    name: "wallet_credit_purchase",
    args: { p_purchase_id: PURCHASE, p_payment_intent: "pi_1", p_available_at: "2026-11-07T01:00:00Z", p_bonus_available_at: null },
  }]);
});

// MESITA-7962: no voucher purchase holds a Checkout session (MESITA-4065).
Deno.test("settlePurchase: a row that names a Checkout session is never credited and never expired, however old; Stripe is not asked", async () => {
  const fake = fakeAdmin();
  const stripe: StripeCall = () => Promise.reject(new Error("not asked"));
  const seen: string[] = [];
  const { error } = console;
  console.error = (...a: unknown[]) => void seen.push(a.join(" "));
  try {
    for (const pi of [null, "pi_1"]) {
      const purchase: OpenPurchase = {
        id: PURCHASE,
        stripe_checkout_session_id: "cs_1",
        stripe_payment_intent_id: pi,
        stripe_account_id: "acct_place",
        created_at: "2026-11-07T00:00:00Z",
      };
      assertEquals(await settlePurchase(fake.client, stripe, purchase, Date.parse("2026-11-09T00:00:00Z")), "pending");
    }
  } finally {
    console.error = error;
  }
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops, []);
  assertEquals(seen.filter((l) => l.includes("checkout_session_row") && l.includes(PURCHASE)).length, 2);
});

Deno.test("balancesOf: one balance per place, newest first, Pending split from Available", () => {
  const now = Date.parse("2026-11-07T12:00:00Z");
  const b = balancesOf([
    { place_id: "a", kind: "voucher", amount_cents: 20000, currency: "mxn", created_at: "2026-11-07T10:00:00Z", available_at: "2026-11-07T11:00:00Z" },
    { place_id: "b", kind: "voucher", amount_cents: 50000, currency: "mxn", created_at: "2026-11-07T11:30:00Z", available_at: "2026-11-07T12:30:00Z" },
    { place_id: "a", kind: "bonus", amount_cents: 2000, currency: "mxn", created_at: "2026-11-07T10:00:00Z", available_at: "2026-11-07T11:00:00Z" },
    { place_id: "a", kind: "spend", amount_cents: -5000, currency: "mxn", created_at: "2026-11-07T11:45:00Z" },
  ], now);
  // Newest activity first: the spend at 11:45 puts "a" ahead of "b" (11:30).
  assertEquals(b.map((x) => [x.place_id, x.balance_cents, x.available_cents, x.pending_cents]), [
    ["a", 17000, 17000, 0],
    ["b", 50000, 0, 50000],
  ]);
  assertEquals(b[0].entries.map((e) => [e.amount_cents, e.pending]), [[-5000, false], [20000, false], [2000, false]]);
  assertEquals(b[1].entries[0].pending, true);
  // MESITA-3549: a pending entry says when it turns Available; an Available one does not.
  assertEquals(b[1].entries[0].available_at, "2026-11-07T12:30:00Z");
  assertEquals(b[0].entries.map((e) => e.available_at), [null, null, null]);
});

Deno.test("balancesOf: an entry's purchase_id comes through; null when the row has none (MESITA-3750)", () => {
  const b = balancesOf([
    { place_id: "a", kind: "voucher", amount_cents: 10000, currency: "mxn", created_at: "2026-11-07T10:00:00Z", purchase_id: "p1" },
    { place_id: "a", kind: "spend", amount_cents: -5000, currency: "mxn", created_at: "2026-11-07T09:00:00Z", payment_id: "pay1" },
  ], Date.parse("2026-11-07T12:00:00Z"));
  assertEquals(b[0].entries.map((e) => e.purchase_id), ["p1", null]);
});

Deno.test("balancesOf: a gift line carries its gift_id; every other line null (MESITA-4066)", () => {
  const b = balancesOf([
    { place_id: "a", kind: "gift_out", amount_cents: -300, currency: "mxn", created_at: "2026-11-15T10:00:00Z", gift_id: "g1" },
    { place_id: "a", kind: "voucher", amount_cents: 10000, currency: "mxn", created_at: "2026-11-07T10:00:00Z", purchase_id: "p1" },
  ], Date.parse("2026-11-15T12:00:00Z"));
  assertEquals(b[0].entries.map((e) => e.gift_id), ["g1", null]);
});

Deno.test("settleAll: a Stripe that never answers is cut by the budget; the read goes on and names what is still open", async () => {
  // Three open purchases. The first credits; the second hangs until the
  // budget aborts its fetch; the third is never asked. The RPC runs only for
  // the first.
  let hung = 0;
  const stripe: StripeCall = (_m, path, _p, opts) => {
    if (path === "payment_intents/pi_ok") {
      return Promise.resolve({ id: "pi_ok", status: "succeeded", application_fee_amount: 1000, metadata: { purchase_id: "p_ok" } });
    }
    hung++;
    return new Promise((_resolve, reject) => {
      opts?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  };
  const fake = creditingAdmin();
  const now = Date.parse("2026-11-07T00:05:00Z");
  const mk = (id: string, pi: string): OpenPurchase => ({
    id,
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: pi,
    stripe_account_id: "acct_place",
    created_at: "2026-11-07T00:00:00Z",
    voucher: "voucher_200",
  });
  const { outcomes, settling } = await settleAll(
    fake.client,
    stripe,
    [mk("p_ok", "pi_ok"), mk("p_slow", "pi_slow"), mk("p_next", "pi_next")],
    now,
    50,
  );
  assertEquals(outcomes.get("p_ok"), "credited");
  assertEquals(outcomes.get("p_slow"), "pending");
  assertEquals(outcomes.get("p_next"), "pending");
  assertEquals(settling, ["p_slow", "p_next"]);
  assertEquals(hung, 1);
  // MESITA-5145: settle-on-read sets both times: what was paid now, the bonus 3 hours later.
  const credits = fake.rpcs.filter((c) => c.name === "wallet_credit_purchase")
    .map((c) => `${c.args.p_purchase_id}:${c.args.p_available_at}:${c.args.p_bonus_available_at}`);
  assertEquals(credits, ["p_ok:2026-11-07T00:05:00.000Z:2026-11-07T03:05:00.000Z"]);
});

Deno.test("availableAtFor splits paid and bonus: paid at once, bonus 3 hours later; an unknown part throws (MESITA-5145)", () => {
  const now = Date.parse("2026-11-07T00:05:00Z");
  for (const key of ["voucher_200", "voucher_1000", "voucher_5000"]) {
    assertEquals(availableAtFor(key, now, "paid"), "2026-11-07T00:05:00.000Z", key);
    assertEquals(availableAtFor(key, now, "bonus"), "2026-11-07T03:05:00.000Z", key);
  }
  // A retired key or a legacy prepay: the RPC's own defaults (paid now, bonus never before now + 3 hours).
  assertEquals(availableAtFor("voucher_story", now, "bonus"), null);
  assertEquals(availableAtFor(null, now, "paid"), null);
  // Never falls back to the paid time.
  assertThrows(() => availableAtFor("voucher_200", now, "both" as unknown as "paid"), Error, "unknown part");
  assertThrows(() => availableAtFor(null, now, undefined as unknown as "paid"), Error, "unknown part");
});

Deno.test("balancesOf: spendable comes from SQL by (place, currency); unnamed reads 0", () => {
  const now = Date.parse("2026-11-07T12:00:00Z");
  const b = balancesOf([
    { place_id: "a", kind: "voucher", amount_cents: 20000, currency: "mxn", created_at: "2026-11-07T10:00:00Z" },
    { place_id: "a", kind: "spend", amount_cents: -5000, currency: "mxn", created_at: "2026-11-07T11:00:00Z", payment_id: "p1" },
    { place_id: "b", kind: "voucher", amount_cents: 9000, currency: "mxn", created_at: "2026-11-07T09:00:00Z" },
  ], now, new Map([["a:mxn", 12000], ["b:usd", 9000]]));
  assertEquals(b.map((x) => [x.place_id, x.available_cents, x.spendable_cents]), [["a", 15000, 12000], ["b", 9000, 0]]);
  assertEquals(b[0].entries.map((e) => e.payment_id), ["p1", null]);
});


// MESITA-5643, money: the wallet never tells the guest a purchase stands once
// the bank ruled against it, and a dispute on a part refund reads Disputed.
Deno.test("ticketStatusesOf: a lost dispute on a purchase still stored paid reads disputed, whatever its bonus; an open one wins over a part refund", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const paid = { status: "paid", paid_at: "2026-12-04T08:00:00Z", dispute_status: "lost" };
  const s = ticketStatusesOf(
    [
      { id: "lost-held", ...paid },
      { id: "lost-landed", ...paid },
      { id: "lost-nobonus", ...paid },
      { id: "lost-reversed", status: "refunded", paid_at: "2026-12-04T08:00:00Z", dispute_status: "lost" },
      { id: "uncovered-open", status: "needs_review", paid_at: "2026-12-01T08:00:00Z", dispute_status: "needs_response" },
      { id: "part-open", status: "partly_refunded", paid_at: "2026-12-01T08:00:00Z", dispute_status: "under_review" },
      { id: "uncovered-lost", status: "needs_review", paid_at: "2026-12-01T08:00:00Z", dispute_status: "lost" },
    ],
    [],
    [
      { kind: "bonus", amount_cents: 1500, purchase_id: "lost-held", available_at: "2026-12-04T14:00:00Z" },
      { kind: "bonus", amount_cents: 1500, purchase_id: "lost-landed", available_at: "2026-12-04T11:00:00Z" },
    ],
    now,
  );
  assertEquals(Object.fromEntries(s), {
    "lost-held": "disputed",
    "lost-landed": "disputed",
    "lost-nobonus": "disputed",
    "lost-reversed": "refunded",
    "uncovered-open": "disputed",
    "part-open": "disputed",
    "uncovered-lost": "refunded",
  });
});

// MESITA-5545: an entry's ticket carries exactly one status from the catalog.
Deno.test("ticketStatusesOf: each stored purchase and gift reads its catalog status; a disputed purchase reads disputed", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const bonus = (purchase_id: string, available_at: string) => ({ kind: "bonus", amount_cents: 1500, purchase_id, available_at });
  const s = ticketStatusesOf(
    [
      { id: "opening", status: "opening" },
      { id: "open", status: "open" },
      { id: "held", status: "paid", paid_at: "2026-12-04T11:00:00Z" },
      { id: "done", status: "paid", paid_at: "2026-12-04T08:00:00Z" },
      { id: "nobonus", status: "paid", paid_at: "2026-12-04T11:00:00Z" },
      { id: "failed", status: "failed" },
      { id: "expired", status: "expired" },
      { id: "disputed", status: "paid", paid_at: "2026-12-04T11:00:00Z", dispute_status: "needs_response" },
      { id: "won", status: "paid", paid_at: "2026-12-01T11:00:00Z", dispute_status: "won" },
      { id: "refunded", status: "refunded", paid_at: "2026-12-01T11:00:00Z", dispute_status: "under_review" },
      { id: "part", status: "partly_refunded", paid_at: "2026-12-01T11:00:00Z" },
      { id: "odd", status: "something_new" },
    ],
    [{ id: "g-open", status: "open" }, { id: "g-claimed", status: "claimed" }, { id: "g-back", status: "taken_back" }, { id: "g-odd", status: "lost" }],
    [
      bonus("held", "2026-12-04T14:00:00Z"),
      bonus("done", "2026-12-04T11:00:00Z"),
      // A held bonus never hides a dispute.
      bonus("disputed", "2026-12-04T14:00:00Z"),
      // The reversal of a bonus is not its landing time.
      { kind: "bonus", amount_cents: -1500, purchase_id: "nobonus", available_at: "2026-12-04T14:00:00Z" },
    ],
    now,
  );
  assertEquals(Object.fromEntries(s), {
    opening: "processing",
    open: "processing",
    held: "paid_bonus_pending",
    done: "completed",
    nobonus: "completed",
    failed: "failed",
    expired: "failed",
    disputed: "disputed",
    won: "completed",
    refunded: "refunded",
    part: "refunded",
    "g-open": "sent",
    "g-claimed": "received",
    "g-back": "taken_back",
  });
});

Deno.test("withTicketStatus adds ticket_status and changes no other field; a payment line reads null (MESITA-5545)", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const [b] = balancesOf([
    { place_id: "a", kind: "voucher", amount_cents: 10000, currency: "mxn", created_at: "2026-12-04T10:00:00Z", purchase_id: "p1" },
    { place_id: "a", kind: "gift_out", amount_cents: -300, currency: "mxn", created_at: "2026-12-04T09:00:00Z", gift_id: "g1" },
    { place_id: "a", kind: "spend", amount_cents: -5000, currency: "mxn", created_at: "2026-12-04T08:00:00Z", payment_id: "pay1" },
    { place_id: "a", kind: "voucher", amount_cents: 10000, currency: "mxn", created_at: "2026-12-04T07:00:00Z", purchase_id: "unread" },
  ], now);
  const statuses = ticketStatusesOf([{ id: "p1", status: "paid" }], [{ id: "g1", status: "open" }], [], now);
  const out = b.entries.map((e) => withTicketStatus(e, statuses));
  assertEquals(out.map((e) => e.ticket_status), ["completed", "sent", null, null]);
  assertEquals(out.map(({ ticket_status: _t, ...rest }) => rest), b.entries);
});

// MESITA-6199, money: the totals are the ledger's, not the capped read's.
Deno.test("balancesOf: available, pending and balance come from SQL totals; the entries list is only what was read", () => {
  const now = Date.parse("2026-11-07T12:00:00Z");
  // The read stopped short: it holds one 100 entry of a ledger that sums to 2500 + 400 pending.
  const b = balancesOf(
    [{ place_id: "a", kind: "voucher", amount_cents: 10000, currency: "mxn", created_at: "2026-11-07T10:00:00Z" }],
    now,
    new Map(),
    new Map(),
    new Map([["a:mxn", { available_cents: 250000, pending_cents: 40000 }]]),
  );
  assertEquals(b.map((x) => [x.balance_cents, x.available_cents, x.pending_cents]), [[290000, 250000, 40000]]);
  assertEquals(b[0].entries.length, 1);
  // A place SQL does not total keeps the sum of its entries.
  const c = balancesOf(
    [{ place_id: "z", kind: "voucher", amount_cents: 700, currency: "mxn", created_at: "2026-11-07T10:00:00Z" }],
    now,
    new Map(),
    new Map(),
    new Map([["a:mxn", { available_cents: 1, pending_cents: 1 }]]),
  );
  assertEquals(c.map((x) => [x.place_id, x.balance_cents, x.available_cents]), [["z", 700, 700]]);
});
