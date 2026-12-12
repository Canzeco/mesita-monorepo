// MESITA-6648 (money): the monthly charge of Mesita's 10% on bids. The sum and
// the one-row-one-charge rule live in SQL (bid_fee.test.sql); here, the
// month cut, the idempotency key, each charge outcome and the pause.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import {
  type BidFeeCharge,
  bidFeeViewOf,
  chargeKey,
  chargeStatement,
  confirmKey,
  cutBefore,
  retryAfterCard,
  runBidFeeCharges,
  statusOfIntent,
} from "./bid-fee.ts";

const NOW = new Date("2027-02-03T18:00:00Z");

Deno.test("the cut is 00:00 on the 1st in Mexico City, as UTC", () => {
  assertEquals(cutBefore(NOW).toISOString(), "2027-02-01T06:00:00.000Z");
  // 23:30 on Jan 31 in Mexico City is still January: the cut is Jan 1.
  assertEquals(cutBefore(new Date("2027-02-01T05:30:00Z")).toISOString(), "2027-01-01T06:00:00.000Z");
  assertEquals(cutBefore(new Date("2027-02-01T06:00:00Z")).toISOString(), "2027-02-01T06:00:00.000Z");
});

Deno.test("one idempotency key per charge and attempt", () => {
  assertEquals(chargeKey("c1", 1), "bid-fee:c1:1");
  assertEquals(confirmKey("c1", 1), "bid-fee-confirm:c1:1");
  assertEquals(chargeKey("c1", 2) === chargeKey("c1", 1), false);
});

Deno.test("a PaymentIntent's status as the charge's", () => {
  assertEquals(statusOfIntent({ status: "succeeded" }), "paid");
  assertEquals(statusOfIntent({ status: "requires_payment_method" }), "failed");
  assertEquals(statusOfIntent({ status: "requires_action" }), "failed");
  assertEquals(statusOfIntent({ status: "processing" }), "pending");
  assertEquals(statusOfIntent({ status: "requires_confirmation" }), "pending");
  assertEquals(statusOfIntent({}), "pending");
});

// ── Fakes: one charge row with guarded updates, and a Stripe that keeps its
// PaymentIntents, honours idempotency keys and can lose an answer. ──────────

type Row = BidFeeCharge & Record<string, unknown>;
type Filter = (r: Row) => boolean;

function fakeAdmin(opts: {
  card?: { stripe_customer: string; payment_method: string | null } | null;
  due?: string[];
  row?: Row | null;
}) {
  const db = { row: opts.row ? { ...opts.row } as Row : null as Row | null };
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  /** A PostgREST-like builder over the one row: eq / neq / in / is filter,
   *  update applies only when every filter matches (the guard). */
  const builder = (table: string, patch?: Record<string, unknown>) => {
    const filters: Filter[] = [];
    const run = () => {
      if (table === "place_fee_cards") return { data: opts.card ?? null, error: null };
      const r = db.row;
      const hit = r && filters.every((f) => f(r)) ? r : null;
      if (patch) {
        if (hit) db.row = { ...hit, ...patch } as Row;
        return { data: hit ? [{ id: hit.id }] : [], error: null };
      }
      return { data: hit ? { ...hit } : null, error: null };
    };
    const b: Record<string, unknown> = {
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), b),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b),
      select: () => b,
      maybeSingle: () => Promise.resolve(run()),
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  };
  const admin = {
    from(table: string) {
      return { select: () => builder(table), update: (patch: Record<string, unknown>) => builder(table, patch) };
    },
    rpc(fn: string, args: Record<string, unknown>) {
      rpcs.push({ fn, args });
      if (fn === "place_bid_fee_due") return Promise.resolve({ data: opts.due ?? [], error: null });
      if (fn === "place_bid_fee_statement_open") {
        const open = db.row && db.row.status !== "paid" ? { ...db.row } : null;
        return Promise.resolve({ data: { ok: true, charge: open }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, db, rpcs };
}

type Pi = { id: string; status: string; metadata: Record<string, string>; amount: number; last_payment_error?: unknown };
type Fault = { when: (method: string, path: string) => boolean; after: boolean; err: Error };

/** Stripe as a ledger. `confirmTo` is what a confirm does to the card
 *  (succeeded, processing, or a decline). A fault fires once, before or
 *  AFTER Stripe did the work (the answer lost on the way back). */
function fakeStripe(confirmTo: "succeeded" | "processing" | "declined" = "succeeded") {
  const pis = new Map<string, Pi>();
  const keys = new Map<string, Record<string, unknown>>();
  const calls: { method: string; path: string; params?: Record<string, unknown>; key?: string }[] = [];
  const faults: Fault[] = [];
  let n = 0;
  const work = (method: string, path: string, params?: Record<string, unknown>): Record<string, unknown> => {
    if (method === "GET" && path === "payment_intents/search") {
      const id = /'([^']+)'$/.exec(String(params?.query))?.[1];
      return { data: [...pis.values()].filter((p) => p.metadata.bid_fee_charge_id === id).map((p) => ({ ...p })) };
    }
    if (method === "POST" && path === "payment_intents") {
      const pi: Pi = { id: `pi_${++n}`, status: "requires_confirmation", metadata: params?.metadata as Record<string, string>, amount: Number(params?.amount) };
      pis.set(pi.id, pi);
      return { ...pi };
    }
    const m = /^payment_intents\/([^/]+)(\/confirm)?$/.exec(path);
    const pi = m ? pis.get(m[1]) : undefined;
    if (!pi) throw new StripeError(path, "invalid_request_error", "resource_missing", 404, "no such");
    if (method === "POST" && m![2]) {
      if (pi.status !== "requires_confirmation") throw new StripeError(path, "invalid_request_error", "payment_intent_unexpected_state", 400, "state");
      if (confirmTo === "declined") {
        pi.status = "requires_payment_method";
        pi.last_payment_error = { code: "card_declined", decline_code: "insufficient_funds" };
        throw new StripeError(path, "card_error", "card_declined", 402, "declined");
      }
      pi.status = confirmTo;
    }
    return { ...pi };
  };
  const stripe: StripeCall = (method, path, params, o) => {
    calls.push({ method, path, params, key: o?.idempotencyKey });
    const i = faults.findIndex((f) => f.when(method, path));
    const fault = i >= 0 ? faults.splice(i, 1)[0] : null;
    if (fault && !fault.after) return Promise.reject(fault.err);
    let out: Record<string, unknown>;
    try {
      const k = o?.idempotencyKey;
      if (k && keys.has(k)) out = method === "POST" && path === "payment_intents" ? { ...pis.get(String(keys.get(k)!.id))! } : work(method, path, params);
      else {
        out = work(method, path, params);
        if (k) keys.set(k, out);
      }
    } catch (err) {
      return Promise.reject(err);
    }
    return fault ? Promise.reject(fault.err) : Promise.resolve(out);
  };
  /** Money actually taken: succeeded or processing PaymentIntents. */
  const charged = () => [...pis.values()].filter((p) => p.status === "succeeded" || p.status === "processing").length;
  return { stripe, calls, pis, faults, charged };
}

const CHARGE: Row = {
  id: "c1",
  place_id: "p1",
  livemode: false,
  currency: "mxn",
  amount_cents: 60_000,
  status: "pending",
  attempts: 0,
  stripe_payment_intent_id: null,
  last_error: null,
};
const CARD = { stripe_customer: "cus_1", payment_method: "pm_1" };
const lost = new TypeError("error sending request: connection reset");
const down = new StripeError("payment_intents", "api_error", "", 500, "down");
const deps = (admin: SupabaseClient, stripe: StripeCall) => ({ admin, stripe, livemode: false, now: () => NOW });

Deno.test("a charge that succeeds: created unconfirmed under the attempt's key, named, then confirmed off-session", async () => {
  const { admin, db } = fakeAdmin({ card: CARD, row: CHARGE });
  const { stripe, calls, charged } = fakeStripe();
  assertEquals(await chargeStatement(deps(admin, stripe), CHARGE), "paid");
  assertEquals(calls.map((c) => `${c.method} ${c.path} ${c.key}`), [
    "POST payment_intents bid-fee:c1:1",
    "POST payment_intents/pi_1/confirm bid-fee-confirm:c1:1",
  ]);
  assertEquals(calls[0].params?.confirm, undefined);
  assertEquals([calls[0].params?.amount, calls[0].params?.customer, calls[0].params?.payment_method], [60_000, "cus_1", "pm_1"]);
  assertEquals(calls[1].params?.off_session, true);
  assertEquals([db.row!.status, db.row!.stripe_payment_intent_id, db.row!.paid_at, db.row!.attempts], ["paid", "pi_1", NOW.toISOString(), 1]);
  assertEquals(charged(), 1);
});

Deno.test("no card: no Stripe call, the charge is no_card (the place pauses)", async () => {
  const { admin, db } = fakeAdmin({ card: null, row: CHARGE });
  const { stripe, calls } = fakeStripe();
  assertEquals(await chargeStatement(deps(admin, stripe), CHARGE), "no_card");
  assertEquals(calls.length, 0);
  assertEquals(db.row!.status, "no_card");
});

Deno.test("a decline is failed (the place pauses); the next attempt is a new key", async () => {
  const { admin, db } = fakeAdmin({ card: CARD, row: CHARGE });
  const { stripe, calls } = fakeStripe("declined");
  assertEquals(await chargeStatement(deps(admin, stripe), CHARGE), "failed");
  assertEquals([db.row!.status, db.row!.last_error], ["failed", "insufficient_funds"]);
  await chargeStatement(deps(admin, stripe), db.row!);
  assertEquals(calls.filter((c) => c.path === "payment_intents").map((c) => c.key), ["bid-fee:c1:1", "bid-fee:c1:2"]);
});

Deno.test("money: the confirm's answer is lost after Stripe charged; the next run reads it, never charges again", async () => {
  const { admin, db } = fakeAdmin({ card: CARD, due: ["p1"], row: CHARGE });
  const s = fakeStripe();
  s.faults.push({ when: (_m, p) => p.endsWith("/confirm"), after: true, err: lost });
  const first = await runBidFeeCharges(deps(admin, s.stripe));
  assertEquals(first.errors.length, 1);
  assertEquals([db.row!.status, db.row!.stripe_payment_intent_id], ["pending", "pi_1"]);
  const second = await runBidFeeCharges(deps(admin, s.stripe));
  assertEquals([second.paid, db.row!.status], [1, "paid"]);
  assertEquals(s.charged(), 1);
  assertEquals(s.calls.filter((c) => c.path.endsWith("/confirm")).length, 1);
});

Deno.test("money: Stripe answers 5xx after it made the PaymentIntent; the next run finds it by metadata and charges it once", async () => {
  const { admin, db } = fakeAdmin({ card: CARD, due: ["p1"], row: CHARGE });
  const s = fakeStripe();
  s.faults.push({ when: (m, p) => m === "POST" && p === "payment_intents", after: true, err: down });
  await runBidFeeCharges(deps(admin, s.stripe));
  assertEquals([db.row!.status, db.row!.attempts, db.row!.stripe_payment_intent_id], ["pending", 1, null]);
  assertEquals(s.charged(), 0);
  const second = await runBidFeeCharges(deps(admin, s.stripe));
  assertEquals(second.paid, 1);
  assertEquals([db.row!.status, db.row!.stripe_payment_intent_id, db.row!.attempts], ["paid", "pi_1", 1]);
  assertEquals(s.pis.size, 1);
  assertEquals(s.charged(), 1);
});

Deno.test("money: a killed run after the PaymentIntent but before it was named, search empty: key N again, the same PaymentIntent", async () => {
  // The row says attempt 1 started and names nothing; Stripe already holds
  // key 1's PaymentIntent (search has not caught up).
  const { admin, db } = fakeAdmin({ card: CARD, row: { ...CHARGE, attempts: 1 } });
  const s = fakeStripe();
  await s.stripe("POST", "payment_intents", { amount: 60_000, metadata: { bid_fee_charge_id: "c9", attempt: "1" } }, { idempotencyKey: "bid-fee:c1:1" });
  assertEquals(await chargeStatement(deps(admin, s.stripe), db.row!), "paid");
  assertEquals(s.calls.filter((c) => c.method === "POST" && c.path === "payment_intents").map((c) => c.key), ["bid-fee:c1:1", "bid-fee:c1:1"]);
  assertEquals([s.pis.size, s.charged(), db.row!.attempts], [1, 1, 1]);
});

Deno.test("money: a pending row with attempts > 0 whose old PaymentIntent already succeeded is marked paid, no new charge", async () => {
  const { admin, db } = fakeAdmin({ card: CARD, row: { ...CHARGE, attempts: 1 } });
  const s = fakeStripe();
  s.pis.set("pi_old", { id: "pi_old", status: "succeeded", amount: 60_000, metadata: { bid_fee_charge_id: "c1", attempt: "1" } });
  assertEquals(await chargeStatement(deps(admin, s.stripe), db.row!), "paid");
  assertEquals(s.calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/search"]);
  assertEquals([db.row!.status, db.row!.stripe_payment_intent_id], ["paid", "pi_old"]);
});

Deno.test("money: a PaymentIntent still processing is read back, never charged again, and card sync leaves it to the cron", async () => {
  const { admin, db } = fakeAdmin({ card: CARD, due: ["p1"], row: CHARGE });
  const s = fakeStripe("processing");
  assertEquals(await chargeStatement(deps(admin, s.stripe), CHARGE), "pending");
  assertEquals([db.row!.status, db.row!.stripe_payment_intent_id], ["pending", "pi_1"]);
  assertEquals(await retryAfterCard(deps(admin, s.stripe), "p1"), "pending");
  await runBidFeeCharges(deps(admin, s.stripe));
  assertEquals(s.pis.size, 1);
  assertEquals(s.calls.filter((c) => c.method === "POST").length, 2); // one create, one confirm
  assertEquals(db.row!.status, "pending");
});

Deno.test("money: card sync during the cron's charge does nothing while the cron's attempt is pending", async () => {
  const { admin, db } = fakeAdmin({ card: CARD, due: ["p1"], row: { ...CHARGE, status: "failed", attempts: 1, last_error: "card_declined" } });
  const s = fakeStripe();
  // The card sync lands between the cron's create and its confirm.
  let synced: unknown = "not run";
  const racing: StripeCall = async (m, p, params, o) => {
    const out = await s.stripe(m, p, params, o);
    if (m === "POST" && p === "payment_intents" && synced === "not run") synced = await retryAfterCard(deps(admin, s.stripe), "p1");
    return out;
  };
  const report = await runBidFeeCharges(deps(admin, racing));
  assertEquals([report.paid, synced], [1, "pending"]);
  assertEquals([s.pis.size, s.charged(), db.row!.attempts], [1, 1, 2]);
});

Deno.test("money: card sync and the cron read the same failed charge: one takes attempt N+1, the other charges nothing", async () => {
  const failed: Row = { ...CHARGE, status: "failed", attempts: 1, stripe_payment_intent_id: "pi_declined" };
  const { admin, db } = fakeAdmin({ card: CARD, row: failed });
  const s = fakeStripe();
  const [a, b] = [await chargeStatement(deps(admin, s.stripe), failed), await chargeStatement(deps(admin, s.stripe), failed)];
  assertEquals([a, b], ["paid", "pending"]);
  assertEquals([s.pis.size, s.charged(), db.row!.attempts], [1, 1, 2]);
});

Deno.test("adding a card retries a no_card charge at once", async () => {
  const { admin, db } = fakeAdmin({ card: CARD, row: { ...CHARGE, status: "no_card" } });
  const s = fakeStripe();
  assertEquals(await retryAfterCard(deps(admin, s.stripe), "p1"), "paid");
  assertEquals([s.charged(), db.row!.status], [1, "paid"]);
});

Deno.test("a paid charge is never charged", async () => {
  const { admin } = fakeAdmin({ card: CARD, row: { ...CHARGE, status: "paid" } });
  const s = fakeStripe();
  assertEquals(await chargeStatement(deps(admin, s.stripe), { ...CHARGE, status: "paid" }), "paid");
  assertEquals(s.calls.length, 0);
});

Deno.test("the run states each due place before this month's cut and charges it", async () => {
  const { admin, rpcs } = fakeAdmin({ card: CARD, due: ["p1"], row: CHARGE });
  const s = fakeStripe();
  const report = await runBidFeeCharges(deps(admin, s.stripe));
  assertEquals([report.places, report.cut, report.paid, report.errors.length], [1, 1, 1, 0]);
  const open = rpcs.find((r) => r.fn === "place_bid_fee_statement_open")!;
  assertEquals(open.args.p_before, "2027-02-01T06:00:00.000Z");
  assertEquals(open.args.p_min_cents, 1000);
});

Deno.test("nothing owed yet (under the minimum): no charge", async () => {
  const { admin } = fakeAdmin({ card: CARD, due: ["p1"], row: null });
  const s = fakeStripe();
  const report = await runBidFeeCharges(deps(admin, s.stripe));
  assertEquals([report.places, report.paid, s.calls.length], [1, 0, 0]);
});

Deno.test("the Payments view: owed = unstated + open; failed or no card is paused", () => {
  const v = bidFeeViewOf({ unstated_cents: 5_000, open: { amount_cents: 60_000, status: "failed", tried_at: null }, card: null });
  assertEquals([v.owed_cents, v.paused, v.card], [65_000, true, null]);
  assertEquals(bidFeeViewOf({ unstated_cents: 0, open: { amount_cents: 60_000, status: "pending" } }).paused, false);
  assertEquals(bidFeeViewOf(null).owed_cents, 0);
});

// MESITA-6766 (money): a fully refunded bid owes Mesita no fee and a partly
// refunded one owes the fee on what the place kept. The sum is SQL's
// (place_bid_fee_owed, run by bid_fee.test.sql); this pins the newest
// definition, so a later migration cannot put refunded rows back in the
// monthly charge without failing here too.
Deno.test("money: the monthly fee sum skips a refunded bid and charges a partly refunded one on what was kept", async () => {
  const dir = new URL("../../../migrations/", import.meta.url);
  const names: string[] = [];
  for await (const e of Deno.readDir(dir)) if (e.isFile && e.name.endsWith(".sql")) names.push(e.name);
  let body = "";
  for (const name of names.sort()) {
    const src = await Deno.readTextFile(new URL(name, dir));
    const at = src.search(/create or replace function public\.place_bid_fee_owed\(/i);
    if (at >= 0) body = src.slice(at, src.indexOf("$function$;", at));
  }
  const sql = body.replace(/\s+/g, " ");
  // Only a paid or partly refunded row owes: refunded, needs_review, failed
  // and every row still opening owe nothing; a lost dispute owes nothing.
  assertEquals(sql.includes("when p.status not in ('paid', 'partly_refunded') or p.dispute_status = 'lost'"), true, sql);
  // A partly refunded row owes its stored fee times what was kept.
  assertEquals(sql.includes("greatest(p.amount_cents - coalesce(p.refunded_cents, 0), 0) / p.amount_cents"), true, sql);
  // The statement and the Payments page both sum that function, nothing else.
  const charge = await Deno.readTextFile(new URL("20270130150000_bid_fee_monthly_charge.sql", dir));
  assertEquals((charge.match(/sum\(public\.place_bid_fee_owed\(w\)\)/g) ?? []).length, 2);
});
