// MESITA-6462 — the Premier subscription start (money path, MVP test rule).
// The store is an in-memory twin of premier_subscriptions with its one-active
// index; Stripe is a recording fake. Pinned: a second start is refused before
// any Stripe call, a Stripe 4xx leaves no reservation, a timeout is
// reconciled by flow_id and retried at most twice, a restart after expiry
// opens a new session, the same payer gets their open session back, a
// running one-time year refuses, and Pro → Max is only for the owner who pays.
// MESITA-6467: only the place's verified owner starts at all (claim_required ·
// owner_only · place_managed_by_owner, no row, no Stripe call), and the
// upgrade flow is kept and stepped only when it is the caller's own. The
// reservation tests below seat PAYER and OTHER as owners, so they pin the
// reservation logic and not the gate.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { ManagerRow } from "../business/place-access.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import type { CatalogRead } from "../pricing/stripe-catalog.ts";
import type { RefillStart } from "./premier-purchase.ts";
import { ACTIVE_STATUSES, RESERVATION_STATUSES, type SubscriptionRow, type SubscriptionStore } from "./premier-subscriptions.ts";
import { MAX_CREATE_RETRIES, RECONCILE_AFTER_MS, type SubscriptionDoorDeps } from "./subscription-checkout.ts";
import { startPremierSubscription } from "./subscription-start.ts";
import type { FlowCheck, UpgradeFunnel } from "./upgrade-funnel.ts";

const PLACE = "00000000-0000-4000-8000-000000006462";
const PAYER = "00000000-0000-4000-8000-00000000a001";
const OTHER = "00000000-0000-4000-8000-00000000a002";
const OWNER = "00000000-0000-4000-8000-00000000a003";
const NOW = Date.parse("2026-12-09T12:00:00Z");
const START: RefillStart = { placeId: PLACE, tier: 1, returnUrl: "https://mesita.ai/place/x/upgrade" };

type Call = { method: string; path: string; params?: Record<string, unknown>; key?: string };

/** premier_subscriptions with its unique index on active rows. */
function memoryStore(rows: SubscriptionRow[] = [], opts: { packEndsAt?: string; customer?: string } = {}) {
  const store: SubscriptionStore & { rows: SubscriptionRow[]; funnelFlows: Record<string, string | null> } = {
    rows,
    funnelFlows: {},
    activeRow: (placeId) => Promise.resolve(rows.find((r) => r.place_id === placeId && ACTIVE_STATUSES.includes(r.status)) ?? null),
    insertReservation(r) {
      if (rows.some((x) => x.place_id === r.placeId && ACTIVE_STATUSES.includes(x.status))) return Promise.resolve({ ok: false, conflict: true });
      const row: SubscriptionRow = {
        id: crypto.randomUUID(),
        place_id: r.placeId,
        payer_id: r.payerId,
        tier: r.tier,
        status: "pending_checkout",
        stripe_subscription_id: null,
        stripe_checkout_session_id: null,
        flow_id: r.flowId,
        expires_at: r.expiresAt,
        current_period_end: null,
        cancel_at_period_end: false,
        livemode: r.livemode,
        created_at: new Date(NOW).toISOString(),
      };
      rows.push(row);
      store.funnelFlows[row.id] = r.funnelFlowId ?? null;
      return Promise.resolve({ ok: true, row });
    },
    setSession(id, sessionId, expiresAt) {
      const row = rows.find((r) => r.id === id && RESERVATION_STATUSES.includes(r.status));
      if (!row) return Promise.resolve(false);
      row.stripe_checkout_session_id = sessionId;
      row.status = "pending_checkout";
      if (expiresAt) row.expires_at = expiresAt;
      return Promise.resolve(true);
    },
    markUnknown(id) {
      const row = rows.find((r) => r.id === id && r.status === "pending_checkout");
      if (row) row.status = "unknown";
      return Promise.resolve();
    },
    release(id) {
      const i = rows.findIndex((r) => r.id === id && RESERVATION_STATUSES.includes(r.status));
      if (i < 0) return Promise.resolve(false);
      rows.splice(i, 1);
      return Promise.resolve(true);
    },
    packEndsAt: () => Promise.resolve(opts.packEndsAt ?? null),
    customerOf: () => Promise.resolve(opts.customer ?? "cus_payer"),
  };
  return store;
}

const reservation = (over: Partial<SubscriptionRow> = {}): SubscriptionRow => ({
  id: crypto.randomUUID(),
  place_id: PLACE,
  payer_id: OTHER,
  tier: 1,
  status: "pending_checkout",
  stripe_subscription_id: null,
  stripe_checkout_session_id: "cs_old",
  flow_id: crypto.randomUUID(),
  expires_at: new Date(NOW + 20 * 60_000).toISOString(),
  current_period_end: null,
  cancel_at_period_end: false,
  livemode: false,
  created_at: new Date(NOW - 10 * 60_000).toISOString(),
  ...over,
});

const seat = (consumer_id: string, role: "owner" | "editor"): ManagerRow => ({
  id: crypto.randomUUID(),
  place_id: PLACE,
  consumer_id,
  method: "phone_code",
  role,
  verified_at: "2026-11-01T00:00:00Z",
  expires_at: "infinity",
  revoked_at: null,
} as unknown as ManagerRow);

const ownerSeat = (consumer_id: string) => seat(consumer_id, "owner");

const STORED: CatalogRead = {
  ok: true,
  price: { priceKey: "premier_pro_cents", livemode: false, productId: "mesita_premier_pro", priceId: "price_pro_year", unitAmountCents: 10000 },
};

function world(opts: {
  rows?: SubscriptionRow[];
  packEndsAt?: string;
  seats?: ManagerRow[];
  catalog?: CatalogRead;
  stripe?: (c: Call) => Record<string, unknown> | Promise<Record<string, unknown>>;
  funnel?: UpgradeFunnel;
} = {}) {
  const store = memoryStore(opts.rows ?? [], { packEndsAt: opts.packEndsAt });
  const calls: Call[] = [];
  let made = 0;
  const stripe: StripeCall = async (method, path, params, o) => {
    const call = { method, path, params, key: o?.idempotencyKey };
    calls.push(call);
    if (opts.stripe) return await opts.stripe(call);
    if (method === "POST" && path === "checkout/sessions") {
      made++;
      return { id: `cs_new_${made}`, url: `https://checkout.stripe.com/c/pay/cs_new_${made}`, status: "open" };
    }
    return {};
  };
  const deps: SubscriptionDoorDeps = {
    store,
    stripe,
    livemode: false,
    now: () => NOW,
    place: () => Promise.resolve({ result: "ok", level: 0, name: "Taqueria", already: false, until: "2027-12-09T00:00:00Z" }),
    seats: () => Promise.resolve(opts.seats ?? [ownerSeat(PAYER), ownerSeat(OTHER)]),
    prices: () => Promise.resolve({ 1: 10000, 2: 100000 }),
    catalog: () => Promise.resolve(opts.catalog ?? STORED),
    customer: () => Promise.resolve("cus_payer"),
    product: () => Promise.resolve("mesita_premier_max"),
    createTimeoutMs: 50,
    funnel: opts.funnel,
    takeOver: (placeId) =>
      Promise.resolve(
        store.rows.find((r) => r.place_id === placeId && r.status === "scheduled") ??
          store.rows.find((r) => r.place_id === placeId && r.status === "pending_scheduled") ?? null,
      ),
  };
  return { deps, store, calls };
}

async function start(w: ReturnType<typeof world>, who = PAYER, s: Partial<RefillStart> = {}) {
  const res = await startPremierSubscription(w.deps, { id: who, email: null }, { ...START, ...s }, "test-door");
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

const creates = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.path === "checkout/sessions");

Deno.test("a start writes the reservation first, then opens a yearly subscription Checkout keyed by the reservation id", async () => {
  const w = world();
  const { status, body } = await start(w);
  assertEquals(status, 200);
  assertEquals(body.ok, true);
  assertEquals(body.url, "https://checkout.stripe.com/c/pay/cs_new_1");
  assertEquals(w.store.rows.length, 1);
  const row = w.store.rows[0];
  assertEquals(row.status, "pending_checkout");
  assertEquals(row.stripe_checkout_session_id, "cs_new_1");
  assertEquals(row.payer_id, PAYER);
  const [create] = creates(w.calls);
  assertEquals(create.key, row.id, "Idempotency-Key = the reservation id");
  const p = create.params!;
  assertEquals(p.mode, "subscription");
  assertEquals(p.line_items, [{ quantity: 1, price: "price_pro_year" }]);
  const meta = p.metadata as Record<string, string>;
  assertEquals(meta.mesita_kind, "premier_subscription");
  assertEquals(meta.place_id, PLACE);
  assertEquals(meta.payer_id, PAYER);
  assertEquals(meta.flow_id, row.flow_id);
  assertEquals((p.subscription_data as { metadata: unknown }).metadata, meta);
  assertEquals(body.flow_id, row.flow_id);
});

Deno.test("no stored Price never stops the sale: the line is yearly price_data at the saved amount", async () => {
  const miss: CatalogRead = { ok: false, status: 503, body: { ok: false, code: "not_configured", price_key: "premier_pro_cents", error: "x" } };
  const w = world({ catalog: miss });
  const { status } = await start(w);
  assertEquals(status, 200);
  const line = (creates(w.calls)[0].params!.line_items as Record<string, unknown>[])[0];
  const pd = line.price_data as Record<string, unknown>;
  assertEquals(pd.unit_amount, 10000);
  assertEquals(pd.recurring, { interval: "year", interval_count: 1 });
});

Deno.test("a second start for the same place is refused before any Stripe call", async () => {
  const live = reservation();
  const w = world({ rows: [live] });
  const { status, body } = await start(w);
  assertEquals(status, 409);
  assertEquals(body.code, "premier_already_active");
  assertEquals(body.retry_after, live.expires_at);
  assertEquals(w.calls, []);
  assertEquals(w.store.rows.length, 1);

  // A running subscription: the same, with no retry time.
  const w2 = world({ rows: [reservation({ status: "active", stripe_subscription_id: "sub_1", stripe_checkout_session_id: null })] });
  const r2 = await start(w2);
  assertEquals(r2.status, 409);
  assertEquals(r2.body.code, "premier_already_active");
  assertEquals(w2.calls, []);
});

Deno.test("two starts at once: the index lets one through, the other is refused with no Checkout", async () => {
  const w = world();
  // The first start's read happens before either insert.
  const first = start(w, PAYER);
  const second = start(w, OTHER);
  const results = await Promise.all([first, second]);
  const ok = results.filter((r) => r.status === 200);
  const refused = results.filter((r) => r.status === 409);
  assertEquals(ok.length, 1);
  assertEquals(refused.length, 1);
  assertEquals(refused[0].body.code, "premier_already_active");
  assertEquals(creates(w.calls).length, 1);
  assertEquals(w.store.rows.length, 1);
});

Deno.test("a Stripe 4xx releases the reservation and answers checkout_create_failed, not retryable", async () => {
  const w = world({
    stripe: (c) => {
      if (c.path === "checkout/sessions" && c.method === "POST") throw new StripeError(c.path, "invalid_request_error", "parameter_invalid", 400, "bad");
      return {};
    },
  });
  const { status, body } = await start(w);
  assertEquals(status, 502);
  assertEquals(body.code, "checkout_create_failed");
  assertEquals(body.retryable, false);
  assert(typeof body.flow_id === "string");
  assertEquals(w.store.rows, [], "no reservation is left");
  assertEquals(creates(w.calls).length, 1, "a refusal is not retried");
});

Deno.test("a timeout marks the row unknown and finds the session by flow_id before sending again", async () => {
  let posted = 0;
  const w = world({
    stripe: (c) => {
      if (c.method === "POST" && c.path === "checkout/sessions") {
        posted++;
        throw new DOMException("timed out", "TimeoutError");
      }
      if (c.method === "GET" && c.path === "checkout/sessions") {
        // Stripe made it after all.
        const flow = (w.store.rows[0]?.flow_id) ?? "";
        return { data: [{ id: "cs_late", url: "https://checkout.stripe.com/c/pay/cs_late", status: "open", metadata: { flow_id: flow } }] };
      }
      return {};
    },
  });
  const { status, body } = await start(w);
  assertEquals(status, 200);
  assertEquals(body.url, "https://checkout.stripe.com/c/pay/cs_late");
  assertEquals(posted, 1, "found by flow_id: not sent again");
  assertEquals(w.store.rows[0].status, "pending_checkout");
  assertEquals(w.store.rows[0].stripe_checkout_session_id, "cs_late");
});

Deno.test("timeouts with no session: at most two retries with the same key, then 502 retryable and the row stays unknown", async () => {
  const w = world({
    stripe: (c) => {
      if (c.method === "POST" && c.path === "checkout/sessions") throw new StripeError(c.path, "api_error", "", 500, "down");
      if (c.method === "GET" && c.path === "checkout/sessions") return { data: [] };
      return {};
    },
  });
  const { status, body } = await start(w);
  assertEquals(status, 502);
  assertEquals(body.code, "checkout_create_failed");
  assertEquals(body.retryable, true);
  const posts = creates(w.calls);
  assertEquals(posts.length, 1 + MAX_CREATE_RETRIES);
  assertEquals(new Set(posts.map((c) => c.key)).size, 1, "every retry sends the same Idempotency-Key");
  assertEquals(w.store.rows.length, 1);
  assertEquals(w.store.rows[0].status, "unknown", "counted as active until reconciled");
});

Deno.test("a restart after expiry releases the old reservation and opens a new session with a new key", async () => {
  const old = reservation({ expires_at: new Date(NOW - 60_000).toISOString() });
  const w = world({
    rows: [old],
    stripe: (c) => {
      if (c.method === "GET" && c.path === "checkout/sessions/cs_old") return { id: "cs_old", status: "expired" };
      if (c.method === "POST" && c.path === "checkout/sessions") return { id: "cs_fresh", url: "https://checkout.stripe.com/c/pay/cs_fresh", status: "open" };
      return {};
    },
  });
  const { status, body } = await start(w);
  assertEquals(status, 200);
  assertEquals(body.url, "https://checkout.stripe.com/c/pay/cs_fresh");
  assertEquals(w.store.rows.length, 1);
  const row = w.store.rows[0];
  assert(row.id !== old.id, "a new reservation");
  assertEquals(row.payer_id, PAYER);
  assertEquals(creates(w.calls)[0].key, row.id);
});

Deno.test("the same payer starting again gets their open session back, no new Checkout", async () => {
  const mine = reservation({ payer_id: PAYER });
  const w = world({
    rows: [mine],
    stripe: (c) => {
      if (c.method === "GET" && c.path === "checkout/sessions/cs_old") {
        return { id: "cs_old", status: "open", url: "https://checkout.stripe.com/c/pay/cs_old", expires_at: Math.floor(NOW / 1000) + 600 };
      }
      throw new Error(`unexpected ${c.method} ${c.path}`);
    },
  });
  const { status, body } = await start(w);
  assertEquals(status, 200);
  assertEquals(body.resumed, true);
  assertEquals(body.url, "https://checkout.stripe.com/c/pay/cs_old");
  assertEquals(creates(w.calls).length, 0);
  assertEquals(w.store.rows, [mine]);
});

Deno.test("another payer's reservation that never got a session is reconciled after two minutes", async () => {
  const stuck = reservation({ status: "unknown", stripe_checkout_session_id: null, created_at: new Date(NOW - RECONCILE_AFTER_MS - 1000).toISOString() });
  const w = world({
    rows: [stuck],
    stripe: (c) => {
      if (c.method === "GET" && c.path === "checkout/sessions") return { data: [] };
      if (c.method === "POST" && c.path === "checkout/sessions") return { id: "cs_n", url: "https://checkout.stripe.com/c/pay/cs_n", status: "open" };
      return {};
    },
  });
  const { status } = await start(w);
  assertEquals(status, 200);
  assertEquals(w.store.rows.length, 1);
  assert(w.store.rows[0].id !== stuck.id);
});

Deno.test("a running one-time year refuses premier_pack_active with its end date, no row, no Stripe", async () => {
  const w = world({ packEndsAt: "2027-06-01T00:00:00Z" });
  const { status, body } = await start(w);
  assertEquals(status, 409);
  assertEquals(body.code, "premier_pack_active");
  assertEquals(body.ends_at, "2027-06-01T00:00:00Z");
  assertEquals(body.error, "Your current Premier year runs until Jun 1, 2027; you can subscribe from then.");
  assertEquals(w.calls, []);
  assertEquals(w.store.rows, []);
});

Deno.test("only the verified owner starts: unclaimed, an editor and someone else are refused before any row or Stripe call", async () => {
  // Nobody owns it: the claim comes first (MESITA-6467).
  const w0 = world({ seats: [] });
  const r0 = await start(w0, PAYER);
  assertEquals(r0.status, 403);
  assertEquals(r0.body.code, "claim_required");
  assertEquals(w0.calls, []);
  assertEquals(w0.store.rows, []);

  // Claimed by someone else: managed by its owner, nothing to buy.
  const w = world({ seats: [ownerSeat(OWNER)] });
  const r = await start(w, PAYER);
  assertEquals(r.status, 403);
  assertEquals(r.body.code, "place_managed_by_owner");
  assertEquals(w.calls, []);
  assertEquals(w.store.rows, []);

  // An editor of the owner's place: the plan is the owner's alone.
  const we = world({ seats: [ownerSeat(OWNER), seat(PAYER, "editor")] });
  const re = await start(we, PAYER);
  assertEquals(re.status, 403);
  assertEquals(re.body.code, "owner_only");
  assertEquals(we.calls, []);
  assertEquals(we.store.rows, []);

  // A revoked owner seat is no seat: the place reads unclaimed.
  const wr = world({ seats: [{ ...ownerSeat(PAYER), revoked_at: "2026-12-01T00:00:00Z" } as ManagerRow] });
  assertEquals((await start(wr, PAYER)).body.code, "claim_required");
  assertEquals(wr.calls, []);

  const k = await start(world(), PAYER, { priceKey: "MX" });
  assertEquals(k.status, 400);
  assertEquals(k.body.code, "price_key_not_default");

  const w3 = world();
  const c = await start(w3, PAYER, { partnerCode: "PATO10" });
  assertEquals(c.body.code, "partner_codes_off");
  assertEquals(w3.store.rows, []);
  assertEquals(w3.calls, []);
});

Deno.test("Pro → Max: only the owner who pays; refused while past_due; prorated at once otherwise", async () => {
  const pro = (over: Partial<SubscriptionRow> = {}) =>
    reservation({ status: "active", payer_id: OWNER, stripe_subscription_id: "sub_1", stripe_checkout_session_id: null, ...over });

  // The payer is not the owner: nothing is charged.
  const w1 = world({ rows: [pro({ payer_id: PAYER })], seats: [ownerSeat(OWNER)] });
  const r1 = await start(w1, OWNER, { tier: 2 });
  assertEquals(r1.status, 403);
  assertEquals(r1.body.code, "owner_only");
  assertEquals(w1.calls, []);

  // Unclaimed: the payer is no owner either.
  const w1b = world({ rows: [pro({ payer_id: PAYER })], seats: [] });
  const r1b = await start(w1b, PAYER, { tier: 2 });
  assertEquals(r1b.status, 403);
  assertEquals(w1b.calls, []);

  const w2 = world({ rows: [pro({ status: "past_due" })], seats: [ownerSeat(OWNER)] });
  const r2 = await start(w2, OWNER, { tier: 2 });
  assertEquals(r2.status, 409);
  assertEquals(r2.body.code, "upgrade_blocked_past_due");
  assertEquals(w2.calls, []);

  const w3 = world({
    rows: [pro()],
    seats: [ownerSeat(OWNER)],
    catalog: { ok: true, price: { priceKey: "premier_max_cents", livemode: false, productId: "mesita_premier_max", priceId: "price_max_year", unitAmountCents: 100000 } },
    stripe: (c) => {
      if (c.method === "GET" && c.path === "subscriptions/sub_1") return { id: "sub_1", items: { data: [{ id: "si_1" }] } };
      if (c.method === "POST" && c.path === "subscriptions/sub_1") return { id: "sub_1", pending_update: null };
      throw new Error(`unexpected ${c.method} ${c.path}`);
    },
  });
  const r3 = await start(w3, OWNER, { tier: 2 });
  assertEquals(r3.status, 200);
  assertEquals(r3.body.upgraded, true);
  const update = w3.calls.find((c) => c.method === "POST" && c.params?.items)!;
  assertEquals(update.params!.proration_behavior, "always_invoice");
  assertEquals(update.params!.payment_behavior, "pending_if_incomplete");
  assertEquals(update.params!.items, [{ id: "si_1", price: "price_max_year" }]);
  assertEquals(w3.store.rows[0].tier, 1, "the tier is the webhook's to write");
});

/** A funnel twin: flows minted per user and place, steps recorded. */
function memoryFunnel(flows: Record<string, { user: string; place: string }>) {
  const steps: Array<{ flowId: string; step: string }> = [];
  const check = (flowId: string, userId: string, placeId: string): FlowCheck => {
    const f = flows[flowId];
    if (!f) return "unknown_flow";
    if (f.user !== userId) return "not_yours";
    return f.place === placeId ? "ok" : "wrong_place";
  };
  const funnel: UpgradeFunnel = {
    mint: () => Promise.resolve(null),
    check: (flowId, userId, placeId) => Promise.resolve(check(flowId, userId, placeId)),
    step(flowId, userId, step, placeId) {
      const code = check(flowId, userId, placeId);
      if (code === "ok") steps.push({ flowId, step });
      return Promise.resolve(code === "ok" ? "written" : code);
    },
    verified: () => Promise.resolve("no_flow"),
  };
  return { funnel, steps };
}

Deno.test("the upgrade flow: the caller's own is kept on the reservation and checkout_started is written once the Checkout opens", async () => {
  const FLOW = "00000000-0000-4000-8000-00000000f001";
  const f = memoryFunnel({ [FLOW]: { user: PAYER, place: PLACE } });
  const w = world({ funnel: f.funnel });
  const r = await start(w, PAYER, { flowId: FLOW });
  assertEquals(r.status, 200);
  assertEquals(w.store.funnelFlows[w.store.rows[0].id], FLOW);
  assertEquals(f.steps, [{ flowId: FLOW, step: "checkout_started" }]);
});

Deno.test("a flow minted for another user (or another place) is refused: not kept, no step, and the sale itself goes on", async () => {
  const THEIRS = "00000000-0000-4000-8000-00000000f002";
  const ELSEWHERE = "00000000-0000-4000-8000-00000000f003";
  const f = memoryFunnel({
    [THEIRS]: { user: OTHER, place: PLACE },
    [ELSEWHERE]: { user: PAYER, place: "00000000-0000-4000-8000-00000000beef" },
  });
  const w = world({ funnel: f.funnel });
  const r = await start(w, PAYER, { flowId: THEIRS });
  assertEquals(r.status, 200);
  assertEquals(w.store.funnelFlows[w.store.rows[0].id], null);

  const w2 = world({ funnel: f.funnel });
  await start(w2, PAYER, { flowId: ELSEWHERE });
  assertEquals(w2.store.funnelFlows[w2.store.rows[0].id], null);
  assertEquals(f.steps, []);
});

Deno.test("a refused start writes no funnel step: someone else's place opens no Checkout and steps nothing", async () => {
  const FLOW = "00000000-0000-4000-8000-00000000f004";
  const f = memoryFunnel({ [FLOW]: { user: PAYER, place: PLACE } });
  const w = world({ funnel: f.funnel, seats: [ownerSeat(OWNER)] });
  const r = await start(w, PAYER, { flowId: FLOW });
  assertEquals(r.body.code, "place_managed_by_owner");
  assertEquals(w.calls, []);
  assertEquals(f.steps, []);
});

// ── MESITA-6481 ────────────────────────────────────────────────────────────

const MAX_STORED: CatalogRead = {
  ok: true,
  price: { priceKey: "premier_max_cents", livemode: false, productId: "mesita_premier_max", priceId: "price_max_year", unitAmountCents: 100000 },
};

const proRow = (over: Partial<SubscriptionRow> = {}) =>
  reservation({ status: "active", payer_id: OWNER, stripe_subscription_id: "sub_1", stripe_checkout_session_id: null, current_period_end: "2027-12-09T00:00:00.000Z", ...over });

function upgradeStripe(renewing: boolean) {
  return (c: Call) => {
    if (c.method === "GET" && c.path === "subscriptions/sub_1") return { id: "sub_1", cancel_at_period_end: !renewing, items: { data: [{ id: "si_1" }] } };
    if (c.method === "POST" && c.path === "subscriptions/sub_1") return { id: "sub_1", pending_update: null };
    throw new Error(`unexpected ${c.method} ${c.path}`);
  };
}

Deno.test("MESITA-6481 case 1: Pro → Max writes the renewal as it was (on or off) to the subscription before the upgrade", async () => {
  for (const renewing of [true, false]) {
    const w = world({ rows: [proRow({ cancel_at_period_end: !renewing })], seats: [ownerSeat(OWNER)], catalog: MAX_STORED, stripe: upgradeStripe(renewing) });
    const r = await start(w, OWNER, { tier: 2 });
    assertEquals(r.status, 200);
    const posts = w.calls.filter((c) => c.method === "POST");
    assertEquals(posts.length, 2, "the metadata first, then the upgrade");
    assertEquals(posts[0].params, { metadata: { renewal_before_upgrade: renewing ? "on" : "off" } });
    assert(posts[1].params?.items, "the second update is the upgrade");
  }
});

Deno.test("MESITA-6481 case 2: Pro → Max is refused 409 take_over_scheduled while an owner's take-over is open or scheduled; no Stripe call", async () => {
  for (const status of ["scheduled", "pending_scheduled"] as const) {
    const takeOverRow = reservation({ status, payer_id: OTHER, tier: 2, stripe_checkout_session_id: "cs_take" });
    const w = world({ rows: [proRow(), takeOverRow], seats: [ownerSeat(OWNER)], catalog: MAX_STORED, stripe: upgradeStripe(true) });
    const r = await start(w, OWNER, { tier: 2 });
    assertEquals([r.status, r.body.code], [409, "take_over_scheduled"]);
    assertEquals(r.body.starts_at, status === "scheduled" ? "2027-12-09T00:00:00.000Z" : undefined);
    assertEquals(w.calls, [], "nothing at Stripe");
  }
});

Deno.test("MESITA-6481 case 4: the upgrade's Idempotency-Key names its line, so a retry once a Price is stored is a new request", async () => {
  const inline = world({ rows: [proRow()], seats: [ownerSeat(OWNER)], catalog: { ok: false, stale: null } as unknown as CatalogRead, stripe: upgradeStripe(true) });
  await start(inline, OWNER, { tier: 2 });
  const stored = world({ rows: [proRow()], seats: [ownerSeat(OWNER)], catalog: MAX_STORED, stripe: upgradeStripe(true) });
  await start(stored, OWNER, { tier: 2 });
  const keyOf = (w: ReturnType<typeof world>) => w.calls.find((c) => c.method === "POST" && c.params?.items)!.key!;
  const rowId = (w: ReturnType<typeof world>) => w.store.rows[0].id;
  assertEquals(keyOf(inline), `premier-upgrade-${rowId(inline)}-100000-mesita_premier_max`);
  assertEquals(keyOf(stored), `premier-upgrade-${rowId(stored)}-100000-price_max_year`);
});

Deno.test("MESITA-6481 case 1: retries within Stripe's 24 hours (off, on, off) leave the renewal as it is now, never a replayed \"on\"", async () => {
  // A Stripe that replays a repeated Idempotency-Key, as the real one does.
  const meta: Record<string, unknown> = {};
  const replay = new Map<string, Record<string, unknown>>();
  let renewing = false;
  const stripe = (c: Call) => {
    if (c.key && replay.has(c.key)) return replay.get(c.key)!;
    let out: Record<string, unknown>;
    if (c.method === "GET") out = { id: "sub_1", cancel_at_period_end: !renewing, items: { data: [{ id: "si_1" }] } };
    else {
      if (c.params?.metadata) Object.assign(meta, c.params.metadata);
      // The upgrade waits on its payment, so the payer can retry.
      out = { id: "sub_1", pending_update: c.params?.items ? { expires_at: 1 } : null, metadata: { ...meta } };
    }
    if (c.key) replay.set(c.key, out);
    return out;
  };
  const id = crypto.randomUUID();
  for (const r of [false, true, false]) {
    renewing = r;
    const w = world({ rows: [proRow({ id, cancel_at_period_end: !r })], seats: [ownerSeat(OWNER)], catalog: MAX_STORED, stripe });
    assertEquals((await start(w, OWNER, { tier: 2 })).status, 200);
  }
  assertEquals(meta.renewal_before_upgrade, "off");
});

// ── MESITA-6488 ────────────────────────────────────────────────────────────

Deno.test("MESITA-6488 case 2: a renewal_off that lands during the upgrade's catalog calls is never overwritten with the first read's \"on\"", async () => {
  let gets = 0;
  const stripe = (c: Call) => {
    if (c.method === "GET" && c.path === "subscriptions/sub_1") {
      gets++;
      // The first read sees renewal on; the payer turns it off before the
      // metadata write, so every later read sees it off.
      return { id: "sub_1", cancel_at_period_end: gets > 1, items: { data: [{ id: "si_1" }] } };
    }
    if (c.method === "POST" && c.path === "subscriptions/sub_1") return { id: "sub_1", pending_update: null };
    throw new Error(`unexpected ${c.method} ${c.path}`);
  };
  const w = world({ rows: [proRow()], seats: [ownerSeat(OWNER)], catalog: MAX_STORED, stripe });
  const r = await start(w, OWNER, { tier: 2 });
  assertEquals(r.status, 200);
  const meta = w.calls.find((c) => c.method === "POST" && c.params?.metadata)!;
  assertEquals(meta.params, { metadata: { renewal_before_upgrade: "off" } }, "the value from the read right before the write");
  const at = w.calls.indexOf(meta);
  assertEquals([w.calls[at - 1].method, w.calls[at - 1].path], ["GET", "subscriptions/sub_1"], "read again just before it");
});

// ── MESITA-6601 ────────────────────────────────────────────────────────────

Deno.test("MESITA-6601: no new subscription while an owner's take-over is scheduled or open; no reservation, no Stripe call", async () => {
  for (const status of ["scheduled", "pending_scheduled"] as const) {
    for (const tier of [1, 2] as const) {
      // The guest's row ended early: the place reads Standard, only the
      // owner's take-over row is left.
      const takeOverRow = reservation({
        status,
        payer_id: OWNER,
        tier: 2,
        stripe_checkout_session_id: "cs_take",
        stripe_subscription_id: status === "scheduled" ? "sub_take" : null,
      });
      const w = world({ rows: [takeOverRow], seats: [ownerSeat(OWNER)] });
      const r = await start(w, OWNER, { tier });
      assertEquals([r.status, r.body.code], [409, "take_over_scheduled"], `${status} tier ${tier}`);
      assertEquals(w.calls, [], "nothing at Stripe");
      assertEquals(w.store.rows.length, 1, "no reservation written");
    }
  }
  // The same place with no take-over still sells.
  const free = world({ seats: [ownerSeat(OWNER)] });
  assertEquals((await start(free, OWNER)).status, 200);
});
