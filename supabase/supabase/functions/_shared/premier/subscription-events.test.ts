// MESITA-6463 — Premier subscriptions driven by Stripe's events on Mesita's
// own account (money rule, MVP tests): signed fake events through the real
// door (receivePlatformEvent + handlePlatformEvent) with a test secret; the
// replay guard on an in-memory stripe_platform_events; premier_subscriptions
// as an in-memory twin of premier_subscription_sync (the SQL itself is pinned
// by tests/database/premier_subscription_webhook.test.sql); Stripe answers
// from its own objects, so every handler reads state back, never the payload.
//
//   replay twice → one transition; parallel delivery → 409 once, work once
//   events out of order → the same row
//   duplicate payment → one refund, refunded_duplicate
//   dispute drops the tier; a US$10 refund keeps it; a full refund ends it
//   MESITA-6495: ending one now keeps collecting the customer's other
//   subscriptions' open invoices (Stripe's cancel stops them all)
//   lost checkout.session.expired → the cron frees the place
//   metadata disagreeing with our row → 200, nothing written, recorded
//   Pro → Max → renewal back on; owner's scheduled → active retires the payer's
//   payer closes the account → renewal off at Stripe, then the row
//   a guest's Premier ends with no take-over → the owner offered once

import { assert, assertEquals } from "jsr:@std/assert@1";
import { signPayload } from "../wallet/connect-event-signature.ts";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { handlePlatformEvent, receivePlatformEvent } from "./platform-events.ts";
import type { PlatformDeps, PlatformEvent } from "./platform-event-deps.ts";
import type { StripeState, SubscriptionEventStore, SubscriptionRow, SyncResult } from "./premier-subscriptions.ts";
import { settleDueReservations, turnOffPayerRenewals } from "./subscription-events.ts";
import { premierNoticeOf, type PremierNoticeSender, premierTakeOverMessage, type PremierTakeOverSender } from "./subscription-notices.ts";

const SECRET = "whsec_test_6463";
const NOW_SEC = 1_800_000_000;
const NOW_MS = NOW_SEC * 1000;
const PLACE = "00000000-0000-4000-8000-0000000a6463";
const PAYER = "00000000-0000-4000-8000-0000000b6463";
const OWNER = "00000000-0000-4000-8000-0000000c6463";
const RES = "00000000-0000-4000-8000-0000000d6463";
const RES2 = "00000000-0000-4000-8000-0000000e6463";
const YEAR = 365 * 86400;

const tick = () => new Promise((r) => setTimeout(r, 0));
type Obj = Record<string, unknown>;

// ── stripe_platform_events ─────────────────────────────────────────────────

type EventRow = { processed_at: string | null; received_at: string; last_error: string | null; error_code?: string | null; error_detail?: string | null };

function eventTable(events: Map<string, EventRow>, op: FakeOp): FakeResult {
  if (op.kind === "insert") {
    const id = (op.payload as { id: string }).id;
    if (events.has(id)) return { error: { code: "23505", message: "duplicate key" } };
    events.set(id, { processed_at: null, received_at: new Date(NOW_MS).toISOString(), last_error: null });
    return { data: null };
  }
  const row = events.get(String(op.filters.id));
  if (op.kind === "select") return { data: row ? { ...row } : null };
  if (op.kind === "update") {
    if (!row) return { data: [] };
    if ("processed_at:is" in op.filters && row.processed_at !== null) return { data: [] };
    Object.assign(row, op.payload);
    return { data: [{ id: op.filters.id }] };
  }
  return { data: null };
}

// ── premier_subscriptions, as premier_subscription_sync runs it ───────────

const LIVE = new Set(["active", "past_due"]);
const RESERVED = new Set(["pending_checkout", "unknown"]);

function row(over: Partial<SubscriptionRow> & { id: string; stripe_refund_id?: string | null }): SubscriptionRow & { stripe_refund_id?: string | null } {
  return {
    place_id: PLACE,
    payer_id: PAYER,
    tier: 1,
    status: "pending_checkout",
    stripe_subscription_id: null,
    stripe_checkout_session_id: null,
    flow_id: "00000000-0000-4000-8000-0000000f6463",
    expires_at: new Date(NOW_MS + 31 * 60_000).toISOString(),
    current_period_end: null,
    cancel_at_period_end: false,
    livemode: false,
    created_at: new Date(NOW_MS - 60_000).toISOString(),
    ...over,
  };
}

function twin(rows: Map<string, SubscriptionRow & { stripe_refund_id?: string | null }>) {
  const writes: string[] = [];
  const level = () => Math.max(0, ...[...rows.values()].filter((r) => r.place_id === PLACE && LIVE.has(r.status)).map((r) => r.tier));
  const tiers: number[] = [];
  const recompute = () => tiers.push(level());
  const others = (r: { id: string; place_id: string }, set: Set<string>) => [...rows.values()].filter((o) => o.place_id === r.place_id && o.id !== r.id && set.has(o.status));
  const assertIndex = () => {
    const active = [...rows.values()].filter((r) => LIVE.has(r.status) || RESERVED.has(r.status));
    assert(new Set(active.map((r) => r.place_id)).size === active.length, "premier_subscriptions_one_active broke");
  };

  const store: SubscriptionEventStore = {
    async byId(id) {
      await tick();
      const r = rows.get(id);
      return r ? { ...r } : null;
    },
    async bySubscription(id) {
      await tick();
      const r = [...rows.values()].find((x) => x.stripe_subscription_id === id);
      return r ? { ...r } : null;
    },
    async bySession(id) {
      await tick();
      const r = [...rows.values()].find((x) => x.stripe_checkout_session_id === id);
      return r ? { ...r } : null;
    },
    async sync(rowId, s: StripeState): Promise<SyncResult> {
      await tick();
      const v = rows.get(rowId);
      let released: string | null = null;
      if (!v) {
        if (!s.adopt || !s.place_id || !s.tier || !["active", "past_due", "scheduled"].includes(s.status)) return { outcome: "unknown_row" };
        if (LIVE.has(s.status)) {
          const o = others({ id: rowId, place_id: s.place_id }, LIVE)[0];
          if (o) return { outcome: "duplicate", other_id: o.id, place_id: s.place_id };
          for (const o2 of others({ id: rowId, place_id: s.place_id }, RESERVED)) {
            released = o2.stripe_checkout_session_id;
            rows.delete(o2.id);
          }
        }
        rows.set(rowId, row({
          id: rowId,
          place_id: s.place_id,
          payer_id: s.payer_id,
          tier: s.tier,
          status: s.status as SubscriptionRow["status"],
          stripe_subscription_id: s.subscription_id,
          stripe_checkout_session_id: s.session_id,
          current_period_end: s.current_period_end,
          cancel_at_period_end: s.cancel_at_period_end,
          expires_at: null,
        }));
        writes.push(`${rowId}:→${s.status}`);
        assertIndex();
        recompute();
        return { outcome: "synced", from: null, to: s.status, tier_from: null, tier_to: s.tier, place_id: s.place_id, adopted: true, released_session_id: released };
      }
      if ((s.place_id && s.place_id !== v.place_id) || (s.payer_id && v.payer_id && s.payer_id !== v.payer_id)) {
        return { outcome: "metadata_mismatch", row_place_id: v.place_id, row_payer_id: v.payer_id };
      }
      if (s.subscription_id && v.stripe_subscription_id && s.subscription_id !== v.stripe_subscription_id) {
        return { outcome: "subscription_mismatch", row_subscription_id: v.stripe_subscription_id };
      }
      if (v.status === "canceled" || v.status === "refunded_duplicate") return { outcome: "terminal", status: v.status, place_id: v.place_id };
      const from = v.status;
      const tierFrom = v.tier;
      const target = s.status === "keep" ? v.status : s.status;
      if (LIVE.has(target) && !LIVE.has(v.status)) {
        if (v.status === "scheduled" || v.status === "pending_scheduled") {
          for (const o of others(v, LIVE)) o.status = "canceled";
        } else {
          const o = others(v, LIVE)[0];
          if (o) return { outcome: "duplicate", other_id: o.id, place_id: v.place_id };
        }
        for (const o of others(v, RESERVED)) {
          released = o.stripe_checkout_session_id;
          rows.delete(o.id);
        }
      }
      Object.assign(v, {
        status: target,
        stripe_subscription_id: v.stripe_subscription_id ?? s.subscription_id,
        stripe_checkout_session_id: v.stripe_checkout_session_id ?? s.session_id,
        tier: s.tier ?? v.tier,
        current_period_end: s.current_period_end ?? v.current_period_end,
        cancel_at_period_end: s.cancel_at_period_end,
        expires_at: LIVE.has(target) || target === "scheduled" || target === "canceled" ? null : v.expires_at,
      });
      writes.push(`${rowId}:${from}→${target}`);
      assertIndex();
      recompute();
      return { outcome: "synced", from, to: target, tier_from: tierFrom, tier_to: v.tier, place_id: v.place_id, released_session_id: released };
    },
    async markDuplicate(rowId, refundId, s) {
      await tick();
      const v = rows.get(rowId);
      if (!v) {
        rows.set(rowId, row({ id: rowId, place_id: s.place_id!, payer_id: s.payer_id, tier: s.tier!, status: "refunded_duplicate", stripe_subscription_id: s.subscription_id, stripe_refund_id: refundId, expires_at: null }));
        writes.push(`${rowId}:→refunded_duplicate`);
        return { outcome: "refunded_duplicate" };
      }
      if (v.status === "refunded_duplicate") return { outcome: "refunded_duplicate" };
      if (!RESERVED.has(v.status)) return { outcome: "not_duplicate" };
      Object.assign(v, { status: "refunded_duplicate", stripe_refund_id: refundId });
      writes.push(`${rowId}:→refunded_duplicate`);
      return { outcome: "refunded_duplicate" };
    },
    async expire(rowId, sessionId) {
      await tick();
      const v = rows.get(rowId);
      if (!v || !["pending_checkout", "unknown", "pending_scheduled"].includes(v.status)) return false;
      if (sessionId && v.stripe_checkout_session_id && v.stripe_checkout_session_id !== sessionId) return false;
      rows.delete(rowId);
      writes.push(`${rowId}:deleted`);
      return true;
    },
    async dueReservations(expiredBefore, unknownBefore) {
      await tick();
      return [...rows.values()].filter((r) =>
        ((r.status === "pending_checkout" || r.status === "pending_scheduled") && r.expires_at !== null && r.expires_at < expiredBefore) ||
        (r.status === "unknown" && r.created_at < unknownBefore)
      ).map((r) => ({ ...r }));
    },
    async renewingOf(payerId) {
      await tick();
      return [...rows.values()].filter((r) => r.payer_id === payerId && ["active", "past_due", "scheduled"].includes(r.status) && !r.cancel_at_period_end).map((r) => ({ ...r }));
    },
    async renewalOff(id) {
      await tick();
      rows.get(id)!.cancel_at_period_end = true;
      writes.push(`${id}:renewal_off`);
    },
    customerOf() {
      return Promise.resolve("cus_payer");
    },
    async hasTakeOver(placeId) {
      await tick();
      return [...rows.values()].some((r) => r.place_id === placeId && (r.status === "scheduled" || r.status === "pending_scheduled"));
    },
    async liveRowsOf(placeId) {
      await tick();
      return [...rows.values()].filter((r) => r.place_id === placeId && LIVE.has(r.status)).map((r) => ({ ...r }));
    },
  };
  return { store, writes, tiers, level };
}

// ── Stripe ─────────────────────────────────────────────────────────────────

function fakeStripe() {
  const subs = new Map<string, Obj>();
  const sessions = new Map<string, Obj>();
  const invoices = new Map<string, Obj>();
  const charges = new Map<string, Obj>();
  /** pi → invoice id */
  const paidBy = new Map<string, string>();
  const refunds: Obj[] = [];
  const refundKeys = new Map<string, Obj>();
  const calls: string[] = [];
  // Open invoices by customer, across subscriptions (MESITA-6495).
  const openInvoices: Obj[] = [];

  const stripe: StripeCall = async (method, path, params, opts) => {
    await tick();
    calls.push(`${method} ${path}`);
    const p = (params ?? {}) as Obj;
    let m: RegExpMatchArray | null;
    if (method === "GET" && path === "invoices") {
      return { data: openInvoices.filter((i) => i.customer === p.customer && i.status === p.status).map((i) => structuredClone(i)) };
    }
    if (method === "GET" && path === "subscriptions") return { data: [...subs.values()].filter((x) => x.customer === p.customer).map((x) => structuredClone(x)) };
    if (method === "POST" && (m = path.match(/^invoices\/(.+)$/))) {
      const inv = openInvoices.find((i) => i.id === decodeURIComponent(m![1]))!;
      inv.auto_advance = p.auto_advance;
      return structuredClone(inv);
    }
    if (method === "GET" && (m = path.match(/^subscriptions\/(.+)$/))) return structuredClone(subs.get(decodeURIComponent(m[1]))!);
    if (method === "POST" && (m = path.match(/^subscriptions\/(.+)$/))) {
      const s = subs.get(decodeURIComponent(m[1]))!;
      if (typeof p.cancel_at_period_end === "boolean") s.cancel_at_period_end = p.cancel_at_period_end;
      if (p.metadata) s.metadata = { ...(s.metadata as Obj), ...(p.metadata as Obj) };
      return structuredClone(s);
    }
    if (method === "DELETE" && (m = path.match(/^subscriptions\/(.+)$/))) {
      const s = subs.get(decodeURIComponent(m[1]))!;
      if (s.status === "canceled") throw new StripeError(path, "invalid_request_error", "resource_missing", 404, "No such subscription");
      s.status = "canceled";
      // Stripe: a cancel stops automatic collection of every finalized
      // invoice of the customer.
      for (const inv of openInvoices) if (s.customer && inv.customer === s.customer && inv.status === "open") inv.auto_advance = false;
      return structuredClone(s);
    }
    if (method === "GET" && (m = path.match(/^checkout\/sessions\/([^/]+)$/))) return structuredClone(sessions.get(decodeURIComponent(m[1]))!);
    if (method === "POST" && (m = path.match(/^checkout\/sessions\/([^/]+)\/expire$/))) {
      const s = sessions.get(decodeURIComponent(m[1]))!;
      if (s.status !== "open") throw new StripeError(path, "invalid_request_error", "", 400, "not open");
      s.status = "expired";
      return structuredClone(s);
    }
    if (method === "GET" && path === "checkout/sessions") return { data: [...sessions.values()].map((s) => structuredClone(s)) };
    if (method === "GET" && path === "invoice_payments") {
      const pi = (p.payment as Obj | undefined)?.payment_intent as string | undefined;
      if (pi) return { data: paidBy.has(pi) ? [{ invoice: paidBy.get(pi), status: "paid", payment: { type: "payment_intent", payment_intent: pi } }] : [] };
      const inv = p.invoice as string;
      const found = [...paidBy.entries()].find(([, i]) => i === inv);
      return { data: found ? [{ invoice: inv, status: "paid", payment: { type: "payment_intent", payment_intent: found[0] } }] : [] };
    }
    if (method === "GET" && (m = path.match(/^invoices\/(.+)$/))) return structuredClone(invoices.get(decodeURIComponent(m[1]))!);
    if (method === "GET" && (m = path.match(/^charges\/(.+)$/))) return structuredClone(charges.get(decodeURIComponent(m[1]))!);
    if (method === "POST" && path === "refunds") {
      const key = opts?.idempotencyKey ?? "";
      if (refundKeys.has(key)) return refundKeys.get(key)!;
      if (refunds.some((r) => r.payment_intent === p.payment_intent)) {
        throw new StripeError(path, "invalid_request_error", "charge_already_refunded", 400, "already refunded");
      }
      const r = { id: `re_${refunds.length + 1}`, payment_intent: p.payment_intent };
      refunds.push(r);
      refundKeys.set(key, r);
      return r;
    }
    if (method === "GET" && path === "refunds") return { data: refunds.filter((r) => r.payment_intent === p.payment_intent) };
    throw new Error(`unexpected Stripe call ${method} ${path}`);
  };

  /** A paid Premier Checkout: its session, its subscription, its first
   *  invoice paid by `pi`. */
  const paidCheckout = (o: { session: string; sub: string; reservation: string; tier?: 1 | 2; pi: string; payer?: string; status?: string; withAdd?: boolean }) => {
    const meta = { mesita_kind: "premier_subscription", place_id: PLACE, payer_id: o.payer ?? PAYER, flow_id: "f", reservation_id: o.reservation, tier: String(o.tier ?? 1) };
    sessions.set(o.session, { id: o.session, status: "complete", payment_status: "paid", subscription: o.sub, metadata: meta, expires_at: NOW_SEC + 1800 });
    const invoice = `in_${o.sub}`;
    subs.set(o.sub, {
      id: o.sub,
      status: o.status ?? "active",
      cancel_at_period_end: false,
      metadata: meta,
      latest_invoice: invoice,
      items: { data: [{ id: `si_${o.sub}`, price: { product: (o.tier ?? 1) === 2 ? "mesita_premier_max" : "mesita_premier_pro" }, current_period_start: NOW_SEC, current_period_end: NOW_SEC + YEAR }] },
    });
    const premier = (o.tier ?? 1) === 2 ? 100000 : 10000;
    const lines = [{ amount: premier, parent: { type: "subscription_item_details" } }];
    if (o.withAdd) lines.push({ amount: 1000, parent: { type: "invoice_item_details" } });
    invoices.set(invoice, {
      id: invoice,
      amount_paid: premier + (o.withAdd ? 1000 : 0),
      lines: { data: lines },
      parent: { type: "subscription_details", subscription_details: { subscription: o.sub, metadata: meta } },
    });
    paidBy.set(o.pi, invoice);
    charges.set(`ch_${o.pi}`, { id: `ch_${o.pi}`, payment_intent: o.pi, amount: premier + (o.withAdd ? 1000 : 0), amount_refunded: 0, refunded: false, metadata: {} });
  };
  return { stripe, subs, sessions, invoices, charges, paidBy, refunds, calls, paidCheckout, openInvoices };
}

// ── The world ──────────────────────────────────────────────────────────────

function world(seed: Array<Partial<SubscriptionRow> & { id: string }> = []) {
  const rows = new Map<string, SubscriptionRow & { stripe_refund_id?: string | null }>();
  for (const s of seed) rows.set(s.id, row(s));
  const events = new Map<string, EventRow>();
  const t = twin(rows);
  const st = fakeStripe();
  const table = (op: FakeOp): FakeResult => {
    if (op.table === "stripe_platform_events") return eventTable(events, op);
    // A charge no other ledger knows (the place-add and pack lookups).
    if (op.table === "place_creation_payments" && op.kind === "select") return { data: [] };
    if (op.table === "premier_refill_purchases" && op.kind === "select") return { data: null };
    // MESITA-7128: a dispute is looked up among the Commerce debt payments first; none here.
    if (op.table === "commerce_debt_payments" && op.kind === "select") return { data: null };
    throw new Error(`unexpected ${op.kind} on ${op.table}`);
  };
  const admin = fakeAdmin({ table, rpc: () => ({ error: { message: "no rpc here: the store is the twin" } }) });
  const never = () => Promise.reject(new Error("not this receiver's move"));
  // premier_subscription_notice's twin: one write per (row, kind, key); the
  // owner's outbox row only when the place's owner is not the payer.
  const told: { kind: string; rowId: string; key: string; owner: boolean }[] = [];
  const noticeKeys = new Set<string>();
  const notices: PremierNoticeSender = async (n) => {
    await tick();
    const k = `${n.rowId}:${n.kind}:${n.key}`;
    if (noticeKeys.has(k)) return;
    noticeKeys.add(k);
    told.push({ ...n, owner: owner.id !== null && owner.id !== rows.get(n.rowId)?.payer_id });
  };
  const owner: { id: string | null } = { id: null };
  // premier_take_over_notice's twin: once per ended row, only a canceled row
  // of a place whose live owner is not the payer and that holds no
  // scheduled, active or past_due row (pinned in SQL by
  // tests/database/premier_take_over_notice.test.sql).
  const offered: { rowId: string; owner: string }[] = [];
  const takeOver: PremierTakeOverSender = async (rowId) => {
    await tick();
    const r = rows.get(rowId);
    if (!r || r.status !== "canceled" || !owner.id || owner.id === r.payer_id) return;
    if ([...rows.values()].some((o) => o.place_id === r.place_id && o.id !== r.id && ["scheduled", "active", "past_due"].includes(o.status))) return;
    if (offered.some((o) => o.rowId === rowId)) return;
    offered.push({ rowId, owner: owner.id });
  };
  const deps: PlatformDeps = {
    admin: admin.client,
    stripe: st.stripe,
    livemode: false,
    nowMs: NOW_MS,
    placeDb: { get: () => Promise.resolve(null), move: never, due: never, duePlans: never, open: never, ipTake: never, hourStatuses: never },
    places: { findPlace: never, createPlace: never, placeSlug: never, addPlanDays: never },
    background: () => {},
    subs: t.store,
    notices,
    takeOver,
  };
  return { deps, rows, events, told, offered, owner, ...t, ...st };
}

let seq = 0;
function event(type: string, object: Obj): PlatformEvent {
  return { id: `evt_6463_${++seq}`, type, livemode: false, created: NOW_SEC, data: { object } };
}

/** Through the real door, signed with the test secret. */
async function deliver(deps: PlatformDeps, e: PlatformEvent) {
  const raw = JSON.stringify(e);
  return await receivePlatformEvent(
    { raw, signature: await signPayload(SECRET, raw, NOW_SEC), secret: SECRET, nowSec: NOW_SEC },
    (ev) => handlePlatformEvent(deps, ev),
  );
}

// ── Tests ──────────────────────────────────────────────────────────────────

Deno.test("a paid Checkout turns its reservation active once; the same event again is a replay; parallel deliveries run the work once (409 to the other)", async () => {
  const w = world([{ id: RES, stripe_checkout_session_id: "cs_1" }]);
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  const e = event("checkout.session.completed", { id: "cs_1", metadata: w.sessions.get("cs_1")!.metadata });

  const first = await deliver(w.deps, e);
  assertEquals([first.status, first.body.outcome, first.body.from], [200, "active", "pending_checkout"]);
  assertEquals(w.rows.get(RES)!.status, "active");
  assertEquals(w.rows.get(RES)!.stripe_subscription_id, "sub_1");
  assertEquals(w.rows.get(RES)!.current_period_end, new Date((NOW_SEC + YEAR) * 1000).toISOString());
  assertEquals(w.level(), 1);

  const again = await deliver(w.deps, e);
  assertEquals(again.body, { ok: true, ignored: "replay" });
  assertEquals(w.writes, [`${RES}:pending_checkout→active`]);

  // Two deliveries of a new event at once: one runs, the other is told 409.
  const w2 = world([{ id: RES, stripe_checkout_session_id: "cs_1" }]);
  w2.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  const e2 = event("checkout.session.completed", { id: "cs_1", metadata: w2.sessions.get("cs_1")!.metadata });
  const [a, b] = await Promise.all([deliver(w2.deps, e2), deliver(w2.deps, e2)]);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  assertEquals(w2.writes, [`${RES}:pending_checkout→active`]);
});

Deno.test("events in any order land the same row", async () => {
  const run = async (order: string[]) => {
    const w = world([{ id: RES, stripe_checkout_session_id: "cs_1" }]);
    w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
    const meta = w.sessions.get("cs_1")!.metadata;
    const byType: Record<string, PlatformEvent> = {
      completed: event("checkout.session.completed", { id: "cs_1", metadata: meta }),
      updated: event("customer.subscription.updated", { id: "sub_1", metadata: meta }),
      paid: event("invoice.paid", w.invoices.get("in_sub_1")!),
    };
    for (const k of order) assertEquals((await deliver(w.deps, byType[k])).status, 200);
    const r = w.rows.get(RES)!;
    return { status: r.status, sub: r.stripe_subscription_id, end: r.current_period_end, tier: r.tier, level: w.level() };
  };
  const a = await run(["completed", "updated", "paid"]);
  const b = await run(["updated", "paid", "completed"]);
  const c = await run(["paid", "completed", "updated"]);
  assertEquals(a, { status: "active", sub: "sub_1", end: new Date((NOW_SEC + YEAR) * 1000).toISOString(), tier: 1, level: 1 });
  assertEquals(b, a);
  assertEquals(c, a);
});

Deno.test("a second payment for a place already live is refunded once, in full, and recorded refunded_duplicate", async () => {
  // RES2 is live; RES's reservation was released while its payer paid anyway.
  const w = world([{ id: RES2, status: "active", stripe_subscription_id: "sub_live", payer_id: OWNER, expires_at: null }]);
  w.paidCheckout({ session: "cs_dup", sub: "sub_dup", reservation: RES, pi: "pi_dup" });
  const e = event("checkout.session.completed", { id: "cs_dup", metadata: w.sessions.get("cs_dup")!.metadata });

  const first = await deliver(w.deps, e);
  assertEquals([first.status, first.body.outcome, first.body.refund_id], [200, "refunded_duplicate", "re_1"]);
  assertEquals(w.events.get(e.id)!.error_code, "refunded_duplicate");
  assert(!String(w.events.get(e.id)!.error_detail).includes("@"), "error_detail holds ids only");
  assertEquals(w.rows.get(RES)!.status, "refunded_duplicate");
  assertEquals(w.rows.get(RES)!.stripe_refund_id, "re_1");
  assertEquals(w.subs.get("sub_dup")!.status, "canceled", "the duplicate never renews");
  assertEquals(w.rows.get(RES2)!.status, "active", "the live row is untouched");

  // Stripe's other events for the duplicate change nothing and refund nothing more.
  await deliver(w.deps, event("customer.subscription.deleted", { id: "sub_dup", metadata: w.subs.get("sub_dup")!.metadata }));
  await deliver(w.deps, event("checkout.session.completed", { id: "cs_dup", metadata: w.sessions.get("cs_dup")!.metadata }));
  assertEquals(w.refunds.length, 1);
  assertEquals(w.rows.get(RES)!.status, "refunded_duplicate");
});

Deno.test("a dispute on a subscription charge drops the tier at once; the subscription ends at Stripe", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  assertEquals(w.level(), 1);
  // A dispute carries the PaymentIntent and no metadata.
  const r = await deliver(w.deps, event("charge.dispute.created", { id: "dp_1", charge: "ch_pi_1", payment_intent: "pi_1", status: "needs_response" }));
  assertEquals([r.status, r.body.outcome, r.body.why], [200, "canceled", "disputed"]);
  assertEquals(w.rows.get(RES)!.status, "canceled");
  assertEquals(w.tiers.at(-1), 0);
  assertEquals(w.subs.get("sub_1")!.status, "canceled");
  assert(w.calls.includes("GET invoice_payments"), "charge → invoice through invoice_payments");
});

Deno.test("MESITA-6495: a dispute that ends one Premier keeps Stripe collecting the same customer's other place's failing renewal", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  w.subs.get("sub_1")!.customer = "cus_1";
  // Place B, same customer: its renewal is failing and being retried.
  w.subs.set("sub_b", { id: "sub_b", customer: "cus_1", status: "past_due", metadata: {} });
  const inv = (id: string, sub: string) => ({ id, customer: "cus_1", status: "open", auto_advance: true, parent: { type: "subscription_details", subscription_details: { subscription: sub } } });
  w.openInvoices.push(inv("in_b", "sub_b"), inv("in_1_open", "sub_1"));

  const r = await deliver(w.deps, event("charge.dispute.created", { id: "dp_1", charge: "ch_pi_1", payment_intent: "pi_1", status: "needs_response" }));
  assertEquals([r.status, r.body.outcome], [200, "canceled"]);
  assertEquals(w.subs.get("sub_1")!.status, "canceled");
  const autoAdvance = (id: string) => w.openInvoices.find((i) => i.id === id)!.auto_advance;
  assertEquals(autoAdvance("in_b"), true, "place B's renewal is retried again");
  assertEquals(autoAdvance("in_1_open"), false, "the ended subscription's own invoice stays stopped");
});

Deno.test("MESITA-6495: refunding a duplicate payment keeps Stripe collecting the same customer's other failing renewal", async () => {
  const w = world([{ id: RES2, status: "active", stripe_subscription_id: "sub_live", payer_id: OWNER, expires_at: null }]);
  w.paidCheckout({ session: "cs_dup", sub: "sub_dup", reservation: RES, pi: "pi_dup" });
  w.subs.get("sub_dup")!.customer = "cus_1";
  w.subs.set("sub_b", { id: "sub_b", customer: "cus_1", status: "past_due", metadata: {} });
  w.openInvoices.push({ id: "in_b", customer: "cus_1", status: "open", auto_advance: true, parent: { type: "subscription_details", subscription_details: { subscription: "sub_b" } } });

  const r = await deliver(w.deps, event("checkout.session.completed", { id: "cs_dup", metadata: w.sessions.get("cs_dup")!.metadata }));
  assertEquals([r.status, r.body.outcome], [200, "refunded_duplicate"]);
  assertEquals(w.subs.get("sub_dup")!.status, "canceled");
  assertEquals(w.openInvoices[0].auto_advance, true, "place B's renewal is retried again");
});

Deno.test("a US$10 refund on a combined add invoice keeps Premier; a full refund ends it", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1", withAdd: true });
  const charge = () => ({ ...w.charges.get("ch_pi_1")!, metadata: {} });

  w.charges.get("ch_pi_1")!.amount_refunded = 1000;
  const small = await deliver(w.deps, event("charge.refunded", charge()));
  assertEquals([small.status, small.body.outcome], [200, "partial_refund_kept"]);
  assertEquals(w.rows.get(RES)!.status, "active");
  assertEquals(w.subs.get("sub_1")!.status, "active");

  Object.assign(w.charges.get("ch_pi_1")!, { amount_refunded: 11000, refunded: true });
  const full = await deliver(w.deps, event("charge.refunded", charge()));
  assertEquals([full.status, full.body.outcome, full.body.why], [200, "canceled", "refunded"]);
  assertEquals(w.rows.get(RES)!.status, "canceled");
  assertEquals(w.tiers.at(-1), 0);
  assertEquals(w.subs.get("sub_1")!.status, "canceled");
});

Deno.test("a failed renewal keeps the tier as past_due; the paid retry brings it back to active", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  w.subs.get("sub_1")!.status = "past_due";
  await deliver(w.deps, event("invoice.payment_failed", w.invoices.get("in_sub_1")!));
  assertEquals([w.rows.get(RES)!.status, w.level()], ["past_due", 1]);
  w.subs.get("sub_1")!.status = "active";
  await deliver(w.deps, event("invoice.paid", w.invoices.get("in_sub_1")!));
  assertEquals([w.rows.get(RES)!.status, w.level()], ["active", 1]);
  w.subs.get("sub_1")!.status = "canceled";
  await deliver(w.deps, event("customer.subscription.deleted", { id: "sub_1", metadata: w.subs.get("sub_1")!.metadata }));
  assertEquals([w.rows.get(RES)!.status, w.tiers.at(-1)], ["canceled", 0]);
});

Deno.test("MESITA-6472: a failed renewal is told once while Stripe retries; the end after the last retry drops the tier and is told once, payer and owner", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w.owner.id = OWNER;
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  w.subs.get("sub_1")!.status = "past_due";
  const failed = event("invoice.payment_failed", w.invoices.get("in_sub_1")!);
  await deliver(w.deps, failed);
  assertEquals([w.rows.get(RES)!.status, w.level()], ["past_due", 1], "past_due keeps the tier");
  // The same event again (a replay), and Stripe's next retry of the same invoice.
  await deliver(w.deps, failed);
  await deliver(w.deps, event("invoice.payment_failed", w.invoices.get("in_sub_1")!));
  await deliver(w.deps, event("customer.subscription.updated", { id: "sub_1", metadata: w.subs.get("sub_1")!.metadata }));
  assertEquals([w.rows.get(RES)!.status, w.level()], ["past_due", 1], "every retry keeps the tier");
  assertEquals(w.told, [{ kind: "premier_renewal_failed", rowId: RES, key: "in_sub_1", owner: true }], "one notice for the failed renewal");

  // The last retry fails: Stripe dunning cancels the subscription.
  Object.assign(w.subs.get("sub_1")!, { status: "canceled", cancellation_details: { reason: "payment_failed" } });
  const deleted = event("customer.subscription.deleted", { id: "sub_1", metadata: w.subs.get("sub_1")!.metadata });
  await deliver(w.deps, deleted);
  assertEquals([w.rows.get(RES)!.status, w.tiers.at(-1)], ["canceled", 0], "deleted drops the tier to Standard");
  await deliver(w.deps, deleted);
  await deliver(w.deps, event("customer.subscription.deleted", { id: "sub_1", metadata: w.subs.get("sub_1")!.metadata }));
  assertEquals(w.told.map((n) => [n.kind, n.key, n.owner]), [["premier_renewal_failed", "in_sub_1", true], ["premier_ended", "end", true]],
    "one notice for the end, not repeated on replay");
});

Deno.test("MESITA-6472: an end the payer asked for, and a refund, tell nobody; an owner who pays gets no outbox row", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w.owner.id = PAYER;
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  Object.assign(w.subs.get("sub_1")!, { status: "canceled", cancellation_details: { reason: "cancellation_requested" } });
  await deliver(w.deps, event("customer.subscription.deleted", { id: "sub_1", metadata: w.subs.get("sub_1")!.metadata }));
  assertEquals([w.rows.get(RES)!.status, w.told.length], ["canceled", 0]);

  assertEquals(premierNoticeOf(RES, { status: "past_due", latest_invoice: { id: "in_9" } }), { kind: "premier_renewal_failed", rowId: RES, key: "in_9" });
  assertEquals(premierNoticeOf(RES, { status: "unpaid", latest_invoice: "in_9" })?.kind, "premier_renewal_failed");
  assertEquals(premierNoticeOf(RES, { status: "active" }), null);
  assertEquals(premierNoticeOf(RES, { status: "canceled", cancellation_details: { reason: "payment_disputed" } }), null);
  assertEquals(premierNoticeOf("not-a-row", { status: "past_due", latest_invoice: "in_9" }), null);

  const w2 = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w2.owner.id = PAYER;
  w2.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  w2.subs.get("sub_1")!.status = "past_due";
  await deliver(w2.deps, event("invoice.payment_failed", w2.invoices.get("in_sub_1")!));
  assertEquals(w2.told.map((n) => n.owner), [false], "the payer is the owner: no owner email");
});

Deno.test("a lost checkout.session.expired: the cron frees the place five minutes after the Checkout's expiry", async () => {
  const w = world([{ id: RES, stripe_checkout_session_id: "cs_lost", expires_at: new Date(NOW_MS - 6 * 60_000).toISOString() }]);
  w.sessions.set("cs_lost", { id: "cs_lost", status: "expired", metadata: { mesita_kind: "premier_subscription", reservation_id: RES } });
  const counts = await settleDueReservations({ subs: w.store, stripe: w.stripe, livemode: false, nowMs: NOW_MS }, 100);
  assertEquals(counts, { settled: 0, released: 1, failed: 0 });
  assertEquals(w.rows.has(RES), false);

  // A Checkout still open past its time is closed first; a paid one is settled, not freed.
  const w2 = world([
    { id: RES, stripe_checkout_session_id: "cs_open", expires_at: new Date(NOW_MS - 6 * 60_000).toISOString() },
  ]);
  w2.sessions.set("cs_open", { id: "cs_open", status: "open", expires_at: NOW_SEC - 360, metadata: {} });
  assertEquals((await settleDueReservations({ subs: w2.store, stripe: w2.stripe, livemode: false, nowMs: NOW_MS }, 100)).released, 1);
  assertEquals(w2.sessions.get("cs_open")!.status, "expired");

  const w3 = world([{ id: RES, stripe_checkout_session_id: "cs_1", expires_at: new Date(NOW_MS - 6 * 60_000).toISOString() }]);
  w3.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  assertEquals((await settleDueReservations({ subs: w3.store, stripe: w3.stripe, livemode: false, nowMs: NOW_MS }, 100)).settled, 1);
  assertEquals(w3.rows.get(RES)!.status, "active");

  // A reservation inside its window is not the cron's.
  const w4 = world([{ id: RES, stripe_checkout_session_id: "cs_x", expires_at: new Date(NOW_MS - 60_000).toISOString() }]);
  assertEquals(await settleDueReservations({ subs: w4.store, stripe: w4.stripe, livemode: false, nowMs: NOW_MS }, 100), { settled: 0, released: 0, failed: 0 });
});

Deno.test("checkout.session.expired deletes the reservation; metadata naming another place writes nothing and is recorded", async () => {
  const w = world([{ id: RES, stripe_checkout_session_id: "cs_1" }]);
  const other = "00000000-0000-4000-8000-0000000ff463";
  const bad = event("checkout.session.expired", { id: "cs_1", metadata: { mesita_kind: "premier_subscription", reservation_id: RES, place_id: other, payer_id: PAYER } });
  const r = await deliver(w.deps, bad);
  assertEquals([r.status, r.body.outcome], [200, "metadata_mismatch"]);
  assertEquals(w.events.get(bad.id)!.error_code, "metadata_mismatch");
  assert(String(w.events.get(bad.id)!.error_detail).includes(other) && String(w.events.get(bad.id)!.error_detail).includes(PLACE), "both ids recorded");
  assertEquals(w.rows.get(RES)!.status, "pending_checkout");
  assertEquals(w.calls, [], "nothing read from Stripe");

  const good = await deliver(w.deps, event("checkout.session.expired", { id: "cs_1", metadata: { mesita_kind: "premier_subscription", reservation_id: RES, place_id: PLACE, payer_id: PAYER } }));
  assertEquals(good.body.outcome, "released");
  assertEquals(w.rows.has(RES), false);
});

Deno.test("Pro → Max confirmed by Stripe: the tier moves and a second update turns renewal back on (it was on before the upgrade)", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null, payer_id: OWNER }]);
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1", payer: OWNER });
  const s = w.subs.get("sub_1")!;
  s.cancel_at_period_end = true;
  s.metadata = { ...(s.metadata as Obj), renewal_before_upgrade: "on" };
  (s.items as { data: Obj[] }).data[0].price = { product: "mesita_premier_max" };
  const r = await deliver(w.deps, event("customer.subscription.updated", { id: "sub_1", metadata: s.metadata }));
  assertEquals([r.status, r.body.tier], [200, 2]);
  assertEquals(w.rows.get(RES)!.tier, 2);
  assertEquals(s.cancel_at_period_end, false);
  assertEquals(w.rows.get(RES)!.cancel_at_period_end, false);
  assertEquals(w.level(), 2);
});

Deno.test("an owner's scheduled subscription turning active first retires the payer's live row", async () => {
  const w = world([
    { id: RES, status: "active", stripe_subscription_id: "sub_payer", expires_at: null, cancel_at_period_end: true },
    { id: RES2, status: "scheduled", stripe_subscription_id: "sub_owner", payer_id: OWNER, expires_at: null, tier: 2 },
  ]);
  w.paidCheckout({ session: "cs_o", sub: "sub_owner", reservation: RES2, pi: "pi_o", payer: OWNER, tier: 2 });
  const r = await deliver(w.deps, event("customer.subscription.updated", { id: "sub_owner", metadata: w.subs.get("sub_owner")!.metadata }));
  assertEquals([r.status, r.body.outcome, r.body.from], [200, "active", "scheduled"]);
  assertEquals(w.rows.get(RES)!.status, "canceled");
  assertEquals(w.level(), 2);
});

Deno.test("an owner's take-over paid: pending_scheduled → scheduled, the payer's renewal made sure off; either end order retires the payer first", async () => {
  const run = async (order: Array<"payer_ends" | "owner_starts">) => {
    const w = world([
      { id: RES, status: "active", stripe_subscription_id: "sub_payer", stripe_checkout_session_id: "cs_p", expires_at: null },
      { id: RES2, status: "pending_scheduled", payer_id: OWNER, tier: 2, stripe_checkout_session_id: "cs_o" },
    ]);
    w.paidCheckout({ session: "cs_p", sub: "sub_payer", reservation: RES, pi: "pi_p" });
    w.paidCheckout({ session: "cs_o", sub: "sub_owner", reservation: RES2, pi: "pi_o", payer: OWNER, tier: 2, status: "trialing" });
    const ownerSub = w.subs.get("sub_owner")!;
    ownerSub.trial_end = NOW_SEC + 30 * 86400;
    ownerSub.metadata = { ...(ownerSub.metadata as Obj), take_over_of: RES };
    w.sessions.get("cs_o")!.metadata = ownerSub.metadata;

    const paid = await deliver(w.deps, event("checkout.session.completed", { id: "cs_o", metadata: ownerSub.metadata }));
    assertEquals([paid.status, paid.body.outcome, paid.body.from], [200, "scheduled", "pending_scheduled"]);
    assertEquals(w.subs.get("sub_payer")!.cancel_at_period_end, true, "no second year billed under the owner's");
    assertEquals(w.rows.get(RES)!.cancel_at_period_end, true);
    assertEquals([w.rows.get(RES)!.status, w.level()], ["active", 1], "the payer's year runs to its end");

    for (const step of order) {
      if (step === "payer_ends") {
        w.subs.get("sub_payer")!.status = "canceled";
        assertEquals((await deliver(w.deps, event("customer.subscription.deleted", { id: "sub_payer", metadata: w.subs.get("sub_payer")!.metadata }))).status, 200);
      } else {
        ownerSub.status = "active";
        assertEquals((await deliver(w.deps, event("customer.subscription.updated", { id: "sub_owner", metadata: ownerSub.metadata }))).status, 200);
      }
    }
    return { payer: w.rows.get(RES)!.status, owner: w.rows.get(RES2)!.status, level: w.level() };
  };
  const a = await run(["payer_ends", "owner_starts"]);
  const b = await run(["owner_starts", "payer_ends"]);
  assertEquals(a, { payer: "canceled", owner: "active", level: 2 });
  assertEquals(b, a);
});

Deno.test("a payer closing the account turns renewal off at Stripe, then on the row; no Stripe key refuses the close", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  const refused = await turnOffPayerRenewals(w.store, () => null, PAYER);
  assertEquals(refused.ok, false);
  assertEquals(w.rows.get(RES)!.cancel_at_period_end, false);

  const done = await turnOffPayerRenewals(w.store, () => w.stripe, PAYER);
  assertEquals(done, { ok: true, turnedOff: 1 });
  assertEquals(w.subs.get("sub_1")!.cancel_at_period_end, true);
  assertEquals(w.rows.get(RES)!.cancel_at_period_end, true);
  assertEquals(w.rows.get(RES)!.status, "active", "the paid year runs to its end");
});

Deno.test("subscription events of another kind are ignored, unread", async () => {
  const w = world();
  const r = await deliver(w.deps, event("customer.subscription.updated", { id: "sub_guest", metadata: { kind: "guest_plan" } }));
  assertEquals(r.body, { ok: true, ignored: "not_mesita" });
  const i = await deliver(w.deps, event("invoice.paid", { id: "in_x", parent: { subscription_details: { subscription: "sub_guest", metadata: {} } } }));
  assertEquals(i.body, { ok: true, ignored: "not_mesita" });
  assertEquals(w.calls, []);
});

Deno.test("MESITA-6479: a guest's Premier ending on a claimed place with no take-over offers the owner once, replays included; the place stays Standard", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null, cancel_at_period_end: true }]);
  w.owner.id = OWNER;
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  Object.assign(w.subs.get("sub_1")!, { status: "canceled", cancellation_details: { reason: "cancellation_requested" } });
  const deleted = event("customer.subscription.deleted", { id: "sub_1", metadata: w.subs.get("sub_1")!.metadata });
  const first = await deliver(w.deps, deleted);
  assertEquals([first.status, w.rows.get(RES)!.status, w.tiers.at(-1)], [200, "canceled", 0], "the place drops to Standard");
  assertEquals(w.offered, [{ rowId: RES, owner: OWNER }], "the owner is offered the place");
  // The same event again (a replay) and a second delivery of the end.
  await deliver(w.deps, deleted);
  await deliver(w.deps, event("customer.subscription.deleted", { id: "sub_1", metadata: w.subs.get("sub_1")!.metadata }));
  await deliver(w.deps, event("customer.subscription.updated", { id: "sub_1", metadata: w.subs.get("sub_1")!.metadata }));
  assertEquals(w.offered.length, 1, "one offer per ended subscription");
  assertEquals(w.level(), 0, "Standard until the owner pays");
  assertEquals(w.told, [], "a cancellation asked for tells the payer nothing");

  // Retries ran out: the payer is told the end, the owner is offered once.
  const w2 = world([{ id: RES, status: "past_due", stripe_subscription_id: "sub_1", expires_at: null }]);
  w2.owner.id = OWNER;
  w2.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  Object.assign(w2.subs.get("sub_1")!, { status: "canceled", cancellation_details: { reason: "payment_failed" } });
  const d2 = event("customer.subscription.deleted", { id: "sub_1", metadata: w2.subs.get("sub_1")!.metadata });
  await deliver(w2.deps, d2);
  await deliver(w2.deps, d2);
  assertEquals([w2.told.map((n) => n.kind), w2.offered.length], [["premier_ended"], 1]);
});

Deno.test("MESITA-6479: no offer when a take-over was scheduled, the place is unclaimed, or the owner paid; a live row of the place is never offered", async () => {
  // A take-over scheduled: the payer's end retires into the owner's year.
  const w = world([
    { id: RES, status: "active", stripe_subscription_id: "sub_payer", expires_at: null, cancel_at_period_end: true },
    { id: RES2, status: "scheduled", stripe_subscription_id: "sub_owner", payer_id: OWNER, expires_at: null, tier: 2 },
  ]);
  w.owner.id = OWNER;
  w.paidCheckout({ session: "cs_p", sub: "sub_payer", reservation: RES, pi: "pi_p" });
  w.subs.get("sub_payer")!.status = "canceled";
  assertEquals((await deliver(w.deps, event("customer.subscription.deleted", { id: "sub_payer", metadata: w.subs.get("sub_payer")!.metadata }))).status, 200);
  assertEquals([w.rows.get(RES)!.status, w.offered.length], ["canceled", 0], "a scheduled take-over: no offer");

  // Unclaimed: nobody to offer.
  const w2 = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w2.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  w2.subs.get("sub_1")!.status = "canceled";
  await deliver(w2.deps, event("customer.subscription.deleted", { id: "sub_1", metadata: w2.subs.get("sub_1")!.metadata }));
  assertEquals([w2.rows.get(RES)!.status, w2.offered.length], ["canceled", 0], "an unclaimed place: no offer");

  // The owner paid it themselves.
  const w3 = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w3.owner.id = PAYER;
  w3.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  w3.subs.get("sub_1")!.status = "canceled";
  await deliver(w3.deps, event("customer.subscription.deleted", { id: "sub_1", metadata: w3.subs.get("sub_1")!.metadata }));
  assertEquals([w3.rows.get(RES)!.status, w3.offered.length], ["canceled", 0], "payer == owner: no offer");

  // A renewal that failed (still past_due, Premier kept): no offer.
  const w4 = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null }]);
  w4.owner.id = OWNER;
  w4.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1" });
  w4.subs.get("sub_1")!.status = "past_due";
  await deliver(w4.deps, event("invoice.payment_failed", w4.invoices.get("in_sub_1")!));
  assertEquals([w4.rows.get(RES)!.status, w4.offered.length], ["past_due", 0]);

  // The push's words: the place's name over the sentence, no ids or links.
  const m = premierTakeOverMessage("Café Uno", "es-MX");
  assertEquals(m.title, "Café Uno");
  assertEquals(m.data, { kind: "premier_take_over", place_name: "Café Uno" });
  assert(m.body.includes("Standard"));
});

// ── MESITA-6481 ────────────────────────────────────────────────────────────

/** A Pro subscription that Stripe has moved to Max, renewal off after it. */
function upgraded(w: ReturnType<typeof world>, renewalBefore: "on" | "off" | null) {
  w.paidCheckout({ session: "cs_1", sub: "sub_1", reservation: RES, pi: "pi_1", payer: OWNER });
  const s = w.subs.get("sub_1")!;
  s.cancel_at_period_end = true;
  if (renewalBefore) s.metadata = { ...(s.metadata as Obj), renewal_before_upgrade: renewalBefore };
  (s.items as { data: Obj[] }).data[0].price = { product: "mesita_premier_max" };
  return s;
}

Deno.test("MESITA-6481 case 1: Pro → Max never turns on a renewal the payer had turned off (or one nobody recorded)", async () => {
  for (const before of ["off", null] as const) {
    const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null, payer_id: OWNER, cancel_at_period_end: true }]);
    const s = upgraded(w, before);
    const r = await deliver(w.deps, event("customer.subscription.updated", { id: "sub_1", metadata: s.metadata }));
    assertEquals([r.status, r.body.tier], [200, 2]);
    assertEquals(s.cancel_at_period_end, true, "no Max year the payer declined");
    assertEquals(w.rows.get(RES)!.cancel_at_period_end, true);
    assertEquals(w.calls.filter((c) => c.startsWith("POST subscriptions/")), []);
  }
});

Deno.test("MESITA-6481 case 2: Pro → Max never turns renewal back on while the place holds an owner's take-over", async () => {
  const w = world([
    { id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null, payer_id: OWNER },
    { id: RES2, status: "scheduled", stripe_subscription_id: "sub_take", payer_id: PAYER, expires_at: null, tier: 2 },
  ]);
  const s = upgraded(w, "on");
  const r = await deliver(w.deps, event("customer.subscription.updated", { id: "sub_1", metadata: s.metadata }));
  assertEquals([r.status, r.body.tier], [200, 2]);
  assertEquals(s.cancel_at_period_end, true, "two subscriptions never bill the same year");
  assertEquals(w.calls.filter((c) => c.startsWith("POST subscriptions/")), []);
});

Deno.test("MESITA-6481 case 3: a refund or a dispute of the Pro → Max charge is recorded and never ends the paid Pro year", async () => {
  for (const kind of ["refund", "dispute"] as const) {
    const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null, payer_id: OWNER, tier: 2 }]);
    upgraded(w, "on");
    // The proration invoice of the upgrade, paid by its own charge.
    w.invoices.set("in_up", {
      id: "in_up",
      billing_reason: "subscription_update",
      amount_paid: 90000,
      lines: { data: [{ amount: -5000, parent: { type: "subscription_item_details" } }, { amount: 95000, parent: { type: "subscription_item_details" } }] },
      parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: w.subs.get("sub_1")!.metadata } },
    });
    w.paidBy.set("pi_up", "in_up");
    w.charges.set("ch_up", { id: "ch_up", payment_intent: "pi_up", amount: 90000, amount_refunded: 90000, refunded: true, metadata: {} });
    const e = kind === "refund"
      ? event("charge.refunded", { ...w.charges.get("ch_up")! })
      : event("charge.dispute.created", { id: "dp_up", charge: "ch_up", payment_intent: "pi_up", status: "needs_response" });
    const r = await deliver(w.deps, e);
    const code = kind === "refund" ? "upgrade_refund_kept" : "upgrade_dispute_kept";
    assertEquals([r.status, r.body.outcome], [200, code]);
    assertEquals(w.events.get(e.id)!.error_code, code, "recorded for an operator");
    assertEquals(w.rows.get(RES)!.status, "active");
    assertEquals(w.subs.get("sub_1")!.status, "active", "the subscription is not ended at Stripe");
    assert(!w.calls.some((c) => c.startsWith("DELETE")), "no endNow");
  }
});

// ── MESITA-6488 ────────────────────────────────────────────────────────────

Deno.test("MESITA-6488 case 3: closing the account writes renewal_before_upgrade off, so a pending Pro → Max paid after the close never re-arms renewal", async () => {
  const w = world([{ id: RES, status: "active", stripe_subscription_id: "sub_1", expires_at: null, payer_id: OWNER }]);
  // An upgrade waits on its payment, written while renewal was on.
  const s = upgraded(w, "on");
  s.cancel_at_period_end = false;
  const done = await turnOffPayerRenewals(w.store, () => w.stripe, OWNER);
  assertEquals(done, { ok: true, turnedOff: 1 });
  assertEquals((s.metadata as Obj).renewal_before_upgrade, "off", "the close writes the renewal the webhook reads");
  assertEquals(s.cancel_at_period_end, true);

  // The upgrade is paid after the close: Stripe confirms Max.
  const r = await deliver(w.deps, event("customer.subscription.updated", { id: "sub_1", metadata: s.metadata }));
  assertEquals([r.status, r.body.tier], [200, 2]);
  assertEquals(s.cancel_at_period_end, true, "a closed account's card is never re-armed");
  assertEquals(w.rows.get(RES)!.cancel_at_period_end, true);
});

// ── MESITA-6601 ────────────────────────────────────────────────────────────

const RES3 = "00000000-0000-4000-8000-000000016601";

Deno.test("MESITA-6601: a take-over going live ends the place's other live subscription at Stripe, not only in the database; the payer's row runs out", async () => {
  // The guest's row (take_over_of) still runs, renewal off; the owner also
  // holds a second live subscription of their own (sub_dup).
  const w = world([
    { id: RES, status: "active", stripe_subscription_id: "sub_payer", expires_at: null, cancel_at_period_end: true },
    { id: RES2, status: "scheduled", stripe_subscription_id: "sub_owner", payer_id: OWNER, expires_at: null, tier: 2 },
    { id: RES3, place_id: "00000000-0000-4000-8000-0000000a6602", status: "active", stripe_subscription_id: "sub_dup", payer_id: OWNER, expires_at: null },
  ]);
  // The index allows one live row per place: the duplicate sits on the same
  // place by a path the index did not see (rows written before it).
  w.rows.get(RES3)!.place_id = PLACE;
  w.paidCheckout({ session: "cs_p", sub: "sub_payer", reservation: RES, pi: "pi_p" });
  w.paidCheckout({ session: "cs_d", sub: "sub_dup", reservation: RES3, pi: "pi_d", payer: OWNER });
  w.paidCheckout({ session: "cs_o", sub: "sub_owner", reservation: RES2, pi: "pi_o", payer: OWNER, tier: 2 });
  w.subs.get("sub_payer")!.cancel_at_period_end = true;
  const ownerSub = w.subs.get("sub_owner")!;
  ownerSub.metadata = { ...(ownerSub.metadata as Obj), take_over_of: RES };

  const r = await deliver(w.deps, event("customer.subscription.updated", { id: "sub_owner", metadata: ownerSub.metadata }));
  assertEquals([r.status, r.body.outcome, r.body.from], [200, "active", "scheduled"]);
  assertEquals(w.subs.get("sub_dup")!.status, "canceled", "Stripe stops billing the retired row");
  assertEquals(w.rows.get(RES3)!.status, "canceled");
  assertEquals(w.subs.get("sub_payer")!.status, "active", "the take-over's payer row is never deleted: its year runs out");
  assert(!w.calls.includes("DELETE subscriptions/sub_payer"));
  assertEquals(w.rows.get(RES2)!.status, "active");
  assertEquals(w.level(), 2);
});

Deno.test("MESITA-6601: the owner's own new subscription, made after the guest's row ended, is cancelled at Stripe when the take-over goes live; a Stripe failure is retried on redelivery", async () => {
  // The guest's row ended early (refund, dispute, failed renewals); the owner
  // subscribed again before the guard existed.
  const w = world([
    { id: RES, status: "canceled", stripe_subscription_id: "sub_payer", expires_at: null, cancel_at_period_end: true },
    { id: RES3, status: "active", stripe_subscription_id: "sub_dup", payer_id: OWNER, expires_at: null },
    { id: RES2, status: "scheduled", stripe_subscription_id: "sub_owner", payer_id: OWNER, expires_at: null, tier: 2 },
  ]);
  w.paidCheckout({ session: "cs_d", sub: "sub_dup", reservation: RES3, pi: "pi_d", payer: OWNER });
  w.paidCheckout({ session: "cs_o", sub: "sub_owner", reservation: RES2, pi: "pi_o", payer: OWNER, tier: 2 });
  const ownerSub = w.subs.get("sub_owner")!;
  ownerSub.metadata = { ...(ownerSub.metadata as Obj), take_over_of: RES };

  // Stripe fails the first cancel: nothing written, the event answers 5xx.
  const real = w.deps.stripe!;
  let failOnce = true;
  w.deps.stripe = (method, path, params, opts) => {
    if (failOnce && method === "DELETE" && path === "subscriptions/sub_dup") {
      failOnce = false;
      return Promise.reject(new StripeError(path, "api_error", "", 500, "boom"));
    }
    return real(method, path, params, opts);
  };
  const e = event("customer.subscription.updated", { id: "sub_owner", metadata: ownerSub.metadata });
  const first = await deliver(w.deps, e);
  assert(first.status >= 500, "Stripe delivers it again");
  assertEquals([w.rows.get(RES2)!.status, w.rows.get(RES3)!.status], ["scheduled", "active"], "the take-over waits for the cancel");

  const again = await deliver(w.deps, { ...e, id: `${e.id}_again` });
  assertEquals([again.status, again.body.outcome], [200, "active"]);
  assertEquals(w.subs.get("sub_dup")!.status, "canceled");
  assertEquals(w.rows.get(RES3)!.status, "canceled");
  assertEquals(w.level(), 2);
});
