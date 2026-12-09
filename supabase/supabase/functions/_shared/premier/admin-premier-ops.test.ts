// MESITA-6465 — admin-premier-ops (money rule, MVP tests):
//
//   a signed-in caller who is not a super-admin gets 403, and no
//     premier_subscriptions row is read (global fetch stubbed: the session
//     lookup and the super_admins read answer from here)
//   resync run twice leaves the same row, sends Stripe nothing but reads,
//     and writes one audit row per run
//   release_reservation refuses a paid Checkout (data loss: the payer's year)
//     and closes an open one before deleting the row
//
// The SQL behind sync and the override is pinned by
// tests/database/premier_subscription_admin_ops.test.sql.

import { assertEquals } from "jsr:@std/assert@1";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { AdminOperatorEventInsert } from "../places/admin-operator-events.ts";
import { adminPremierOps, handleAdminPremierOps, type OpsDeps } from "./admin-premier-ops.ts";
import type { AdminOpsStore, StripeState, SubscriptionRow } from "./premier-subscriptions.ts";

const NOW_MS = 1_800_000_000_000;
const ROW = "00000000-0000-4000-8000-0000000a6465";
const PLACE = "00000000-0000-4000-8000-0000000b6465";
const PAYER = "00000000-0000-4000-8000-0000000c6465";
const ACTOR = "00000000-0000-4000-8000-0000000d6465";
const YEAR = 365 * 86400;
type Obj = Record<string, unknown>;

function row(over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    id: ROW,
    place_id: PLACE,
    payer_id: PAYER,
    tier: 1,
    status: "active",
    stripe_subscription_id: "sub_6465",
    stripe_checkout_session_id: "cs_6465",
    flow_id: "00000000-0000-4000-8000-0000000e6465",
    expires_at: null,
    current_period_end: new Date(NOW_MS + 10 * 86_400_000).toISOString(),
    cancel_at_period_end: false,
    livemode: false,
    created_at: new Date(NOW_MS - 86_400_000).toISOString(),
    ...over,
  };
}

/** premier_subscriptions with sync as premier_subscription_sync rewrites a
 *  live row: status, tier, period and renewal from what Stripe says now. */
function memoryStore(rows: Map<string, SubscriptionRow>, states: StripeState[]): AdminOpsStore {
  const unused = () => Promise.reject(new Error("not used here"));
  return {
    byId: (id) => Promise.resolve(rows.has(id) ? { ...rows.get(id)! } : null),
    bySubscription: (s) => Promise.resolve([...rows.values()].find((r) => r.stripe_subscription_id === s) ?? null),
    bySession: (s) => Promise.resolve([...rows.values()].find((r) => r.stripe_checkout_session_id === s) ?? null),
    sync(id, s) {
      states.push(s);
      const v = rows.get(id)!;
      const from = v.status;
      Object.assign(v, {
        status: s.status === "keep" ? v.status : s.status,
        tier: s.tier ?? v.tier,
        current_period_end: s.current_period_end ?? v.current_period_end,
        cancel_at_period_end: s.cancel_at_period_end,
      });
      return Promise.resolve({ outcome: "synced", from, to: v.status, tier_from: 1, tier_to: v.tier, place_id: v.place_id });
    },
    markDuplicate: unused,
    expire(id, sessionId) {
      const v = rows.get(id);
      if (!v || !["pending_checkout", "unknown", "pending_scheduled"].includes(v.status)) return Promise.resolve(false);
      if (sessionId && v.stripe_checkout_session_id && v.stripe_checkout_session_id !== sessionId) return Promise.resolve(false);
      rows.delete(id);
      return Promise.resolve(true);
    },
    dueReservations: unused,
    renewingOf: unused,
    renewalOff: unused,
    customerOf: () => Promise.resolve(null),
    list: unused,
    setOverride: unused,
  };
}

function deps(rows: Map<string, SubscriptionRow>, stripe: StripeCall) {
  const states: StripeState[] = [];
  const audits: AdminOperatorEventInsert[] = [];
  const d: OpsDeps = {
    store: memoryStore(rows, states),
    stripe,
    livemode: false,
    nowMs: NOW_MS,
    actorId: ACTOR,
    audit: (rec) => {
      audits.push(rec);
      return Promise.resolve();
    },
  };
  return { d, states, audits };
}

// ── 403 ────────────────────────────────────────────────────────────────────

const ENV = { SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key" };
const USER = {
  id: ACTOR,
  aud: "authenticated",
  role: "authenticated",
  email: "guest@example.com",
  phone: "",
  app_metadata: { provider: "google", providers: ["google"] },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

Deno.test("a signed-in caller who is not a super-admin gets 403 and no subscription row is read", async () => {
  const saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url.pathname);
    const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
    if (url.pathname === "/auth/v1/user") return reply(USER);
    if (url.pathname === "/rest/v1/super_admins") return reply([]);
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    for (const action of ["list", "resync", "release_reservation", "set_tier_override"]) {
      const req = new Request("https://ef.test/admin-premier-ops", {
        method: "POST",
        headers: { Authorization: "Bearer jwt", "Content-Type": "application/json" },
        body: JSON.stringify({ action, row_id: ROW, tier: 2, until: "2030-01-01T00:00:00Z", note: "probe" }),
      });
      const res = await handleAdminPremierOps(req);
      assertEquals(res.status, 403, action);
      await res.body?.cancel();
    }
    assertEquals(calls.filter((p) => !["/auth/v1/user", "/rest/v1/super_admins"].includes(p)), []);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
});

// ── resync ─────────────────────────────────────────────────────────────────

Deno.test("resync run twice leaves the same row, only reads Stripe, and audits each run", async () => {
  // Stripe says the renewal was paid: a new period, still Pro, active.
  const periodEnd = NOW_MS / 1000 + YEAR;
  const sub: Obj = {
    id: "sub_6465",
    status: "active",
    cancel_at_period_end: false,
    metadata: { mesita_kind: "premier_subscription", place_id: PLACE, payer_id: PAYER, reservation_id: ROW, tier: "1" },
    items: { data: [{ current_period_start: NOW_MS / 1000, current_period_end: periodEnd, price: { product: "mesita_premier_pro", lookup_key: "mesita_premier_pro_year" } }] },
    latest_invoice: { id: "in_6465", status: "paid", amount_paid: 10000 },
  };
  const methods: string[] = [];
  const stripe: StripeCall = (method, path) => {
    methods.push(`${method} ${path}`);
    return Promise.resolve(structuredClone(sub));
  };
  const rows = new Map([[ROW, row({ status: "past_due" })]]);
  const { d, states, audits } = deps(rows, stripe);

  const first = await (await adminPremierOps(d, { action: "resync", row_id: ROW })).json();
  const afterFirst = structuredClone(rows.get(ROW));
  const second = await (await adminPremierOps(d, { action: "resync", row_id: ROW })).json();

  assertEquals(first.ok, true);
  assertEquals(second.ok, true);
  assertEquals(afterFirst?.status, "active");
  assertEquals(afterFirst?.current_period_end, new Date(periodEnd * 1000).toISOString());
  assertEquals(rows.get(ROW), afterFirst, "the second resync leaves the same row");
  assertEquals(states[0], states[1], "both runs hand the same state to premier_subscription_sync");
  assertEquals(methods.every((m) => m.startsWith("GET ")), true, "resync only reads Stripe");
  assertEquals(second.latest_invoice, { id: "in_6465", status: "paid", amount_paid: 10000 });
  assertEquals(audits.length, 2);
  assertEquals(audits.map((a) => [a.source, a.outcome, a.actorUserId, (a.detail as Obj).action]), [
    ["admin-premier-ops", "succeeded", ACTOR, "resync"],
    ["admin-premier-ops", "succeeded", ACTOR, "resync"],
  ]);
  assertEquals((audits[0].detail as Obj).before, { status: "past_due", tier: 1, stripe_subscription_id: "sub_6465", stripe_checkout_session_id: "cs_6465", current_period_end: row().current_period_end, cancel_at_period_end: false });
  assertEquals(((audits[1].detail as Obj).before as Obj).status, "active");
});

// ── release_reservation ────────────────────────────────────────────────────

Deno.test("release_reservation refuses a paid Checkout and keeps the row", async () => {
  const stripe: StripeCall = (method, path) => {
    if (method === "GET" && path === "checkout/sessions/cs_6465") return Promise.resolve({ id: "cs_6465", status: "complete", subscription: "sub_x" });
    throw new Error(`unexpected ${method} ${path}`);
  };
  const rows = new Map([[ROW, row({ status: "unknown", stripe_subscription_id: null })]]);
  const { d, audits } = deps(rows, stripe);
  const res = await adminPremierOps(d, { action: "release_reservation", row_id: ROW, note: "stuck" });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "checkout_paid");
  assertEquals(rows.has(ROW), true);
  assertEquals(audits.length, 0);
});

Deno.test("release_reservation closes an open Checkout first, then deletes the row and audits it", async () => {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    if (method === "GET") return Promise.resolve({ id: "cs_6465", status: "open", expires_at: NOW_MS / 1000 + 600 });
    return Promise.resolve({ id: "cs_6465", status: "expired" });
  };
  const rows = new Map([[ROW, row({ status: "pending_checkout", stripe_subscription_id: null })]]);
  const { d, audits } = deps(rows, stripe);
  const res = await adminPremierOps(d, { action: "release_reservation", row_id: ROW, note: "payer asked" });
  assertEquals(res.status, 200);
  assertEquals(calls, ["GET checkout/sessions/cs_6465", "POST checkout/sessions/cs_6465/expire"]);
  assertEquals(rows.has(ROW), false);
  assertEquals(audits.length, 1);
  assertEquals((audits[0].detail as Obj).action, "release_reservation");
  assertEquals((audits[0].detail as Obj).note, "payer asked");
});

Deno.test("release_reservation refuses a live subscription", async () => {
  const stripe: StripeCall = () => Promise.reject(new Error("Stripe must not be called"));
  const rows = new Map([[ROW, row({ status: "active" })]]);
  const { d } = deps(rows, stripe);
  const res = await adminPremierOps(d, { action: "release_reservation", row_id: ROW, note: "oops" });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "not_a_reservation");
  assertEquals(rows.get(ROW)?.status, "active");
});
