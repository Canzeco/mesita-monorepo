// MESITA-5672 — Stripe's events on Mesita's own account, the money and auth
// paths: the door refuses before anything is read; a paid Checkout settles
// its row without the guest returning, once, however often or however many
// at a time Stripe delivers; a refund or a dispute stamps the row. The two
// ledgers are in memory with the tables' conditional-UPDATE semantics, the
// settle RPC writes a pack's days once per purchase, Stripe answers the
// session each row reads back.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { signPayload } from "../wallet/connect-event-signature.ts";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import type { CreatePlaceOutcome } from "../places/create-place.ts";
import type { PlaceCreateDb, PlaceCreateRow, PlaceDeps, Where } from "../places/place-create-row.ts";
import type { RefillPurchase } from "./premier-purchase.ts";
import type { StripeState, SubscriptionEventStore, SubscriptionRow } from "./premier-subscriptions.ts";
import { handlePlatformEvent, receivePlatformEvent } from "./platform-events.ts";
import type { PlatformDeps, PlatformEvent } from "./platform-event-deps.ts";

const SECRET = "whsec_test_5672";
const NOW_SEC = 1_800_000_000;
const GUEST = "00000000-0000-4000-8000-0000000a5672";
const ROW = "00000000-0000-4000-8000-0000000b5672";
const PACK = "00000000-0000-4000-8000-0000000c5672";
const PLACE = "00000000-0000-4000-8000-0000000d5672";

const tick = () => new Promise((r) => setTimeout(r, 0));

// ── The world ──────────────────────────────────────────────────────────────

type EventRow = { processed_at: string | null; received_at: string; last_error: string | null };

/** stripe_platform_events as Postgres runs it: the insert's unique key, and
 *  each UPDATE applied only when its filters (processed_at is null, the
 *  claim's or-filter) still hold, one at a time. */
function eventTable(events: Map<string, EventRow>, op: FakeOp): FakeResult {
  if (op.kind === "insert") {
    const id = (op.payload as { id: string }).id;
    if (events.has(id)) return { error: { code: "23505", message: "duplicate key" } };
    events.set(id, { processed_at: null, received_at: new Date(NOW_SEC * 1000).toISOString(), last_error: null });
    return { data: null };
  }
  const id = String(op.filters.id);
  const row = events.get(id);
  if (op.kind === "select") return { data: row ? { ...row } : null };
  if (op.kind === "delete") events.delete(id);
  if (op.kind === "update") {
    if (!row) return { data: [] };
    if ("processed_at:is" in op.filters && row.processed_at !== null) return { data: [] };
    if (typeof op.filters.or === "string") {
      const cutoff = op.filters.or.split("received_at.lt.")[1];
      if (!row.last_error && !(Date.parse(row.received_at) < Date.parse(cutoff))) return { data: [] };
    }
    Object.assign(row, op.payload);
    return { data: [{ id }] };
  }
  return { data: null };
}

function world(seed: { row?: Partial<PlaceCreateRow>; pack?: Partial<RefillPurchase> } = {}) {
  const rows = new Map<string, PlaceCreateRow>();
  const packs = new Map<string, RefillPurchase>();
  const events = new Map<string, EventRow>();
  const sessions = new Map<string, Record<string, unknown>>();
  const grants: string[] = [];
  const background: Promise<unknown>[] = [];
  let creates = 0;

  if (seed.row) {
    rows.set(ROW, {
      id: ROW,
      consumer_id: GUEST,
      google_place_id: "gid_5672",
      name: "Taqueria",
      amount_cents: 100,
      currency: "usd",
      livemode: false,
      status: "open",
      checkout_session_id: "cs_row",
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
      created_at: new Date(NOW_SEC * 1000).toISOString(),
      plan_tier: 0,
      place_amount_cents: 100,
      plan_amount_cents: 0,
      plan_status: "none",
      plan_grant_attempts: 0,
      plan_granted_at: null,
      plan_refund_code: null,
      plan_refund_id: null,
      plan_refunded_at: null,
      ...seed.row,
    });
    sessions.set("cs_row", {
      id: "cs_row",
      status: "open",
      payment_status: "unpaid",
      metadata: { mesita_kind: "place_create", row_id: ROW, consumer_id: GUEST },
      amount_total: 100,
      currency: "usd",
      livemode: false,
    });
  }
  if (seed.pack) {
    packs.set(PACK, {
      id: PACK,
      place_id: PLACE,
      tier: 1,
      amount_cents: 9900,
      currency: "usd",
      livemode: false,
      status: "open",
      stripe_checkout_session_id: "cs_pack",
      stripe_payment_intent_id: null,
      refusal_code: null,
      ends_at: null,
      created_at: new Date(NOW_SEC * 1000).toISOString(),
      ...seed.pack,
    });
    sessions.set("cs_pack", {
      id: "cs_pack",
      status: "open",
      payment_status: "unpaid",
      metadata: { mesita_kind: "premier_refill", purchase_id: PACK },
      amount_total: 9900,
      currency: "usd",
      livemode: false,
    });
  }

  const matches = (r: PlaceCreateRow, w: Where) =>
    r.status === w.status &&
    (w.create_attempts === undefined || r.create_attempts === w.create_attempts) &&
    (w.refund_attempts === undefined || r.refund_attempts === w.refund_attempts) &&
    (w.checkout_session_id !== null || r.checkout_session_id === null) &&
    (!w.claimed_before || (r.claimed_at !== null && r.claimed_at < w.claimed_before));
  const never = () => Promise.reject(new Error("not this receiver's move"));
  const placeDb: PlaceCreateDb = {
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
    due: never,
    duePlans: never,
    open: never,
    ipTake: never,
    hourStatuses: never,
  };

  const places: PlaceDeps = {
    async findPlace() {
      await tick();
      return null;
    },
    async createPlace() {
      await tick();
      creates++;
      return { ok: true, place: { id: PLACE, slug: "taqueria" } } as unknown as CreatePlaceOutcome;
    },
    async placeSlug() {
      await tick();
      return "taqueria";
    },
    addPlanDays: never,
  };

  const table = (op: FakeOp): FakeResult => {
    if (op.table === "stripe_platform_events") return eventTable(events, op);
    if (op.table === "premier_refill_purchases") {
      const found = [...packs.values()].find((p) =>
        op.filters.id !== undefined ? p.id === op.filters.id : p.stripe_payment_intent_id === op.filters.stripe_payment_intent_id
      );
      if (op.kind === "select") return { data: found ? { ...found } : null };
      if (op.kind === "update") {
        if (!found || found.status !== op.filters.status) return { data: [] };
        Object.assign(found, op.payload);
        return { data: [{ id: found.id }] };
      }
    }
    // MESITA-5786: a coded purchase's commission is looked up; none is recorded here.
    if (op.table === "partner_commissions" && op.kind === "select") return { data: null };
    if (op.table === "place_creation_payments" && op.kind === "select") {
      return { data: [...rows.values()].filter((r) => r.payment_intent_id === op.filters.payment_intent_id).map((r) => ({ ...r })) };
    }
    // MESITA-7128: a dispute is looked up among the Commerce debt payments first; none here.
    if (op.table === "commerce_debt_payments" && op.kind === "select") return { data: null };
    throw new Error(`unexpected ${op.kind} on ${op.table}`);
  };
  // premier_refill_settle, as SQL runs it: one purchase at a time, the days
  // written once per purchase id.
  const rpc = async (name: string, args: Record<string, unknown>): Promise<FakeResult> => {
    await tick();
    assertEquals(name, "premier_refill_settle");
    const p = packs.get(String(args.p_purchase_id))!;
    if (p.status !== "open" && p.status !== "paid") return { data: { outcome: p.status, replayed: true } };
    p.status = "paid";
    p.stripe_payment_intent_id = (args.p_payment_intent as string | null) ?? p.stripe_payment_intent_id;
    if (!grants.includes(p.id)) grants.push(p.id);
    p.status = "granted";
    p.ends_at = new Date((NOW_SEC + 365 * 86400) * 1000).toISOString();
    return { data: { outcome: "granted" } };
  };
  const admin = fakeAdmin({ table, rpc });

  const stripeCalls: string[] = [];
  const stripe: StripeCall = async (method, path) => {
    await tick();
    stripeCalls.push(`${method} ${path}`);
    const get = path.match(/^checkout\/sessions\/(.+)$/);
    if (method === "GET" && get) return sessions.get(decodeURIComponent(get[1])) ?? {};
    // MESITA-6463: a charge no ledger knows is looked up as a subscription invoice's.
    if (method === "GET" && path === "invoice_payments") return { data: [] };
    throw new Error(`unexpected Stripe call ${method} ${path}`);
  };

  const deps: PlatformDeps = {
    admin: admin.client,
    stripe,
    livemode: false,
    nowMs: NOW_SEC * 1000,
    placeDb,
    places,
    background: (p) => void background.push(p),
  };
  const pay = (sessionId: string, pi: string) => {
    Object.assign(sessions.get(sessionId)!, { status: "complete", payment_status: "paid", payment_intent: pi });
    return { ...sessions.get(sessionId)! };
  };
  const expire = (sessionId: string) => {
    Object.assign(sessions.get(sessionId)!, { status: "expired" });
    return { ...sessions.get(sessionId)! };
  };
  return {
    deps,
    admin,
    rows,
    packs,
    events,
    grants,
    stripeCalls,
    pay,
    expire,
    creates: () => creates,
    settled: () => Promise.all(background),
  };
}

let seq = 0;
function event(type: string, object: Record<string, unknown>, extra: Partial<PlatformEvent> = {}): PlatformEvent {
  return { id: `evt_5672_${++seq}`, type, livemode: false, created: NOW_SEC, data: { object }, ...extra };
}

// ── The door (auth) ────────────────────────────────────────────────────────

Deno.test("door: an unset secret answers 503, a bad or missing signature 400, and nothing is read or written", async () => {
  const w = world({ row: {} });
  const raw = JSON.stringify(event("checkout.session.completed", w.pay("cs_row", "pi_row")));
  let ran = 0;
  const run = (e: PlatformEvent) => (ran++, handlePlatformEvent(w.deps, e));

  const unset = await receivePlatformEvent({ raw, signature: await signPayload(SECRET, raw, NOW_SEC), secret: "", nowSec: NOW_SEC }, run);
  assertEquals([unset.status, unset.body.code], [503, "not_configured"]);

  const missing = await receivePlatformEvent({ raw, signature: null, secret: SECRET, nowSec: NOW_SEC }, run);
  assertEquals([missing.status, missing.body.code], [400, "bad_signature"]);

  const forged = await receivePlatformEvent({ raw, signature: await signPayload("whsec_other", raw, NOW_SEC), secret: SECRET, nowSec: NOW_SEC }, run);
  assertEquals([forged.status, forged.body.code], [400, "bad_signature"]);

  const tampered = await receivePlatformEvent({ raw: raw + " ", signature: await signPayload(SECRET, raw, NOW_SEC), secret: SECRET, nowSec: NOW_SEC }, run);
  assertEquals([tampered.status, tampered.body.code], [400, "bad_signature"]);

  const stale = await receivePlatformEvent({ raw, signature: await signPayload(SECRET, raw, NOW_SEC - 301), secret: SECRET, nowSec: NOW_SEC }, run);
  assertEquals([stale.status, stale.body.code], [400, "stale_event"]);

  assertEquals(ran, 0);
  assertEquals(w.admin.ops.length, 0);
  assertEquals(w.admin.rpcs.length, 0);
  assertEquals(w.stripeCalls, []);
  assertEquals(w.rows.get(ROW)!.status, "open");
});

// ── checkout.session.completed: a paid place add ───────────────────────────

Deno.test("a signed completed event settles an open place add without the guest returning; the same event again changes nothing", async () => {
  const w = world({ row: {} });
  const e = event("checkout.session.completed", w.pay("cs_row", "pi_row"));
  const raw = JSON.stringify(e);
  const signed = { raw, signature: await signPayload(SECRET, raw, NOW_SEC), secret: SECRET, nowSec: NOW_SEC };

  const first = await receivePlatformEvent(signed, (ev) => handlePlatformEvent(w.deps, ev));
  assertEquals(first, { status: 200, body: { ok: true, kind: "place_create", row_id: ROW, outcome: "creating" } });
  await w.settled();
  const row = w.rows.get(ROW)!;
  assertEquals([row.status, row.payment_intent_id, row.place_id], ["created", "pi_row", PLACE]);
  assertEquals(w.creates(), 1);
  assert(w.events.get(e.id)!.processed_at);

  const before = JSON.stringify(row);
  const reads = w.stripeCalls.length;
  const second = await receivePlatformEvent(signed, (ev) => handlePlatformEvent(w.deps, ev));
  assertEquals(second, { status: 200, body: { ok: true, ignored: "replay" } });
  await w.settled();
  assertEquals(JSON.stringify(w.rows.get(ROW)), before);
  assertEquals(w.creates(), 1);
  assertEquals(w.stripeCalls.length, reads);
});

Deno.test("two deliveries racing on one paid place add (Stripe's event and its twin) create the place once", async () => {
  const w = world({ row: {} });
  const session = w.pay("cs_row", "pi_row");
  const answers = await Promise.all([
    handlePlatformEvent(w.deps, event("checkout.session.completed", session)),
    handlePlatformEvent(w.deps, event("checkout.session.completed", session)),
  ]);
  await w.settled();
  assertEquals(answers.map((a) => a.status), [200, 200]);
  assertEquals(w.creates(), 1);
  assertEquals(w.rows.get(ROW)!.status, "created");
});

Deno.test("the payload is never trusted: a completed event for a session Stripe still reads unpaid moves nothing and is retried", async () => {
  const w = world({ row: {} });
  const forged = { id: "cs_row", payment_status: "paid", metadata: { mesita_kind: "place_create", row_id: ROW } };
  const e = event("checkout.session.completed", forged);
  const r = await handlePlatformEvent(w.deps, e);
  assertEquals([r.status, r.body.reason], [500, "still_open"]);
  assertEquals(w.rows.get(ROW)!.status, "open");
  assertEquals(w.creates(), 0);
  // The event row stays unprocessed with why, so Stripe's next delivery runs the work.
  assertEquals(w.events.get(e.id)!.processed_at, null);
  assert(w.events.get(e.id)!.last_error?.includes("still open"));
});

// ── checkout.session.completed: an Upgrade pack ────────────────────────────

Deno.test("a signed completed event for an Upgrade pack grants the days once, whether Stripe repeats the event or sends two", async () => {
  const w = world({ pack: {} });
  const session = w.pay("cs_pack", "pi_pack");
  const e = event("checkout.session.completed", session);
  const raw = JSON.stringify(e);
  const signed = { raw, signature: await signPayload(SECRET, raw, NOW_SEC), secret: SECRET, nowSec: NOW_SEC };

  const first = await receivePlatformEvent(signed, (ev) => handlePlatformEvent(w.deps, ev));
  assertEquals(first, { status: 200, body: { ok: true, kind: "premier_refill", purchase_id: PACK, outcome: "granted" } });
  assertEquals([w.packs.get(PACK)!.status, w.packs.get(PACK)!.stripe_payment_intent_id], ["granted", "pi_pack"]);
  assertEquals(w.grants, [PACK]);

  const again = await receivePlatformEvent(signed, (ev) => handlePlatformEvent(w.deps, ev));
  assertEquals(again.body, { ok: true, ignored: "replay" });
  assertEquals(w.admin.rpcs.length, 1);

  // A second event id for the same paid session, and two more at once.
  const others = await Promise.all([
    handlePlatformEvent(w.deps, event("checkout.session.completed", session)),
    handlePlatformEvent(w.deps, event("checkout.session.completed", session)),
  ]);
  assertEquals(others.map((a) => a.body.outcome), ["granted", "granted"]);
  assertEquals(w.grants, [PACK]);
  assertEquals(w.admin.rpcs.length, 1);
});

Deno.test("two deliveries racing on one open Upgrade pack write its days once", async () => {
  const w = world({ pack: {} });
  const session = w.pay("cs_pack", "pi_pack");
  await Promise.all([
    handlePlatformEvent(w.deps, event("checkout.session.completed", session)),
    handlePlatformEvent(w.deps, event("checkout.session.completed", session)),
  ]);
  assertEquals(w.grants, [PACK]);
  assertEquals(w.packs.get(PACK)!.status, "granted");
});

// ── checkout.session.expired ───────────────────────────────────────────────

Deno.test("an expired event closes the open row once Stripe itself reads the session expired", async () => {
  const w = world({ row: {}, pack: {} });
  const a = await handlePlatformEvent(w.deps, event("checkout.session.expired", w.expire("cs_row")));
  const b = await handlePlatformEvent(w.deps, event("checkout.session.expired", w.expire("cs_pack")));
  assertEquals([a.body.outcome, b.body.outcome], ["expired", "expired"]);
  assertEquals([w.rows.get(ROW)!.status, w.packs.get(PACK)!.status], ["expired", "expired"]);
  assertEquals(w.grants, []);
  assertEquals(w.creates(), 0);
});

// ── charge.refunded · charge.dispute.created ───────────────────────────────

const charge = (meta: Record<string, string>, pi: string, over: Record<string, unknown> = {}) => ({
  id: `ch_${pi}`,
  object: "charge",
  payment_intent: pi,
  amount: 100,
  amount_refunded: 100,
  refunded: true,
  metadata: meta,
  ...over,
});

Deno.test("a full refund made in Stripe marks the place add and the pack refunded; the place and the days stay", async () => {
  const w = world({
    row: { status: "created", payment_intent_id: "pi_row", place_id: PLACE, paid_at: "2027-01-15T00:00:00Z" },
    pack: { status: "granted", stripe_payment_intent_id: "pi_pack", ends_at: "2028-01-15T00:00:00Z" },
  });
  const a = await handlePlatformEvent(w.deps, event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row")));
  assertEquals(a.body, { ok: true, kind: "place_create", row_id: ROW, outcome: "refunded", from: "created" });
  const row = w.rows.get(ROW)!;
  assertEquals([row.status, row.refund_reason, row.place_id], ["refunded", "refunded_in_stripe", PLACE]);
  assert(row.refunded_at);

  const b = await handlePlatformEvent(w.deps, event("charge.refunded", charge({ mesita_kind: "premier_refill", purchase_id: PACK }, "pi_pack")));
  assertEquals(b.body, { ok: true, kind: "premier_refill", purchase_id: PACK, outcome: "refunded", from: "granted" });
  const pack = w.packs.get(PACK)!;
  assertEquals([pack.status, pack.refusal_code, pack.ends_at], ["refunded", "refunded_in_stripe", "2028-01-15T00:00:00Z"]);

  // The refund's event again under a new id: already refunded, left alone.
  const c = await handlePlatformEvent(w.deps, event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row")));
  assertEquals([c.body.outcome, c.body.from], ["unchanged", "refunded"]);
});

Deno.test("a partial refund is logged and the row keeps its status; a refund on its way out is left to its owner", async () => {
  const w = world({ row: { status: "created", payment_intent_id: "pi_row", place_id: PLACE } });
  const part = await handlePlatformEvent(
    w.deps,
    event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row", { amount_refunded: 40, refunded: false })),
  );
  assertEquals(part.body.outcome, "partial_refund_logged");
  assertEquals(w.rows.get(ROW)!.status, "created");

  w.rows.get(ROW)!.status = "refund_pending";
  const own = await handlePlatformEvent(w.deps, event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row")));
  assertEquals([own.body.outcome, w.rows.get(ROW)!.status], ["unchanged", "refund_pending"]);
});

Deno.test("a dispute finds its row by PaymentIntent and marks it disputed: a paid place add is never created after it", async () => {
  const w = world({
    row: { status: "paid", payment_intent_id: "pi_row", paid_at: "2027-01-15T00:00:00Z" },
    pack: { status: "granted", stripe_payment_intent_id: "pi_pack", ends_at: "2028-01-15T00:00:00Z" },
  });
  const a = await handlePlatformEvent(w.deps, event("charge.dispute.created", { id: "dp_1", object: "dispute", charge: "ch_1", payment_intent: "pi_row", status: "needs_response" }));
  assertEquals(a.body, { ok: true, kind: "place_create", row_id: ROW, outcome: "disputed", from: "paid" });
  assertEquals(w.rows.get(ROW)!.status, "disputed");

  const b = await handlePlatformEvent(w.deps, event("charge.dispute.created", { id: "dp_2", object: "dispute", charge: "ch_2", payment_intent: "pi_pack", status: "needs_response" }));
  assertEquals(b.body, { ok: true, kind: "premier_refill", purchase_id: PACK, outcome: "disputed", from: "granted" });
  assertEquals(w.packs.get(PACK)!.status, "disputed");

  // A completed event that arrives after the dispute takes no step for either.
  await handlePlatformEvent(w.deps, event("checkout.session.completed", { id: "cs_row", payment_status: "paid", metadata: { mesita_kind: "place_create", row_id: ROW } }));
  await handlePlatformEvent(w.deps, event("checkout.session.completed", { id: "cs_pack", payment_status: "paid", metadata: { mesita_kind: "premier_refill", purchase_id: PACK } }));
  await w.settled();
  assertEquals([w.creates(), w.grants.length, w.admin.rpcs.length], [0, 0, 0]);
});

Deno.test("MESITA-5786: a dispute or a refund on a purchase with no code touches no partner row; one with a code looks up its commission", async () => {
  const w = world({
    row: { status: "paid", payment_intent_id: "pi_row", paid_at: "2027-01-15T00:00:00Z" },
    pack: { status: "granted", stripe_payment_intent_id: "pi_pack", ends_at: "2028-01-15T00:00:00Z", partner_code: "MESA2026" },
  });
  const a = await handlePlatformEvent(w.deps, event("charge.dispute.created", { id: "dp_1", object: "dispute", charge: "ch_1", payment_intent: "pi_row", status: "needs_response" }));
  assertEquals(a.body.outcome, "disputed");
  assertEquals(a.body.commission, undefined);
  assertEquals(w.admin.ops.filter((o) => o.table === "partner_commissions").length, 0);

  const b = await handlePlatformEvent(w.deps, event("charge.dispute.created", { id: "dp_2", object: "dispute", charge: "ch_2", payment_intent: "pi_pack", status: "needs_response" }));
  assertEquals([b.body.outcome, b.body.commission], ["disputed", null]);
  const looked = w.admin.ops.filter((o) => o.table === "partner_commissions");
  assertEquals(looked.map((o) => o.kind), ["select"]);

  // The dispute closes: the purchase keeps its stamp, the commission is looked up again.
  const c = await handlePlatformEvent(w.deps, event("charge.dispute.closed", { id: "dp_2", object: "dispute", charge: "ch_2", payment_intent: "pi_pack", status: "won" }));
  assertEquals([c.body.outcome, c.body.commission, w.packs.get(PACK)!.status], ["dispute_closed", null, "disputed"]);
  assertEquals(w.admin.ops.filter((o) => o.table === "partner_commissions").map((o) => o.kind), ["select", "select"]);
  assertEquals(w.stripeCalls, []);
});

Deno.test("a row a runner holds is not stamped: the event answers 5xx and stays unprocessed, so Stripe's next delivery runs it", async () => {
  const w = world({ row: { status: "creating", payment_intent_id: "pi_row" } });
  const e = event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row"));
  const r = await handlePlatformEvent(w.deps, e);
  assertEquals([r.status, r.body.code], [500, "settle_failed"]);
  assertEquals(w.rows.get(ROW)!.status, "creating");
  assertEquals(w.events.get(e.id)!.processed_at, null);
  assert(w.events.get(e.id)!.last_error?.startsWith("row_busy"));

  // The runner finished: the same event, delivered again, lands.
  w.rows.get(ROW)!.status = "created";
  w.rows.get(ROW)!.place_id = PLACE;
  const again = await handlePlatformEvent(w.deps, e);
  assertEquals([again.status, again.body.outcome, w.rows.get(ROW)!.status], [200, "refunded", "refunded"]);
});

// ── MESITA-5874: an event whose work died halfway ──────────────────────────

const OLD = new Date((NOW_SEC - 11 * 60) * 1000).toISOString();
const FRESH = new Date((NOW_SEC - 60) * 1000).toISOString();

Deno.test("an event whose delivery died before it finished (row unprocessed, older than the window) is run again by Stripe's retry and stamps the row", async () => {
  const w = world({
    row: { status: "created", payment_intent_id: "pi_row", place_id: PLACE },
    pack: { status: "granted", stripe_payment_intent_id: "pi_pack", ends_at: "2028-01-15T00:00:00Z" },
  });
  // What the dead deliveries left: their rows, no processed_at, no note.
  const refund = event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row"));
  const dispute = event("charge.dispute.created", { id: "dp_5874", object: "dispute", payment_intent: "pi_pack", status: "needs_response" });
  for (const e of [refund, dispute]) w.events.set(e.id, { processed_at: null, received_at: OLD, last_error: null });

  const a = await handlePlatformEvent(w.deps, refund);
  assertEquals(a.body, { ok: true, kind: "place_create", row_id: ROW, outcome: "refunded", from: "created" });
  assertEquals(w.rows.get(ROW)!.status, "refunded");
  assert(w.events.get(refund.id)!.processed_at);

  const b = await handlePlatformEvent(w.deps, dispute);
  assertEquals(b.body, { ok: true, kind: "premier_refill", purchase_id: PACK, outcome: "disputed", from: "granted" });
  assertEquals(w.packs.get(PACK)!.status, "disputed");
  assert(w.events.get(dispute.id)!.processed_at);

  // Finished: the same events again are replays and move nothing.
  const again = await Promise.all([handlePlatformEvent(w.deps, refund), handlePlatformEvent(w.deps, dispute)]);
  assertEquals(again.map((x) => x.body.ignored), ["replay", "replay"]);
});

Deno.test("a duplicate of an event another delivery is working on (fresh unprocessed row) is not run: 409, so Stripe comes back, and nothing moves", async () => {
  const w = world({ row: { status: "created", payment_intent_id: "pi_row", place_id: PLACE } });
  const e = event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row"));
  w.events.set(e.id, { processed_at: null, received_at: FRESH, last_error: null });
  const r = await handlePlatformEvent(w.deps, e);
  assertEquals(r, { status: 409, body: { ok: false, code: "replay_in_progress", event_id: e.id } });
  assertEquals(w.rows.get(ROW)!.status, "created");
  assertEquals(w.events.get(e.id), { processed_at: null, received_at: FRESH, last_error: null });
});

Deno.test("two retries at once of a dead event: one takes the row and runs the work, the other answers 409; the pack's days are written once", async () => {
  const w = world({ pack: {} });
  const e = event("checkout.session.completed", w.pay("cs_pack", "pi_pack"));
  w.events.set(e.id, { processed_at: null, received_at: OLD, last_error: null });
  const answers = await Promise.all([handlePlatformEvent(w.deps, e), handlePlatformEvent(w.deps, e)]);
  assertEquals(answers.map((a) => a.status).sort(), [200, 409]);
  assertEquals(w.grants, [PACK]);
  assertEquals(w.admin.rpcs.length, 1);
  assert(w.events.get(e.id)!.processed_at);
});

Deno.test("a refund on a row that never settles is not silent: an error line each time, and the event row stays unprocessed with why for the nightly check", async () => {
  const w = world({ pack: { status: "open" } });
  const e = event("charge.refunded", charge({ mesita_kind: "premier_refill", purchase_id: PACK }, "pi_pack"));
  const lines: string[] = [];
  const real = console.error;
  console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    // Stripe's deliveries over its three days: every one finds the pack open.
    for (let i = 0; i < 3; i++) {
      const r = await handlePlatformEvent(w.deps, e);
      assertEquals([r.status, r.body.code], [500, "settle_failed"]);
    }
  } finally {
    console.error = real;
  }
  assertEquals(lines.filter((l) => l.includes("stamp_waiting") && l.includes(e.id)).length, 3);
  const row = w.events.get(e.id)!;
  assertEquals(row.processed_at, null);
  assertEquals(row.last_error, `row_busy: premier_refill ${PACK} is open`);
  assertEquals(w.packs.get(PACK)!.status, "open");
});

// ── What is not Mesita's to settle here ────────────────────────────────────

Deno.test("another mesita_kind, an unmatched dispute, an unknown type and the other Stripe mode are acknowledged and ignored", async () => {
  const w = world({ row: { status: "created", payment_intent_id: "pi_row", place_id: PLACE }, pack: { status: "granted", stripe_payment_intent_id: "pi_pack", ends_at: "2028-01-15T00:00:00Z" } });
  const before = JSON.stringify([[...w.rows.values()], [...w.packs.values()]]);

  const voucher = await handlePlatformEvent(w.deps, event("checkout.session.completed", { id: "cs_v", payment_status: "paid", metadata: { mesita_kind: "wallet_voucher", purchase_id: PACK } }));
  assertEquals(voucher, { status: 200, body: { ok: true, ignored: "not_mesita" } });

  // A charge of another kind is not looked up, even on a PaymentIntent a row names.
  const other = await handlePlatformEvent(w.deps, event("charge.refunded", charge({ mesita_kind: "wallet_payment", row_id: ROW, purchase_id: PACK }, "pi_row")));
  assertEquals(other.body, { ok: true, ignored: "not_mesita" });

  const stranger = await handlePlatformEvent(w.deps, event("charge.dispute.created", { id: "dp_9", payment_intent: "pi_nobody", status: "needs_response" }));
  assertEquals(stranger.body, { ok: true, ignored: "dispute_unmatched" });

  const unknownRow = await handlePlatformEvent(w.deps, event("checkout.session.completed", { id: "cs_x", payment_status: "paid", metadata: { mesita_kind: "place_create", row_id: PLACE } }));
  assertEquals(unknownRow.body, { ok: true, ignored: "unknown_row" });

  const opsBefore = w.admin.ops.length;
  const unhandled = await handlePlatformEvent(w.deps, event("customer.created", {}));
  const live = await handlePlatformEvent(w.deps, event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row"), { livemode: true }));
  assertEquals([unhandled.body.ignored, live.body.ignored], ["unhandled", "livemode"]);
  assertEquals(w.admin.ops.length, opsBefore);

  assertEquals(JSON.stringify([[...w.rows.values()], [...w.packs.values()]]), before);
  // The stranger's dispute was looked up as a subscription invoice's (MESITA-6463), and was none.
  assertEquals(w.stripeCalls, ["GET invoice_payments"]);
  assertEquals(w.admin.rpcs.length, 0);
});

// ── MESITA-5839 (money): application_fee.refunded. Mesita's fee on a voucher
//    charge is an ApplicationFee on Mesita's own account, so a fee returned
//    by hand in Stripe's dashboard reaches the purchase rows only through this
//    endpoint. The rows take Stripe's cumulative amount_refunded, read now;
//    wallet_fee_returned only moves up (pgTAP: wallet_fee_returned.test.sql),
//    modelled here the way SQL answers it. ─────────────────────────────────────

const FEE_ACCT = "acct_place_5839";
const LEAD = "00000000-0000-4000-8000-0000000e5839";
const FOLLOWER = "00000000-0000-4000-8000-0000000f5839";

function feeWorld(
  opts: { marked?: boolean; knownAccount?: boolean; archivedAccount?: boolean; feeReturned?: number; feeCurrency?: string; basket?: boolean; chargeError?: Error; feeReadError?: Error } = {},
) {
  const marked = opts.marked ?? true;
  const purchases: Array<Record<string, unknown> & { id: string }> = [
    { id: LEAD, amount_cents: 20000, application_fee_cents: marked ? 1000 : 0, fee_collected: marked ? "application_fee" : "invoice", currency: "mxn" },
    ...(opts.basket ? [{ id: FOLLOWER, amount_cents: 20000, application_fee_cents: 1000, fee_collected: "application_fee", currency: "mxn" }] : []),
  ];
  const feeRefunded = new Map<string, number>();
  const events = new Map<string, EventRow>();
  const findings: Record<string, unknown>[] = [];
  const state = { feeReturned: opts.feeReturned ?? 1000 };

  const table = (op: FakeOp): FakeResult => {
    if (op.table === "stripe_platform_events") return eventTable(events, op);
    if (op.table === "place_payment_accounts" && op.kind === "select") {
      return { data: (opts.knownAccount ?? true) && op.filters.stripe_account_id === FEE_ACCT ? { stripe_account_id: FEE_ACCT } : null };
    }
    if (op.table === "place_payment_accounts_other" && op.kind === "select") {
      return { data: opts.archivedAccount && op.filters.stripe_account_id === FEE_ACCT ? { stripe_account_id: FEE_ACCT, place_id: "p", livemode: false, status: "archived", owner_id: null } : null };
    }
    if (op.table === "wallet_purchases" && op.kind === "select") {
      return { data: op.filters.stripe_payment_intent_id === "pi_fee" ? purchases.map((p) => ({ stripe_fee_cents: null, ...p })) : [] };
    }
    if (op.table === "wallet_purchases" && op.kind === "update") {
      // MESITA-5888: setPurchaseStripeFee, once per row (only while none is stored).
      const p = purchases.find((r) => r.id === op.filters.id);
      if (p && p.stripe_fee_cents == null) Object.assign(p, op.payload as Record<string, unknown>);
      return { data: null };
    }
    if (op.table === "wallet_reconcile_findings") {
      if (op.kind === "insert") findings.push(op.payload as Record<string, unknown>);
      return { data: null };
    }
    throw new Error(`unexpected ${op.kind} on ${op.table}`);
  };
  const rpc = async (name: string, args: Record<string, unknown>): Promise<FakeResult> => {
    await tick();
    if (name === "wallet_note_finding") {
      findings.push({ check_key: args.p_check, subject_kind: args.p_subject_kind, subject_id: args.p_subject_id, detail: args.p_detail });
      return { data: "finding-1" };
    }
    assertEquals(name, "wallet_fee_returned");
    const id = String(args.p_purchase_id);
    feeRefunded.set(id, Math.max(feeRefunded.get(id) ?? 0, Number(args.p_fee_returned)));
    return { data: { ok: true } };
  };
  const admin = fakeAdmin({ table, rpc });

  const stripeCalls: string[] = [];
  const stripe: StripeCall = async (method, path, _p, o) => {
    await tick();
    stripeCalls.push(`${method} ${path}`);
    if (path === "charges/ch_fee") {
      assertEquals(o?.stripeAccount, FEE_ACCT);
      if (opts.chargeError) throw opts.chargeError;
      return { id: "ch_fee", payment_intent: "pi_fee", application_fee: "fee_5839" };
    }
    if (path === "payment_intents/pi_fee") {
      // MESITA-5888: Mesita pays Stripe, so the place's side carries no Stripe fee line.
      assertEquals(o?.stripeAccount, FEE_ACCT);
      if (opts.feeReadError) throw opts.feeReadError;
      return {
        id: "pi_fee",
        latest_charge: { id: "ch_fee", application_fee: "fee_5839", balance_transaction: { currency: "mxn", fee_details: [{ type: "application_fee", amount: 1000, currency: "mxn" }] } },
      };
    }
    if (path === "application_fees") {
      assertEquals(o?.stripeAccount, undefined);
      return { data: [{ id: "fee_5839", charge: "ch_fee", balance_transaction: { currency: "mxn", fee_details: [{ type: "stripe_fee", amount: 868, currency: "mxn" }] } }] };
    }
    if (path === "application_fees/fee_5839") {
      assertEquals(o?.stripeAccount, undefined);
      return { id: "fee_5839", amount: opts.basket ? 2000 : 1000, amount_refunded: state.feeReturned, currency: opts.feeCurrency ?? "mxn" };
    }
    throw new Error(`unexpected Stripe call ${method} ${path}`);
  };
  const w = world();
  const deps: PlatformDeps = {
    ...w.deps,
    admin: admin.client,
    stripe: () => Promise.reject(new Error("Premier's key is not the fee's")),
    payments: { stripe, livemode: false },
  };
  return { deps, admin, feeRefunded, events, findings, stripeCalls, state, purchases };
}

function feeEvent(extra: Partial<PlatformEvent> = {}, object: Record<string, unknown> = {}): PlatformEvent {
  return event(
    "application_fee.refunded",
    { id: "fee_5839", object: "application_fee", account: FEE_ACCT, charge: "ch_fee", amount: 1000, amount_refunded: 1000, currency: "mxn", refunded: true, ...object },
    extra,
  );
}

Deno.test("fee refunded: a signed event writes Stripe's amount_refunded on the purchase; the same event again changes nothing", async () => {
  const f = feeWorld({ feeReturned: 1000 });
  const e = feeEvent();
  const raw = JSON.stringify(e);
  const first = await receivePlatformEvent(
    { raw, signature: await signPayload(SECRET, raw, NOW_SEC), secret: SECRET, nowSec: NOW_SEC },
    (ev) => handlePlatformEvent(f.deps, ev),
  );
  assertEquals(first, { status: 200, body: { ok: true, kind: "voucher_fee", purchase_id: LEAD, outcome: "fee_returned", fee_returned_cents: 1000 } });
  assertEquals(f.feeRefunded.get(LEAD), 1000);
  assertEquals(f.admin.rpcs, [{ name: "wallet_fee_returned", args: { p_purchase_id: LEAD, p_fee_returned: 1000 } }]);
  assertEquals(typeof f.events.get(e.id)?.processed_at, "string");

  const again = await handlePlatformEvent(f.deps, e);
  assertEquals(again, { status: 200, body: { ok: true, ignored: "replay" } });
  assertEquals(f.admin.rpcs.length, 1);
  assertEquals(f.stripeCalls, ["GET charges/ch_fee", "GET application_fees/fee_5839"]);
});

Deno.test("fee refunded: a basket's fee is spread over its rows in order, the same rule as every refund path", async () => {
  const f = feeWorld({ basket: true, feeReturned: 1500 });
  await handlePlatformEvent(f.deps, feeEvent());
  assertEquals([f.feeRefunded.get(LEAD), f.feeRefunded.get(FOLLOWER)], [1000, 500]);
});

Deno.test("fee refunded: deliveries at once (the same event twice, and a later refund of the same fee) end on Stripe's one number", async () => {
  const f = feeWorld({ feeReturned: 1000 });
  const e1 = feeEvent({}, { amount_refunded: 250, refunded: false });
  const e2 = feeEvent({}, { amount_refunded: 1000 });
  const [a, b, c] = await Promise.all([handlePlatformEvent(f.deps, e1), handlePlatformEvent(f.deps, e1), handlePlatformEvent(f.deps, e2)]);
  // The second delivery of e1 meets the first's row: finished (replay) or still working (409, Stripe comes back).
  const seen = (r: typeof a) => String(r.body.ignored ?? r.body.outcome ?? r.body.code);
  const pair = [seen(a), seen(b)].sort();
  assert(pair[0] === "fee_returned" && (pair[1] === "replay" || pair[1] === "replay_in_progress"), pair.join(","));
  assertEquals(c.body.outcome, "fee_returned");
  assertEquals(f.feeRefunded.get(LEAD), 1000);
  assertEquals(f.admin.rpcs.length, 2);
  // An earlier event delivered last reads Stripe now, so it never moves the row back.
  await handlePlatformEvent(f.deps, feeEvent({}, { amount_refunded: 100 }));
  assertEquals(f.feeRefunded.get(LEAD), 1000);
  assert(f.admin.rpcs.every((r) => r.args.p_fee_returned === 1000));
});

Deno.test("fee refunded: a fee of a charge whose rows are not marked, of an unknown account, or of another shape is acknowledged and ignored", async () => {
  const unmarked = feeWorld({ marked: false });
  const r = await handlePlatformEvent(unmarked.deps, feeEvent());
  assertEquals(r, { status: 200, body: { ok: true, ignored: "no_marked_row" } });
  assertEquals(unmarked.admin.rpcs, []);
  assertEquals(unmarked.stripeCalls, ["GET charges/ch_fee"]);

  const stranger = feeWorld({ knownAccount: false });
  const s = await handlePlatformEvent(stranger.deps, feeEvent());
  assertEquals(s.body, { ok: true, ignored: "unknown_account" });
  assertEquals(stranger.stripeCalls, []);

  // MESITA-7108: an account the place had before is still the place's.
  const archived = feeWorld({ knownAccount: false, archivedAccount: true });
  const a = await handlePlatformEvent(archived.deps, feeEvent());
  assertEquals(a.body.outcome, "fee_returned");

  const odd = feeWorld();
  const o = await handlePlatformEvent(odd.deps, feeEvent({}, { charge: null }));
  assertEquals(o.body, { ok: true, ignored: "fee_shape" });
  assertEquals([odd.stripeCalls, odd.admin.rpcs.length], [[], 0]);
});

Deno.test("fee refunded: a fee Stripe holds in another currency records nothing and leaves a finding on Money issues", async () => {
  const f = feeWorld({ feeCurrency: "usd" });
  const r = await handlePlatformEvent(f.deps, feeEvent());
  assertEquals(r.body, { ok: true, kind: "voucher_fee", purchase_id: LEAD, outcome: "not_recorded", fee_returned_cents: null });
  assertEquals(f.admin.rpcs.map((c) => c.name), ["wallet_note_finding"]);
  assertEquals([f.findings[0]?.check_key, f.findings[0]?.subject_id], ["fee_currency_mismatch", LEAD]);
});

Deno.test("fee refunded: a Stripe read that fails answers 500 and leaves the event unprocessed with why, so Stripe's retry records it", async () => {
  const f = feeWorld();
  const real = f.deps.payments!.stripe;
  let down = true;
  f.deps.payments = {
    livemode: false,
    stripe: (m, p, b, o) => down && p.startsWith("application_fees/") ? Promise.reject(new Error("stripe down")) : real(m, p, b, o),
  };
  const e = feeEvent();
  const first = await handlePlatformEvent(f.deps, e);
  assertEquals([first.status, first.body.code], [500, "settle_failed"]);
  assertEquals(f.events.get(e.id)?.processed_at, null);
  assert(f.events.get(e.id)?.last_error);
  down = false;
  const retry = await handlePlatformEvent(f.deps, e);
  assertEquals(retry.body.fee_returned_cents, 1000);
  assertEquals(f.feeRefunded.get(LEAD), 1000);
});

Deno.test("fee refunded: it runs in the payments universe; without the payments key it answers 503 and touches nothing", async () => {
  const f = feeWorld();
  // Premier live, payments test: a test fee event is the payments universe's, so it runs.
  const mixed = await handlePlatformEvent({ ...f.deps, livemode: true }, feeEvent());
  assertEquals(mixed.body.outcome, "fee_returned");
  const live = await handlePlatformEvent(f.deps, feeEvent({ livemode: true }));
  assertEquals(live.body, { ok: true, ignored: "livemode" });

  const g = feeWorld();
  const none = await handlePlatformEvent({ ...g.deps, payments: null }, feeEvent());
  assertEquals([none.status, none.body.code], [503, "not_configured"]);
  assertEquals([g.admin.ops.length, g.stripeCalls.length], [0, 0]);
});

// ── MESITA-5888 (money): a charge Stripe refuses to show ends the event (no
//    retries for days), and application_fee.created stores Stripe's fee
//    when Stripe creates Mesita's, not when an admin first opens a ticket. ──

Deno.test("fee refunded: a Stripe 4xx on the charge answers ignored and finishes the event; a 5xx or a 429 answers 500 so Stripe retries", async () => {
  const gone = feeWorld({ chargeError: new StripeError("charges/ch_fee", "invalid_request_error", "resource_missing", 404, "No such charge") });
  const e = feeEvent();
  assertEquals(await handlePlatformEvent(gone.deps, e), { status: 200, body: { ok: true, ignored: "charge_unreadable" } });
  assertEquals(typeof gone.events.get(e.id)?.processed_at, "string");
  assertEquals(gone.admin.rpcs, []);
  const denied = feeWorld({ chargeError: new StripeError("charges/ch_fee", "invalid_request_error", "account_invalid", 403, "No access") });
  assertEquals((await handlePlatformEvent(denied.deps, feeEvent())).body, { ok: true, ignored: "charge_unreadable" });

  for (const status of [429, 500]) {
    const busy = feeWorld({ chargeError: new StripeError("charges/ch_fee", "api_error", "", status, "try later") });
    const r = await handlePlatformEvent(busy.deps, feeEvent());
    assertEquals([r.status, r.body.code], [500, "settle_failed"], String(status));
  }
});

function feeCreated(extra: Partial<PlatformEvent> = {}): PlatformEvent {
  return event(
    "application_fee.created",
    { id: "fee_5839", object: "application_fee", account: FEE_ACCT, charge: "ch_fee", amount: 1000, amount_refunded: 0, currency: "mxn", refunded: false },
    extra,
  );
}

Deno.test("fee created: Stripe's fee on the platform's side is stored on the rows at once; the same event again changes nothing", async () => {
  const f = feeWorld();
  const e = feeCreated();
  const r = await handlePlatformEvent(f.deps, e);
  assertEquals(r, { status: 200, body: { ok: true, kind: "voucher_stripe_fee", purchase_id: LEAD, outcome: "recorded" } });
  assertEquals(
    [f.purchases[0].stripe_fee_cents, f.purchases[0].stripe_fee_currency, f.purchases[0].stripe_fee_payer],
    [868, "mxn", "application"],
  );
  assertEquals(f.stripeCalls, ["GET charges/ch_fee", "GET payment_intents/pi_fee", "GET application_fees"]);
  assertEquals((await handlePlatformEvent(f.deps, e)).body, { ok: true, ignored: "replay" });
  // A later delivery of another id finds the fee already stored: no Stripe fee read.
  const again = await handlePlatformEvent(f.deps, feeCreated({ id: "evt_fee_created_2" }));
  assertEquals(again.body.outcome, "already");
});

Deno.test("fee created: a basket's fee is spread over its rows, and the parts add up to Stripe's number", async () => {
  const f = feeWorld({ basket: true });
  await handlePlatformEvent(f.deps, feeCreated());
  assertEquals(f.purchases.map((p) => p.stripe_fee_cents), [434, 434]);
});

Deno.test("fee created: a fee read that fails answers 500 so Stripe delivers again; an unknown account or charge is ignored", async () => {
  const down = feeWorld({ feeReadError: new Error("stripe down") });
  const e = feeCreated();
  const r = await handlePlatformEvent(down.deps, e);
  assertEquals([r.status, r.body.reason], [500, "stripe_fee_failed"]);
  assertEquals(down.events.get(e.id)?.processed_at, null);

  const stranger = feeWorld({ knownAccount: false });
  assertEquals((await handlePlatformEvent(stranger.deps, feeCreated())).body, { ok: true, ignored: "unknown_account" });
  const gone = feeWorld({ chargeError: new StripeError("charges/ch_fee", "invalid_request_error", "resource_missing", 404, "No such charge") });
  assertEquals((await handlePlatformEvent(gone.deps, feeCreated())).body, { ok: true, ignored: "charge_unreadable" });
});

// ═══ MESITA-6466: an add sold with a yearly subscription ═══════════════════

Deno.test("MESITA-6466: an add sold with Pro as a subscription: a US$10 refund keeps Premier; a full refund ends it and stamps the add", async () => {
  const w = world({
    row: {
      status: "created",
      payment_intent_id: "pi_add",
      place_id: PLACE,
      plan_tier: 1,
      plan_mode: "subscription",
      stripe_subscription_id: "sub_add",
      amount_cents: 11000,
      place_amount_cents: 1000,
      plan_amount_cents: 10000,
      plan_status: "granted",
    },
  });
  const meta = { mesita_kind: "premier_subscription", place_id: PLACE, payer_id: GUEST, tier: "1" };
  const sub: Record<string, unknown> = {
    id: "sub_add",
    status: "active",
    cancel_at_period_end: false,
    metadata: meta,
    items: { data: [{ price: { product: "mesita_premier_pro" }, current_period_end: NOW_SEC + 365 * 86400 }] },
  };
  let refunded = 1000;
  const calls: string[] = [];
  w.deps.stripe = async (method, path) => {
    await tick();
    calls.push(`${method} ${path}`);
    if (method === "GET" && path === "invoice_payments") return { data: [{ invoice: "in_add", status: "paid", payment: { payment_intent: "pi_add" } }] };
    if (method === "GET" && path === "invoices/in_add") {
      return {
        id: "in_add",
        parent: { subscription_details: { subscription: "sub_add", metadata: meta } },
        lines: { data: [{ amount: 1000, parent: { type: "invoice_item_details" } }, { amount: 10000, parent: { type: "subscription_item_details" } }] },
      };
    }
    if (method === "GET" && path === "subscriptions/sub_add") return { ...sub };
    if (method === "GET" && path === "charges/ch_pi_add") return { id: "ch_pi_add", amount_refunded: refunded };
    if (method === "DELETE" && path === "subscriptions/sub_add") {
      sub.status = "canceled";
      return { ...sub };
    }
    throw new Error(`unexpected Stripe call ${method} ${path}`);
  };
  // The add's premier_subscriptions row, adopted under the payment row's id.
  const premier: SubscriptionRow = {
    id: ROW,
    place_id: PLACE,
    payer_id: GUEST,
    tier: 1,
    status: "active",
    stripe_subscription_id: "sub_add",
    stripe_checkout_session_id: "cs_row",
    flow_id: null,
    expires_at: null,
    current_period_end: null,
    cancel_at_period_end: false,
    livemode: false,
    created_at: new Date(NOW_SEC * 1000).toISOString(),
  };
  const never = () => Promise.reject(new Error("not this test's store call"));
  const subs: SubscriptionEventStore = {
    byId: (id) => Promise.resolve(id === premier.id ? { ...premier } : null),
    bySubscription: (id) => Promise.resolve(id === premier.stripe_subscription_id ? { ...premier } : null),
    bySession: () => Promise.resolve(null),
    sync(_rowId, state: StripeState) {
      const from = premier.status;
      if (state.status !== "keep") premier.status = state.status;
      return Promise.resolve({ outcome: "synced", from, to: premier.status, place_id: PLACE });
    },
    markDuplicate: never,
    expire: never,
    dueReservations: never,
    renewingOf: never,
    renewalOff: never,
    customerOf: never,
  };
  w.deps.subs = subs;

  // The US$10 back: the add keeps its status, Premier keeps running.
  const small = await handlePlatformEvent(w.deps, event("charge.refunded", charge({}, "pi_add", { amount: 11000, amount_refunded: 1000, refunded: false })));
  assertEquals([small.status, small.body.outcome, (small.body.premier as Record<string, unknown>).outcome], [200, "partial_refund_logged", "partial_refund_kept"]);
  assertEquals([w.rows.get(ROW)!.status, premier.status, sub.status], ["created", "active", "active"]);

  // All of it back: the add is stamped refunded, Premier ends now.
  refunded = 11000;
  const full = await handlePlatformEvent(w.deps, event("charge.refunded", charge({}, "pi_add", { amount: 11000, amount_refunded: 11000 })));
  assertEquals([full.status, full.body.outcome, (full.body.premier as Record<string, unknown>).outcome], [200, "refunded", "canceled"]);
  assertEquals([w.rows.get(ROW)!.status, premier.status, sub.status], ["refunded", "canceled", "canceled"]);
  assert(calls.includes("DELETE subscriptions/sub_add"));
});
