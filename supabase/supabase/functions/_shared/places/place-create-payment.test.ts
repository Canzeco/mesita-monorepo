// MESITA-5180 — paid place adds, the money paths. The ledger is an in-memory
// store with the same conditional-UPDATE semantics as the table (every move
// matches its WHERE or returns nothing), Stripe a scripted fake with one
// session per id, the catalog a stub that counts creates. Interleaved awaits
// stand in for two runners racing on one row.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { advanceForPoll, sweepPlaceCreates, viewOf } from "./place-create-payment.ts";
import { paymentRequired, type StartDeps, startPlaceCreate } from "./place-create-start.ts";
import {
  CREATE_ATTEMPTS_MAX,
  type FoundPlace,
  type OpenArgs,
  type OpenResult,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceCreateStatus,
  type PlaceDeps,
  parsePlan,
  placeCreateOptions,
  placeCreateParts,
  type PlanGrantResult,
  PLAN_UNLISTED_WAIT_MS,
  STUCK_CREATE_MS,
  type Where,
} from "./place-create-row.ts";
import {
  classifyPlaceCreateSession,
  placeCreateCheckoutParams,
  planRefundKey,
  planRequestId,
  refundKey,
  returnUrls,
  openedAnonymously,
} from "./place-create-session.ts";
import { cancelOpen, claimAndCreate, runCreate, settleOpen } from "./place-create-moves.ts";
import { refundRow } from "./place-create-refunds.ts";
import type { CreatePlaceOutcome } from "./create-place.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { addVerdict } from "./consumer-create-verdict.ts";
import { platformPricesFrom } from "../pricing/platform-prices.ts";
import type { StartPartnerCode } from "../partners/code.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { adminPricingSave, platformStamp } from "../pricing/pricing-admin.ts";
import { readCatalogPrice } from "../pricing/stripe-catalog.ts";

const T0 = Date.parse("2026-11-29T12:00:00Z");
const GUEST = "00000000-0000-4000-8000-00000000a001";
const OTHER = "00000000-0000-4000-8000-00000000a002";

// ── The in-memory ledger ────────────────────────────────────────────────

function memoryDb() {
  const rows = new Map<string, PlaceCreateRow>();
  const ipHits = new Map<string, number>();
  let n = 0;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const matches = (r: PlaceCreateRow, w: Where) =>
    r.status === w.status &&
    (w.create_attempts === undefined || r.create_attempts === w.create_attempts) &&
    (w.refund_attempts === undefined || r.refund_attempts === w.refund_attempts) &&
    (w.checkout_session_id !== null || r.checkout_session_id === null) &&
    (!w.claimed_before || (r.claimed_at !== null && r.claimed_at < w.claimed_before)) &&
    (w.plan_status === undefined || r.plan_status === w.plan_status) &&
    (w.plan_grant_attempts === undefined || r.plan_grant_attempts === w.plan_grant_attempts);
  const insert = (p: Partial<PlaceCreateRow>): PlaceCreateRow => {
    const row: PlaceCreateRow = {
      id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
      consumer_id: GUEST,
      google_place_id: "gid_1",
      name: "Taqueria",
      amount_cents: 100,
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
      plan_tier: 0,
      place_amount_cents: null,
      plan_amount_cents: 0,
      plan_status: "none",
      plan_grant_attempts: 0,
      plan_granted_at: null,
      plan_refund_code: null,
      plan_refund_id: null,
      plan_refunded_at: null,
      ...p,
    };
    rows.set(row.id, row);
    return { ...row };
  };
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
    async due(status, livemode, limit, claimedBefore) {
      await tick();
      return [...rows.values()]
        .filter((r) => r.status === status && r.livemode === livemode)
        .filter((r) => !claimedBefore || (r.claimed_at !== null && r.claimed_at < claimedBefore))
        .slice(0, limit)
        .map((r) => ({ ...r }));
    },
    async duePlans(livemode, limit) {
      await tick();
      return [...rows.values()]
        .filter((r) => r.status === "created" && r.livemode === livemode)
        .filter((r) => r.plan_status === "pending" || r.plan_status === "refund_pending")
        .slice(0, limit)
        .map((r) => ({ ...r }));
    },
    async open(args): Promise<OpenResult> {
      await tick();
      // As in SQL: a null guest (an anonymous add, MESITA-6612) equals no row.
      const mine = [...rows.values()].filter((r) => args.consumerId !== null && r.consumer_id === args.consumerId && r.status === "open");
      const same = mine.find((r) => r.google_place_id === args.googlePlaceId);
      if (same) return { outcome: "reused", row: { ...same } };
      if (mine.length >= 3) return { outcome: "too_many" };
      return {
        outcome: "inserted",
        row: insert({
          consumer_id: args.consumerId,
          google_place_id: args.googlePlaceId,
          name: args.name,
          amount_cents: args.amountCents,
          livemode: args.livemode,
          created_at: new Date(T0).toISOString(),
          plan_tier: args.planTier,
          place_amount_cents: args.placeCents,
          plan_amount_cents: args.planCents,
          // As in SQL: only p_anonymous marks a row (MESITA-6630).
          anonymous: args.anonymous === true,
          ...(args.partnerCode
            ? { partner_code: args.partnerCode, list_amount_cents: args.listCents ?? null, discount_cents: args.discountCents ?? 0 }
            : {}),
        }),
      };
    },
    async ipTake(ipKey, limit) {
      await tick();
      const c = (ipHits.get(ipKey) ?? 0) + 1;
      ipHits.set(ipKey, c);
      return c <= limit;
    },
    async hourStatuses() {
      await tick();
      return [...rows.values()].map((r) => r.status);
    },
  };
  return { db, rows, insert };
}

// ── Stripe ──────────────────────────────────────────────────────────────

type Session = Record<string, unknown>;

function fakeStripe() {
  const sessions = new Map<string, Session>();
  const byKey = new Map<string, Session>();
  const calls: string[] = [];
  const refundKeys: string[] = [];
  const refundParams: Record<string, unknown>[] = [];
  const failures: Record<string, unknown[]> = {};
  let refunds = 0;
  let made = 0;
  const failNext = (key: string, err: unknown) => (failures[key] ??= []).push(err);
  // MESITA-6460: the Stripe catalog, Products by id and Prices by lookup_key.
  const products = new Map<string, Record<string, unknown>>();
  const catalogPrices = new Map<string, { id: string; product: string; unit_amount: number; currency: string; active: boolean; lookup_key: string | null; recurring: unknown }>();
  const stripe: StripeCall = async (method, path, params, opts) => {
    await new Promise((r) => setTimeout(r, 0));
    const key = `${method} ${path}`;
    calls.push(opts?.idempotencyKey ? `${key} [${opts.idempotencyKey}]` : key);
    const queued = failures[path]?.shift() ?? failures[key]?.shift();
    if (queued) throw queued;
    if (method === "POST" && path === "checkout/sessions") {
      // Stripe's idempotency: the same key answers the same session.
      const prior = opts?.idempotencyKey ? byKey.get(opts.idempotencyKey) : undefined;
      if (prior) return prior;
      const p = params as Record<string, unknown>;
      const meta = p.metadata as Record<string, string>;
      const id = `cs_${meta.row_id.slice(-4)}_${++made}`;
      const s: Session = {
        id,
        url: `https://checkout.stripe.com/${id}`,
        status: "open",
        payment_status: "unpaid",
        metadata: meta,
        amount_total: (p.line_items as Array<{ price?: string; price_data?: { unit_amount: number } }>)
          .reduce((sum, l) => sum + (l.price_data?.unit_amount ?? catalogPrices.get(String(l.price))?.unit_amount ?? NaN), 0),
        currency: "usd",
        livemode: false,
        params: p,
      };
      sessions.set(id, s);
      if (opts?.idempotencyKey) byKey.set(opts.idempotencyKey, s);
      return s;
    }
    const exp = path.match(/^checkout\/sessions\/(.+)\/expire$/);
    if (exp) {
      const s = sessions.get(decodeURIComponent(exp[1]))!;
      if (s.status !== "open") throw new StripeError(path, "invalid_request_error", "", 400, "not open");
      s.status = "expired";
      return s;
    }
    const get = path.match(/^checkout\/sessions\/(.+)$/);
    if (method === "GET" && get) return sessions.get(decodeURIComponent(get[1])) ?? {};
    if (method === "POST" && path === "refunds") {
      if (opts?.idempotencyKey) refundKeys.push(opts.idempotencyKey);
      refundParams.push(params as Record<string, unknown>);
      refunds++;
      return { id: `re_${refunds}` };
    }
    if (method === "POST" && path === "customers") return { id: "cus_1" };
    const prod = path.match(/^products\/(.+)$/);
    if (method === "GET" && prod) {
      const found = products.get(decodeURIComponent(prod[1]));
      if (!found) throw new StripeError(path, "invalid_request_error", "resource_missing", 404, "No such product");
      return found;
    }
    if (method === "POST" && path === "products") {
      const p = params as Record<string, unknown>;
      const made = { id: String(p.id), name: p.name, active: true };
      products.set(made.id, made);
      return made;
    }
    if (method === "GET" && path === "prices") {
      const lk = ((params as { lookup_keys: string[] }).lookup_keys)[0];
      return { data: [...catalogPrices.values()].filter((x) => x.lookup_key === lk && x.active) };
    }
    if (method === "POST" && path === "prices") {
      const p = params as Record<string, unknown>;
      if (p.transfer_lookup_key) for (const x of catalogPrices.values()) if (x.lookup_key === p.lookup_key) x.lookup_key = null;
      const made = {
        id: `price_${catalogPrices.size + 1}`,
        product: String(p.product),
        unit_amount: Number(p.unit_amount),
        currency: String(p.currency),
        active: true,
        lookup_key: String(p.lookup_key),
        recurring: p.recurring ?? null,
      };
      catalogPrices.set(made.id, made);
      return made;
    }
    return {};
  };
  const pay = (id: string) => {
    const s = sessions.get(id)!;
    s.status = "complete";
    s.payment_status = "paid";
    s.payment_intent = { id: `pi_${id}`, latest_charge: `ch_${id}` };
  };
  return { stripe, sessions, calls, refundKeys, refundParams, failNext, pay, refundCount: () => refunds, catalogPrices };
}

// ── The catalog ─────────────────────────────────────────────────────────

/** premier_add_days as SQL runs it: a request id already written is a
 *  replay (ok, nothing written); `grantScript` answers the next calls first. */
type GrantStep = PlanGrantResult | Error;

function fakePlaces(script: Array<CreatePlaceOutcome | Error> = [], grantScript: GrantStep[] = []) {
  const catalog = new Map<string, FoundPlace>();
  let creates = 0;
  const grants = new Map<string, { placeId: string; tier: number; days: number; by: string }>();
  let grantCalls = 0;
  const places: PlaceDeps = {
    async addPlanDays(args) {
      await new Promise((r) => setTimeout(r, 0));
      grantCalls++;
      if (grants.has(args.requestId)) return { result: "ok", replayed: true };
      const next = grantScript.shift();
      if (next instanceof Error) throw next;
      if (next && next.result === "refused") return next;
      grants.set(args.requestId, { placeId: args.placeId, tier: args.tier, days: args.days, by: args.by });
      return { result: "ok", replayed: false };
    },
    async findPlace(gid) {
      await new Promise((r) => setTimeout(r, 0));
      return catalog.get(gid) ?? null;
    },
    async createPlace(gid, rowId) {
      await new Promise((r) => setTimeout(r, 0));
      creates++;
      const next = script.shift();
      if (next instanceof Error) throw next;
      if (next && !next.ok) return next;
      if (catalog.has(gid)) {
        return { ok: false, status: 409, body: { ok: false, code: "place_already_exists", existing: catalog.get(gid) } };
      }
      const id = `place_${creates}`;
      catalog.set(gid, { id, slug: `slug-${creates}`, creation_payment_id: rowId });
      return {
        ok: true,
        place: { id, slug: `slug-${creates}`, name: "Taqueria", state: "active" },
        enrichment: { photoCount: 0, building: true },
      };
    },
    placeSlug(id) {
      for (const p of catalog.values()) if (p.id === id) return Promise.resolve(p.slug);
      return Promise.resolve(null);
    },
  };
  return { places, catalog, grants, creates: () => creates, grantCalls: () => grantCalls };
}

const fail = (status: number, code?: string): CreatePlaceOutcome => ({
  ok: false,
  status,
  body: { ok: false, ...(code ? { code } : {}) },
});

/** An open row with its own Checkout session. */
async function openRow(
  m: ReturnType<typeof memoryDb>,
  s: ReturnType<typeof fakeStripe>,
  p: Partial<PlaceCreateRow> = {},
) {
  const row = m.insert(p);
  const session = await s.stripe("POST", "checkout/sessions", placeCreateCheckoutParams({
    customer: "cus_1",
    row,
    returnUrl: "https://mesita.ai/search",
  }));
  const sessionId = String(session.id);
  (s.sessions.get(sessionId)!).livemode = row.livemode;
  m.rows.get(row.id)!.checkout_session_id = sessionId;
  return { ...m.rows.get(row.id)!, sessionId };
}

const paidRow = (m: ReturnType<typeof memoryDb>, p: Partial<PlaceCreateRow> = {}) =>
  m.insert({ status: "paid", checkout_session_id: "cs_x", payment_intent_id: "pi_x", paid_at: new Date(T0).toISOString(), ...p });

const statusOf = (m: ReturnType<typeof memoryDb>, id: string): PlaceCreateStatus => m.rows.get(id)!.status;

function startDeps(
  m: ReturnType<typeof memoryDb>,
  s: ReturnType<typeof fakeStripe>,
  places: PlaceDeps,
  over: Partial<StartDeps["config"]> = {},
): StartDeps {
  return {
    db: m.db,
    places,
    stripe: s.stripe,
    livemode: false,
    ensureCustomer: () => Promise.resolve("cus_1"),
    config: { createOnOpen: true, paid: true, priceCents: 100, startsPerIpHour: 10, plansOn: false, ...over },
    ipKey: "ip_a",
    nowMs: T0,
  };
}
const START = { consumerId: GUEST, googlePlaceId: "gid_1", name: "Taqueria", returnUrl: "https://mesita.ai/search" };

// ═══ No create without a paid row ═══════════════════════════════════════

Deno.test("no create without a paid row: an open row whose session is unpaid never reaches the create", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const row = await openRow(m, s);
  const after = await advanceForPoll(m.db, s.stripe, p.places, row, { livemode: false, nowMs: T0, background: (x) => void x });
  assertEquals(after.status, "open");
  assertEquals(await claimAndCreate(m.db, s.stripe, p.places, row).then((r) => r.status), "open");
  assertEquals(await runCreate(m.db, s.stripe, p.places, row).then((r) => r.status), "open");
  assertEquals(p.creates(), 0);
});

Deno.test("C1: while charging, the free create door answers 402 with the price; free mode passes", () => {
  const pay = paymentRequired({ paid: true, priceCents: 250 });
  assertEquals(pay?.status, 402);
  assertEquals(pay?.body, { ok: false, code: "payment_required", error: "Adding a place to Mesita is paid.", price_cents: 250, currency: "usd" });
  assertEquals(paymentRequired({ paid: false, priceCents: 250 }), null);
});

// ═══ Races ══════════════════════════════════════════════════════════════

Deno.test("the return poll and the cron racing on one paid session create once", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const row = await openRow(m, s);
  s.pay(row.sessionId);
  const bg: Promise<unknown>[] = [];
  await Promise.all([
    advanceForPoll(m.db, s.stripe, p.places, row, { livemode: false, nowMs: T0, background: (x) => bg.push(x) }),
    sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 }),
    advanceForPoll(m.db, s.stripe, p.places, row, { livemode: false, nowMs: T0, background: (x) => bg.push(x) }),
  ]);
  await Promise.all(bg);
  assertEquals(p.creates(), 1);
  assertEquals(statusOf(m, row.id), "created");
  assertEquals(s.refundCount(), 0);
});

Deno.test("open → paid happens once when two readers see the paid session", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const row = await openRow(m, s);
  s.pay(row.sessionId);
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => void logs.push(a.join(" "));
  try {
    await Promise.all([settleOpen(m.db, s.stripe, row, T0), settleOpen(m.db, s.stripe, row, T0)]);
  } finally {
    console.log = orig;
  }
  assertEquals(logs.filter((l) => l.startsWith("[place-create] paid")).length, 1);
  assertEquals(statusOf(m, row.id), "paid");
  assertEquals(m.rows.get(row.id)!.payment_intent_id, `pi_${row.sessionId}`);
  assertEquals(m.rows.get(row.id)!.stripe_charge_id, `ch_${row.sessionId}`);
});

Deno.test("H3: two guests' paid rows for one google place → one place, one refund that opens it", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const a = paidRow(m, { consumer_id: GUEST });
  const b = paidRow(m, { consumer_id: OTHER });
  const [ra, rb] = await Promise.all([claimAndCreate(m.db, s.stripe, p.places, a), claimAndCreate(m.db, s.stripe, p.places, b)]);
  const statuses = [ra.status, rb.status].sort();
  assertEquals(statuses, ["created", "refunded"]);
  assertEquals(p.catalog.size, 1);
  assertEquals(s.refundCount(), 1);
  const refunded = ra.status === "refunded" ? ra : rb;
  assertEquals(refunded.refund_reason, "already_exists");
  assertEquals(refunded.place_id, p.catalog.get("gid_1")!.id);
});

Deno.test("MESITA-7107: the paid ID turns out to be a held place under a newer ID → one refund that names it, or our own place", async () => {
  for (const [made, state, status, reason] of [
    [null, "active", "refunded", "already_exists"],
    [null, "archived", "refunded", "not_listed"],
    ["own", "active", "created", null],
  ] as const) {
    const m = memoryDb();
    const s = fakeStripe();
    const held = { id: "held", slug: "held", name: "Held", state };
    const p = fakePlaces([{
      ok: false,
      status: 409,
      body: { ok: false, code: state === "archived" ? "place_not_listed" : "place_already_exists", existing: held },
    }]);
    const row = paidRow(m, { consumer_id: GUEST });
    p.places.paymentOf = () => Promise.resolve(made === "own" ? row.id : null);
    const after = await claimAndCreate(m.db, s.stripe, p.places, row);
    assertEquals([after.status, after.refund_reason ?? null, after.place_id], [status, reason, "held"]);
    assertEquals(s.refundCount(), status === "refunded" ? 1 : 0);
  }
});

// ═══ The cron ═══════════════════════════════════════════════════════════

Deno.test("a creating row older than 5 minutes is re-claimed by the cron and created", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const row = paidRow(m, { status: "creating", claimed_at: new Date(T0 - STUCK_CREATE_MS - 1000).toISOString() });
  const fresh = paidRow(m, { google_place_id: "gid_2", status: "creating", claimed_at: new Date(T0 - 60_000).toISOString() });
  const counts = await sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  assertEquals(counts.reclaimed, 1);
  assertEquals(statusOf(m, row.id), "created");
  assertEquals(m.rows.get(row.id)!.create_attempts, 1, "the dead run counts as an attempt");
  assertEquals(statusOf(m, fresh.id), "creating", "a create still within its window is left alone");
});

Deno.test("F14: a retried create that finds its own place moves to created, not refunded", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const row = paidRow(m, { status: "creating", claimed_at: new Date(T0 - STUCK_CREATE_MS - 1).toISOString() });
  p.catalog.set("gid_1", { id: "place_own", slug: "own", creation_payment_id: row.id });
  await sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  assertEquals(statusOf(m, row.id), "created");
  assertEquals(m.rows.get(row.id)!.place_id, "place_own");
  assertEquals(s.refundCount(), 0);
  assertEquals(p.creates(), 0);
});

Deno.test("late payment: a session paid after its expiry time is paid, never expired", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const row = await openRow(m, s, { expires_at: new Date(T0 - 3_600_000).toISOString() });
  s.pay(row.sessionId);
  const after = await settleOpen(m.db, s.stripe, row, T0 + 2 * 3_600_000);
  assertEquals(after.status, "paid");
});

Deno.test("M1: a complete-but-unpaid session stays open, even past its time", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const row = await openRow(m, s, { expires_at: new Date(T0 - 3_600_000).toISOString() });
  s.sessions.get(row.sessionId)!.status = "complete";
  const after = await settleOpen(m.db, s.stripe, row, T0 + 24 * 3_600_000);
  assertEquals(after.status, "open");
});

Deno.test("an expired Stripe session expires the row; a session-less open row expires after 10 minutes", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const row = await openRow(m, s);
  s.sessions.get(row.sessionId)!.status = "expired";
  assertEquals((await settleOpen(m.db, s.stripe, row, T0)).status, "expired");
  const bare = m.insert({ google_place_id: "gid_2" });
  assertEquals((await settleOpen(m.db, s.stripe, bare, T0 + 5 * 60_000)).status, "open");
  assertEquals((await settleOpen(m.db, s.stripe, bare, T0 + 11 * 60_000)).status, "expired");
});

// ═══ Cancel ═════════════════════════════════════════════════════════════

Deno.test("cancel expires the session and the row; a session that completed meanwhile moves to paid (F12)", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const row = await openRow(m, s);
  assertEquals((await cancelOpen(m.db, s.stripe, row, T0)).status, "expired");
  assertEquals(s.sessions.get(row.sessionId)!.status, "expired");

  const late = await openRow(m, s, { google_place_id: "gid_2" });
  s.pay(late.sessionId);
  assertEquals((await cancelOpen(m.db, s.stripe, late, T0)).status, "paid");
});

// ═══ Failures and refunds ═══════════════════════════════════════════════

Deno.test("a temporary create error retries up to 3 attempts, then refunds", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([fail(502), fail(503), new Error("db timeout")]);
  const row = paidRow(m);
  for (let i = 0; i < CREATE_ATTEMPTS_MAX; i++) {
    const cur = m.rows.get(row.id)!;
    assertEquals(cur.status, "paid", `attempt ${i + 1} starts from paid`);
    await claimAndCreate(m.db, s.stripe, p.places, { ...cur });
  }
  assertEquals(p.creates(), 3);
  assertEquals(statusOf(m, row.id), "refunded");
  assertEquals(m.rows.get(row.id)!.refund_reason, "create_failed");
  assertEquals(m.rows.get(row.id)!.create_attempts, 3);
});

Deno.test("a final failure (the verdict) refunds at once with the row's idempotency key", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([fail(422, "category_not_on_mesita")]);
  const row = paidRow(m);
  const after = await claimAndCreate(m.db, s.stripe, p.places, row);
  assertEquals(after.status, "refunded");
  assertEquals(after.refund_reason, "verdict_failed");
  assertEquals(s.refundKeys, [refundKey(row.id)]);
  assertEquals(refundKey(row.id), `place-create-refund-${row.id}`);
  assertEquals(after.stripe_refund_id, "re_1");
  assert(after.refunded_at);
});

Deno.test("a refund 5xx is retried with the same key and one refund lands", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const row = m.insert({ status: "refund_pending", refund_reason: "create_failed", payment_intent_id: "pi_1" });
  s.failNext("refunds", new StripeError("refunds", "api_error", "", 500, "boom"));
  s.failNext("refunds", new StripeError("refunds", "api_error", "", 503, "boom"));
  await refundRow(m.db, s.stripe, { ...m.rows.get(row.id)! });
  await refundRow(m.db, s.stripe, { ...m.rows.get(row.id)! });
  assertEquals(statusOf(m, row.id), "refund_pending");
  assertEquals(m.rows.get(row.id)!.refund_attempts, 2);
  const counts = await sweepPlaceCreates(m.db, s.stripe, fakePlaces().places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  assertEquals(counts.refunded, 1);
  assertEquals(statusOf(m, row.id), "refunded");
  assertEquals(s.refundCount(), 1);
  assertEquals(s.calls.filter((c) => c.startsWith("POST refunds")), Array(3).fill(`POST refunds [${refundKey(row.id)}]`));
});

Deno.test("F14: charge_already_refunded → refunded; a disputed charge → disputed", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const a = m.insert({ status: "refund_pending", refund_reason: "create_failed", payment_intent_id: "pi_a" });
  const b = m.insert({ status: "refund_pending", refund_reason: "create_failed", payment_intent_id: "pi_b", google_place_id: "gid_2" });
  s.failNext("refunds", new StripeError("refunds", "invalid_request_error", "charge_already_refunded", 400, "done"));
  assertEquals((await refundRow(m.db, s.stripe, a)).status, "refunded");
  s.failNext("refunds", new StripeError("refunds", "invalid_request_error", "charge_disputed", 400, "disputed"));
  assertEquals((await refundRow(m.db, s.stripe, b)).status, "disputed");
});

// ═══ Security ═══════════════════════════════════════════════════════════

Deno.test("a session whose row_id or guest does not match the row is never claimed", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const row = await openRow(m, s);
  s.pay(row.sessionId);
  const sess = s.sessions.get(row.sessionId)!;
  sess.metadata = { ...(sess.metadata as Record<string, string>), row_id: "someone-else" };
  assertEquals((await settleOpen(m.db, s.stripe, row, T0)).status, "open");
  sess.metadata = { ...(sess.metadata as Record<string, string>), row_id: row.id, consumer_id: OTHER };
  assertEquals((await settleOpen(m.db, s.stripe, row, T0)).status, "open");
  assertEquals(classifyPlaceCreateSession({ ...sess, consumer_id: GUEST, metadata: { row_id: row.id, consumer_id: GUEST }, amount_total: 50 }, row).kind, "mismatch");
  assertEquals(classifyPlaceCreateSession({ ...sess, id: "cs_other", metadata: { row_id: row.id, consumer_id: GUEST } }, row).kind, "mismatch");
});

Deno.test("C2: a test-mode row is never moved under live keys", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const row = paidRow(m, { livemode: false });
  const after = await advanceForPoll(m.db, s.stripe, p.places, row, { livemode: true, nowMs: T0, background: (x) => void x });
  assertEquals(after.status, "paid");
  const counts = await sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: true, nowMs: T0, limit: 10, createLimit: 10 });
  assertEquals(counts.paid, 0);
  assertEquals(statusOf(m, row.id), "paid");
  assertEquals(p.creates(), 0);
});

// ═══ Start ══════════════════════════════════════════════════════════════

Deno.test("start: the configured price, card-only Checkout on the row, return URLs carry the row id", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(startDeps(m, s, p.places, { priceCents: 250 }), START);
  assertEquals(ans.status, 200);
  assertEquals(ans.body.amount_cents, 250);
  assertEquals(ans.body.currency, "usd");
  const row = m.rows.get(String(ans.body.row_id))!;
  assertEquals(row.amount_cents, 250);
  assertEquals(ans.body.url, `https://checkout.stripe.com/${row.checkout_session_id}`);
  const params = s.sessions.get(row.checkout_session_id!)!.params as Record<string, unknown>;
  assertEquals(params.payment_method_types, ["card"]);
  assertEquals(params.success_url, `https://mesita.ai/search?place_create=${row.id}`);
  assertEquals(params.cancel_url, `https://mesita.ai/search?place_create=${row.id}&cancel=1`);
  assertEquals((params.metadata as Record<string, string>).row_id, row.id);
  assert(s.calls.includes(`POST checkout/sessions [place-create-checkout-${row.id}]`));
  assertEquals(returnUrls("https://mesita.ai/x?a=1", "r").success, "https://mesita.ai/x?a=1&place_create=r");
});

Deno.test("start: a place Mesita holds opens free, no row and no Checkout (F4)", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  p.catalog.set("gid_1", { id: "place_1", slug: "taqueria", creation_payment_id: null });
  const ans = await startPlaceCreate(startDeps(m, s, p.places), START);
  assertEquals(ans.body, { ok: true, exists: true, place: { id: "place_1", slug: "taqueria" } });
  assertEquals(m.rows.size, 0);
  assertEquals(s.calls.length, 0);
});

Deno.test("start: no charge when charging is off (free_mode), and create_off when guests may not add", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  assertEquals((await startPlaceCreate(startDeps(m, s, p.places, { paid: false }), START)).body.code, "free_mode");
  assertEquals((await startPlaceCreate(startDeps(m, s, p.places, { createOnOpen: false }), START)).body.code, "create_off");
  assertEquals(m.rows.size, 0);
  assertEquals(s.calls.length, 0);
});

Deno.test("start: a 4th distinct open add is refused too_many_open", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  for (const gid of ["g1", "g2", "g3"]) {
    assertEquals((await startPlaceCreate(startDeps(m, s, p.places), { ...START, googlePlaceId: gid })).body.ok, true);
  }
  const fourth = await startPlaceCreate(startDeps(m, s, p.places), { ...START, googlePlaceId: "g4" });
  assertEquals(fourth.body.code, "too_many_open");
  assertEquals(m.rows.size, 3);
});

Deno.test("start: the 11th start from one address in an hour answers slow_down", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  for (let i = 0; i < 10; i++) {
    const a = await startPlaceCreate(startDeps(m, s, p.places), { ...START, consumerId: `guest-${i}`, googlePlaceId: `g${i}` });
    assertEquals(a.body.ok, true, `start ${i + 1}`);
  }
  const eleventh = await startPlaceCreate(startDeps(m, s, p.places), { ...START, consumerId: "guest-x", googlePlaceId: "gx" });
  assertEquals(eleventh.body.code, "slow_down");
});

Deno.test("start: a still-open session is reused at the row's own amount after a price change (M4)", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const first = await startPlaceCreate(startDeps(m, s, p.places, { priceCents: 100 }), START);
  const again = await startPlaceCreate(startDeps(m, s, p.places, { priceCents: 500 }), START);
  assertEquals(again.body.row_id, first.body.row_id);
  assertEquals(again.body.url, first.body.url);
  assertEquals(again.body.amount_cents, 100);
  assertEquals(m.rows.size, 1);
});

Deno.test("start: a reused row whose session expired is closed and a fresh one opens", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const first = await startPlaceCreate(startDeps(m, s, p.places), START);
  const firstRow = m.rows.get(String(first.body.row_id))!;
  s.sessions.get(firstRow.checkout_session_id!)!.status = "expired";
  const again = await startPlaceCreate(startDeps(m, s, p.places), START);
  assert(again.body.row_id !== first.body.row_id);
  assertEquals(statusOf(m, firstRow.id), "expired");
  assertEquals(statusOf(m, String(again.body.row_id)), "open");
});

Deno.test("start: a concurrent second start for one place reuses the row (one-open index)", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const [a, b] = await Promise.all([
    startPlaceCreate(startDeps(m, s, p.places), START),
    startPlaceCreate(startDeps(m, s, p.places), START),
  ]);
  assertEquals(a.body.row_id, b.body.row_id);
  assertEquals(m.rows.size, 1);
  const row = m.rows.get(String(a.body.row_id))!;
  assertEquals(row.status, "open");
  assert(row.checkout_session_id);
});

Deno.test("start: Stripe unavailable answers 503 and leaves no open row behind", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const noKey = await startPlaceCreate({ ...startDeps(m, s, p.places), stripe: null }, START);
  assertEquals(noKey.status, 503);
  assertEquals(noKey.body.code, "stripe_unavailable");
  s.failNext("checkout/sessions", new StripeError("checkout/sessions", "api_error", "", 500, "down"));
  const down = await startPlaceCreate(startDeps(m, s, p.places), START);
  assertEquals(down.status, 503);
  assertEquals([...m.rows.values()].map((r) => r.status), ["expired"]);
});

// ═══ No daily cap on paid adds (MESITA-6299) ════════════════════════════

const checkoutsOpened = (s: ReturnType<typeof fakeStripe>) =>
  s.calls.filter((c) => c.startsWith("POST checkout/sessions [")).length;

/** The paid add's source: the entry and every `place-create-*.ts` sibling
 *  (MESITA-7025 split the entry into row, session, moves, plan and refunds),
 *  never a test, so a source assertion guards all of it (MESITA-7026). */
async function paidAddSource(): Promise<string> {
  const dir = new URL("./", import.meta.url);
  const names: string[] = [];
  for await (const e of Deno.readDir(dir)) {
    if (e.isFile && /^place-create-.*\.ts$/.test(e.name) && !e.name.endsWith(".test.ts")) names.push(e.name);
  }
  names.sort();
  for (const part of ["payment", "row", "session", "moves", "plan", "refunds"]) {
    assert(names.includes(`place-create-${part}.ts`), `place-create-${part}.ts is read`);
  }
  return (await Promise.all(names.map((n) => Deno.readTextFile(new URL(n, dir))))).join("\n");
}

Deno.test("a paid add takes no daily slot: one guest opens a Checkout for every place they start in a day", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const gids = ["g1", "g2", "g3", "g4", "g5"];
  for (const gid of gids) {
    const ok = await startPlaceCreate(startDeps(m, s, p.places, { startsPerIpHour: 100 }), { ...START, googlePlaceId: gid });
    assertEquals(ok.body.ok, true, gid);
    // Paid: the row leaves "open", so the ≤ 3 open cap never bites here.
    m.rows.get(String(ok.body.row_id))!.status = "paid";
  }
  assertEquals(checkoutsOpened(s), gids.length);
  const src = await paidAddSource();
  assert(!src.includes("create_quota_exceeded") && !src.includes("DAILY_ADD_REFUSAL"), "the paid door never answers the daily add limit");
});

// ═══ The free path's counts ═════════════════════════════════════════════

Deno.test("M2: paid adds never write the preview meter's ledger; a paid verdict says the price", async () => {
  const src = await paidAddSource();
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert(!code.includes("place_creation_attempts"), "paid adds never write the 24 h preview meter's ledger");
  const paid = addVerdict({
    signedIn: true,
    categoryAllowed: true,
    config: {
      enrichAllowAnyGoogleCategory: true,
      enrichConsumerCreatePaid: true,
    },
    priceCents: 100,
  });
  assertEquals(paid.canAdd, true);
  assertEquals(paid.message, "Adding a place to Mesita costs US$1.");
});

// ═══ Three products, one payment (MESITA-5712) ══════════════════════════

const PLANS_ON = { plansOn: true, priceCents: 2000 };
const runAll = async (bg: Promise<unknown>[]) => {
  while (bg.length) await Promise.all(bg.splice(0));
};

Deno.test("the add sells the place and nothing else, and a start that asks for Premier is refused (MESITA-7219)", () => {
  assertEquals(placeCreateOptions(2000), [
    { plan: 0, place_cents: 2000, plan_cents: 0, total_cents: 2000, currency: "usd", recommended: true },
  ]);
  assertEquals([undefined, null, 0].map(parsePlan), [0, 0, 0]);
  assertEquals([1, 2, "0", "1"].map(parsePlan), [null, null, null, null]);
  // The parts of rows bought with Premier before: the add was included in
  // the yearly price (MESITA-6951).
  assertEquals(placeCreateParts(2000, 1, { 1: 20000, 2: 100000 }), { placeCents: 2000, planCents: 18000, totalCents: 20000 });
  assertEquals(placeCreateParts(2000, 1, { 1: 2000, 2: 100000 }), { placeCents: 2000, planCents: 2000, totalCents: 4000 });
});

Deno.test("MESITA-6697: with genesis_premier_plans off the add still sells Premier; plan 0 answers exactly as before", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const withPremier = await startPlaceCreate(startDeps(m, s, p.places), { ...START, googlePlaceId: "ChIJ_premier_6697", plan: 1 });
  assertEquals(withPremier.body.ok, true);
  const premierRow = m.rows.get(String(withPremier.body.row_id))!;
  assertEquals([premierRow.plan_tier, premierRow.plan_amount_cents], [1, 19900]);
  const plain = await startPlaceCreate(startDeps(m, s, p.places), { ...START, plan: 0 });
  assertEquals(Object.keys(plain.body).sort(), ["amount_cents", "currency", "ok", "row_id", "url"]);
  const row = m.rows.get(String(plain.body.row_id))!;
  assertEquals([row.plan_tier, row.place_amount_cents, row.plan_amount_cents], [0, 100, 0]);
  const params = s.sessions.get(row.checkout_session_id!)!.params as Record<string, unknown>;
  assertEquals((params.line_items as unknown[]).length, 1);
  assertEquals((params.metadata as Record<string, string>).plan_tier, undefined);
});

Deno.test("plans (money): plan 1 opens one Checkout with two lines that add up to the stored total", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 1 });
  assertEquals(ans.body.amount_cents, 20000);
  assertEquals([ans.body.plan, ans.body.place_cents, ans.body.plan_cents], [1, 2000, 18000]);
  const row = m.rows.get(String(ans.body.row_id))!;
  assertEquals([row.amount_cents, row.plan_tier, row.place_amount_cents, row.plan_amount_cents], [20000, 1, 2000, 18000]);
  const params = s.sessions.get(row.checkout_session_id!)!.params as Record<string, unknown>;
  const lines = params.line_items as Array<{ price_data: { unit_amount: number; product_data: { name: string } } }>;
  assertEquals(lines.map((l) => l.price_data.unit_amount), [2000, 18000]);
  assertEquals(lines[1].price_data.product_data.name, "Mesita Premier · Shows up higher · one year");
  assertEquals((params.metadata as Record<string, string>).plan_tier, "1");
  assertEquals(s.sessions.get(row.checkout_session_id!)!.amount_total, 20000);
});

Deno.test("plans (money): one paid plan-1 session creates the place and grants 365 days of Premier once, however many runners settle it", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 1 });
  const row = m.rows.get(String(ans.body.row_id))!;
  s.pay(row.checkout_session_id!);
  const bg: Promise<unknown>[] = [];
  const poll = () => advanceForPoll(m.db, s.stripe, p.places, { ...m.rows.get(row.id)! }, { livemode: false, nowMs: T0, background: (x) => bg.push(x) });
  const sweep = () => sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  await Promise.all([poll(), sweep(), poll()]);
  await runAll(bg);
  // Settle runs again and again after: the webhook, the next polls, the cron.
  await Promise.all([poll(), sweep(), poll(), sweep()]);
  await runAll(bg);
  assertEquals(p.creates(), 1);
  const after = m.rows.get(row.id)!;
  assertEquals(after.status, "created");
  assertEquals(after.plan_status, "granted");
  assert(after.plan_granted_at);
  assertEquals(p.grants.size, 1, "the days are written once");
  assertEquals(p.grants.get(planRequestId(row.id)), { placeId: after.place_id!, tier: 1, days: 365, by: GUEST });
  assertEquals(planRequestId(row.id), `place_create:${row.id}`);
  assertEquals(s.refundCount(), 0);
  const view = await viewOf(p.places, after);
  assertEquals(view.plan, { tier: 1, status: "granted", place_cents: 2000, plan_cents: 18000 });
});

Deno.test("plans (money): two runners granting one created row at once write the days once and mark it once", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  p.catalog.set("gid_1", { id: "place_1", slug: "taq", creation_payment_id: null });
  const row = m.insert({
    status: "created",
    place_id: "place_1",
    payment_intent_id: "pi_1",
    amount_cents: 105_000,
    plan_tier: 2,
    place_amount_cents: 5000,
    plan_amount_cents: 99_900,
    plan_status: "pending",
  });
  const bg: Promise<unknown>[] = [];
  await Promise.all([
    sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 }),
    advanceForPoll(m.db, s.stripe, p.places, row, { livemode: false, nowMs: T0, background: (x) => bg.push(x) }),
    sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 }),
  ]);
  await runAll(bg);
  assertEquals(p.grants.size, 1);
  assertEquals(p.grants.get(planRequestId(row.id))!.tier, 2);
  assertEquals(m.rows.get(row.id)!.plan_status, "granted");
});

Deno.test("plans (money): a session whose total is not place + plan is never settled", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 1 });
  const row = m.rows.get(String(ans.body.row_id))!;
  s.pay(row.checkout_session_id!);
  // Charged the place alone, or the plan alone: not this row's total.
  for (const total of [2000, 18000, 105_000]) {
    s.sessions.get(row.checkout_session_id!)!.amount_total = total;
    assertEquals((await settleOpen(m.db, s.stripe, { ...row }, T0)).status, "open");
  }
  // A row whose stored parts do not add up is never trusted either.
  s.sessions.get(row.checkout_session_id!)!.amount_total = 20000;
  const session = s.sessions.get(row.checkout_session_id!)!;
  assertEquals(classifyPlaceCreateSession(session, { ...row, plan_amount_cents: 9800 }), { kind: "mismatch", why: "parts" });
  // A session for another plan than the row's is not this row's.
  const meta = session.metadata as Record<string, string>;
  assertEquals(classifyPlaceCreateSession({ ...session, metadata: { ...meta, plan_tier: "2" } }, row), { kind: "mismatch", why: "plan" });
  assertEquals(p.creates(), 0);
  assertEquals(p.grants.size, 0);
  // The right total settles.
  assertEquals((await settleOpen(m.db, s.stripe, { ...row }, T0)).status, "paid");
});

Deno.test("plans (money): a failed create refunds the whole payment, plan included, and grants no days", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([fail(422, "category_not_on_mesita")]);
  const row = paidRow(m, { amount_cents: 20000, plan_tier: 1, place_amount_cents: 2000, plan_amount_cents: 18000 });
  const after = await claimAndCreate(m.db, s.stripe, p.places, row);
  assertEquals(after.status, "refunded");
  assertEquals(after.plan_status, "none");
  assertEquals(s.refundKeys, [refundKey(row.id)]);
  assertEquals(s.refundParams[0].amount, undefined, "no amount: Stripe refunds the whole charge");
  assertEquals(p.grantCalls(), 0);
  await sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  assertEquals(p.grantCalls(), 0);
});

Deno.test("plans (money): a place that already exists refunds the whole payment and grants nothing on it", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  p.catalog.set("gid_1", { id: "place_theirs", slug: "theirs", creation_payment_id: null });
  const row = paidRow(m, { amount_cents: 20000, plan_tier: 1, place_amount_cents: 2000, plan_amount_cents: 18000 });
  const after = await claimAndCreate(m.db, s.stripe, p.places, row);
  assertEquals(after.status, "refunded");
  assertEquals(after.refund_reason, "already_exists");
  assertEquals(s.refundParams[0].amount, undefined);
  assertEquals(p.grantCalls(), 0);
});

Deno.test("plans (money): a grant that errors after the place exists is retried by the sweep and never refunds the place", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([], [new Error("db timeout"), new Error("db timeout")]);
  const row = paidRow(m, { amount_cents: 20000, plan_tier: 1, place_amount_cents: 2000, plan_amount_cents: 18000 });
  const after = await claimAndCreate(m.db, s.stripe, p.places, row);
  assertEquals(after.status, "created");
  assertEquals(after.plan_status, "pending");
  assertEquals(after.plan_grant_attempts, 1);
  const sweep = () => sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  await sweep();
  assertEquals(m.rows.get(row.id)!.plan_grant_attempts, 2);
  const counts = await sweep();
  assertEquals(counts.plans, 1);
  assertEquals(m.rows.get(row.id)!.plan_status, "granted");
  assertEquals(m.rows.get(row.id)!.status, "created");
  assertEquals(p.grants.size, 1);
  assertEquals(s.refundCount(), 0);
});

Deno.test("plans (money): a refused grant refunds the plan's part only, once; the place stays", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([], [{ result: "refused", code: "archived" }]);
  const row = paidRow(m, { amount_cents: 20000, plan_tier: 1, place_amount_cents: 2000, plan_amount_cents: 18000 });
  s.failNext("refunds", new StripeError("refunds", "api_error", "", 500, "boom"));
  const after = await claimAndCreate(m.db, s.stripe, p.places, row);
  assertEquals(after.status, "created");
  assertEquals(after.plan_status, "refund_pending");
  assertEquals(after.plan_refund_code, "archived");
  await sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  await sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  const done = m.rows.get(row.id)!;
  assertEquals(done.status, "created");
  assertEquals(done.plan_status, "refunded");
  assertEquals(done.plan_refund_id, "re_1");
  assertEquals(s.refundCount(), 1);
  assertEquals(s.refundParams[0].amount, 18000);
  assertEquals(s.refundKeys, [planRefundKey(row.id)]);
  assertEquals(s.calls.filter((c) => c.startsWith("POST refunds")), Array(2).fill(`POST refunds [${planRefundKey(row.id)}]`));
  assertEquals(p.grants.size, 0);
});

Deno.test("plans (money, MESITA-5893): a paused place's plan waits and is granted once the place is listed again; nothing is refunded", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([], [{ result: "refused", code: "unlisted" }, { result: "refused", code: "unlisted" }]);
  const now = Date.now();
  const row = paidRow(m, { amount_cents: 20000, plan_tier: 1, place_amount_cents: 2000, plan_amount_cents: 18000, paid_at: new Date(now).toISOString() });
  const after = await claimAndCreate(m.db, s.stripe, p.places, row);
  assertEquals([after.status, after.plan_status, after.plan_grant_attempts], ["created", "pending", 1]);
  const sweep = (at: number) => sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: at, limit: 10, createLimit: 10 });
  await sweep(now + 60_000);
  assertEquals([m.rows.get(row.id)!.plan_status, m.rows.get(row.id)!.plan_grant_attempts], ["pending", 2]);
  await sweep(now + 120_000); // listed again: the grant lands
  assertEquals(m.rows.get(row.id)!.plan_status, "granted");
  assertEquals(p.grants.size, 1);
  assertEquals(s.refundCount(), 0);
});

Deno.test("plans (money, MESITA-5893): a place still paused past the wait refunds the plan's part, once", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([], [{ result: "refused", code: "unlisted" }]);
  const paid = Date.now() - PLAN_UNLISTED_WAIT_MS - 60_000;
  const row = paidRow(m, { amount_cents: 20000, plan_tier: 1, place_amount_cents: 2000, plan_amount_cents: 18000, paid_at: new Date(paid).toISOString() });
  const after = await claimAndCreate(m.db, s.stripe, p.places, row);
  assertEquals([after.plan_status, after.plan_refund_code], ["refunded", "unlisted"]);
  assertEquals(s.refundParams.map((r) => r.amount), [18000]);
  assertEquals(p.grants.size, 0);
});

Deno.test("plans (money, MESITA-5893): a refund owed for a plan whose days landed after all is kept as granted, never refunded", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([], [{ result: "refused", code: "archived" }]);
  p.places.planDaysStand = (_place, requestId) => Promise.resolve(p.grants.has(requestId));
  const row = paidRow(m, { amount_cents: 20000, plan_tier: 1, place_amount_cents: 2000, plan_amount_cents: 18000 });
  s.failNext("refunds", new StripeError("refunds", "api_error", "", 500, "boom"));
  const after = await claimAndCreate(m.db, s.stripe, p.places, row);
  assertEquals(after.plan_status, "refund_pending");
  // Another runner's grant landed after the refusal: the days stand.
  p.grants.set(planRequestId(row.id), { placeId: after.place_id!, tier: 1, days: 365, by: GUEST });
  await sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 });
  assertEquals(m.rows.get(row.id)!.plan_status, "granted");
  assertEquals(s.refundCount(), 0);
});

Deno.test("plans (MESITA-5893): another plan while Stripe will not close the open Checkout answers 503, never the old row's waiting screen", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const pro = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 1 });
  const proRow = m.rows.get(String(pro.body.row_id))!;
  s.failNext(`checkout/sessions/${proRow.checkout_session_id}/expire`, new StripeError("expire", "api_error", "", 500, "boom"));
  const max = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 2 });
  assertEquals([max.status, max.body.ok, max.body.code], [503, false, "stripe_unavailable"]);
  assertEquals(statusOf(m, proRow.id), "open");
  assertEquals(m.rows.size, 1);
  // Stripe back: the next press closes the Pro Checkout and opens Max.
  const again = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 2 });
  assertEquals([again.status, statusOf(m, proRow.id)], [200, "expired"]);
});

Deno.test("plans: a second start with another plan closes the open row's Checkout and opens a fresh row at the new price", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const pro = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 1 });
  const proRow = m.rows.get(String(pro.body.row_id))!;
  const max = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 2 });
  assert(max.body.row_id !== pro.body.row_id);
  assertEquals(statusOf(m, proRow.id), "expired");
  assertEquals(s.sessions.get(proRow.checkout_session_id!)!.status, "expired");
  assertEquals(max.body.amount_cents, 100_000);
  const maxRow = m.rows.get(String(max.body.row_id))!;
  assertEquals([maxRow.status, maxRow.plan_tier], ["open", 2]);
  // The same plan again reuses the open row.
  const again = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 2 });
  assertEquals(again.body.row_id, max.body.row_id);
});

Deno.test("plans (money): a start for another plan whose open session was paid meanwhile answers that row, never a second payment", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const pro = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 1 });
  const proRow = m.rows.get(String(pro.body.row_id))!;
  s.pay(proRow.checkout_session_id!);
  const max = await startPlaceCreate(startDeps(m, s, p.places, PLANS_ON), { ...START, plan: 2 });
  assertEquals(max.body.row_id, proRow.id);
  assertEquals(max.body.url, `https://mesita.ai/search?place_create=${proRow.id}`);
  assertEquals(statusOf(m, proRow.id), "paid");
  assertEquals(m.rows.size, 1);
});

// ═══ Partner codes (MESITA-5752) ════════════════════════════════════════

/** The server's code check, as code.ts partnerCodeForStart answers it:
 *  MESA2026 is valid, OLD2025 expired, MINE2026 the payer's own. */
function fakeCodes(flag = true) {
  const asked: unknown[] = [];
  const check = async (raw: unknown): Promise<StartPartnerCode> => {
    await new Promise((r) => setTimeout(r, 0));
    asked.push(raw);
    if (!flag) return { status: "not_available" };
    const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
    if (code === "MESA2026") return { status: "ok", code };
    if (code === "OLD2025") return { status: "expired" };
    if (code === "MINE2026") return { status: "own_code" };
    return { status: "not_found" };
  };
  return { check, asked };
}

const withCodes = (deps: StartDeps, codes = fakeCodes()): StartDeps => ({ ...deps, checkPartnerCode: codes.check });

Deno.test("partner code (money): the place with Premier, listed 20000, charges 16000: the code takes 20% off both lines (MESITA-6759); the row stores code, list, discount", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: "mesa2026" });
  assertEquals(ans.body.ok, true);
  assertEquals([ans.body.amount_cents, ans.body.partner_code, ans.body.list_cents, ans.body.discount_cents], [16000, "MESA2026", 20000, 4000]);
  const row = m.rows.get(String(ans.body.row_id))!;
  assertEquals(
    [row.amount_cents, row.partner_code, row.list_amount_cents, row.discount_cents, row.place_amount_cents, row.plan_amount_cents],
    [16000, "MESA2026", 20000, 4000, 1600, 14400],
  );
  const session = s.sessions.get(row.checkout_session_id!)!;
  const params = session.params as Record<string, unknown>;
  const lines = params.line_items as Array<{ price_data: { unit_amount: number } }>;
  assertEquals(lines.map((l) => l.price_data.unit_amount), [1600, 14400], "both lines discounted");
  assertEquals(session.amount_total, 16000);
  assertEquals((params.metadata as Record<string, string>).partner_code, "MESA2026");
  assert(!("discounts" in params), "no Stripe coupon");
  // Paid at the discounted amount, it settles.
  s.pay(row.checkout_session_id!);
  assertEquals((await settleOpen(m.db, s.stripe, { ...row }, T0)).status, "paid");
});

Deno.test("partner code (money, MESITA-6759): a code on the place alone charges 1600 of 2000", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, partnerCode: "MESA2026" });
  assertEquals([ans.body.ok, ans.body.amount_cents, ans.body.list_cents, ans.body.discount_cents], [true, 1600, 2000, 400]);
  const row = m.rows.get(String(ans.body.row_id))!;
  assertEquals([row.plan_tier, row.amount_cents, row.place_amount_cents, row.plan_amount_cents], [0, 1600, 1600, 0]);
  assertEquals(s.sessions.get(row.checkout_session_id!)!.amount_total, 1600);
  s.pay(row.checkout_session_id!);
  assertEquals((await settleOpen(m.db, s.stripe, { ...row }, T0)).status, "paid");
});

Deno.test("partner code (money): an unknown, expired or own code refuses the start: no row, no Checkout, never the full price", async () => {
  for (const [typed, word] of [["NOPE2026", "not_found"], ["OLD2025", "expired"], ["MINE2026", "own_code"], ["no", "not_found"]] as const) {
    const m = memoryDb();
    const s = fakeStripe();
    const p = fakePlaces();
    const ans = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: typed });
    assertEquals([ans.status, ans.body.ok, ans.body.code], [200, false, word], typed);
    assert(typeof (ans.body.message as { es?: unknown }).es === "string");
    assertEquals(m.rows.size, 0, typed);
    assertEquals(checkoutsOpened(s), 0, typed);
  }
});

Deno.test("partner code: a check that cannot run refuses the start (fail closed), no row, no Checkout", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const deps = { ...startDeps(m, s, p.places, PLANS_ON), checkPartnerCode: () => Promise.reject(new Error("db down")) };
  const ans = await startPlaceCreate(deps, { ...START, plan: 1, partnerCode: "MESA2026" });
  assertEquals([ans.status, ans.body.code], [503, "partner_code_unavailable"]);
  assertEquals(m.rows.size, 0);
  assertEquals(checkoutsOpened(s), 0);
});

Deno.test("partner code (money): no code answers and stores exactly as before; flag off refuses a sent code (partner_codes_off) and opens nothing, so the list price is never charged behind a discounted button", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const codes = fakeCodes();
  const plain = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON), codes), { ...START, plan: 1 });
  assertEquals(Object.keys(plain.body).sort(), ["amount_cents", "currency", "ok", "place_cents", "plan", "plan_cents", "row_id", "url"]);
  assertEquals(plain.body.amount_cents, 20000);
  const row = m.rows.get(String(plain.body.row_id))!;
  assertEquals([row.partner_code, row.list_amount_cents, row.discount_cents], [undefined, undefined, undefined], "the open call is the one from before");
  assertEquals(codes.asked, [], "no code, no check");

  const m2 = memoryDb();
  const s2 = fakeStripe();
  const off = await startPlaceCreate(withCodes(startDeps(m2, s2, p.places, PLANS_ON), fakeCodes(false)), { ...START, plan: 1, partnerCode: "MESA2026" });
  assertEquals([off.status, off.body.ok, off.body.code], [200, false, "partner_codes_off"]);
  const msg = off.body.message as { en: string; es: string };
  assert(msg.en && msg.es, "the field prints its sentence");
  assertEquals(m2.rows.size, 0, "no row");
  assertEquals(checkoutsOpened(s2), 0, "no Checkout at the list price");

  // The guest removes the code: Pay shows the list price and Checkout charges it.
  const again = await startPlaceCreate(withCodes(startDeps(m2, s2, p.places, PLANS_ON), fakeCodes(false)), { ...START, plan: 1, partnerCode: null });
  assertEquals([again.body.ok, again.body.amount_cents], [true, 20000]);
});

Deno.test("partner code (money): a session paid at the list price for a row that stored a discount is never settled", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: "MESA2026" });
  const row = m.rows.get(String(ans.body.row_id))!;
  s.pay(row.checkout_session_id!);
  const session = s.sessions.get(row.checkout_session_id!)!;
  session.amount_total = 20000;
  assertEquals((await settleOpen(m.db, s.stripe, { ...row }, T0)).status, "open");
  assertEquals(classifyPlaceCreateSession(session, row), { kind: "mismatch", why: "amount" });
  // A row whose list less discount is not its charge is never trusted.
  session.amount_total = 16000;
  assertEquals(classifyPlaceCreateSession(session, { ...row, discount_cents: 1000 }), { kind: "mismatch", why: "discount" });
  // A session that names another code (or none) is not this row's.
  const meta = session.metadata as Record<string, string>;
  assertEquals(classifyPlaceCreateSession({ ...session, metadata: { ...meta, partner_code: "OTHER2026" } }, row), { kind: "mismatch", why: "partner_code" });
  const { partner_code: _drop, ...bare } = meta;
  assertEquals(classifyPlaceCreateSession({ ...session, metadata: bare }, row), { kind: "mismatch", why: "partner_code" });
  assertEquals(p.creates(), 0);
  // The discounted total settles.
  assertEquals((await settleOpen(m.db, s.stripe, { ...row }, T0)).status, "paid");
});

Deno.test("partner code (money): two concurrent starts with the code for one place open one row and one Checkout", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const run = () => startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: "MESA2026" });
  const [a, b] = await Promise.all([run(), run()]);
  assertEquals(a.body.row_id, b.body.row_id);
  assertEquals(m.rows.size, 1);
  assertEquals([a.body.amount_cents, b.body.amount_cents], [16000, 16000]);
  const row = m.rows.get(String(a.body.row_id))!;
  assertEquals(row.status, "open");
  assertEquals(new Set([...s.sessions.values()].filter((x) => x.status === "open").map((x) => x.id)).size, 1, "one live Checkout");
});

Deno.test("partner code (money): a second start with a code over an open row without one closes it and opens a fresh row at the discounted price", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const full = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1 });
  const fullRow = m.rows.get(String(full.body.row_id))!;
  const coded = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: "MESA2026" });
  assert(coded.body.row_id !== full.body.row_id);
  assertEquals(statusOf(m, fullRow.id), "expired");
  assertEquals(s.sessions.get(fullRow.checkout_session_id!)!.status, "expired");
  assertEquals(coded.body.amount_cents, 16000);
  // The same code again reuses the discounted row.
  const again = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: "MESA2026" });
  assertEquals([again.body.row_id, again.body.partner_code], [coded.body.row_id, "MESA2026"]);
});

Deno.test("partner code (money): a second start that finds the coded row paid meanwhile steps its commission, not only the cron (MESITA-5935)", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const stepped: Array<{ id: string; status: string }> = [];
  m.db.partnerCommission = (_stripe, row) => {
    stepped.push({ id: row.id, status: row.status });
    return Promise.resolve();
  };
  const first = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: "MESA2026" });
  const row = m.rows.get(String(first.body.row_id))!;
  s.pay(row.checkout_session_id!);
  const again = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: "MESA2026" });
  assertEquals(again.body.row_id, first.body.row_id);
  assertEquals(statusOf(m, row.id), "paid");
  assertEquals(stepped, [{ id: row.id, status: "paid" }]);
});

Deno.test("partner code (money): a refused plan refunds the plan's discounted part, not its list price", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces([], [{ result: "refused", code: "paused" }]);
  const ans = await startPlaceCreate(withCodes(startDeps(m, s, p.places, PLANS_ON)), { ...START, plan: 1, partnerCode: "MESA2026" });
  const row = m.rows.get(String(ans.body.row_id))!;
  s.pay(row.checkout_session_id!);
  const bg: Promise<unknown>[] = [];
  await advanceForPoll(m.db, s.stripe, p.places, { ...row }, { livemode: false, nowMs: T0, background: (x) => bg.push(x) });
  await runAll(bg);
  assertEquals(m.rows.get(row.id)!.plan_status, "refunded");
  assertEquals(s.refundParams.map((r) => r.amount), [14400]);
});

Deno.test("start: a paused place refuses before Checkout, no row (MESITA-6182)", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  p.catalog.set("gid_1", { id: "place_1", slug: "taqueria", creation_payment_id: null, state: "paused" });
  const ans = await startPlaceCreate(startDeps(m, s, p.places), START);
  assertEquals(ans.body.code, "place_not_listed");
  assertEquals(m.rows.size, 0);
  assertEquals(s.calls.length, 0);
});

Deno.test("a paid row whose place is held but not listed refunds as not_listed (MESITA-6182)", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  p.catalog.set("gid_1", { id: "place_1", slug: "taqueria", creation_payment_id: "someone_else", state: "archived" });
  const row = await claimAndCreate(m.db, s.stripe, p.places, paidRow(m, { consumer_id: GUEST }));
  assertEquals(row.status, "refunded");
  assertEquals(row.refund_reason, "not_listed");
  assertEquals(p.creates(), 0);
  assertEquals(s.refundCount(), 1);
});

// ═══ MESITA-6184: the start and the sweep tell the truth ═══════════════

Deno.test("start: a place that cannot be added opens no row and no Checkout", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const deps = startDeps(m, s, p.places);
  deps.checkAddable = () => Promise.resolve({ status: 200, body: { ok: false, code: "category_not_on_mesita", error: "no" } });
  const answer = await startPlaceCreate(deps, START);
  assertEquals(answer.body.code, "category_not_on_mesita");
  assertEquals(m.rows.size, 0);
});

Deno.test("money (MESITA-6405): the add checkout charges the one default price in every country, plan included", async () => {
  const prices = platformPricesFrom({ place_create_cents: { default: 1000, MX: 500 }, premier_pro_cents: { default: 10000, MX: 4900 }, premier_max_cents: { default: 100000 } });
  for (const country of ["MX", "US", null]) {
    const m = memoryDb();
    const s = fakeStripe();
    const p = fakePlaces();
    const deps = { ...startDeps(m, s, p.places, PLANS_ON), prices, checkAddable: () => Promise.resolve({ country }) };
    const ans = await startPlaceCreate(deps, { ...START, plan: 1 });
    assertEquals([ans.body.place_cents, ans.body.plan_cents, ans.body.amount_cents], [1000, 9000, 10000], String(country));
    const row = m.rows.get(String(ans.body.row_id))!;
    assertEquals(s.sessions.get(row.checkout_session_id!)!.amount_total, 10000, String(country));
  }
});

Deno.test("start: a reused open row spends no address start", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const deps = () => startDeps(m, s, p.places, { startsPerIpHour: 1 });
  assertEquals((await startPlaceCreate(deps(), START)).body.ok, true);
  const again = await startPlaceCreate(deps(), START);
  assertEquals(again.body.ok, true);
  assertEquals(m.rows.size, 1);
});

Deno.test("sweep: a paid row past the create budget is neither run nor counted", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  paidRow(m, {});
  paidRow(m, {});
  const counts = await sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 1 });
  assertEquals(counts.paid, 1);
  assertEquals(counts.created, 1);
});

// ═══ The Stripe catalog (MESITA-6460, money) ════════════════════════════
// Admin › Pricing's save makes a Stripe Price and stores its id; the next
// add-a-place Checkout charges that Price. No key opens nothing: 503
// not_configured, naming the fix. No stored Price for the saved amount still
// opens the Checkout at that amount (the paid add was live before the catalog).

/** platform_prices and platform_stripe_prices in memory, as the save and
 *  the Checkout read and write them. */
function pricingAdmin(start = { place_create_cents: { default: 1000 }, premier_pro_cents: { default: 10000 }, premier_max_cents: { default: 100000 } }) {
  let row: Record<string, unknown> = { id: true, ...structuredClone(start), updated_at: "2026-12-09T00:00:00.000Z", updated_by: "seed" };
  const stored = new Map<string, Record<string, unknown>>();
  let n = 0;
  const from = (table: string) => {
    const eqs: Array<[string, unknown]> = [];
    let patch: Record<string, unknown> | null = null;
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.eq = (k: string, v: unknown) => (eqs.push([k, v]), q);
    q.update = (p: Record<string, unknown>) => ((patch = p), q);
    q.upsert = (rows: Record<string, unknown>[]) => {
      for (const r of rows) stored.set(`${r.price_key}|${r.livemode}`, r);
      return Promise.resolve({ error: null });
    };
    q.maybeSingle = () => {
      if (table !== "platform_prices") throw new Error(table);
      if (patch) {
        if (!eqs.every(([k, v]) => k === "id" || row[k] === v)) return Promise.resolve({ data: null, error: null });
        row = { ...row, ...patch, updated_at: `2026-12-09T00:00:0${++n}.000Z` };
        return Promise.resolve({ data: { updated_at: row.updated_at }, error: null });
      }
      return Promise.resolve({ data: row, error: null });
    };
    // readCatalogPrices awaits the chain itself.
    q.then = (ok: (v: unknown) => unknown) =>
      ok({ data: [...stored.values()].filter((r) => eqs.every(([k, v]) => r[k] === v)), error: null });
    return q;
  };
  return { admin: { from } as unknown as SupabaseClient, stored, row: () => row };
}

const ADMIN_USER = { id: "00000000-0000-4000-8000-0000000ad111", email: "pato@mesita.ai" };
const TEST_STRIPE = (s: ReturnType<typeof fakeStripe>) => ({ stripe: s.stripe, livemode: false, keyVar: "STRIPE_SECRET_KEY_TEST" });

async function savePrice(a: ReturnType<typeof pricingAdmin>, s: ReturnType<typeof fakeStripe>, cents: number) {
  const stamp = platformStamp(platformPricesFrom(a.row() as never));
  const res = await adminPricingSave({ admin: a.admin, user: ADMIN_USER }, { place_create_cents: { default: cents }, expected_platform_stamp: stamp }, TEST_STRIPE(s));
  return { status: res.status, body: await res.json() };
}

function catalogStart(m: ReturnType<typeof memoryDb>, s: ReturnType<typeof fakeStripe>, a: ReturnType<typeof pricingAdmin>): StartDeps {
  const deps = startDeps(m, s, fakePlaces().places);
  return {
    ...deps,
    prices: platformPricesFrom(a.row() as never),
    catalog: (cents) => readCatalogPrice(a.admin, "place_create_cents", cents, false),
  };
}

Deno.test("catalog (money): a saved price is the Stripe Price the next add-a-place Checkout charges", async () => {
  const a = pricingAdmin();
  const s = fakeStripe();
  const m = memoryDb();

  const first = await savePrice(a, s, 1500);
  assertEquals(first.status, 200, JSON.stringify(first.body));
  const firstId = String(first.body.stripe_prices.place_create_cents.price_id);
  assertEquals(a.stored.get("place_create_cents|false")?.stripe_price_id, firstId);
  assertEquals(a.stored.get("place_create_cents|false")?.unit_amount_cents, 1500);
  assertEquals(s.catalogPrices.get(firstId)?.unit_amount, 1500);
  assertEquals(s.catalogPrices.get(firstId)?.product, "mesita_standard");

  const one = await startPlaceCreate(catalogStart(m, s, a), START);
  assertEquals(one.status, 200, JSON.stringify(one.body));
  const session1 = [...s.sessions.values()][0];
  const lines1 = (session1.params as Record<string, unknown>).line_items as Array<Record<string, unknown>>;
  assertEquals(lines1, [{ quantity: 1, price: firstId }]);
  assertEquals(session1.amount_total, 1500);
  assertEquals(one.body.amount_cents, 1500);
  const meta = (session1.params as Record<string, unknown>).metadata as Record<string, string>;
  assertEquals([meta.mesita_kind, meta.place_id, meta.payer_id], ["place_create", String(one.body.row_id), GUEST]);

  // A new price is a new Stripe Price; the next Checkout charges it.
  const second = await savePrice(a, s, 2000);
  assertEquals(second.status, 200);
  const secondId = String(second.body.stripe_prices.place_create_cents.price_id);
  assert(secondId !== firstId);
  const two = await startPlaceCreate(catalogStart(m, s, a), { ...START, googlePlaceId: "gid_2" });
  assertEquals(two.status, 200);
  const session2 = [...s.sessions.values()][1];
  assertEquals(((session2.params as Record<string, unknown>).line_items as Array<Record<string, unknown>>)[0].price, secondId);
  assertEquals(session2.amount_total, 2000);

  // Saving an amount the active Price already charges reuses it (idempotent by lookup_key).
  const pricesMade = s.calls.filter((c) => c.startsWith("POST prices")).length;
  const again = await savePrice(a, s, 2000);
  assertEquals(again.body.stripe_prices.place_create_cents.price_id, secondId);
  assertEquals(s.calls.filter((c) => c.startsWith("POST prices")).length, pricesMade);
  assertEquals(s.calls.filter((c) => c.startsWith("POST products")).length, 1, "the Product is made once");
});

Deno.test("catalog (money): no stored Price for the saved amount still opens Checkout at the saved amount; no key is 503 not_configured", async () => {
  const a = pricingAdmin();
  const s = fakeStripe();
  const m = memoryDb();
  const warned: string[] = [];
  const realWarn = console.warn;
  console.warn = (...args: unknown[]) => void warned.push(args.map(String).join(" "));
  try {
    // Nothing saved yet: no Price in this mode. The Checkout opens at the
    // saved US$10 as price_data with an inline product, and one warning
    // names the price_key.
    const none = await startPlaceCreate(catalogStart(m, s, a), START);
    assertEquals(none.status, 200, JSON.stringify(none.body));
    assertEquals(none.body.amount_cents, 1000);
    const s1 = [...s.sessions.values()][0];
    const l1 = ((s1.params as Record<string, unknown>).line_items as Array<Record<string, unknown>>)[0];
    const pd1 = l1.price_data as Record<string, unknown>;
    assertEquals([l1.price, pd1.unit_amount, pd1.currency, pd1.product], [undefined, 1000, "usd", undefined]);
    assert(pd1.product_data, "an inline product when no Product is stored");
    assertEquals(s1.amount_total, 1000);
    assertEquals(m.rows.size, 1);
    assertEquals(warned.filter((w) => w.includes("catalog_price_missing") && w.includes("place_create_cents")).length, 1);

    // A stored Price for another amount (the save's store failed after the
    // price moved) is not charged: the saved amount is, on its Product.
    a.stored.set("place_create_cents|false", { price_key: "place_create_cents", livemode: false, stripe_product_id: "mesita_standard", stripe_price_id: "price_old", unit_amount_cents: 900 });
    const stale = await startPlaceCreate(catalogStart(m, s, a), { ...START, googlePlaceId: "gid_2" });
    assertEquals(stale.status, 200, JSON.stringify(stale.body));
    const s2 = [...s.sessions.values()][1];
    const l2 = ((s2.params as Record<string, unknown>).line_items as Array<Record<string, unknown>>)[0];
    assertEquals(l2, { quantity: 1, price_data: { currency: "usd", unit_amount: 1000, product: "mesita_standard" } });
    assertEquals(s2.amount_total, 1000);
    // The catalog Product keeps the line's title, so the place's name rides
    // beside it (MESITA-7463): by the pay button and as the payment's
    // description, never as an ad-hoc product.
    const p2 = s2.params as Record<string, unknown>;
    const named = String((p2.payment_intent_data as Record<string, unknown>).description);
    assert(/^Add .+ to Mesita$/.test(named), named);
    assertEquals(p2.custom_text, { submit: { message: `${named.replace(/^Add /, "Adding ")}.` } });
    assertEquals(warned.filter((w) => w.includes("catalog_price_missing")).length, 2);

    // A failed catalog read falls back the same way.
    const broken = await startPlaceCreate({ ...catalogStart(m, s, a), catalog: () => Promise.reject(new Error("db down")) }, { ...START, googlePlaceId: "gid_3" });
    assertEquals(broken.status, 200, JSON.stringify(broken.body));
    assertEquals([...s.sessions.values()][2].amount_total, 1000);
  } finally {
    console.warn = realWarn;
  }
  const sessionsBefore = s.sessions.size;

  // No secret key: the env var is named, never a value.
  const noKey = await startPlaceCreate({ ...catalogStart(m, s, a), stripe: null, stripeKeyVar: "STRIPE_SECRET_KEY_TEST" }, START);
  assertEquals([noKey.status, noKey.body.code, noKey.body.env_var], [503, "not_configured", "STRIPE_SECRET_KEY_TEST"]);
  assert(String(noKey.body.error).includes("STRIPE_SECRET_KEY_TEST"));
  assertEquals(s.sessions.size, sessionsBefore, "no key opens nothing");

  // The admin save with no key writes nothing.
  const before = structuredClone(a.row());
  const stamp = platformStamp(platformPricesFrom(a.row() as never));
  const res = await adminPricingSave(
    { admin: a.admin, user: ADMIN_USER },
    { place_create_cents: { default: 1500 }, expected_platform_stamp: stamp },
    { stripe: null, livemode: false, keyVar: "STRIPE_SECRET_KEY_TEST" },
  );
  const body = await res.json();
  assertEquals([res.status, body.code, body.env_var], [503, "not_configured", "STRIPE_SECRET_KEY_TEST"]);
  assertEquals(a.row(), before);

  // Stripe refusing the new Price writes nothing either.
  s.failNext("prices", new StripeError("prices", "api_error", "", 500, "down"));
  const down = await savePrice(a, s, 1500);
  assertEquals([down.status, down.body.code], [502, "stripe_unavailable"]);
  assertEquals(a.row(), before);
});

// ═══ Anonymous add: the guest web, no sign-in (MESITA-6612) ═════════════

const ANON = { ...START, consumerId: null, anonymous: true as const };
const anonDeps = (m: ReturnType<typeof memoryDb>, s: ReturnType<typeof fakeStripe>, places: PlaceDeps, over: Partial<StartDeps["config"]> = {}): StartDeps => ({
  ...startDeps(m, s, places, over),
  ensureCustomer: () => Promise.resolve(null),
});

Deno.test("anonymous add (money): the same amount and Checkout lines as a signed add; no payer, no Customer", async () => {
  const signed = { m: memoryDb(), s: fakeStripe(), p: fakePlaces() };
  const anon = { m: memoryDb(), s: fakeStripe(), p: fakePlaces() };
  const a = await startPlaceCreate(startDeps(signed.m, signed.s, signed.p.places, { priceCents: 250 }), START);
  const b = await startPlaceCreate(anonDeps(anon.m, anon.s, anon.p.places, { priceCents: 250 }), ANON);
  assertEquals(b.status, 200);
  assertEquals(b.body.amount_cents, a.body.amount_cents);
  assertEquals(b.body.amount_cents, 250);
  const rowA = signed.m.rows.get(String(a.body.row_id))!;
  const rowB = anon.m.rows.get(String(b.body.row_id))!;
  assertEquals(rowB.consumer_id, null);
  assertEquals(rowB.amount_cents, rowA.amount_cents);
  assertEquals(rowB.plan_tier, 0);
  const pa = signed.s.sessions.get(rowA.checkout_session_id!)!.params as Record<string, unknown>;
  const pb = anon.s.sessions.get(rowB.checkout_session_id!)!.params as Record<string, unknown>;
  assertEquals(pb.line_items, pa.line_items);
  assertEquals(pb.mode, "payment");
  assertEquals(pb.payment_method_types, ["card"]);
  assertEquals(pa.customer, "cus_1");
  assert(!("customer" in pb), "an anonymous Checkout names no Customer");
  const meta = pb.metadata as Record<string, string>;
  assertEquals(meta.row_id, rowB.id);
  assert(!("consumer_id" in meta) && !("payer_id" in meta), "no payer in the metadata");
  assertEquals(anon.s.sessions.get(rowB.checkout_session_id!)!.amount_total, 250);
});

Deno.test("anonymous mark (unwanted writes): only the anonymous door marks its row; a signed start or a deleted guest's row never reads as anonymous", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const opened: OpenArgs[] = [];
  const spy = { ...m.db, open: (args: OpenArgs) => (opened.push(args), m.db.open(args)) };
  const anon = await startPlaceCreate({ ...anonDeps(m, s, p.places), db: spy }, ANON);
  const signed = await startPlaceCreate({ ...startDeps(m, s, p.places), db: spy }, { ...START, googlePlaceId: "gid_2" });
  // A signed start that sends the flag (a guest) never marks its row.
  const forged = await startPlaceCreate({ ...startDeps(m, s, p.places), db: spy }, { ...START, googlePlaceId: "gid_3", anonymous: true });
  assertEquals([anon.status, signed.status, forged.status], [200, 200, 200]);
  assertEquals(opened.map((a) => a.anonymous === true), [true, false, false]);
  const anonRow = m.rows.get(String(anon.body.row_id))!;
  const signedRow = m.rows.get(String(signed.body.row_id))!;
  assert(openedAnonymously(anonRow), "the anonymous door's row is served");
  assert(!openedAnonymously(signedRow), "a guest's row is not");
  // The guest is deleted: consumer_id SET NULL, the mark stays false.
  assert(!openedAnonymously({ ...signedRow, consumer_id: null }), "a deleted guest's row is not");
  // A row opened before the mark existed reads unmarked.
  assert(!openedAnonymously({ consumer_id: null }), "an unmarked null row is not");
});

Deno.test("anonymous add (money, MESITA-6759): a referral code takes 20% off with no sign-in; past the address's starts no code is looked up", async () => {
  for (const [plan, charge] of [[0, 1600], [1, 16000]] as const) {
    const m = memoryDb();
    const s = fakeStripe();
    const p = fakePlaces();
    const deps = { ...anonDeps(m, s, p.places, PLANS_ON), checkPartnerCode: fakeCodes().check };
    const ans = await startPlaceCreate(deps, { ...ANON, plan, partnerCode: "MESA2026" });
    assertEquals([ans.body.ok, ans.body.amount_cents], [true, charge]);
    const row = [...m.rows.values()][0];
    assertEquals([row.consumer_id, row.partner_code], [null, "MESA2026"]);
  }
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const codes = fakeCodes();
  const base = anonDeps(m, s, p.places, PLANS_ON);
  const deps = { ...base, addressSlotFirst: true, config: { ...base.config, startsPerIpHour: 2 }, checkPartnerCode: codes.check };
  const words = [];
  for (let i = 0; i < 4; i++) words.push((await startPlaceCreate(deps, { ...ANON, partnerCode: "NOPE2026" })).body.code);
  assertEquals(words, ["not_found", "not_found", "slow_down", "slow_down"]);
  assertEquals(codes.asked.length, 2);
  assertEquals(m.rows.size, 0);
  assertEquals(s.calls.length, 0);
});

Deno.test("anonymous add (money, MESITA-6756): + Premier opens one Checkout for the place and the plan, no payer, row marked anonymous", async () => {
  for (const plan of [1, 2] as const) {
    const m = memoryDb();
    const s = fakeStripe();
    const p = fakePlaces();
    const res = await startPlaceCreate(anonDeps(m, s, p.places, PLANS_ON), { ...ANON, plan });
    assertEquals(res.status, 200, JSON.stringify(res.body));
    assertEquals(m.rows.size, 1);
    const row = [...m.rows.values()][0];
    assertEquals(row.consumer_id, null);
    assertEquals(row.anonymous, true);
    assertEquals(row.plan_tier, plan);
    assert(row.plan_amount_cents > 0, "the plan is charged");
    assertEquals(row.amount_cents, (row.place_amount_cents ?? 0) + row.plan_amount_cents);
  }
});

Deno.test("anonymous add: a place Mesita holds opens free, and charging off answers free_mode; no row, no Checkout", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  assertEquals((await startPlaceCreate(anonDeps(m, s, p.places, { paid: false }), ANON)).body.code, "free_mode");
  p.catalog.set("gid_1", { id: "place_1", slug: "taqueria", creation_payment_id: null });
  const ans = await startPlaceCreate(anonDeps(m, s, p.places), ANON);
  assertEquals(ans.body, { ok: true, exists: true, place: { id: "place_1", slug: "taqueria" } });
  assertEquals(m.rows.size, 0);
  assertEquals(s.calls.length, 0);
});

Deno.test("anonymous add (money): a paid session creates the place once with no owner; a session that names a guest never settles it", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(anonDeps(m, s, p.places), ANON);
  const row = m.rows.get(String(ans.body.row_id))!;
  const sess = s.sessions.get(row.checkout_session_id!)!;
  // A session for this row that names a guest is not this row's.
  assertEquals(classifyPlaceCreateSession({ ...sess, payment_status: "paid", metadata: { ...(sess.metadata as Record<string, string>), consumer_id: GUEST } }, row).kind, "mismatch");
  s.pay(row.checkout_session_id!);
  const bg: Promise<unknown>[] = [];
  await Promise.all([
    advanceForPoll(m.db, s.stripe, p.places, { ...row }, { livemode: false, nowMs: T0, background: (x) => bg.push(x) }),
    sweepPlaceCreates(m.db, s.stripe, p.places, { livemode: false, nowMs: T0, limit: 10, createLimit: 10 }),
  ]);
  await Promise.all(bg);
  assertEquals(p.creates(), 1);
  assertEquals(statusOf(m, row.id), "created");
  assertEquals(m.rows.get(row.id)!.consumer_id, null);
  assertEquals(s.refundCount(), 0);
});

Deno.test("anonymous add: a guest's session never settles an anonymous row, nor an anonymous session a guest's row", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const guestRow = await openRow(m, s);
  const anonRow = m.insert({ consumer_id: null, checkout_session_id: guestRow.sessionId });
  const sess = s.sessions.get(guestRow.sessionId)!;
  const paid = { ...sess, payment_status: "paid" };
  assertEquals(classifyPlaceCreateSession({ ...paid, metadata: { ...(sess.metadata as Record<string, string>), row_id: anonRow.id } }, anonRow).kind, "mismatch");
  const noGuest = { ...(sess.metadata as Record<string, string>) };
  delete noGuest.consumer_id;
  assertEquals(classifyPlaceCreateSession({ ...paid, metadata: noGuest }, guestRow).kind, "mismatch");
  assertEquals(classifyPlaceCreateSession(paid, guestRow).kind, "paid");
});

Deno.test("anonymous adds: no per-guest reuse or cap, but the address limit holds; a refused start leaves no open row", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  for (let i = 0; i < 2; i++) assertEquals((await startPlaceCreate(anonDeps(m, s, p.places, { startsPerIpHour: 2 }), ANON)).body.ok, true);
  const third = await startPlaceCreate(anonDeps(m, s, p.places, { startsPerIpHour: 2 }), ANON);
  assertEquals(third.body.code, "slow_down");
  assertEquals([...m.rows.values()].filter((r) => r.status === "open").length, 2);
  assertEquals(checkoutsOpened(s), 2);
});

Deno.test("anonymous add (cost): a refused verdict still spends the address slot, and a start over the limit makes no Google read", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  let googleReads = 0;
  const deps: StartDeps = {
    ...anonDeps(m, s, p.places, { startsPerIpHour: 2 }),
    addressSlotFirst: true,
    checkAddable: () => {
      googleReads++;
      return Promise.resolve({
        status: 200,
        body: { ok: false, code: "category_not_on_mesita", error: "no" },
      });
    },
  };
  assertEquals(
    (await startPlaceCreate(deps, ANON)).body.code,
    "category_not_on_mesita",
  );
  assertEquals(
    (await startPlaceCreate(deps, ANON)).body.code,
    "category_not_on_mesita",
  );
  assertEquals(googleReads, 2);
  const third = await startPlaceCreate(deps, ANON);
  assertEquals(third.body.code, "slow_down");
  assertEquals(googleReads, 2, "the start over the limit makes no Google call");
  assertEquals(m.rows.size, 0);
  assertEquals(s.calls.length, 0);
  // An addable start spends exactly one slot: the second takes the last one.
  const ok = { m: memoryDb(), s: fakeStripe(), p: fakePlaces() };
  const okDeps: StartDeps = {
    ...anonDeps(ok.m, ok.s, ok.p.places, { startsPerIpHour: 2 }),
    addressSlotFirst: true,
    checkAddable: () => Promise.resolve({ country: "MX" }),
  };
  assertEquals((await startPlaceCreate(okDeps, ANON)).body.ok, true);
  assertEquals((await startPlaceCreate(okDeps, ANON)).body.ok, true);
  assertEquals((await startPlaceCreate(okDeps, ANON)).body.code, "slow_down");
  assertEquals(checkoutsOpened(ok.s), 2);
});

Deno.test("anonymous read (privacy): the mark alone decides, with no Stripe call; a deleted guest's row (consumer_id SET NULL) is not anonymous", async () => {
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const ans = await startPlaceCreate(anonDeps(m, s, p.places), ANON);
  const anonRow = m.rows.get(String(ans.body.row_id))!;
  const guest = await openRow(m, s);
  const calls = s.calls.length;
  assertEquals(openedAnonymously(anonRow), true);
  // A guest's row whose guest was deleted: consumer_id is null, never marked.
  assertEquals(openedAnonymously({ ...m.rows.get(guest.id)!, consumer_id: null }), false);
  // A marked row is still anonymous with no session; it never names a guest (SQL check).
  const noSession: PlaceCreateRow = { ...anonRow, checkout_session_id: null };
  assertEquals(openedAnonymously(noSession), true);
  assertEquals(openedAnonymously({ ...anonRow, consumer_id: GUEST }), false);
  assertEquals(s.calls.length, calls, "no Stripe read decides it");
});

Deno.test("checkout look (money, MESITA-7534): the dressed Checkout charges the row's amount and settles; one Stripe refuses opens plain at the same amount", async () => {
  const look = { address: "Av. Uno 1, Monterrey", category: "Cafe", country: "MX", photoUrl: "https://img.test/a.jpg", photoAuthor: "Ana" };
  const m = memoryDb();
  const s = fakeStripe();
  const p = fakePlaces();
  const deps = { ...anonDeps(m, s, p.places, { priceCents: 2000 }), checkAddable: () => Promise.resolve({ country: "MX", look }) };
  const a = await startPlaceCreate(deps, { ...ANON, language: "es" });
  assertEquals(a.status, 200, JSON.stringify(a.body));
  const row = m.rows.get(String(a.body.row_id))!;
  const session = s.sessions.get(row.checkout_session_id!)!;
  const sent = session.params as Record<string, unknown>;
  const line = (sent.line_items as Array<{ price_data: { currency: string; unit_amount: number; product_data: { name: string; images: string[] } } }>)[0].price_data;
  assertEquals([line.currency, line.unit_amount, session.amount_total], ["usd", 2000, 2000]);
  assertEquals([line.product_data.name, line.product_data.images[0], sent.locale], ["Agrega Taqueria a Mesita", look.photoUrl, "es-419"]);
  const meta = sent.metadata as Record<string, string>;
  assertEquals([meta.row_id, meta.place_address, meta.source], [row.id, look.address, "guest_web"]);
  assertEquals(classifyPlaceCreateSession({ ...session, payment_status: "paid" }, row).kind, "paid");

  s.failNext("checkout/sessions", new StripeError("checkout/sessions", "invalid_request_error", "parameter_unknown", 400, "no"));
  const b = await startPlaceCreate(deps, { ...ANON, googlePlaceId: "gid_2" });
  assertEquals(b.status, 200, JSON.stringify(b.body));
  const row2 = m.rows.get(String(b.body.row_id))!;
  const plainSent = s.sessions.get(row2.checkout_session_id!)!;
  assertEquals([plainSent.amount_total, "branding_settings" in (plainSent.params as object)], [2000, false]);
});
