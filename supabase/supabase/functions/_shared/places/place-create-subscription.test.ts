// MESITA-6466 (pricing plan step 3) — the add-a-place checkout selling Pro or
// Max as a yearly subscription, the money paths (MVP rule: money). MESITA-6577:
// a partner code works on every add tier, its 10% off the first invoice only,
// and the partner's 50% reads that first invoice. The ledger
// is an in-memory store with the table's conditional-UPDATE semantics,
// Stripe a scripted fake, premier_subscription_sync a recorder.

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  advanceForPoll,
  type OpenResult,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceDeps,
  placeCreateOptions,
  refundRow,
  renewsOn,
  type StartDeps,
  startPlaceCreate,
  subscriptionCancelKey,
  type Where,
} from "./place-create-payment.ts";
import type { CreatePlaceOutcome } from "./create-place.ts";
import { addDoorConfig } from "./place-create-checkout.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { chargeFacts, commissionCents, fromPlaceCreate } from "../partners/commission.ts";
import { platformPricesFrom } from "../pricing/platform-prices.ts";
import type { StripeState, SyncResult } from "../premier/premier-subscriptions.ts";

const T0 = Date.parse("2026-12-09T12:00:00Z");
const GUEST = "00000000-0000-4000-8000-00000006466a";
const OTHER = "00000000-0000-4000-8000-00000006466b";
const PRICES = platformPricesFrom({
  place_create_cents: { default: 1000 },
  premier_pro_cents: { default: 10000 },
  premier_max_cents: { default: 100000 },
});
const tick = () => new Promise((r) => setTimeout(r, 0));

function memoryDb() {
  const rows = new Map<string, PlaceCreateRow>();
  /** The rows each commission step was asked for (MESITA-6577). */
  const commissions: PlaceCreateRow[] = [];
  let n = 0;
  const matches = (r: PlaceCreateRow, w: Where) =>
    r.status === w.status &&
    (w.create_attempts === undefined || r.create_attempts === w.create_attempts) &&
    (w.refund_attempts === undefined || r.refund_attempts === w.refund_attempts) &&
    (w.checkout_session_id !== null || r.checkout_session_id === null) &&
    (w.plan_status === undefined || r.plan_status === w.plan_status) &&
    (w.plan_grant_attempts === undefined || r.plan_grant_attempts === w.plan_grant_attempts);
  const db: PlaceCreateDb = {
    async get(id) {
      await tick();
      const r = rows.get(id);
      return r ? { ...r } : null;
    },
    async move(id, where, patch) {
      await tick();
      const r = rows.get(id);
      if (!r || !matches(r, where)) return null;
      Object.assign(r, patch);
      return { ...r };
    },
    due: () => Promise.resolve([]),
    duePlans: () => Promise.resolve([]),
    async open(args): Promise<OpenResult> {
      await tick();
      const same = [...rows.values()].find((r) => r.consumer_id === args.consumerId && r.google_place_id === args.googlePlaceId && r.status === "open");
      if (same) return { outcome: "reused", row: { ...same } };
      const row: PlaceCreateRow = {
        id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
        consumer_id: args.consumerId,
        google_place_id: args.googlePlaceId,
        name: args.name,
        amount_cents: args.amountCents,
        currency: "usd",
        livemode: false,
        status: "open",
        checkout_session_id: null,
        payment_intent_id: null,
        stripe_charge_id: null,
        stripe_refund_id: null,
        expires_at: null,
        paid_at: null,
        claimed_at: null,
        create_attempts: 0,
        refund_attempts: 0,
        refund_reason: null,
        refunded_at: null,
        place_id: null,
        created_at: new Date(T0).toISOString(),
        plan_tier: args.planTier,
        place_amount_cents: args.placeCents,
        plan_amount_cents: args.planCents,
        plan_status: "none",
        plan_grant_attempts: 0,
        plan_granted_at: null,
        plan_refund_code: null,
        plan_refund_id: null,
        plan_refunded_at: null,
        partner_code: args.partnerCode ?? null,
        list_amount_cents: args.listCents ?? null,
        discount_cents: args.discountCents ?? 0,
        plan_mode: args.planMode ?? "pack",
        stripe_subscription_id: null,
      };
      rows.set(row.id, row);
      return { outcome: "inserted", row: { ...row } };
    },
    ipTake: () => Promise.resolve(true),
    hourStatuses: () => Promise.resolve([]),
    async partnerCommission(_stripe, row) {
      await tick();
      commissions.push({ ...row });
    },
  };
  return { db, rows, commissions };
}

function fakeStripe() {
  const sessions = new Map<string, Record<string, unknown>>();
  const subscriptions = new Map<string, Record<string, unknown>>();
  const calls: string[] = [];
  const refunds: Record<string, unknown>[] = [];
  const coupons = new Map<string, Record<string, unknown>>();
  let made = 0;
  const stripe: StripeCall = async (method, path, params, opts) => {
    await tick();
    calls.push(opts?.idempotencyKey ? `${method} ${path} [${opts.idempotencyKey}]` : `${method} ${path}`);
    const p = (params ?? {}) as Record<string, unknown>;
    if (method === "POST" && path === "customers") return { id: "cus_1" };
    if (method === "POST" && path === "coupons") {
      const id = `co_${coupons.size + 1}`;
      coupons.set(id, { id, ...p });
      return { id };
    }
    const pi = path.match(/^payment_intents\/pi_in_(.+)$/);
    if (method === "GET" && pi) {
      // The first invoice's PaymentIntent: it charged what the session totalled.
      const paid = sessions.get(decodeURIComponent(pi[1]))!;
      const amount = paid.amount_total as number;
      return {
        status: "succeeded",
        latest_charge: { id: `ch_${pi[1]}`, paid: true, status: "succeeded", amount, amount_refunded: 0, balance_transaction: { amount, currency: "usd" } },
      };
    }
    if (method === "POST" && path === "checkout/sessions") {
      const id = `cs_${++made}`;
      const lines = p.line_items as Array<{ price_data?: { unit_amount: number } }>;
      // A coupon comes off the first invoice (Stripe's amount_total).
      const off = ((p.discounts ?? []) as Array<{ coupon: string }>).reduce((sum, d) => sum + Number(coupons.get(d.coupon)?.amount_off ?? 0), 0);
      const s = {
        id,
        url: `https://checkout.stripe.com/${id}`,
        status: "open",
        payment_status: "unpaid",
        mode: p.mode,
        metadata: p.metadata,
        amount_total: lines.reduce((sum, l) => sum + (l.price_data?.unit_amount ?? 0), 0) - off,
        currency: "usd",
        livemode: false,
        params: p,
      };
      sessions.set(id, s);
      return s;
    }
    const get = path.match(/^checkout\/sessions\/(.+)$/);
    if (method === "GET" && get) return sessions.get(decodeURIComponent(get[1])) ?? {};
    if (method === "GET" && path === "invoice_payments") {
      return { data: [{ status: "paid", payment: { type: "payment_intent", payment_intent: `pi_${p.invoice}` } }] };
    }
    const sub = path.match(/^subscriptions\/(.+)$/);
    if (sub) {
      const s = subscriptions.get(decodeURIComponent(sub[1]));
      if (!s) throw new StripeError(path, "invalid_request_error", "resource_missing", 404, "No such subscription");
      if (method === "DELETE") {
        if (s.status === "canceled") throw new StripeError(path, "invalid_request_error", "", 400, "already canceled");
        s.status = "canceled";
      }
      if (method === "POST") s.metadata = { ...(s.metadata as Record<string, string>), ...(p.metadata as Record<string, string>) };
      return { ...s };
    }
    if (method === "POST" && path === "refunds") {
      refunds.push(p);
      return { id: `re_${refunds.length}` };
    }
    throw new Error(`unexpected Stripe call ${method} ${path}`);
  };
  /** Checkout completes: a subscription with the session's subscription metadata, paid on in_<n>. */
  const pay = (sessionId: string) => {
    const s = sessions.get(sessionId)!;
    const subId = `sub_${sessionId}`;
    const sd = (s.params as { subscription_data?: { metadata?: Record<string, string> } }).subscription_data;
    subscriptions.set(subId, {
      id: subId,
      status: "active",
      cancel_at_period_end: false,
      metadata: { ...(sd?.metadata ?? {}) },
      items: { data: [{ price: { product: "mesita_premier_pro" }, current_period_start: T0 / 1000, current_period_end: T0 / 1000 + 365 * 86400 }] },
    });
    Object.assign(s, { status: "complete", payment_status: "paid", subscription: subId, invoice: `in_${sessionId}` });
  };
  return { stripe, sessions, subscriptions, calls, refunds, coupons, pay };
}

function fakePlaces() {
  const catalog = new Map<string, { id: string; slug: string; creation_payment_id: string | null }>();
  const synced: Array<{ rowId: string; state: StripeState }> = [];
  let creates = 0;
  let syncAnswer: SyncResult["outcome"] = "synced";
  const places: PlaceDeps = {
    async findPlace(gid) {
      await tick();
      return catalog.get(gid) ?? null;
    },
    async createPlace(gid, rowId): Promise<CreatePlaceOutcome> {
      await tick();
      creates++;
      const id = `00000000-0000-4000-8000-0000000p${String(creates).padStart(4, "0")}`;
      catalog.set(gid, { id, slug: `slug-${creates}`, creation_payment_id: rowId });
      return { ok: true, place: { id, slug: `slug-${creates}`, name: "Taqueria", state: "active" } } as unknown as CreatePlaceOutcome;
    },
    placeSlug: () => Promise.resolve("slug"),
    addPlanDays: () => Promise.reject(new Error("a subscription add never writes one-time days")),
    async syncSubscription(rowId, state) {
      await tick();
      synced.push({ rowId, state });
      return { outcome: syncAnswer, from: null, to: state.status === "keep" ? "active" : state.status };
    },
  };
  return { places, catalog, synced, creates: () => creates, answer: (o: SyncResult["outcome"]) => (syncAnswer = o) };
}

function deps(m: ReturnType<typeof memoryDb>, s: ReturnType<typeof fakeStripe>, p: ReturnType<typeof fakePlaces>, subscriptionsOn: boolean): StartDeps {
  return {
    db: m.db,
    places: p.places,
    stripe: s.stripe,
    livemode: false,
    ensureCustomer: () => Promise.resolve("cus_1"),
    checkPartnerCode: () => Promise.resolve({ status: "ok", code: "MESA2026" } as never),
    config: { createOnOpen: true, paid: true, priceCents: 1000, startsPerIpHour: 10, plansOn: false, subscriptionsOn },
    ipKey: "ip_a",
    prices: PRICES,
    nowMs: T0,
  };
}

const START = { consumerId: GUEST, googlePlaceId: "gid_6466", name: "Taqueria", returnUrl: "https://mesita.ai/search" };

/** Runs a row through the return poll until its background work is done. */
async function poll(m: ReturnType<typeof memoryDb>, s: ReturnType<typeof fakeStripe>, p: ReturnType<typeof fakePlaces>, rowId: string) {
  for (let i = 0; i < 3; i++) {
    const bg: Promise<unknown>[] = [];
    await advanceForPoll(m.db, s.stripe, p.places, m.rows.get(rowId)!, { livemode: false, nowMs: T0, background: (x) => bg.push(x) });
    await Promise.all(bg);
  }
  return m.rows.get(rowId)!;
}

// ═══ The tier step ═══════════════════════════════════════════════════════

Deno.test("with subscriptions on, the two options start on Standard and Premier says when and at what it renews", () => {
  const options = placeCreateOptions(1000, { 1: 10000, 2: 100000 }, { nowMs: T0 });
  assertEquals(options.map((o) => [o.plan, o.total_cents, o.recommended]), [[0, 1000, true], [1, 11000, false]]);
  assertEquals(options[0].renews, undefined);
  assertEquals([options[1].renews, options[1].renewal_cents, options[1].renews_on], [true, 10000, "2027-12-09"]);
  // Off: exactly as before, Premier recommended and nothing renews.
  const before = placeCreateOptions(1000, { 1: 10000, 2: 100000 });
  assertEquals(before.map((o) => o.recommended), [false, true]);
  assert(before.every((o) => o.renews === undefined));
  assertEquals(renewsOn(Date.parse("2026-02-28T23:00:00Z")), "2027-02-28");
});

// ═══ The start ═══════════════════════════════════════════════════════════

Deno.test("Pro at add is ONE Checkout in mode subscription: the one-time Standard line + the yearly Pro line, charged now, metadata on both", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const answer = await startPlaceCreate(deps(m, s, p, true), { ...START, plan: 1 });
  assertEquals(answer.status, 200);
  const row = [...m.rows.values()][0];
  assertEquals([row.plan_mode, row.plan_tier, row.amount_cents, row.place_amount_cents, row.plan_amount_cents], ["subscription", 1, 11000, 1000, 10000]);
  assertEquals([answer.body.mode, answer.body.renews_on, answer.body.amount_cents], ["subscription", "2027-12-09", 11000]);

  const params = s.sessions.get(row.checkout_session_id!)!.params as Record<string, unknown>;
  assertEquals(params.mode, "subscription");
  assertEquals(params.payment_intent_data, undefined);
  const lines = params.line_items as Array<{ price_data: Record<string, unknown> }>;
  assertEquals(lines.length, 2);
  assertEquals([lines[0].price_data.unit_amount, lines[0].price_data.recurring], [1000, undefined]);
  assertEquals([lines[1].price_data.unit_amount, lines[1].price_data.recurring], [10000, { interval: "year", interval_count: 1 }]);
  const sd = params.subscription_data as Record<string, unknown>;
  assertEquals(sd.trial_end, undefined);
  assertEquals(sd.trial_period_days, undefined);
  const subMeta = sd.metadata as Record<string, string>;
  assertEquals([subMeta.mesita_kind, subMeta.place_id, subMeta.payer_id, subMeta.tier], ["premier_subscription", row.id, GUEST, "1"]);
  const meta = params.metadata as Record<string, string>;
  assertEquals([meta.mesita_kind, meta.place_id, meta.row_id, meta.plan_tier, meta.plan_mode], ["place_create", row.id, row.id, "1", "subscription"]);
});

Deno.test("MESITA-6577, MESITA-6697 (money): with subscriptions on, a partner code takes 10% off the plan part only; on the place alone it is refused", async () => {
  {
    const m = memoryDb();
    const s = fakeStripe();
    const p = fakePlaces();
    const alone = await startPlaceCreate(deps(m, s, p, true), { ...START, plan: 0, partnerCode: "MESA2026" });
    assertEquals([alone.body.ok, alone.body.code, m.rows.size], [false, "code_needs_premier", 0]);
  }
  for (const [plan, list, discount, mode] of [[1, 11000, 1000, "subscription"], [2, 101000, 10000, "subscription"]] as const) {
    const m = memoryDb();
    const s = fakeStripe();
    const p = fakePlaces();
    const answer = await startPlaceCreate(deps(m, s, p, true), { ...START, plan, partnerCode: "MESA2026" });
    assertEquals([answer.status, answer.body.ok, answer.body.partner_code, answer.body.list_cents, answer.body.discount_cents], [200, true, "MESA2026", list, discount]);
    const row = [...m.rows.values()][0];
    assertEquals([row.plan_mode, row.partner_code, row.list_amount_cents, row.discount_cents, row.amount_cents], [mode, "MESA2026", list, discount, list - discount]);
    // The stored parts add up to what is charged now.
    assertEquals((row.place_amount_cents ?? 0) + row.plan_amount_cents, row.amount_cents);
    const session = s.sessions.get(row.checkout_session_id!)!;
    assertEquals(session.amount_total, list - discount);
    assertEquals((session.metadata as Record<string, string>).partner_code, "MESA2026");
  }
});

Deno.test("MESITA-6577 (money): a code on Max at add comes off the first invoice only: lines at list, a once coupon, the yearly price renews in full", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  await startPlaceCreate(deps(m, s, p, true), { ...START, plan: 2, partnerCode: "MESA2026" });
  const row = [...m.rows.values()][0];
  const params = s.sessions.get(row.checkout_session_id!)!.params as Record<string, unknown>;
  assertEquals(params.mode, "subscription");
  const lines = params.line_items as Array<{ price_data: Record<string, unknown> }>;
  // Never a lowered recurring price: the yearly line is Max's list price.
  assertEquals([lines[0].price_data.unit_amount, lines[1].price_data.unit_amount], [1000, 100000]);
  assertEquals(lines[1].price_data.recurring, { interval: "year", interval_count: 1 });
  assertEquals(params.discounts, [{ coupon: "co_1" }]);
  const coupon = s.coupons.get("co_1")!;
  assertEquals([coupon.amount_off, coupon.currency, coupon.duration, coupon.max_redemptions], [10000, "usd", "once", 1]);
  assertEquals((coupon.metadata as Record<string, string>).row_id, row.id);
  // One coupon per row, under the row's own key.
  assert(s.calls.includes(`POST coupons [place-create-coupon-${row.id}]`));
});

Deno.test("MESITA-6577 (money): a paid Premier add with a code: the commission reads the first invoice's PaymentIntent, 50% of the Premier part only (MESITA-6698)", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  await startPlaceCreate(deps(m, s, p, true), { ...START, plan: 1, partnerCode: "MESA2026" });
  const row = [...m.rows.values()][0];
  s.pay(row.checkout_session_id!);
  const after = await poll(m, s, p, row.id);
  assertEquals([after.status, after.plan_status, after.payment_intent_id], ["created", "granted", `pi_in_${row.checkout_session_id}`]);
  assert(m.commissions.length > 0);
  assert(m.commissions.every((c) => c.partner_code === "MESA2026" && c.payment_intent_id === after.payment_intent_id));
  const facts = await chargeFacts(s.stripe, fromPlaceCreate(after));
  assertEquals([facts.amountCents, commissionCents(facts.amountCents)], [9000, 4500]);
});

Deno.test("flag off: Pro at add is the one-time year in one payment, exactly as before", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const d = deps(m, s, p, false);
  d.config.plansOn = true;
  const answer = await startPlaceCreate(d, { ...START, plan: 1 });
  assertEquals(answer.status, 200);
  assertEquals(answer.body.mode, undefined);
  const row = [...m.rows.values()][0];
  assertEquals(row.plan_mode, "pack");
  const params = s.sessions.get(row.checkout_session_id!)!.params as Record<string, unknown>;
  assertEquals(params.mode, "payment");
  assertEquals(params.subscription_data, undefined);
});

// ═══ Paid → the place → the subscription row ═════════════════════════════

Deno.test("a paid Pro add creates the place, points the subscription at it, and writes its premier_subscriptions row active under the payment row's id", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  await startPlaceCreate(deps(m, s, p, true), { ...START, plan: 1 });
  const row = [...m.rows.values()][0];
  s.pay(row.checkout_session_id!);

  const after = await poll(m, s, p, row.id);
  const subId = `sub_${row.checkout_session_id}`;
  assertEquals([after.status, after.plan_status, after.stripe_subscription_id, after.payment_intent_id], ["created", "granted", subId, `pi_in_${row.checkout_session_id}`]);
  assertEquals(p.creates(), 1);
  // The subscription now names the place, not the payment row.
  assertEquals((s.subscriptions.get(subId)!.metadata as Record<string, string>).place_id, after.place_id);
  // One premier_subscriptions row, adopted under the payment row's id, from Stripe's state.
  assertEquals(p.synced.length, 1);
  const { rowId, state } = p.synced[0];
  assertEquals([rowId, state.adopt, state.status, state.tier, state.place_id, state.payer_id, state.subscription_id], [
    row.id,
    true,
    "active",
    1,
    after.place_id,
    GUEST,
    subId,
  ]);
  assertEquals(s.refunds.length, 0);
});

Deno.test("two payers add the same Google place with Pro: one place, one Premier, the second refunded in full and its subscription cancelled first", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  await startPlaceCreate(deps(m, s, p, true), { ...START, plan: 1 });
  await startPlaceCreate(deps(m, s, p, true), { ...START, consumerId: OTHER, plan: 1 });
  const [first, second] = [...m.rows.values()];
  s.pay(first.checkout_session_id!);
  s.pay(second.checkout_session_id!);

  const a = await poll(m, s, p, first.id);
  const b = await poll(m, s, p, second.id);
  assertEquals(p.creates(), 1);
  assertEquals([a.status, a.plan_status], ["created", "granted"]);
  assertEquals([b.status, b.refund_reason, b.place_id], ["refunded", "already_exists", a.place_id]);
  assertEquals(p.synced.map((x) => x.rowId), [first.id]);

  // The second's refund is the whole payment, after its subscription ended.
  assertEquals(s.refunds.length, 1);
  assertEquals([s.refunds[0].payment_intent, s.refunds[0].amount], [`pi_in_${second.checkout_session_id}`, undefined]);
  assertEquals(s.subscriptions.get(`sub_${second.checkout_session_id}`)!.status, "canceled");
  assertEquals(s.subscriptions.get(`sub_${first.checkout_session_id}`)!.status, "active");
  const cancel = s.calls.indexOf(`DELETE subscriptions/sub_${second.checkout_session_id} [${subscriptionCancelKey(second.id)}]`);
  const refund = s.calls.findIndex((c) => c.startsWith("POST refunds"));
  assert(cancel >= 0 && cancel < refund, "cancelled before refunded");
});

Deno.test("a subscription that cannot be cancelled now (Stripe down) is not refunded this pass: no refund without the cancel", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  s.subscriptions.set("sub_down", { id: "sub_down", status: "active", metadata: {} });
  const failing: StripeCall = (method, path, params, opts) =>
    method === "DELETE" ? Promise.reject(new StripeError(path, "api_error", "", 500, "down")) : s.stripe(method, path, params, opts);
  const row: PlaceCreateRow = {
    ...(await (async () => {
      await m.db.open({ consumerId: GUEST, googlePlaceId: "g", name: null, amountCents: 11000, livemode: false, planTier: 1, placeCents: 1000, planCents: 10000, planMode: "subscription" });
      return [...m.rows.values()][0];
    })()),
  };
  Object.assign(m.rows.get(row.id)!, { status: "refund_pending", refund_reason: "already_exists", payment_intent_id: "pi_x", stripe_subscription_id: "sub_down" });
  const after = await refundRow(m.db, failing, m.rows.get(row.id)!);
  assertEquals([after.status, after.refund_attempts], ["refund_pending", 1]);
  assertEquals(s.refunds.length, 0);
  // Back up: the next pass cancels, then refunds.
  const done = await refundRow(m.db, s.stripe, after);
  assertEquals(done.status, "refunded");
  assertEquals(s.subscriptions.get("sub_down")!.status, "canceled");
});

Deno.test("MESITA-6495: cancelling an add's subscription keeps Stripe collecting the same customer's other failing renewal; a failed resume never blocks the refund", async () => {
  for (const down of [false, true]) {
    const m = memoryDb();
    const s = fakeStripe();
    s.subscriptions.set("sub_add", { id: "sub_add", customer: "cus_1", status: "active", metadata: {} });
    s.subscriptions.set("sub_b", { id: "sub_b", customer: "cus_1", status: "past_due", metadata: {} });
    const inB = { id: "in_b", customer: "cus_1", status: "open", auto_advance: true, parent: { subscription_details: { subscription: "sub_b" } } };
    // Stripe: a cancel stops automatic collection of every finalized invoice of the customer.
    const stripe: StripeCall = async (method, path, params, opts) => {
      const p = (params ?? {}) as Record<string, unknown>;
      if (method === "GET" && path === "invoices") {
        if (down) throw new StripeError(path, "api_error", "", 500, "down");
        return { data: p.customer === "cus_1" ? [{ ...inB }] : [] };
      }
      if (method === "GET" && path === "subscriptions") return { data: [...s.subscriptions.values()].filter((x) => x.customer === p.customer) };
      if (method === "POST" && path === "invoices/in_b") return Object.assign(inB, { auto_advance: p.auto_advance });
      const out = await s.stripe(method, path, params, opts);
      if (method === "DELETE") inB.auto_advance = false;
      return out;
    };
    await m.db.open({ consumerId: GUEST, googlePlaceId: "g", name: null, amountCents: 11000, livemode: false, planTier: 1, placeCents: 1000, planCents: 10000, planMode: "subscription" });
    const row = [...m.rows.values()][0];
    Object.assign(m.rows.get(row.id)!, { status: "refund_pending", refund_reason: "already_exists", payment_intent_id: "pi_x", stripe_subscription_id: "sub_add" });
    const done = await refundRow(m.db, stripe, m.rows.get(row.id)!);
    assertEquals(done.status, "refunded", down ? "the refund never waits on the resume" : "refunded");
    assertEquals(s.subscriptions.get("sub_add")!.status, "canceled");
    assertEquals(inB.auto_advance, !down, down ? "Stripe down: stays stopped, logged" : "place B's renewal is retried again");
  }
});

Deno.test("a place that already holds live Premier when the plan starts: the add's subscription is cancelled and the plan's part refunded, the place kept", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  p.answer("duplicate");
  await startPlaceCreate(deps(m, s, p, true), { ...START, plan: 1 });
  const row = [...m.rows.values()][0];
  s.pay(row.checkout_session_id!);
  const after = await poll(m, s, p, row.id);
  assertEquals([after.status, after.plan_status, after.plan_refund_code], ["created", "refunded", "premier_already_active"]);
  assertEquals(s.refunds.length, 1);
  assertEquals(s.refunds[0].amount, 10000);
  assertEquals(s.subscriptions.get(`sub_${row.checkout_session_id}`)!.status, "canceled");
});

// ═══ The Business door (MESITA-6478) ═════════════════════════════════════

Deno.test("Business › Add and claim charges the same Checkout lines as the consumer door, at every tier, and the consumer add switch does not gate it", async () => {
  for (const plan of [0, 1, 2] as const) {
    const charged: Array<Record<string, unknown>> = [];
    for (const door of ["consumer", "business"] as const) {
      const m = memoryDb();
      const s = fakeStripe();
      const p = fakePlaces();
      const base = deps(m, s, p, true);
      const answer = await startPlaceCreate({ ...base, config: addDoorConfig(door, base.config) }, { ...START, plan });
      assertEquals(answer.status, 200, `${door} plan ${plan}`);
      const row = [...m.rows.values()][0];
      const params = s.sessions.get(row.checkout_session_id!)!.params as Record<string, unknown>;
      charged.push({
        mode: params.mode,
        line_items: params.line_items,
        amount: row.amount_cents,
        parts: [row.place_amount_cents, row.plan_amount_cents, row.plan_mode],
        renews_on: answer.body.renews_on,
      });
    }
    assertEquals(charged[1], charged[0], `plan ${plan}: the Business door charges what the consumer door charges`);
  }
  const off = { createOnOpen: false, paid: true, priceCents: 1000, startsPerIpHour: 10, plansOn: false, subscriptionsOn: true };
  assertEquals(addDoorConfig("business", off).createOnOpen, true);
  assertEquals(addDoorConfig("consumer", off).createOnOpen, false);
  // The consumer switch off: the consumer door refuses, the Business door opens the same Checkout.
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const base = deps(m, s, p, true);
  assertEquals((await startPlaceCreate({ ...base, config: addDoorConfig("consumer", off) }, { ...START, plan: 1 })).body.code, "create_off");
  const opened = await startPlaceCreate({ ...base, config: addDoorConfig("business", off) }, { ...START, plan: 1 });
  assertEquals([opened.status, opened.body.mode, opened.body.amount_cents], [200, "subscription", 11000]);
  // Charging off is free_mode at both doors: the free create serves, nothing opens.
  const m2 = memoryDb();
  const free = await startPlaceCreate({ ...deps(m2, fakeStripe(), fakePlaces(), true), config: addDoorConfig("business", { ...off, paid: false }) }, { ...START, plan: 1 });
  assertEquals(free.body.code, "free_mode");
  assertEquals(m2.rows.size, 0);
});
