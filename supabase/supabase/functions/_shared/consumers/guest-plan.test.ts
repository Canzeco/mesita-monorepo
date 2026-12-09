// Run: deno test --allow-read supabase/functions/_shared/consumers/guest-plan.test.ts
//
// The guest Plan is money (MESITA-3870): Pro is $2/month, and only a paid
// period (or an operator's grant) may lift the reservation cap to Pro's.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import {
  blockingSubscription,
  effectivePlan,
  endGuestPlan,
  findBlockingSubscription,
  mayAdopt,
  needsRefresh,
  planCheckoutParams,
  planPatch,
  PRO_PRICE_CENTS,
  readSubscription,
  sessionOutcome,
  subscriptionOfSession,
} from "./guest-plan.ts";

const NOW = Date.parse("2026-11-14T12:00:00Z");
const LATER = "2026-12-14T12:00:00.000Z";
const EARLIER = "2026-11-01T00:00:00.000Z";
const paid = (over: Record<string, unknown> = {}) => ({
  plan: "premium",
  plan_stripe_subscription: "sub_1",
  plan_livemode: false,
  plan_paid_until: LATER,
  ...over,
});

Deno.test("Pro is $1.00 (MESITA-5135)", () => assertEquals(PRO_PRICE_CENTS, 100));

Deno.test("effectivePlan: a paid period is Pro, a lapsed one is Free", () => {
  assertEquals(effectivePlan(paid(), NOW, false), "premium");
  assertEquals(effectivePlan(paid({ plan_paid_until: EARLIER }), NOW, false), "free");
  assertEquals(effectivePlan(paid({ plan_paid_until: null }), NOW, false), "free");
});

Deno.test("effectivePlan: another Stripe universe's subscription grants nothing", () => {
  assertEquals(effectivePlan(paid(), NOW, true), "free");
});

Deno.test("effectivePlan: an operator's grant (no subscription) is Pro; Free and no row are Free", () => {
  assertEquals(effectivePlan({ plan: "premium" }, NOW, false), "premium");
  assertEquals(effectivePlan({ plan: "free", plan_stripe_subscription: "sub_1", plan_paid_until: LATER, plan_livemode: false }, NOW, false), "free");
  assertEquals(effectivePlan(null, NOW, false), "free");
});

Deno.test("needsRefresh only for a lapsed subscription in this universe", () => {
  assert(needsRefresh(paid({ plan_paid_until: EARLIER }), NOW, false));
  assert(!needsRefresh(paid(), NOW, false));
  assert(!needsRefresh({ plan: "premium" }, NOW, false));
  assert(!needsRefresh(paid({ plan_paid_until: EARLIER }), NOW, true));
});

Deno.test("readSubscription: active with a future period end; the end is read from the item too", () => {
  const end = Math.floor(Date.parse(LATER) / 1000);
  const a = readSubscription({ status: "active", current_period_end: end }, NOW);
  assert(a.active && !a.ended);
  assertEquals(a.paidUntil, LATER);
  const b = readSubscription({ status: "active", items: { data: [{ current_period_end: end }] }, cancel_at_period_end: true }, NOW);
  assert(b.active && b.cancelAtPeriodEnd);
  assert(!readSubscription({ status: "past_due", current_period_end: end }, NOW).active);
  assert(!readSubscription({ status: "incomplete", current_period_end: end }, NOW).active);
  assert(readSubscription({ status: "canceled" }, NOW).ended);
  assert(readSubscription({ status: "unpaid" }, NOW).ended);
});

Deno.test("planPatch: ended forgets the subscription; inactive writes Free", () => {
  assertEquals(planPatch("sub_1", false, { active: false, paidUntil: null, cancelAtPeriodEnd: false, ended: true }).plan_stripe_subscription, null);
  assertEquals(planPatch("sub_1", false, { active: false, paidUntil: EARLIER, cancelAtPeriodEnd: false, ended: false }).plan, "free");
  const p = planPatch("sub_1", true, { active: true, paidUntil: LATER, cancelAtPeriodEnd: true, ended: false });
  assertEquals([p.plan, p.plan_livemode, p.plan_paid_until, p.plan_cancel_at_period_end], ["premium", true, LATER, true]);
});

Deno.test("subscriptionOfSession: only this guest's complete Pro Checkout", () => {
  const ok = { mode: "subscription", status: "complete", client_reference_id: "c1", metadata: { mesita_kind: "guest_plan" }, subscription: "sub_9" };
  assertEquals(subscriptionOfSession(ok, "c1"), "sub_9");
  assertEquals(subscriptionOfSession(ok, "c2"), null);
  assertEquals(subscriptionOfSession({ ...ok, status: "open" }, "c1"), null);
  assertEquals(subscriptionOfSession({ ...ok, metadata: { mesita_kind: "premier_refill" } }, "c1"), null);
  assertEquals(subscriptionOfSession({ ...ok, mode: "payment" }, "c1"), null);
});

Deno.test("planCheckoutParams: $1 a month, the guest's customer, back with plan=<session>", () => {
  const p = planCheckoutParams({ customer: "cus_1", consumerId: "c1", returnUrl: "https://mesita.ai/me/plan", nowSec: 1000 });
  assertEquals(p.mode, "subscription");
  assertEquals(p.customer, "cus_1");
  assertEquals(p.client_reference_id, "c1");
  assertEquals(p.success_url, "https://mesita.ai/me/plan?plan={CHECKOUT_SESSION_ID}");
  const item = (p.line_items as Array<{ price_data: Record<string, unknown> }>)[0].price_data;
  assertEquals(item.unit_amount, 100);
  assertEquals(item.currency, "usd");
  assertEquals(item.recurring, { interval: "month" });
});

const END = Math.floor(Date.parse(LATER) / 1000);
const META = { mesita_kind: "guest_plan", consumer_id: "c1" };
const sub = (status: string, over: Record<string, unknown> = {}) => ({ id: `sub_${status}`, status, current_period_end: END, metadata: META, ...over });

Deno.test("sessionOutcome: pending only for the guest's own session in flight (MESITA-4915)", () => {
  const s = { mode: "subscription", status: "complete", client_reference_id: "c1", metadata: META, payment_status: "paid" };
  assertEquals(sessionOutcome(s, "c1", sub("active"), NOW), "paid");
  assertEquals(sessionOutcome(s, "c1", sub("incomplete"), NOW), "pending");
  assertEquals(sessionOutcome({ ...s, status: "open" }, "c1", null, NOW), "pending");
  assertEquals(sessionOutcome({ ...s, payment_status: "unpaid" }, "c1", null, NOW), "pending");
  assertEquals(sessionOutcome({ ...s, status: "expired" }, "c1", null, NOW), "failed");
  assertEquals(sessionOutcome(s, "c1", sub("canceled"), NOW), "failed");
  assertEquals(sessionOutcome(s, "c1", sub("past_due"), NOW), "failed");
  assertEquals(sessionOutcome({ ...s, status: "open" }, "c2", null, NOW), "failed");
  assertEquals(sessionOutcome({ ...s, status: "open", metadata: {} }, "c1", null, NOW), "failed");
});

Deno.test("mayAdopt: an old link never undoes a paid Pro or a grant (MESITA-4915)", () => {
  const dead = readSubscription(sub("canceled"), NOW);
  const unpaid = readSubscription(sub("incomplete"), NOW);
  assert(!mayAdopt(paid(), "sub_old", dead));
  assert(!mayAdopt(paid(), "sub_old", unpaid));
  assert(!mayAdopt({ plan: "premium" }, "sub_old", unpaid));
  assert(mayAdopt(paid(), "sub_1", dead));
  assert(mayAdopt({ plan: "free" }, "sub_old", unpaid));
  assert(mayAdopt(paid(), "sub_new", readSubscription(sub("active"), NOW)));
});

Deno.test("blockingSubscription: any Pro not over blocks Checkout, paying one first (MESITA-4915)", () => {
  assertEquals(blockingSubscription([sub("canceled"), sub("incomplete_expired")], "c1", NOW), null);
  assertEquals(blockingSubscription([sub("active", { metadata: {} })], "c1", NOW), null);
  assertEquals(blockingSubscription([sub("active")], "c2", NOW), null);
  assertEquals(blockingSubscription([sub("past_due"), sub("active")], "c1", NOW), { id: "sub_active", active: true, payUrl: null });
  const latest_invoice = { status: "open", hosted_invoice_url: "https://invoice.stripe.com/i/1" };
  assertEquals(blockingSubscription([sub("past_due", { latest_invoice })], "c1", NOW)?.payUrl, "https://invoice.stripe.com/i/1");
  assertEquals(blockingSubscription([sub("incomplete")], "c1", NOW), { id: "sub_incomplete", active: false, payUrl: null });
});

Deno.test("findBlockingSubscription: closes only the guest's Pro Checkouts, before reading subscriptions (MESITA-4915)", async () => {
  const calls: string[] = [];
  const found = await findBlockingSubscription((method, path) => {
    calls.push(`${method} ${path}`);
    if (path === "checkout/sessions") return Promise.resolve({ data: [{ id: "cs_a", metadata: META }, { id: "cs_premier", metadata: {} }] });
    if (path === "subscriptions") return Promise.resolve({ data: [sub("incomplete")] });
    return Promise.resolve({});
  }, "cus_1", "c1");
  assertEquals(calls, ["GET checkout/sessions", "POST checkout/sessions/cs_a/expire", "GET subscriptions"]);
  assertEquals(found?.id, "sub_incomplete");
});

// ── Closing an account ends Mesita One at Stripe first (MESITA-5976) ──────

type FakeSub = { status: string; customer: string; metadata: Record<string, unknown> };

/** One Stripe universe that remembers what it was told. DELETE of a
 *  subscription already over is refused, as Stripe does; `failDelete` makes
 *  every DELETE fail with an API error. */
function fakeStripe(
  subs: Record<string, FakeSub>,
  opts: { failDelete?: boolean; sessions?: Array<Record<string, unknown>>; invoices?: Array<Record<string, unknown>> } = {},
) {
  const calls: string[] = [];
  const keys: Array<string | undefined> = [];
  const call: StripeCall = async (method, path, params, o) => {
    calls.push(`${method} ${path}`);
    await Promise.resolve(); // let a concurrent close interleave
    if (method === "GET" && path === "checkout/sessions") return { data: opts.sessions ?? [] };
    if (method === "GET" && path === "invoices") {
      return { data: (opts.invoices ?? []).filter((i) => i.customer === params?.customer && i.status === "open") };
    }
    if (method === "POST" && path.startsWith("invoices/")) {
      const inv = (opts.invoices ?? []).find((i) => i.id === decodeURIComponent(path.slice("invoices/".length)));
      if (!inv) throw new StripeError(path, "invalid_request_error", "resource_missing", 404, "No such invoice");
      Object.assign(inv, params);
      return inv;
    }
    // A cancel stops automatic collection of every open invoice of the
    // customer, as Stripe's DELETE /v1/subscriptions does (MESITA-6495).
    const stopAll = (customer: string) => {
      for (const i of opts.invoices ?? []) if (i.customer === customer && i.status === "open") i.auto_advance = false;
    };
    if (method === "POST" && path.startsWith("checkout/sessions/")) return {};
    if (method === "GET" && path === "subscriptions") {
      return { data: Object.entries(subs).map(([id, v]) => ({ id, ...v })) };
    }
    const id = decodeURIComponent(path.replace("subscriptions/", ""));
    const sub = subs[id];
    if (!sub) throw new StripeError(path, "invalid_request_error", "resource_missing", 404, `No such subscription: '${id}'`);
    if (method === "GET") return { id, ...sub };
    keys.push(o?.idempotencyKey);
    if (opts.failDelete) throw new StripeError(path, "api_error", "", 500, "Stripe is down");
    if (sub.status === "canceled") {
      throw new StripeError(path, "invalid_request_error", "", 400, "This subscription is already canceled.");
    }
    sub.status = "canceled";
    stopAll(sub.customer);
    return { id, ...sub };
  };
  return { call, calls, keys };
}

/** consumers + consumer_stripe_customers for one guest; records plan writes. */
function fakePlanAdmin(row: Record<string, unknown> | null, customers: Array<{ livemode: boolean; stripe_customer: string }>) {
  const writes: Record<string, unknown>[] = [];
  const admin = {
    from(table: string) {
      if (table === "consumers") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }) }),
          update: (patch: Record<string, unknown>) => {
            writes.push(patch);
            return { eq: () => ({ is: () => ({ select: () => Promise.resolve({ data: [patch], error: null }) }) }) };
          },
        };
      }
      if (table === "consumer_stripe_customers") {
        return { select: () => ({ eq: () => Promise.resolve({ data: customers, error: null }) }) };
      }
      throw new Error(`unexpected table ${table}`);
    },
  } as unknown as SupabaseClient;
  return { admin, writes };
}

const GUEST = { mesita_kind: "guest_plan", consumer_id: "c1", plan: "premium" };

Deno.test("endGuestPlan: no Mesita One and no customer calls Stripe for nothing", async () => {
  const { admin, writes } = fakePlanAdmin({ plan: "free", plan_stripe_subscription: null }, []);
  const res = await endGuestPlan(admin, "c1", () => {
    throw new Error("no Stripe needed");
  });
  assertEquals(res, { ok: true, ended: [] });
  assertEquals(writes, []);
});

Deno.test("endGuestPlan: the subscription on file is cancelled now, with its own universe's key", async () => {
  const live = fakeStripe({ sub_1: { status: "active", customer: "cus_l", metadata: GUEST } });
  const asked: boolean[] = [];
  const { admin, writes } = fakePlanAdmin(paid({ plan_livemode: true }), []);
  const res = await endGuestPlan(admin, "c1", (livemode) => {
    asked.push(livemode);
    return livemode ? live.call : null;
  });
  assertEquals(res, { ok: true, ended: ["sub_1"] });
  assertEquals(asked, [true]);
  assertEquals(live.calls, ["DELETE subscriptions/sub_1", "GET invoices"]);
  assertEquals(live.keys, ["guest-plan-end-sub_1"]);
  // The row stops saying Pro.
  assertEquals(writes, [{
    plan: "free",
    plan_stripe_subscription: null,
    plan_livemode: null,
    plan_paid_until: null,
    plan_cancel_at_period_end: false,
  }]);
});

Deno.test("endGuestPlan: a Pro not on file and an open Checkout on the customer are ended too", async () => {
  const subs: Record<string, FakeSub> = {
    sub_pending: { status: "incomplete", customer: "cus_t", metadata: GUEST },
    sub_old: { status: "canceled", customer: "cus_t", metadata: GUEST },
    sub_other: { status: "active", customer: "cus_t", metadata: { mesita_kind: "something_else" } },
  };
  const test = fakeStripe(subs, { sessions: [{ id: "cs_1", metadata: GUEST }] });
  const { admin } = fakePlanAdmin({ plan: "free", plan_stripe_subscription: null }, [{ livemode: false, stripe_customer: "cus_t" }]);
  const res = await endGuestPlan(admin, "c1", (livemode) => (livemode ? null : test.call));
  assertEquals(res, { ok: true, ended: ["sub_pending"] });
  assertEquals(test.calls, [
    "GET checkout/sessions",
    "POST checkout/sessions/cs_1/expire",
    "GET subscriptions",
    "DELETE subscriptions/sub_pending",
    "GET invoices",
  ]);
  assertEquals(subs.sub_other.status, "active");
});

Deno.test("endGuestPlan: an unpaid subscription can still invoice, so the close cancels it (MESITA-6226)", async () => {
  const subs: Record<string, FakeSub> = { sub_u: { status: "unpaid", customer: "cus_t", metadata: GUEST } };
  const test = fakeStripe(subs);
  const customers = [{ livemode: false, stripe_customer: "cus_t" }];
  const res = await endGuestPlan(fakePlanAdmin({ plan: "free", plan_stripe_subscription: null }, customers).admin, "c1", () => test.call);
  assertEquals(res, { ok: true, ended: ["sub_u"] });
  assertEquals(subs.sub_u.status, "canceled");
  // On file too: the row's own subscription is cancelled, not skipped.
  const subs2: Record<string, FakeSub> = { sub_1: { status: "unpaid", customer: "cus_t", metadata: GUEST } };
  const t2 = fakeStripe(subs2);
  const res2 = await endGuestPlan(fakePlanAdmin(paid(), []).admin, "c1", () => t2.call);
  assertEquals(res2, { ok: true, ended: ["sub_1"] });
  assertEquals(subs2.sub_1.status, "canceled");
});

Deno.test("endGuestPlan: two closes at once cancel an unpaid subscription once (MESITA-6226)", async () => {
  const subs: Record<string, FakeSub> = { sub_u: { status: "unpaid", customer: "cus_t", metadata: GUEST } };
  const test = fakeStripe(subs);
  const customers = [{ livemode: false, stripe_customer: "cus_t" }];
  const run = () => endGuestPlan(fakePlanAdmin({ plan: "free", plan_stripe_subscription: null }, customers).admin, "c1", () => test.call);
  const [a, b] = await Promise.all([run(), run()]);
  assert(a.ok && b.ok);
  assertEquals(subs.sub_u.status, "canceled");
  assertEquals(new Set(test.keys), new Set(["guest-plan-end-sub_u"]));
});

Deno.test("endGuestPlan: Stripe failing refuses with 502 and leaves the row as it was", async () => {
  const subs = { sub_1: { status: "active", customer: "cus_t", metadata: GUEST } };
  const test = fakeStripe(subs, { failDelete: true });
  const { admin, writes } = fakePlanAdmin(paid(), []);
  const res = await endGuestPlan(admin, "c1", () => test.call);
  assertEquals(res.ok, false);
  if (!res.ok) {
    assertEquals(res.status, 502);
    assertEquals(res.code, "plan_cancel_failed");
  }
  assertEquals(writes, []);
  assertEquals(subs.sub_1.status, "active");
});

Deno.test("endGuestPlan: no key for the subscription's universe refuses with 503 before any call", async () => {
  const { admin, writes } = fakePlanAdmin(paid({ plan_livemode: true }), []);
  const res = await endGuestPlan(admin, "c1", () => null);
  assertEquals(res.ok, false);
  if (!res.ok) assertEquals([res.status, res.code], [503, "stripe_unavailable"]);
  assertEquals(writes, []);
});

Deno.test("endGuestPlan: one already over (or gone) at Stripe counts as ended", async () => {
  const test = fakeStripe({ sub_1: { status: "canceled", customer: "cus_t", metadata: GUEST } });
  const r1 = await endGuestPlan(fakePlanAdmin(paid(), []).admin, "c1", () => test.call);
  assertEquals(r1, { ok: true, ended: [] });
  const gone = fakeStripe({});
  const r2 = await endGuestPlan(fakePlanAdmin(paid(), []).admin, "c1", () => gone.call);
  assertEquals(r2, { ok: true, ended: [] });
});

Deno.test("endGuestPlan: the same person's failing Premier renewal keeps Stripe's retries (MESITA-6498)", async () => {
  const subs: Record<string, FakeSub> = {
    sub_1: { status: "active", customer: "cus_t", metadata: GUEST },
    sub_premier: { status: "past_due", customer: "cus_t", metadata: { mesita_kind: "premier" } },
  };
  const invoices: Array<Record<string, unknown>> = [
    { id: "in_premier", customer: "cus_t", status: "open", auto_advance: true, parent: { subscription_details: { subscription: "sub_premier" } } },
  ];
  const test = fakeStripe(subs, { invoices });
  const res = await endGuestPlan(fakePlanAdmin(paid(), []).admin, "c1", () => test.call);
  assertEquals(res, { ok: true, ended: ["sub_1"] });
  assertEquals(subs.sub_premier.status, "past_due");
  // The cancel stopped it; the close turned it back on.
  assertEquals(invoices[0].auto_advance, true);
  assertEquals(test.calls, ["DELETE subscriptions/sub_1", "GET invoices", "GET subscriptions", "POST invoices/in_premier"]);
});

Deno.test("endGuestPlan: two closes at once both succeed and cancel once", async () => {
  const subs = { sub_1: { status: "active", customer: "cus_t", metadata: GUEST } };
  const test = fakeStripe(subs);
  const customers = [{ livemode: false, stripe_customer: "cus_t" }];
  const [a, b] = await Promise.all([
    endGuestPlan(fakePlanAdmin(paid(), customers).admin, "c1", () => test.call),
    endGuestPlan(fakePlanAdmin(paid(), customers).admin, "c1", () => test.call),
  ]);
  assert(a.ok && b.ok);
  assertEquals([...a.ended, ...b.ended], ["sub_1"]);
  assertEquals(subs.sub_1.status, "canceled");
  // Both used the same idempotency key, so Stripe ends it once either way.
  assertEquals(test.keys, ["guest-plan-end-sub_1", "guest-plan-end-sub_1"]);
});
