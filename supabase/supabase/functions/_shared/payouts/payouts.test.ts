// Paying a person (MESITA-7129). What must never happen: money sent twice,
// sent while the flag is off or no financial account is set, sent in the other
// Stripe mode, or a returned payout read as Paid. The database and Stripe are
// fakes; payout_open's own rules run in tests/database/payouts.test.sql.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { payoutsStripeKey, StripeError } from "../integrations/stripe/stripe.ts";
import type { StripeV2Call } from "../integrations/stripe/stripe-v2.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { signPayload } from "../wallet/connect-event-signature.ts";
import { handlePayoutEvent, type PayoutEvent, receivePayoutEvent } from "./events.ts";
import { answerPayoutAccountGet, type PayeeRow, type PayoutDeps, refreshPayee, startPayoutAccount } from "./payee.ts";
import { cancelPayout, openPayout, type PayoutRequest, type PayoutRow, payoutState, syncPayout, whoFixes } from "./payout.ts";

type Json = Record<string, unknown>;

const GUEST = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PAYEE = "33333333-3333-4333-8333-333333333333";
const ADMIN = "44444444-4444-4444-8444-444444444444";
const REFUND = "55555555-5555-4555-8555-555555555555";
const press = (n: number) => `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`;
const NOW = Date.parse("2026-12-16T12:00:00Z");
const user = (id = GUEST) => ({ id, email: "ana@example.com", emailLower: "ana@example.com", phone: null, raw: {} }) as unknown as AuthedUser;

const payeeRow = (over: Partial<PayeeRow> = {}): PayeeRow => ({
  id: PAYEE,
  consumer_id: GUEST,
  livemode: false,
  stripe_recipient_id: "acct_1",
  stripe_payout_method_id: "bank_1",
  ready: true,
  bank_changed_at: null,
  ...over,
});

/** The tables these modules touch, as Postgres answers them: an update lands
 *  only while its filters still hold, and payout_open gives one payout per
 *  press and per thing paid. */
function world(opts: { flag?: boolean; refundAccount?: string | null; payees?: PayeeRow[]; livemode?: boolean; stripeOff?: boolean } = {}) {
  const payees: PayeeRow[] = opts.payees ?? [payeeRow()];
  const payouts: PayoutRow[] = [];
  const events: Array<Json & { id: string }> = [];
  const refundAccount = opts.refundAccount === undefined ? "fa_refunds" : opts.refundAccount;
  const rowsOf: Record<string, Json[]> = { payees: payees as unknown as Json[], payouts: payouts as unknown as Json[], stripe_platform_events: events };

  const matches = (row: Json, op: FakeOp) =>
    Object.entries(op.filters).every(([key, want]) => {
      // The replay guard's one take-over rule: a noted failure, or a dead attempt.
      if (key === "or") return !!row.last_error || String(row.received_at) < String(want).split("received_at.lt.")[1];
      const [col, how] = key.split(":");
      if (how === "in") return (want as unknown[]).includes(row[col]);
      if (how === "is") return (row[col] ?? null) === want;
      return row[col] === want;
    });

  const table = (op: FakeOp): FakeResult => {
    if (op.table === "app_config") return { data: { feature_flags: { global_payouts: opts.flag ?? true } } };
    if (op.table === "payout_config") return { data: { refund_account: refundAccount, referral_account: null } };
    const rows = rowsOf[op.table];
    if (!rows) throw new Error(`no such table here: ${op.table}`);
    if (op.kind === "insert") {
      const row = op.payload as Json;
      if (rows.some((r) => r.id === row.id)) return { error: { code: "23505", message: "duplicate key" } };
      rows.push({ processed_at: null, last_error: null, received_at: new Date(NOW).toISOString(), ...row });
      return { data: null };
    }
    if (op.kind === "upsert") {
      const row = op.payload as { consumer_id: string; livemode: boolean };
      if (!payees.some((p) => p.consumer_id === row.consumer_id && p.livemode === row.livemode)) {
        payees.push(payeeRow({ id: crypto.randomUUID(), ...row, stripe_recipient_id: null, stripe_payout_method_id: null, ready: false }));
      }
      return { data: null };
    }
    const hit = rows.filter((r) => matches(r, op));
    if (op.kind === "update") for (const r of hit) Object.assign(r, op.payload);
    const copies = hit.map((r) => ({ ...r }));
    return { data: op.single ? (copies[0] ?? null) : copies };
  };

  const rpc = (name: string, args: Json): FakeResult => {
    if (name !== "payout_open") throw new Error(`no such function here: ${name}`);
    const payee = payees.find((p) => p.consumer_id === args.p_consumer_id && p.livemode === args.p_livemode)!;
    const same = payouts.find((p) => p.request_id === args.p_request_id);
    if (same) return { data: { result: "joined", payout: { ...same } } };
    const taken = payouts.find((p) => p.status !== "canceled" && p.pays.some((id) => (args.p_pays as string[]).includes(id)));
    if (taken) return { data: { result: "taken", payout: { ...taken } } };
    const row: PayoutRow = {
      id: crypto.randomUUID(),
      request_id: String(args.p_request_id),
      payee_id: payee.id,
      livemode: payee.livemode,
      kind: args.p_kind as PayoutRow["kind"],
      pays: args.p_pays as string[],
      amount_cents: Number(args.p_amount_cents),
      currency: String(args.p_currency),
      financial_account: refundAccount!,
      stripe_payout_method_id: payee.stripe_payout_method_id!,
      stripe_payout_id: null,
      status: "sending",
      failure_code: null,
      failure_detail: null,
      pressed_by: String(args.p_pressed_by),
      version: 1,
      created_at: new Date().toISOString(),
      posted_at: null,
      returned_at: null,
    };
    payouts.push(row);
    return { data: { result: "opened", payout: { ...row } } };
  };

  const stripe = fakeStripe(opts.livemode ?? false);
  const fake = fakeAdmin({ table, rpc });
  const deps: PayoutDeps = { admin: fake.client, stripe: opts.stripeOff ? null : stripe.call, livemode: opts.livemode ?? false, wait: () => Promise.resolve() };
  return { payees, payouts, events, stripe, deps, fake };
}

/** Stripe's v2 API as these calls meet it: one object per idempotency key, and
 *  every read answers the object as it is now. `fail` makes the next sends go
 *  wrong: "lost" makes the payout and drops the answer. */
function fakeStripe(livemode: boolean) {
  const calls: Array<{ method: string; path: string; params?: Json; context?: string }> = [];
  const intents = new Map<string, Json>();
  const byKey = new Map<string, Json>();
  const state = {
    available: 1_000_000,
    account: { status: "active", chosen: "bank_1" as string | null },
    banks: [{ id: "bank_1", created: "2026-12-01T00:00:00Z" }],
    fail: [] as Array<"lost" | StripeError>,
  };
  const call: StripeV2Call = async (method, path, params, opts) => {
    calls.push({ method, path, params, context: opts?.context });
    await Promise.resolve();
    if (path.startsWith("money_management/financial_accounts/")) {
      return { id: path.split("/")[2], livemode, status: "open", balance: { available: { usd: { value: state.available, currency: "usd" } } } };
    }
    if (method === "GET" && path === "money_management/payout_methods") {
      return { data: state.banks.map((b) => ({ ...b, type: "bank_account", bank_account: { archived: false }, usage_status: { payments: "eligible" } })) };
    }
    if (path === "core/account_links") return { url: "https://connect.stripe.com/form", expires_at: "2026-12-16T12:05:00Z" };
    if (path.startsWith("core/accounts")) {
      const key = opts?.idempotencyKey;
      const account = {
        id: path.split("/")[2] ?? byKey.get(key!)?.id ?? `acct_new${byKey.size}`,
        livemode,
        configuration: { recipient: { capabilities: { bank_accounts: { local: { status: state.account.status } } } } },
        defaults: { payout_methods: state.account.chosen ? { mxn: state.account.chosen } : {} },
      };
      if (key) byKey.set(key, account);
      return account;
    }
    if (method === "POST" && path === "money_management/payout_intents") {
      const fail = state.fail.shift();
      if (fail instanceof StripeError) throw fail;
      const key = opts!.idempotencyKey!;
      let intent = byKey.get(key);
      if (!intent) {
        intent = { id: `poi_${intents.size + 1}`, livemode, status: "processing", status_transitions: {}, next_action: null, metadata: params!.metadata, request: params };
        byKey.set(key, intent);
        intents.set(String(intent.id), intent);
      }
      if (fail === "lost") throw new TypeError("connection reset");
      return { ...intent };
    }
    const [, , id, action] = path.split("/");
    const intent = intents.get(id);
    if (!intent) throw new StripeError(path, "invalid_request_error", "not_found", 404, "No such payout");
    if (action === "cancel") {
      if (!["pending", "requires_action"].includes(String(intent.status))) throw new StripeError(path, "invalid_request_error", "payout_intent_not_cancelable", 400, "Too late");
      intent.status = "canceled";
    }
    return { ...intent };
  };
  const set = (id: string, next: Json) => void Object.assign(intents.get(id)!, next);
  return {
    call,
    calls,
    intents,
    state,
    posted: (id: string) => set(id, { status: "posted", status_transitions: { posted_at: "2026-12-16T13:00:00Z" }, next_action: null }),
    failed: (id: string, reason: string) => set(id, { status: "requires_action", next_action: { type: "handle_failure", handle_failure: { failure_reason: reason } } }),
  };
}

const pay = (n = 1, over: Partial<PayoutRequest> = {}): PayoutRequest => ({
  request_id: press(n),
  consumer_id: GUEST,
  kind: "refund",
  pays: [REFUND],
  amount_cents: 50_000,
  currency: "mxn",
  pressed_by: ADMIN,
  ...over,
});

const event = (id: string, type: string, about: string, over: Partial<PayoutEvent> = {}): PayoutEvent => ({
  id,
  type,
  livemode: false,
  created: new Date(NOW).toISOString(),
  context: null,
  related_object: { id: about },
  ...over,
});
const PAYOUT_EVENT = "v2.money_management.payout_intent.";

// ── Nothing leaves ─────────────────────────────────────────────────────────

Deno.test("MESITA-7129: with the flag off nothing is read from the payouts tables and Stripe is never called", async () => {
  const w = world({ flag: false });
  assertEquals(await openPayout(w.deps, pay()), { ok: false, code: "not_available" });
  assertEquals(await cancelPayout(w.deps, press(1)), { ok: false, code: "not_available" });
  assertEquals((await startPayoutAccount(w.deps, user(), { return_url: "https://landing.mesita.ai/app/return" })).status, 404);
  assertEquals((await answerPayoutAccountGet(w.deps, user(), { returned: true })).status, 404);
  assertEquals((await handlePayoutEvent(w.deps, event("evt_1", `${PAYOUT_EVENT}posted`, "poi_1"), NOW)).status, 404);
  assertEquals(w.stripe.calls, []);
  assertEquals(w.fake.rpcs, []);
  assertEquals(w.fake.ops.every((op) => op.table === "app_config"), true);
});

Deno.test("MESITA-7129: with no financial account, no key, no bank account or no money, nothing is opened or sent", async () => {
  const cases: Array<[ReturnType<typeof world>, string]> = [
    [world({ refundAccount: null }), "not_set_up"],
    [world({ stripeOff: true }), "stripe_off"],
    [world({ payees: [] }), "needs_bank"],
    [world({ payees: [payeeRow({ stripe_recipient_id: null, stripe_payout_method_id: null, ready: false })] }), "needs_bank"],
  ];
  const restricted = world();
  restricted.stripe.state.account.status = "restricted";
  cases.push([restricted, "needs_bank"]);
  const empty = world();
  empty.stripe.state.available = 0;
  cases.push([empty, "not_enough_money"]);
  for (const [w, code] of cases) {
    assertEquals(await openPayout(w.deps, pay()), { ok: false, code });
    assertEquals(w.payouts.length, 0);
    assertEquals(w.stripe.intents.size, 0);
  }
  const short = world();
  short.stripe.state.available = 49_999;
  assertEquals(await openPayout(short.deps, pay(1, { currency: "usd" })), { ok: false, code: "not_enough_money" });
  assertEquals(short.stripe.intents.size, 0);
});

// ── One payout ─────────────────────────────────────────────────────────────

Deno.test("MESITA-7129: a double tap, and two admins at once, send one payout", async () => {
  const w = world();
  const results = await Promise.all([openPayout(w.deps, pay(1)), openPayout(w.deps, pay(1)), openPayout(w.deps, pay(2))]);
  assertEquals(results.map((r) => r.ok), [true, true, true]);
  assertEquals(w.payouts.length, 1);
  assertEquals(w.stripe.intents.size, 1);
  assertEquals([...w.stripe.intents.values()][0].request, {
    from: { financial_account: "fa_refunds", currency: "usd" },
    to: { recipient: "acct_1", payout_method: "bank_1", currency: "mxn" },
    amount: { value: 50_000, currency: "mxn" },
    description: "Mesita refund",
    metadata: { mesita_payout_id: w.payouts[0].id },
  });
});

Deno.test("MESITA-7129: a lost answer reads as not confirmed, and pressing again finds the same payout", async () => {
  const w = world();
  w.stripe.state.fail = ["lost"];
  const first = await openPayout(w.deps, pay(1));
  assertEquals([first.ok, !first.ok && first.code, w.payouts[0].status], [false, "stripe", "sending"]);
  assertEquals(payoutState(w.payees[0], w.payouts[0]), { state: "problem", reason: "not_confirmed" });
  assertEquals(!(await cancelPayout(w.deps, w.payouts[0].id)).ok, true);

  const again = await openPayout(w.deps, pay(2));
  assertEquals([again.ok, w.payouts.length, w.stripe.intents.size], [true, 1, 1]);
  assertEquals(payoutState(w.payees[0], w.payouts[0]), { state: "on_its_way", reason: null });
});

Deno.test("MESITA-7129: a lost answer older than Stripe's key is never sent again", async () => {
  const w = world();
  w.stripe.state.fail = ["lost"];
  await openPayout(w.deps, pay(1));
  w.payouts[0].created_at = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const again = await openPayout(w.deps, pay(1));
  assertEquals(!again.ok && again.code, "check_stripe");
  assertEquals(w.stripe.intents.size, 1);
});

Deno.test("MESITA-7129: what is paid is never paid again; what failed is canceled first, then paid once", async () => {
  const w = world();
  await openPayout(w.deps, pay(1));
  w.stripe.failed("poi_1", "payout_method_closed");
  await syncPayout(w.deps, w.payouts[0].id);
  assertEquals(w.payouts[0].status, "needs_bank");

  assertEquals((await openPayout(w.deps, pay(2))).ok, true);
  assertEquals([w.stripe.intents.get("poi_1")!.status, w.payouts.map((p) => p.status)], ["canceled", ["canceled", "sending"]]);

  w.stripe.posted("poi_2");
  await syncPayout(w.deps, w.payouts[1].id);
  const third = await openPayout(w.deps, pay(3));
  assertEquals(!third.ok && third.code, "already_paid");
  const cancel = await cancelPayout(w.deps, w.payouts[1].id);
  assertEquals(!cancel.ok && cancel.code, "already_paid");
  assertEquals(w.stripe.intents.size, 2);
});

Deno.test("MESITA-7129: a payout Mesita holds as failed that Stripe has since posted is not sent again", async () => {
  const w = world();
  await openPayout(w.deps, pay(1));
  w.stripe.failed("poi_1", "insufficient_funds");
  await syncPayout(w.deps, w.payouts[0].id);
  assertEquals(w.payouts[0].status, "needs_staff");
  w.stripe.posted("poi_1");
  const again = await openPayout(w.deps, pay(2));
  assertEquals([!again.ok && again.code, w.payouts.length, w.payouts[0].status, w.stripe.intents.size], ["already_paid", 1, "posted", 1]);
});

Deno.test("MESITA-7129: Stripe's no leaves nothing to send; a key or rate refusal leaves it unconfirmed", async () => {
  const no = world();
  no.stripe.state.fail = [new StripeError("payout_intents", "invalid_request_error", "outbound_payment_not_allowed", 400, "No")];
  const refused = await openPayout(no.deps, pay(1));
  assertEquals([!refused.ok && refused.code, no.payouts[0].failure_code], ["needs_staff", "outbound_payment_not_allowed"]);

  const busy = world();
  busy.stripe.state.fail = [new StripeError("payout_intents", "rate_limit_error", "rate_limit", 429, "Slow down")];
  const unknown = await openPayout(busy.deps, pay(1));
  assertEquals([!unknown.ok && unknown.code, busy.payouts[0].status], ["stripe", "sending"]);
});

// ── Stripe's events ────────────────────────────────────────────────────────

Deno.test("MESITA-7129: a repeated or out-of-order event changes nothing", async () => {
  const w = world();
  await openPayout(w.deps, pay(1));
  w.stripe.posted("poi_1");
  const posted = event("evt_posted", `${PAYOUT_EVENT}posted`, "poi_1");
  assertEquals((await handlePayoutEvent(w.deps, posted, NOW)).body.outcome, "posted");
  const paid = { ...w.payouts[0] };

  assertEquals((await handlePayoutEvent(w.deps, posted, NOW)).body, { ok: true, ignored: "replay" });
  assertEquals(w.payouts[0], paid);
  const late = await handlePayoutEvent(w.deps, event("evt_processing", `${PAYOUT_EVENT}processing`, "poi_1"), NOW);
  assertEquals([late.body.outcome, w.payouts[0].posted_at], ["posted", paid.posted_at]);
});

Deno.test("MESITA-7129: a payout the bank returned is never Paid, even when its posted event comes last", async () => {
  const w = world();
  await openPayout(w.deps, pay(1));
  w.stripe.posted("poi_1");
  await handlePayoutEvent(w.deps, event("evt_1", `${PAYOUT_EVENT}posted`, "poi_1"), NOW);
  assertEquals(payoutState(w.payees[0], w.payouts[0]).state, "paid");

  w.stripe.failed("poi_1", "payout_method_invalid_account_number");
  await handlePayoutEvent(w.deps, event("evt_2", `${PAYOUT_EVENT}requires_action`, "poi_1"), NOW);
  await handlePayoutEvent(w.deps, event("evt_3", `${PAYOUT_EVENT}posted`, "poi_1"), NOW);
  const row = w.payouts[0];
  assertEquals([row.status, row.posted_at, typeof row.returned_at], ["needs_bank", null, "string"]);
  assertEquals(payoutState(w.payees[0], row), { state: "needs_bank", reason: "payout_method_invalid_account_number" });
  assertEquals(payoutState({ ready: true, stripe_payout_method_id: "bank_2" }, row), { state: "ready", reason: null });
});

Deno.test("MESITA-7129: an older answer from Stripe never lands over a newer one", async () => {
  const w = world();
  await openPayout(w.deps, pay(1));
  w.stripe.posted("poi_1");
  // This reader holds "posted" while another stores the return.
  let held = false;
  const slow: StripeV2Call = async (method, path, params, opts) => {
    const answer = await w.stripe.call(method, path, params, opts);
    if (!held) {
      held = true;
      w.stripe.failed("poi_1", "payout_method_closed");
      await syncPayout(w.deps, w.payouts[0].id);
    }
    return answer;
  };
  assertEquals((await syncPayout({ ...w.deps, stripe: slow }, w.payouts[0].id)).status, "needs_bank");
});

Deno.test("MESITA-7129: an event that beats the press's own answer finds the payout; another account's payout is not ours", async () => {
  const w = world();
  w.stripe.state.fail = ["lost"];
  await openPayout(w.deps, pay(1));
  assertEquals((await handlePayoutEvent(w.deps, event("evt_1", `${PAYOUT_EVENT}created`, "poi_1"), NOW)).body.outcome, "sending");
  assertEquals(w.payouts[0].stripe_payout_id, "poi_1");

  w.stripe.intents.set("poi_x", { id: "poi_x", livemode: false, status: "posted", metadata: {} });
  assertEquals((await handlePayoutEvent(w.deps, event("evt_2", `${PAYOUT_EVENT}posted`, "poi_x"), NOW)).body, { ok: true, ignored: "not_mesita" });
});

Deno.test("MESITA-7129: a failed read of Stripe leaves the event for the next delivery", async () => {
  const w = world();
  await openPayout(w.deps, pay(1));
  const down: StripeV2Call = () => Promise.reject(new TypeError("down"));
  const posted = event("evt_1", `${PAYOUT_EVENT}posted`, "poi_1");
  w.stripe.posted("poi_1");
  assertEquals((await handlePayoutEvent({ ...w.deps, stripe: down }, posted, NOW)).status, 500);
  assertEquals([w.events[0].processed_at, w.payouts[0].status], [null, "sending"]);
  assertEquals((await handlePayoutEvent(w.deps, posted, NOW)).body.outcome, "posted");
});

Deno.test("MESITA-7129: the event door trusts only a signed v2 event", async () => {
  const raw = JSON.stringify({ object: "v2.core.event", ...event("evt_1", `${PAYOUT_EVENT}posted`, "poi_1") });
  const nowSec = NOW / 1000;
  const signature = await signPayload("whsec_test", raw, nowSec);
  const run = () => Promise.resolve({ status: 200, body: { ok: true } });
  const at = async (over: Partial<Parameters<typeof receivePayoutEvent>[0]>) => (await receivePayoutEvent({ raw, signature, secret: "whsec_test", nowSec, ...over }, run)).status;
  assertEquals(await at({}), 200);
  assertEquals(await at({ secret: "" }), 503);
  assertEquals(await at({ signature: null }), 400);
  assertEquals(await at({ raw: raw.replace("poi_1", "poi_2") }), 400);
  assertEquals(await at({ nowSec: nowSec + 301 }), 400);
  const v1 = JSON.stringify({ object: "event", id: "evt_1", type: "payout.paid", livemode: false });
  assertEquals(await at({ raw: v1, signature: await signPayload("whsec_test", v1, nowSec) }), 400);
});

// ── Test and live ──────────────────────────────────────────────────────────

Deno.test("MESITA-7129: test and live never mix", async () => {
  const live = world({ livemode: true });
  assertEquals(await openPayout(live.deps, pay()), { ok: false, code: "needs_bank" });
  assertEquals(live.stripe.calls, []);

  const w = world();
  await openPayout(w.deps, pay(1));
  assertEquals((await handlePayoutEvent(w.deps, event("evt_1", `${PAYOUT_EVENT}posted`, "poi_1", { livemode: true }), NOW)).body, { ok: true, ignored: "livemode" });
  assertEquals(w.events.length, 0);
  await assertRejects(() => syncPayout({ ...w.deps, livemode: true }, w.payouts[0].id), Error, "other Stripe mode");
  w.stripe.intents.get("poi_1")!.livemode = true;
  await assertRejects(() => syncPayout(w.deps, w.payouts[0].id), Error, "other mode");
  assertEquals(w.payouts[0].status, "sending");
});

Deno.test("MESITA-7129: the live payouts key is a restricted live key, and only where live Stripe is allowed", () => {
  const key = (env: Record<string, string>) => payoutsStripeKey((name) => env[name]);
  const live = { PAYMENTS_STRIPE_MODE: "live", STRIPE_ALLOW_LIVE: "true", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_SECRET_KEY_LIVE: "sk_live_x" };
  assertEquals(key({ ...live, STRIPE_PAYOUTS_KEY_LIVE: "rk_live_x" }), "rk_live_x");
  assertEquals(key(live), null);
  assertEquals(key({ ...live, STRIPE_PAYOUTS_KEY_LIVE: "sk_live_x" }), null);
  assertEquals(key({ ...live, STRIPE_PAYOUTS_KEY_LIVE: "rk_test_x" }), null);
  assertEquals(key({ ...live, STRIPE_ALLOW_LIVE: "", STRIPE_PAYOUTS_KEY_LIVE: "rk_live_x" }), null);
});

// ── The person paid ────────────────────────────────────────────────────────

Deno.test("MESITA-7129: two first taps make one recipient, and a guest reaches only their own row", async () => {
  const w = world({ payees: [payeeRow({ consumer_id: OTHER })] });
  const body = { return_url: "https://landing.mesita.ai/app/return" };
  const answers = await Promise.all([startPayoutAccount(w.deps, user(), body), startPayoutAccount(w.deps, user(), body)]);
  assertEquals(answers.map((r) => r.status), [200, 200]);
  const mine = w.payees.filter((p) => p.consumer_id === GUEST);
  assertEquals([mine.length, mine[0].stripe_recipient_id === "acct_1", w.payees[0].stripe_recipient_id], [1, false, "acct_1"]);
  const links = w.stripe.calls.filter((c) => c.path === "core/account_links").map((c) => c.params!.account);
  assertEquals(links, [mine[0].stripe_recipient_id, mine[0].stripe_recipient_id]);
  assertEquals((await startPayoutAccount(w.deps, user(), { return_url: "https://evil.example/app/return" })).status, 400);
});

Deno.test("MESITA-7129: only a different bank account counts as a change", async () => {
  const w = world({ payees: [payeeRow({ stripe_payout_method_id: null, ready: false })] });
  assertEquals((await refreshPayee(w.deps, w.payees[0])).changed, false);
  assertEquals([w.payees[0].ready, w.payees[0].bank_changed_at], [true, null]);

  // Their bank account is gone for a while, then another takes its place.
  w.stripe.state.banks = [];
  assertEquals((await refreshPayee(w.deps, { ...w.payees[0] })).payee.ready, false);
  w.stripe.state.banks = [{ id: "bank_2", created: "2026-12-10T00:00:00Z" }];
  const after = await refreshPayee(w.deps, { ...w.payees[0] });
  assertEquals([after.changed, after.payee.ready, after.payee.stripe_payout_method_id, typeof after.payee.bank_changed_at], [true, true, "bank_2", "string"]);
});

Deno.test("MESITA-7129: a bank problem goes to the person, everything else to Mesita", () => {
  assertEquals(["payout_method_closed", "payout_method_holder_name_incorrect", "recipient_capability_not_active"].map(whoFixes), ["needs_bank", "needs_bank", "needs_bank"]);
  assertEquals(["insufficient_funds", "recalled", "review_rejected", "a_new_stripe_reason"].map(whoFixes), ["needs_staff", "needs_staff", "needs_staff", "needs_staff"]);
});
