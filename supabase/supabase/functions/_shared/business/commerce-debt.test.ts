// MESITA-7128: paying a Commerce debt. What a payment does to the account is
// the database's (commerce_debt_payment.test.sql); here, that one Checkout
// opens for the database's amount, that only what Stripe says now is written,
// and that an event reaches the right payment in the right Stripe mode.

import { assertEquals } from "jsr:@std/assert@1";
import { StripeError } from "../integrations/stripe/stripe.ts";
import { handlePlatformEvent } from "../premier/platform-events.ts";
import type { PlatformDeps } from "../premier/platform-event-deps.ts";
import { fakeAdmin, type FakeOp } from "../testing/fake-admin.ts";
import { debtView, recordDebtTransfer, startDebtCheckout } from "./commerce-debt.ts";
import { runDebtTick } from "./commerce-debt-sync.ts";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [PLACE, ACCOUNT, OWNER, PAYMENT] = [id(1), id(2), id(3), id(4)];
const BACK = "https://business.mesita.ai/places/x/payments";
const ROW = {
  id: PAYMENT, paid_by: "owner", status: "open", debt_cents: 22000, fee_cents: 1827, late_cents: 0, total_cents: 23827, currency: "mxn",
  livemode: false, created_at: "2026-12-16T00:00:00Z", stripe_checkout_session_id: null as string | null,
};

type World = {
  flag?: boolean;
  /** What each commerce_debt_payment_open answers, in order; the last repeats. */
  open?: Record<string, unknown>[];
  transfer?: Record<string, unknown>[];
  /** What commerce_debt_payment_sync answers. */
  synced?: Record<string, unknown>;
  named?: boolean;
  row?: typeof ROW | null;
  due?: (typeof ROW)[];
  sessions?: Record<string, Record<string, unknown>>;
  disputes?: Record<string, unknown>[];
  /** Stripe refuses to open a Checkout. */
  refuses?: boolean;
};

function world(w: World = {}) {
  const calls: { method: string; path: string; params?: Record<string, unknown>; key?: string }[] = [];
  const events = new Map<string, { processed_at: string | null }>();
  const next = (list: Record<string, unknown>[] | undefined) => (list && list.length > 1 ? list.shift()! : list?.[0] ?? {});
  const admin = fakeAdmin({
    table: (op: FakeOp) => {
      if (op.table === "app_config") return { data: { feature_flags: { commerce_terminate: w.flag !== false } } };
      if (op.table === "commerce_accounts") return { data: { owed_currency: "mxn", places: { name: "Probe" } } };
      if (op.table === "fx_daily_rates") return { data: { rate_date: "2099-01-01", quote: "MXN", rate: "18", source: "ecb", fetched_at: "2099-01-01T00:00:00Z" } };
      if (op.table === "commerce_debt_payments") return { data: w.row === undefined ? ROW : w.row };
      if (op.table === "stripe_platform_events") {
        const key = String((op.payload as { id?: string })?.id ?? op.filters.id);
        if (op.kind === "insert") {
          if (events.has(key)) return { error: { code: "23505", message: "duplicate key" } };
          events.set(key, { processed_at: null });
        } else if (op.kind === "select") return { data: { ...events.get(key), received_at: new Date().toISOString(), last_error: null } };
        else if (op.kind === "update") Object.assign(events.get(key) ?? {}, op.payload);
        return { data: [{ id: key }] };
      }
      throw new Error(`unexpected ${op.kind} on ${op.table}`);
    },
    rpc: (name) => {
      if (name === "commerce_debt_payment_open") return { data: next(w.open ?? [{ ok: true, result: "opened", payment: ROW }]) };
      if (name === "commerce_debt_transfer_record") return { data: next(w.transfer) };
      if (name === "commerce_debt_payment_session") return { data: w.named !== false };
      if (name === "commerce_debt_payments_due") return { data: w.due ?? [] };
      if (name === "commerce_debt_payment_sync") return { data: { ok: true, changed: true, status: "clearing", account_status: "clearing", ...w.synced } };
      throw new Error(`unexpected rpc ${name}`);
    },
  });
  const stripe = (method: "GET" | "POST" | "DELETE", path: string, params?: Record<string, unknown>, opts?: { idempotencyKey?: string }) => {
    calls.push({ method, path, params, key: opts?.idempotencyKey });
    if (method === "POST" && path === "checkout/sessions") {
      if (w.refuses) return Promise.reject(new StripeError(path, "api_error", "", 500, "boom"));
      return Promise.resolve({ id: "cs_new", url: "https://checkout.stripe.com/new" });
    }
    if (path.endsWith("/expire")) return Promise.resolve({});
    if (path === "disputes") return Promise.resolve({ data: w.disputes ?? [] });
    const session = w.sessions?.[decodeURIComponent(path.replace("checkout/sessions/", ""))];
    return session ? Promise.resolve(session) : Promise.reject(new Error(`unexpected Stripe call ${method} ${path}`));
  };
  const universe = { stripe: stripe as never, livemode: false };
  const synced = () => admin.rpcs.filter((r) => r.name === "commerce_debt_payment_sync").map((r) => r.args.p_stripe as Record<string, unknown>);
  return { admin, calls, universe, synced, wrote: () => calls.filter((c) => c.method === "POST").map((c) => c.path) };
}

const start = (w: ReturnType<typeof world>, more: Record<string, unknown> = {}) =>
  startDebtCheckout(
    w.admin.client,
    { placeId: PLACE, accountId: ACCOUNT, returnUrl: BACK, lang: "en", ...more },
    { paidBy: "owner", payerId: OWNER, email: "o@example.com" },
    "t",
    { universe: w.universe, wait: () => Promise.resolve() },
  );

const paidSession = (bt: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({
  id: "cs_1", status: "complete", payment_status: "paid", amount_total: 23827, currency: "mxn", livemode: false, metadata: { payment_id: PAYMENT },
  payment_intent: {
    id: "pi_1",
    latest_charge: {
      id: "ch_1",
      amount_refunded: 0,
      balance_transaction: { id: "txn_1", status: "pending", available_on: 1_802_217_600, amount: 1324, fee: 102, currency: "usd", exchange_rate: 0.0555556, ...bt },
    },
  },
  ...more,
});

// ── The start ──────────────────────────────────────────────────────────────

Deno.test("the Checkout is the database's amount, in the debt's currency, on Mesita's own account", async () => {
  const w = world();
  const res = await start(w);
  const body = await res.json();
  assertEquals([res.status, body.url, body.resumed, body.total_cents, body.currency], [200, "https://checkout.stripe.com/new", false, 23827, "MXN"]);
  const call = w.calls.find((c) => c.path === "checkout/sessions")!;
  const lines = call.params!.line_items as { price_data: { currency: string; unit_amount: number } }[];
  assertEquals(lines.map((l) => [l.price_data.unit_amount, l.price_data.currency]), [[22000, "mxn"], [1827, "mxn"]]);
  assertEquals(call.params!.metadata, { mesita_kind: "commerce_debt", payment_id: PAYMENT, commerce_account_id: ACCOUNT, place_id: PLACE });
  assertEquals(call.params!.payment_intent_data, { metadata: call.params!.metadata });
  assertEquals([call.params!.mode, call.params!.adaptive_pricing, call.key], ["payment", { enabled: false }, `commerce-debt:${PAYMENT}`]);
  const open = w.admin.rpcs.find((r) => r.name === "commerce_debt_payment_open")!.args;
  assertEquals([open.p_paid_by, open.p_payer_id, open.p_livemode, open.p_min_cents], ["owner", OWNER, false, 1000]);
});

Deno.test("the flag off, a foreign return address and a refusal open nothing", async () => {
  const off = world({ flag: false });
  assertEquals((await start(off)).status, 404);
  assertEquals(off.admin.rpcs.length, 0);
  const foreign = world();
  assertEquals((await (await start(foreign, { returnUrl: "https://evil.example/x" })).json()).code, "return_url_invalid");
  const refused = world({ open: [{ ok: false, code: "fee_not_set" }] });
  const res = await start(refused);
  assertEquals([res.status, (await res.json()).code], [409, "fee_not_set"]);
  assertEquals([...off.wrote(), ...foreign.wrote(), ...refused.wrote()], []);
});

Deno.test("two taps are one Checkout: the second waits, then gets the first's back", async () => {
  const named = { ...ROW, stripe_checkout_session_id: "cs_1" };
  const w = world({
    open: [{ ok: false, code: "in_progress" }, { ok: true, result: "resume", payment: named }],
    sessions: { cs_1: { id: "cs_1", status: "open", payment_status: "unpaid", url: "https://checkout.stripe.com/1", metadata: { payment_id: PAYMENT } } },
  });
  const body = await (await start(w)).json();
  assertEquals([body.url, body.resumed, w.wrote()], ["https://checkout.stripe.com/1", true, []]);
});

Deno.test("a debt that moved ends the old Checkout and writes what became of it before a new one opens", async () => {
  const w = world({
    open: [{ ok: true, result: "replace", payment: { ...ROW, stripe_checkout_session_id: "cs_1" } }, { ok: true, result: "opened", payment: { ...ROW, id: id(5) } }],
    sessions: { cs_1: { id: "cs_1", status: "expired", payment_status: "unpaid", metadata: { payment_id: PAYMENT } } },
  });
  assertEquals((await start(w)).status, 200);
  assertEquals(w.wrote(), ["checkout/sessions/cs_1/expire", "checkout/sessions"]);
  assertEquals(w.synced(), [{ session_id: "cs_1", session: "expired", paid: false }]);
});

Deno.test("a Checkout Stripe refuses, or its row no longer waits for, frees the debt and sends nobody to pay", async () => {
  for (const w of [world({ refuses: true }), world({ named: false })]) {
    const res = await start(w);
    assertEquals([res.status, (await res.json()).url], [502, undefined]);
    assertEquals(w.synced(), [{ session: "expired", paid: false }]);
  }
});

// ── A transfer ─────────────────────────────────────────────────────────────

Deno.test("a transfer ends an open Checkout first; a wrong amount says what is owed", async () => {
  const input = { place_id: PLACE, commerce_account_id: ACCOUNT, amount_cents: 22000, reference: " SPEI 1 ", note: "Seen" };
  const w = world({
    transfer: [{ ok: false, code: "payment_open", payment: { ...ROW, stripe_checkout_session_id: "cs_1" } }, { ok: true, already: false }],
    sessions: { cs_1: { id: "cs_1", status: "expired", payment_status: "unpaid", metadata: { payment_id: PAYMENT } } },
  });
  const done = await recordDebtTransfer(w.admin.client, id(6), input, { universe: w.universe });
  assertEquals([done.ok, done.ok && done.result.reference, w.wrote()], [true, "SPEI 1", ["checkout/sessions/cs_1/expire"]]);

  const wrong = world({ transfer: [{ ok: false, code: "amount_mismatch", owed_cents: 22000, currency: "mxn" }] });
  const no = await recordDebtTransfer(wrong.admin.client, id(6), { ...input, amount_cents: 1 }, { universe: wrong.universe });
  assertEquals(no.ok ? null : [no.response.status, await no.response.json()], [
    409,
    { owed_cents: 22000, currency: "MXN", ok: false, code: "amount_mismatch", error: "That is not what the place owes" },
  ]);
  for (const amount_cents of [0, -5, 1.5, "22000", null]) {
    const bad = await recordDebtTransfer(wrong.admin.client, id(6), { ...input, amount_cents }, { universe: wrong.universe });
    assertEquals(bad.ok ? 200 : bad.response.status, 400);
  }
});

// ── What Stripe says ───────────────────────────────────────────────────────

const deps = (w: ReturnType<typeof world>, more: Partial<PlatformDeps> = {}): PlatformDeps => ({
  admin: w.admin.client,
  // Premier's own key, in the other mode: a debt never reads it.
  stripe: (() => Promise.reject(new Error("Premier's Stripe"))) as never,
  livemode: true,
  nowMs: Date.now(),
  placeDb: {} as never,
  places: {} as never,
  background: () => {},
  payments: w.universe,
  ...more,
});
const event = (type: string, object: Record<string, unknown>, livemode = false, evt = "evt_1") => ({ id: evt, type, livemode, created: 1, data: { object } });
const MINE = { mesita_kind: "commerce_debt", payment_id: PAYMENT };
const NAMED = { ...ROW, stripe_checkout_session_id: "cs_1" };

Deno.test("a paid event writes what Stripe says now, once, in the payments mode", async () => {
  const w = world({ row: NAMED, sessions: { cs_1: paidSession() } });
  const paid = event("checkout.session.completed", { id: "cs_1", payment_status: "paid", amount_total: 1, metadata: MINE });
  const first = await handlePlatformEvent(deps(w), paid);
  assertEquals([first.status, first.body.outcome, first.body.account], [200, "clearing", "clearing"]);
  assertEquals((await handlePlatformEvent(deps(w), paid)).body, { ok: true, ignored: "replay" });
  assertEquals(w.synced(), [{
    session_id: "cs_1", session: "complete", paid: true, amount_cents: 23827, currency: "mxn", livemode: false, payment_intent: "pi_1", charge: "ch_1",
    refunded_cents: 0, dispute: null,
    balance: { available: false, available_on: new Date(1_802_217_600_000).toISOString(), currency: "usd", amount_cents: 1324, fee_cents: 102, rate: 0.0555556 },
  }]);
});

Deno.test("the other mode's event, an unknown payment and no key write nothing", async () => {
  const w = world({ row: NAMED, sessions: { cs_1: paidSession() } });
  const object = { id: "cs_1", payment_status: "paid", metadata: MINE };
  assertEquals((await handlePlatformEvent(deps(w), event("checkout.session.completed", object, true))).body, { ok: true, ignored: "livemode" });
  assertEquals((await handlePlatformEvent(deps(w, { payments: null }), event("checkout.session.completed", object))).status, 503);
  const none = world({ row: null });
  assertEquals((await handlePlatformEvent(deps(none), event("checkout.session.completed", object))).body, { ok: true, ignored: "unknown_row" });
  assertEquals([...w.synced(), ...none.synced()], []);
});

Deno.test("a paid event whose payment stays open is asked of Stripe again", async () => {
  const w = world({ row: NAMED, sessions: { cs_1: paidSession() }, synced: { status: "open", changed: false } });
  const answer = await handlePlatformEvent(deps(w), event("checkout.session.completed", { id: "cs_1", payment_status: "paid", metadata: MINE }));
  assertEquals([answer.status, answer.body.reason], [500, "still_open"]);
});

Deno.test("a dispute finds its payment by PaymentIntent; the worst one counts, and won money must be back", async () => {
  const moves = (...m: [number, string][]) => m.map(([amount, status], i) => ({ id: `t${i}`, amount, status, available_on: 1_802_217_600 + i }));
  const cases: [Record<string, unknown>[], unknown, boolean][] = [
    [[{ id: "dp_1", status: "warning_needs_response" }], { id: "dp_1", status: "watch" }, true],
    [[{ id: "dp_1", status: "needs_response", balance_transactions: moves([-1324, "available"]) }], { id: "dp_1", status: "open" }, false],
    [[{ id: "dp_2", status: "won" }, { id: "dp_1", status: "lost" }], { id: "dp_1", status: "lost" }, true],
    [[{ id: "dp_1", status: "won", balance_transactions: moves([-1324, "available"]) }], { id: "dp_1", status: "won" }, false],
    [[{ id: "dp_1", status: "won", balance_transactions: moves([-1324, "available"], [1324, "pending"]) }], { id: "dp_1", status: "won" }, false],
    [[{ id: "dp_1", status: "won", balance_transactions: moves([-1324, "available"], [1324, "available"]) }], { id: "dp_1", status: "won" }, true],
  ];
  for (const [disputes, fact, available] of cases) {
    const w = world({ row: { ...NAMED, status: "settled" }, sessions: { cs_1: paidSession({ status: "available" }) }, disputes });
    assertEquals((await handlePlatformEvent(deps(w), event("charge.dispute.created", { id: "dp_1", payment_intent: "pi_1" }))).status, 200);
    const said = w.synced()[0];
    assertEquals([said.dispute, (said.balance as { available: boolean }).available], [fact, available]);
  }
});

Deno.test("the cron settles what is available, ends what nobody owes, and one bad row holds no other", async () => {
  const old = { ...ROW, id: id(5), created_at: "2020-01-01T00:00:00Z" };
  const w = world({ due: [{ ...NAMED, stripe_checkout_session_id: "cs_gone" }, old, { ...NAMED, status: "clearing" }], sessions: { cs_1: paidSession({ status: "available" }) } });
  const report = await runDebtTick({ admin: w.admin.client, ...w.universe, now: Date.now });
  assertEquals(report, { rows: 3, changed: 1, failed: 1 });
  assertEquals(w.synced().map((s) => [s.session, s.paid, (s.balance as { available?: boolean } | undefined)?.available]), [["expired", false, undefined], ["complete", true, true]]);

  const gone = world({
    due: [NAMED],
    sessions: { cs_1: { id: "cs_1", status: "open", payment_status: "unpaid", metadata: { payment_id: PAYMENT } } },
    synced: { status: "open", account_status: "settled", changed: false },
  });
  await runDebtTick({ admin: gone.admin.client, ...gone.universe, now: Date.now });
  assertEquals(gone.wrote(), ["checkout/sessions/cs_1/expire"]);
});

Deno.test("a screen never offers to pay while a payment is in review, and an unpaid Checkout is no payment", () => {
  const quote = { ok: true, fee_cents: 1827, late_cents: 0, total_cents: 23827 };
  const view = (status: string) => debtView({ quote, payment: { ...ROW, status } as never });
  assertEquals([view("needs_review").quote, view("needs_review").blocked], [null, "payment_in_review"]);
  assertEquals([view("expired").payment, view("open").payment, view("open").quote?.total_cents], [null, null, 23827]);
  assertEquals(debtView({ quote: { ok: false, code: "fee_not_set" }, payment: null }), { quote: null, blocked: "fee_not_set", payment: null });
});
