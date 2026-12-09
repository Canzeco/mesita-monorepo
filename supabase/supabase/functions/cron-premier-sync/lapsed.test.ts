// MESITA-6483 (C27): cron-premier-sync re-reads, from Stripe, every live
// Premier row whose period ended more than 3 hours ago, and applies what
// Stripe says through premier_subscription_sync (which recomputes the tier).
// Money rule (MVP tests): one test per case.

import { assertEquals } from "jsr:@std/assert@1";
import { type FakeOp, fakeAdmin } from "../_shared/testing/fake-admin.ts";
import { type StripeCall, StripeError } from "../_shared/integrations/stripe/stripe.ts";
import { type StripeState, subscriptionEventStore, type SubscriptionRow } from "../_shared/premier/premier-subscriptions.ts";
import type { PremierNotice } from "../_shared/premier/subscription-notices.ts";
import { LAPSED_AFTER_MS, lapsedReader, repairLapsed } from "./lapsed.ts";

type Obj = Record<string, unknown>;

const NOW = Date.parse("2027-02-01T12:00:00Z");
const PLACE = "00000000-0000-4000-8000-000000648300";
const PAYER = "00000000-0000-4000-8000-0000006483a1";
const ENDED = "2027-01-31T00:00:00Z"; // 36 h before NOW
const NEXT_END = Date.parse("2028-01-31T00:00:00Z") / 1000;

function row(id: string, sub: string | null, over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    id,
    place_id: PLACE,
    payer_id: PAYER,
    tier: 1,
    status: "active",
    stripe_subscription_id: sub,
    stripe_checkout_session_id: null,
    flow_id: null,
    expires_at: null,
    current_period_end: ENDED,
    cancel_at_period_end: false,
    livemode: false,
    created_at: "2026-01-31T00:00:00Z",
    ...over,
  };
}

function stripeSub(id: string, status: string, periodEnd: number, extra: Obj = {}): Obj {
  return {
    id,
    status,
    cancel_at_period_end: false,
    metadata: { mesita_kind: "premier_subscription", place_id: PLACE, payer_id: PAYER },
    items: { data: [{ current_period_start: periodEnd - 365 * 86400, current_period_end: periodEnd, price: { product: "mesita_premier_pro" } }] },
    ...extra,
  };
}

/** The real database store and reader over a fake client: the lapsed read
 *  answers `rows`, premier_subscription_sync records each state it is given. */
function world(rows: SubscriptionRow[], subs: Record<string, Obj | "gone" | "down">) {
  const syncs: Array<{ rowId: string; state: StripeState }> = [];
  const reads: FakeOp[] = [];
  const fake = fakeAdmin({
    table: (op) => {
      reads.push(op);
      const want = op.filters["status:in"] as string[] | undefined;
      return { data: rows.filter((r) => want ? want.includes(r.status) : r.status === op.filters.status) };
    },
    rpc: (name, args) => {
      if (name !== "premier_subscription_sync") throw new Error(`unexpected rpc ${name}`);
      const state = args.p_stripe as StripeState;
      syncs.push({ rowId: String(args.p_row_id), state });
      const r = rows.find((x) => x.id === args.p_row_id)!;
      return { data: { outcome: "synced", from: r.status, to: state.status === "keep" ? r.status : state.status, tier_from: r.tier, tier_to: state.tier } };
    },
  });
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    const id = decodeURIComponent(path.replace(/^subscriptions\//, ""));
    const s = subs[id];
    if (method !== "GET" || s === undefined) return Promise.reject(new Error(`unexpected stripe ${method} ${path}`));
    if (s === "gone") return Promise.reject(new StripeError(path, "invalid_request_error", "resource_missing", 404, "No such subscription"));
    if (s === "down") return Promise.reject(new Error("stripe unreachable"));
    return Promise.resolve(s);
  };
  const notices: PremierNotice[] = [];
  const offers: string[] = [];
  const deps = {
    subs: subscriptionEventStore(fake.client),
    stripe,
    livemode: false,
    nowMs: NOW,
    notices: (n: PremierNotice) => {
      notices.push(n);
      return Promise.resolve();
    },
    takeOver: (rowId: string) => {
      offers.push(rowId);
      return Promise.resolve();
    },
  };
  return { deps, read: lapsedReader(fake.client), syncs, reads, calls, notices, offers };
}

const ROW_A = "00000000-0000-4000-8000-0000006483b0";
const ROW_B = "00000000-0000-4000-8000-0000006483b1";

Deno.test("the cron reads only live rows of its mode whose period ended more than 3 hours ago, oldest first", async () => {
  const w = world([], {});
  await repairLapsed(w.deps, w.read, 50);
  assertEquals(w.reads.length, 2);
  const op = w.reads[0];
  assertEquals(op.table, "premier_subscriptions");
  assertEquals(op.filters["status:in"], ["active", "past_due"]);
  assertEquals(op.filters.livemode, false);
  assertEquals(op.filters["current_period_end:lt"], new Date(NOW - LAPSED_AFTER_MS).toISOString());
  assertEquals(op.order, [{ column: "current_period_end", ascending: true }]);
  assertEquals(op.limit, 50);
  // MESITA-6488: then take-overs still scheduled past their first charge.
  const sched = w.reads[1];
  assertEquals(sched.filters.status, "scheduled");
  assertEquals(sched.filters.livemode, false);
  assertEquals(sched.filters["starts_at:lt"], new Date(NOW - LAPSED_AFTER_MS).toISOString());
  assertEquals(sched.order, [{ column: "starts_at", ascending: true }]);
  assertEquals(sched.limit, 50);
});

Deno.test("a renewal whose invoice.paid was lost: the row is re-read and lands its new period, the tier kept", async () => {
  const w = world([row(ROW_A, "sub_6483_a")], { sub_6483_a: stripeSub("sub_6483_a", "active", NEXT_END) });
  const counts = await repairLapsed(w.deps, w.read, 100);
  assertEquals(counts, { reread: 1, gone: 0, failed: 0 });
  assertEquals(w.calls, ["GET subscriptions/sub_6483_a"]);
  assertEquals(w.syncs.length, 1);
  assertEquals(w.syncs[0].rowId, ROW_A);
  assertEquals(w.syncs[0].state.status, "active");
  assertEquals(w.syncs[0].state.tier, 1);
  assertEquals(w.syncs[0].state.current_period_end, "2028-01-31T00:00:00.000Z");
});

Deno.test("a subscription whose customer.subscription.deleted was lost: the row is written canceled, payer told and owner offered", async () => {
  const ended = Date.parse(ENDED) / 1000;
  const w = world([row(ROW_A, "sub_6483_a", { status: "past_due" })], {
    sub_6483_a: stripeSub("sub_6483_a", "canceled", ended, { cancellation_details: { reason: "payment_failed" } }),
  });
  const counts = await repairLapsed(w.deps, w.read, 100);
  assertEquals(counts, { reread: 1, gone: 0, failed: 0 });
  assertEquals(w.syncs.map((s) => s.state.status), ["canceled"]);
  assertEquals(w.notices.map((n) => n.kind), ["premier_ended"]);
  assertEquals(w.offers, [ROW_A]);
});

Deno.test("a subscription Stripe no longer has is counted gone and nothing is written (the SQL bound drops the tier)", async () => {
  const w = world([row(ROW_A, "sub_6483_a")], { sub_6483_a: "gone" });
  const counts = await repairLapsed(w.deps, w.read, 100);
  assertEquals(counts, { reread: 0, gone: 1, failed: 0 });
  assertEquals(w.syncs, []);
});

Deno.test("one row's Stripe failure is counted and the next row still runs", async () => {
  const w = world([row(ROW_A, "sub_6483_a"), row(ROW_B, "sub_6483_b")], {
    sub_6483_a: "down",
    sub_6483_b: stripeSub("sub_6483_b", "active", NEXT_END),
  });
  const counts = await repairLapsed(w.deps, w.read, 100);
  assertEquals(counts, { reread: 1, gone: 0, failed: 1 });
  assertEquals(w.syncs.map((s) => s.rowId), [ROW_B]);
});

Deno.test("a live row with no subscription id is skipped, never read from Stripe", async () => {
  const w = world([row(ROW_A, null)], {});
  const counts = await repairLapsed(w.deps, w.read, 100);
  assertEquals(counts, { reread: 0, gone: 0, failed: 0 });
  assertEquals(w.calls, []);
});

Deno.test("MESITA-6488 case 1: a take-over still scheduled past its trial end (its webhook lost) is re-read and lands active, so no cancel deletes a paid year", async () => {
  const trialEnd = Date.parse(ENDED) / 1000;
  const w = world([row(ROW_A, "sub_6488_take", { status: "scheduled", tier: 2, current_period_end: ENDED })], {
    sub_6488_take: stripeSub("sub_6488_take", "active", NEXT_END, { trial_end: trialEnd }),
  });
  const counts = await repairLapsed(w.deps, w.read, 100);
  assertEquals(counts, { reread: 1, gone: 0, failed: 0 });
  assertEquals(w.calls, ["GET subscriptions/sub_6488_take"]);
  assertEquals(w.syncs.map((s) => [s.rowId, s.state.status]), [[ROW_A, "active"]]);
});
