// MESITA-5672 — Stripe's events on Mesita's own account, the money and auth
// paths: the door refuses before anything is read; a paid Checkout settles
// its row without the guest returning, once, however often or however many
// at a time Stripe delivers; a refund or a dispute stamps the row. The two
// ledgers are in memory with the tables' conditional-UPDATE semantics, the
// settle RPC writes a pack's days once per purchase, Stripe answers the
// session each row reads back.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { signPayload } from "../wallet/connect-events.ts";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import type { CreatePlaceOutcome } from "../places/create-place.ts";
import type { PlaceCreateDb, PlaceCreateRow, PlaceDeps, Where } from "../places/place-create-payment.ts";
import type { RefillPurchase } from "./premier-purchase.ts";
import { handlePlatformEvent, type PlatformDeps, type PlatformEvent, receivePlatformEvent } from "./platform-events.ts";

const SECRET = "whsec_test_5672";
const NOW_SEC = 1_800_000_000;
const GUEST = "00000000-0000-4000-8000-0000000a5672";
const ROW = "00000000-0000-4000-8000-0000000b5672";
const PACK = "00000000-0000-4000-8000-0000000c5672";
const PLACE = "00000000-0000-4000-8000-0000000d5672";

const tick = () => new Promise((r) => setTimeout(r, 0));

// ── The world ──────────────────────────────────────────────────────────────

function world(seed: { row?: Partial<PlaceCreateRow>; pack?: Partial<RefillPurchase> } = {}) {
  const rows = new Map<string, PlaceCreateRow>();
  const packs = new Map<string, RefillPurchase>();
  const events = new Map<string, { processed_at: string | null }>();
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
  };

  const table = (op: FakeOp): FakeResult => {
    if (op.table === "stripe_platform_events") {
      if (op.kind === "insert") {
        const id = (op.payload as { id: string }).id;
        if (events.has(id)) return { error: { code: "23505", message: "duplicate key" } };
        events.set(id, { processed_at: null });
        return { data: null };
      }
      const id = String(op.filters.id);
      if (op.kind === "delete") events.delete(id);
      if (op.kind === "update") Object.assign(events.get(id) ?? {}, op.payload);
      return { data: null };
    }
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
    if (op.table === "place_creation_payments" && op.kind === "select") {
      return { data: [...rows.values()].filter((r) => r.payment_intent_id === op.filters.payment_intent_id).map((r) => ({ ...r })) };
    }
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
  // The event row is gone, so Stripe's next delivery runs the work.
  assertEquals(w.events.has(e.id), false);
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

Deno.test("a row a runner holds is not stamped: the event answers 5xx and is forgotten, so Stripe delivers it again", async () => {
  const w = world({ row: { status: "creating", payment_intent_id: "pi_row" } });
  const e = event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row"));
  const r = await handlePlatformEvent(w.deps, e);
  assertEquals([r.status, r.body.code], [500, "settle_failed"]);
  assertEquals(w.rows.get(ROW)!.status, "creating");
  assertEquals(w.events.has(e.id), false);

  // The runner finished: the same event, delivered again, lands.
  w.rows.get(ROW)!.status = "created";
  w.rows.get(ROW)!.place_id = PLACE;
  const again = await handlePlatformEvent(w.deps, e);
  assertEquals([again.status, again.body.outcome, w.rows.get(ROW)!.status], [200, "refunded", "refunded"]);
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
  const unhandled = await handlePlatformEvent(w.deps, event("invoice.paid", {}));
  const live = await handlePlatformEvent(w.deps, event("charge.refunded", charge({ mesita_kind: "place_create", row_id: ROW }, "pi_row"), { livemode: true }));
  assertEquals([unhandled.body.ignored, live.body.ignored], ["unhandled", "livemode"]);
  assertEquals(w.admin.ops.length, opsBefore);

  assertEquals(JSON.stringify([[...w.rows.values()], [...w.packs.values()]]), before);
  assertEquals(w.stripeCalls, []);
  assertEquals(w.admin.rpcs.length, 0);
});
