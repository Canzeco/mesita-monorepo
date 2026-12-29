// MESITA-8110 (money): what makes a voucher bought with no account paid. Only
// the purchase's own session, on the place's own account, for the same
// amount, currency and mode, credits it; the bonus counts from the charge;
// a refund or a dispute found at that moment goes with the credit. What the
// RPC then writes is pgTAP's (tests/database/quick_checkout.test.sql).

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { settleQuick } from "./quick-settle.ts";

const ID = "00000000-0000-4000-8000-000000008110";
const ACCT = "acct_place_8110";
const CHARGED = 1_798_000_000;
const iso = (sec: number) => new Date(sec * 1000).toISOString();

const ROW = {
  id: ID,
  place_id: "00000000-0000-4000-8000-0000000a8110",
  paid_by: "quick_checkout",
  status: "open",
  voucher: "voucher_200",
  amount_cents: 20000,
  currency: "mxn",
  livemode: false,
  stripe_account_id: ACCT,
  stripe_checkout_session_id: "cs_test_1" as string | null,
};

const charge = (over: Record<string, unknown> = {}) => ({ id: "ch_1", object: "charge", created: CHARGED, amount: 20000, currency: "mxn", amount_refunded: 0, disputed: false, ...over });
const session = (over: Record<string, unknown> = {}, ch: unknown = charge()) => ({
  id: "cs_test_1",
  metadata: { purchase_id: ID },
  amount_total: 20000,
  currency: "mxn",
  livemode: false,
  status: "complete",
  payment_status: "paid",
  customer_details: { email: " ana@example.com " },
  payment_intent: { id: "pi_1", application_fee_amount: null, latest_charge: ch },
  ...over,
});

function setup(o: { row?: unknown; session?: unknown; disputes?: unknown[]; settle?: FakeResult }) {
  const calls: Array<{ method: string; path: string; account?: string }> = [];
  const stripe: StripeCall = (method, path, _params, opts) => {
    calls.push({ method, path, account: opts?.stripeAccount });
    if (path.startsWith("checkout/sessions/")) return Promise.resolve((o.session ?? session()) as Record<string, unknown>);
    if (path === "disputes") return Promise.resolve({ data: o.disputes ?? [] });
    return Promise.resolve({});
  };
  const db = fakeAdmin({
    table: (op: FakeOp) => {
      if (op.table === "wallet_purchases" && op.kind === "select") return { data: op.single ? (o.row === undefined ? ROW : o.row) : [] };
      if (op.kind === "update") return { data: [{ id: ID }] };
      return { data: null };
    },
    rpc: (name) => {
      if (name === "wallet_quick_settle") return o.settle ?? { data: { ok: true, outcome: "credited", state: "ready" } };
      return { data: { ok: true } };
    },
  });
  const settled = () => db.rpcs.filter((c) => c.name === "wallet_quick_settle");
  return { db, calls, settled, run: (e?: { account?: string; sessionId?: string }) => settleQuick({ admin: db.client, stripe, livemode: false }, ID, e) };
}

Deno.test("paid: one credit, read on the place's account; the bonus is 3 hours after the charge", async () => {
  const t = setup({});
  assertEquals(await t.run({ account: ACCT, sessionId: "cs_test_1" }), "credited");
  assertEquals(t.calls[0], { method: "GET", path: "checkout/sessions/cs_test_1", account: ACCT });
  assertEquals(t.settled().map((c) => c.args), [{
    p_purchase_id: ID,
    p_session_id: "cs_test_1",
    p_payment_intent: "pi_1",
    p_available_at: iso(CHARGED),
    p_bonus_available_at: iso(CHARGED + 3 * 3600),
    p_gone_cents: 0,
    p_gone_reason: "refund",
    p_dispute_status: null,
    p_disputed_at: null,
    p_email: "ana@example.com",
  }]);
});

Deno.test("paid before: nothing is announced again", async () => {
  const t = setup({ settle: { data: { ok: true, outcome: "already_paid", state: "taken" } } });
  assertEquals(await t.run(), "already_paid");
  assertEquals(t.db.rpcs.map((c) => c.name), ["wallet_quick_settle"]);
  assertEquals(t.calls.length, 1);
});

Deno.test("a session that is not this purchase's never credits it", async () => {
  for (const [why, over] of Object.entries({
    session: { id: "cs_other" },
    purchase: { metadata: { purchase_id: "00000000-0000-4000-8000-000000009999" } },
    amount: { amount_total: 1000 },
    currency: { currency: "usd" },
    mode: { livemode: true },
  })) {
    const t = setup({ session: session(over) });
    assertEquals(await t.run(), "mismatch", why);
    assertEquals(t.db.rpcs.map((c) => c.name), ["wallet_give_up"], why);
  }
});

Deno.test("an event from another account, or naming another session, is ignored before Stripe is asked", async () => {
  for (const e of [{ account: "acct_other", sessionId: "cs_test_1" }, { account: ACCT, sessionId: "cs_other" }]) {
    const t = setup({});
    assertEquals(await t.run(e), "ignored");
    assertEquals([t.calls.length, t.db.rpcs.length], [0, 0]);
  }
  // A purchase of the other Stripe mode too.
  assertEquals(await setup({ row: { ...ROW, livemode: true } }).run(), "ignored");
});

Deno.test("a purchase that is not a Quick one is left to today's code", async () => {
  for (const row of [null, { ...ROW, paid_by: "customer" }]) {
    const t = setup({ row });
    assertEquals(await t.run(), "not_quick");
    assertEquals([t.calls.length, t.db.rpcs.length], [0, 0]);
  }
});

Deno.test("the event that arrives before the session is stored still credits; one that does not match writes nothing", async () => {
  const opening = { ...ROW, status: "opening", stripe_checkout_session_id: null };
  assertEquals(await setup({ row: opening }).run({ account: ACCT, sessionId: "cs_test_1" }), "credited");
  const wrong = setup({ row: opening, session: session({ amount_total: 1 }) });
  assertEquals(await wrong.run({ account: ACCT, sessionId: "cs_test_1" }), "ignored");
  assertEquals(wrong.db.rpcs, []);
  assertEquals(await setup({ row: opening }).run(), "waiting");
});

Deno.test("unpaid waits; expired ends the purchase and credits nothing", async () => {
  const open = setup({ session: session({ status: "open", payment_status: "unpaid", payment_intent: null }) });
  assertEquals(await open.run(), "waiting");
  assertEquals(open.db.ops.filter((o) => o.kind === "update"), []);
  const gone = setup({ session: session({ status: "expired", payment_status: "unpaid", payment_intent: null }) });
  assertEquals(await gone.run(), "expired");
  assertEquals([gone.db.ops.filter((o) => o.kind === "update").length, gone.settled().length], [1, 0]);
});

Deno.test("money already given back, or disputed, goes with the credit", async () => {
  const refunded = setup({ session: session({}, charge({ amount_refunded: 20000 })) });
  await refunded.run();
  assertEquals([refunded.settled()[0].args.p_gone_cents, refunded.settled()[0].args.p_gone_reason], [20000, "refund"]);

  const disputed = setup({ session: session({}, charge({ disputed: true })), disputes: [{ id: "dp_1", status: "needs_response", created: CHARGED + 60, amount: 20000 }] });
  await disputed.run();
  const a = disputed.settled()[0].args;
  assertEquals([a.p_gone_cents, a.p_dispute_status, a.p_disputed_at], [0, "needs_response", iso(CHARGED + 60)]);
  assertEquals(disputed.calls.find((c) => c.path === "disputes")?.account, ACCT);

  // Two on one charge: the open one decides, dated by this read, so the other's
  // later closing never passes for newer news.
  const before = new Date().toISOString();
  const both = setup({ session: session({}, charge({ disputed: true })), disputes: [
    { id: "dp_2", status: "won", created: CHARGED + 90, amount: 10000 },
    { id: "dp_1", status: "needs_response", created: CHARGED + 60, amount: 10000 },
  ] });
  await both.run();
  const two = both.settled()[0].args;
  assertEquals([two.p_dispute_status, String(two.p_disputed_at) >= before], ["needs_response", true]);

  const lost = setup({ session: session({}, charge({ disputed: true })), disputes: [{ id: "dp_1", status: "lost", created: CHARGED, amount: 20000 }] });
  await lost.run();
  assertEquals([lost.settled()[0].args.p_gone_cents, lost.settled()[0].args.p_gone_reason], [20000, "dispute_lost"]);
});

Deno.test("a failure throws, so whoever asked tries again", async () => {
  await assertRejects(() => setup({ settle: { error: { message: "boom" } } }).run(), Error, "wallet_quick_settle");
  // The charge is what dates the bonus and shows a refund: none, no credit.
  const t = setup({ session: session({}, "ch_1") });
  await assertRejects(() => t.run(), Error, "without its charge");
  assertEquals(t.settled(), []);
});
