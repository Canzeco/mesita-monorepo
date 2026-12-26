// MESITA-3168 — Premier Refill purchase, the money paths: a pack costs what
// the constants say, card only; only this purchase's own paid session (right
// amount, currency, mode) adds days; a refusal at settle is refunded once in
// TEST and left for Pato in live or when the refund fails; a settled
// purchase is never settled again. Stripe and the database are stubbed.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  parseRefillStart,
  REFILL_PACK_CENTS,
  REFILL_PACK_DAYS,
  refillCheckoutParams,
  refillNotice,
} from "./premier-purchase.ts";
import {
  purchaseLine,
  type RefillPurchase,
  settleRefillPurchase,
} from "./refill-purchase-rows.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import type { AuthedUser } from "../core/auth.ts";
import { startRefill } from "./refill-checkout.ts";

type Result = { data?: unknown; error: { message: string } | null };

/** Table calls pop the next scripted result for `table.op`; RPCs by name. */
function fakeAdmin(script: Record<string, Result[]>) {
  const log: string[] = [];
  const next = (k: string): Result => script[k]?.shift() ?? { data: null, error: null };
  const chain = (k: string) => {
    const c: Record<string, unknown> = {};
    for (const m of ["eq", "in", "lt", "order", "limit", "select"]) c[m] = () => c;
    c.maybeSingle = () => Promise.resolve((log.push(k), next(k)));
    c.then = (res: (r: Result) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve((log.push(k), next(k))).then(res, rej);
    return c;
  };
  const admin = {
    from: (table: string) => ({
      select: () => chain(`${table}.select`),
      update: () => chain(`${table}.update`),
    }),
    rpc: (name: string) => Promise.resolve((log.push(`rpc.${name}`), next(`rpc.${name}`))),
  } as unknown as SupabaseClient;
  return { admin, log };
}

function fakeStripe(answers: Record<string, unknown>) {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path, _params, opts) => {
    const key = `${method} ${path}`;
    calls.push(opts?.idempotencyKey ? `${key} [${opts.idempotencyKey}]` : key);
    const a = answers[key];
    if (a instanceof Error) return Promise.reject(a);
    return Promise.resolve((a ?? {}) as Record<string, unknown>);
  };
  return { stripe, calls };
}

const T0 = Date.parse("2026-11-03T12:00:00Z");

const OPEN: RefillPurchase = {
  id: "u1",
  place_id: "p1",
  tier: 2,
  amount_cents: 15000,
  currency: "usd",
  livemode: false,
  status: "open",
  stripe_checkout_session_id: "cs_1",
  stripe_payment_intent_id: null,
  refusal_code: null,
  ends_at: null,
  created_at: new Date(T0).toISOString(),
};

const PAID_SESSION = {
  metadata: { purchase_id: "u1" },
  payment_status: "paid",
  status: "complete",
  payment_intent: "pi_1",
  amount_total: 15000,
  currency: "usd",
  livemode: false,
};

Deno.test("packs: one year, Premier US$200 (Max kept at US$1,000 but never sold), card only, named with the price", () => {
  assertEquals(REFILL_PACK_DAYS, 365);
  assertEquals(REFILL_PACK_CENTS, { 1: 20000, 2: 100000 });
  const p = refillCheckoutParams({
    customer: "cus_1",
    purchaseId: "u1",
    placeId: "p1",
    consumerId: "c1",
    tier: 1,
    placeName: "Bar",
    returnUrl: "https://mesita.ai/place/x",
    nowSec: 1000,
  }) as Record<string, unknown> & { line_items: Array<{ price_data: { unit_amount: number; currency: string; product_data: { name: string } } }> };
  assertEquals(p.mode, "payment");
  assertEquals(p.payment_method_types, ["card"]);
  assertEquals(p.line_items[0].price_data.unit_amount, 20000);
  assertEquals(p.line_items[0].price_data.product_data.name.includes(" · US$200 for one year"), true);
  assertEquals(p.line_items[0].price_data.currency, "usd");
  assertEquals(p.success_url, "https://mesita.ai/place/x?refill={CHECKOUT_SESSION_ID}");
});

Deno.test("parseRefillStart: tier 1 (Premier) and a Mesita return address; Max is retired (MESITA-6696)", () => {
  const place_id = "00000000-0000-4000-8000-000000000001";
  assertEquals(parseRefillStart({ place_id, tier: 3, return_url: "https://mesita.ai" }).ok, false);
  assertEquals(parseRefillStart({ place_id, tier: 1, return_url: "https://evil.example" }).ok, false);
  assertEquals(parseRefillStart({ place_id, tier: 1, return_url: "https://mesita.ai/p" }).ok, true);
  const max = parseRefillStart({ place_id, tier: 2, return_url: "https://mesita.ai/p" });
  assertEquals(max.ok ? null : max.code, "tier_retired");
});

Deno.test("notice: only when the place already runs at or above the tier", () => {
  const until = "2026-12-03T12:00:00Z";
  assertEquals(refillNotice({ result: "ok", level: 0, name: null, already: false, until }, 1), undefined);
  assertEquals(
    refillNotice({ result: "ok", level: 2, name: null, already: true, until }, 2),
    "This place already has Mesita Max; your Upgrade keeps Mesita Max until Dec 3",
  );
  assertEquals(refillNotice({ result: "refused", code: "paid_higher", level: 2, name: null, already: true, until }, 1), undefined);
});

Deno.test("purchaseLine: one guest line per status", () => {
  const at = "2026-12-03T12:00:00Z";
  assertEquals(purchaseLine({ status: "open", tier: 1, ends_at: null }), "Waiting for payment");
  assertEquals(purchaseLine({ status: "expired", tier: 1, ends_at: null }), "Checkout expired, nothing charged");
  assertEquals(purchaseLine({ status: "paid", tier: 1, ends_at: null }), "Paid — the Upgrade is being added");
  assertEquals(purchaseLine({ status: "granted", tier: 2, ends_at: at }), "Added: Mesita Max until Dec 3");
  assertEquals(purchaseLine({ status: "refunded", tier: 1, ends_at: null }), "Refunded");
  assertEquals(purchaseLine({ status: "refund_needed", tier: 1, ends_at: null }), "Paid — we will refund you");
});

Deno.test("settle: a paid session of this purchase adds the days", async () => {
  const { admin, log } = fakeAdmin({ "rpc.premier_refill_settle": [{ data: { outcome: "granted" }, error: null }] });
  const { stripe, calls } = fakeStripe({ "GET checkout/sessions/cs_1": PAID_SESSION });
  assertEquals(await settleRefillPurchase(admin, stripe, OPEN, T0), "granted");
  assertEquals(calls, ["GET checkout/sessions/cs_1"]);
  assertEquals(log, ["rpc.premier_refill_settle"]);
});

Deno.test("settle: a session with another amount, currency or mode never adds days", async () => {
  for (const wrong of [{ amount_total: 1500 }, { currency: "mxn" }, { livemode: true }, { metadata: { purchase_id: "u2" } }]) {
    const { admin, log } = fakeAdmin({});
    const { stripe } = fakeStripe({ "GET checkout/sessions/cs_1": { ...PAID_SESSION, ...wrong } });
    assertEquals(await settleRefillPurchase(admin, stripe, OPEN, T0), "open");
    assertEquals(log, []);
  }
});

Deno.test("settle (money, MESITA-6187): a mismatched session past the window closes only when Stripe says unpaid, never when paid", async () => {
  const late = Date.parse(OPEN.created_at) + 32 * 60 * 1000;
  const paid = fakeAdmin({});
  const s1 = fakeStripe({ "GET checkout/sessions/cs_1": { ...PAID_SESSION, amount_total: 1500 } });
  assertEquals(await settleRefillPurchase(paid.admin, s1.stripe, OPEN, late), "open");
  assertEquals(paid.log, []);

  const unpaid = fakeAdmin({ "premier_refill_purchases.update": [{ data: [{ id: "u1" }], error: null }] });
  const s2 = fakeStripe({ "GET checkout/sessions/cs_1": { ...PAID_SESSION, amount_total: 1500, payment_status: "unpaid", status: "open" } });
  assertEquals(await settleRefillPurchase(unpaid.admin, s2.stripe, OPEN, late), "expired");
});

Deno.test("settle: an unpaid session waits; an expired one closes the purchase", async () => {
  const pending = fakeAdmin({});
  const s1 = fakeStripe({ "GET checkout/sessions/cs_1": { ...PAID_SESSION, payment_status: "unpaid", status: "open" } });
  assertEquals(await settleRefillPurchase(pending.admin, s1.stripe, OPEN, T0), "open");
  assertEquals(pending.log, []);

  const gone = fakeAdmin({ "premier_refill_purchases.update": [{ data: [{ id: "u1" }], error: null }] });
  const s2 = fakeStripe({ "GET checkout/sessions/cs_1": { ...PAID_SESSION, payment_status: "unpaid", status: "expired" } });
  assertEquals(await settleRefillPurchase(gone.admin, s2.stripe, OPEN, T0), "expired");
  assertEquals(gone.log, ["premier_refill_purchases.update"]);
});

Deno.test("settle: refused in TEST is refunded once, keyed by the purchase; settling again calls nothing", async () => {
  const { admin, log } = fakeAdmin({
    "rpc.premier_refill_settle": [{ data: { outcome: "refused", code: "paid_higher" }, error: null }],
    "premier_refill_purchases.update": [{ data: [{ status: "refunded" }], error: null }],
  });
  const { stripe, calls } = fakeStripe({ "GET checkout/sessions/cs_1": PAID_SESSION, "POST refunds": { id: "re_1" } });
  assertEquals(await settleRefillPurchase(admin, stripe, OPEN, T0), "refunded");
  assertEquals(calls, ["GET checkout/sessions/cs_1", "POST refunds [refill-refund-u1]"]);
  assertEquals(log, ["rpc.premier_refill_settle", "premier_refill_purchases.update"]);

  // The second run reads the purchase as refunded and leaves it.
  const again = fakeStripe({});
  assertEquals(await settleRefillPurchase(admin, again.stripe, { ...OPEN, status: "refunded" }, T0), "refunded");
  assertEquals(again.calls, []);
});

Deno.test("settle: a paid purchase left mid-refund is refunded with the same key", async () => {
  const { admin } = fakeAdmin({
    "rpc.premier_refill_settle": [{ data: { outcome: "refused", replayed: true, code: "paid_higher" }, error: null }],
    "premier_refill_purchases.update": [{ data: [{ status: "refunded" }], error: null }],
  });
  const { stripe, calls } = fakeStripe({ "POST refunds": { id: "re_1" } });
  const paid = { ...OPEN, status: "paid" as const, stripe_payment_intent_id: "pi_1", refusal_code: "paid_higher" };
  assertEquals(await settleRefillPurchase(admin, stripe, paid, T0), "refunded");
  assertEquals(calls, ["POST refunds [refill-refund-u1]"]);
});

Deno.test("settle: refused in live is never refunded by code: refund_needed", async () => {
  const { admin } = fakeAdmin({
    "rpc.premier_refill_settle": [{ data: { outcome: "refused", code: "cap_reached" }, error: null }],
    "premier_refill_purchases.update": [{ data: [{ status: "refund_needed" }], error: null }],
  });
  const { stripe, calls } = fakeStripe({ "GET checkout/sessions/cs_1": { ...PAID_SESSION, livemode: true } });
  assertEquals(await settleRefillPurchase(admin, stripe, { ...OPEN, livemode: true }, T0), "refund_needed");
  assertEquals(calls, ["GET checkout/sessions/cs_1"]);
});

Deno.test("settle: a refund Stripe refuses leaves refund_needed", async () => {
  const { admin } = fakeAdmin({
    "rpc.premier_refill_settle": [{ data: { outcome: "refused", code: "paid_higher" }, error: null }],
    "premier_refill_purchases.update": [{ data: [{ status: "refund_needed" }], error: null }],
  });
  const { stripe } = fakeStripe({ "GET checkout/sessions/cs_1": PAID_SESSION, "POST refunds": new Error("boom") });
  assertEquals(await settleRefillPurchase(admin, stripe, OPEN, T0), "refund_needed");
});

// ── MESITA-5703: the server names the purchase (genesis_premier_plans) ──────
// A small in-memory database: premier_refill_purchases keeps its rows and
// answers the filters startRefill uses; the RPCs answer the place's state
// from `place`; app_config holds the flag. Stripe records every call and
// answers each Checkout session from `sessions`.

type Row = Record<string, unknown> & { id: string; status: string; created_at: string };
type Place = { kind: "new" | "upgrade" | "renew"; refused?: string; proDaysLeft: number; proEnds: string; until: string };

function shop(place: Place, opts: { flag: boolean }) {
  const rows: Row[] = [];
  const rpcs: Array<{ name: string; args: Record<string, unknown> }> = [];
  const applied = new Set<string>(); // the replay keys the settle wrote
  let seq = 0;
  const admin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      await Promise.resolve();
      if (name === "premier_refill_check") {
        const tier = args.p_tier as number;
        if (place.refused && (tier === 1 || place.refused !== "downgrade")) {
          return { data: { result: "refused", code: place.refused, kind: place.kind, level: 2, name: "Bar", already: true, until: place.until }, error: null };
        }
        if (place.kind === "upgrade" && !args.p_upgrade_ok) {
          return { data: { result: "refused", code: "upgrade_needed", kind: "upgrade", level: 1, name: "Bar", already: false, until: place.proEnds }, error: null };
        }
        return { data: { result: "ok", kind: place.kind, level: place.kind === "new" ? 0 : tier, name: "Bar", already: place.kind === "renew", until: place.kind === "upgrade" ? place.proEnds : place.until }, error: null };
      }
      if (name === "premier_upgrade_quote") {
        // The database's formula (MESITA-5677): (Max − Pro) × days left ÷ 365, half up.
        const diff = (args.p_max_cents as number) - (args.p_pro_cents as number);
        return { data: { result: "ok", days_left: place.proDaysLeft, ends_at: place.proEnds, amount_cents: Math.round(diff * place.proDaysLeft / 365) }, error: null };
      }
      if (name === "premier_refill_settle") {
        const row = rows.find((r) => r.id === args.p_purchase_id)!;
        if (row.status === "granted") return { data: { outcome: "granted", replayed: true }, error: null };
        const key = `purchase:${row.id}`;
        const replayed = applied.has(key);
        applied.add(key);
        row.status = "granted";
        row.ends_at = row.kind === "upgrade" ? place.proEnds : place.until;
        return { data: { outcome: "granted", replayed, via: row.kind === "upgrade" ? "premier_upgrade_apply" : "premier_add_days" }, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
    from: (table: string) => {
      const filters: Array<[string, unknown]> = [];
      let insert: Record<string, unknown> | null = null;
      let patch: Record<string, unknown> | null = null;
      const matching = () => rows.filter((r) => filters.every(([k, v]) => r[k] === v));
      const run = async () => {
        await Promise.resolve();
        if (table === "app_config") return { data: { feature_flags: { genesis_premier_plans: opts.flag } }, error: null };
        // MESITA-6375: a charge door needs the Admin › Pricing row.
        if (table === "platform_prices") return { data: { place_create_cents: { default: 1000 }, premier_pro_cents: { default: 9900 }, premier_max_cents: { default: 99900 }, updated_at: "2026-12-08T00:00:00Z", updated_by: "migration" }, error: null };
        if (table !== "premier_refill_purchases") return { data: table === "place_members" ? [] : null, error: null };
        if (insert) {
          const row = { id: `pur-${++seq}`, status: "open", stripe_checkout_session_id: null, created_at: new Date(Date.now() + seq).toISOString(), ...insert } as Row;
          rows.push(row);
          return { data: { id: row.id }, error: null };
        }
        if (patch) {
          const hit = matching();
          for (const r of hit) Object.assign(r, patch);
          return { data: hit.map((r) => ({ id: r.id, status: r.status })), error: null };
        }
        return { data: matching().map((r) => ({ ...r })), error: null };
      };
      const c: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "is", "in", "gt", "lt"]) c[m] = () => c;
      c.eq = (k: string, v: unknown) => (filters.push([k, v]), c);
      c.insert = (row: Record<string, unknown>) => ((insert = row), c);
      c.update = (p: Record<string, unknown>) => ((patch = p), c);
      c.upsert = () => c;
      c.single = run;
      c.maybeSingle = async () => {
        const r = await run();
        return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data };
      };
      c.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => run().then(ok, no);
      return c;
    },
  } as unknown as SupabaseClient;

  const calls: string[] = [];
  const params: Record<string, unknown>[] = [];
  const sessions: Record<string, Record<string, unknown>> = {};
  let cs = 0;
  const stripe: StripeCall = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    await Promise.resolve();
    if (path === "customers") return { id: "cus_1" };
    if (method === "POST" && path === "checkout/sessions") {
      const id = `cs_${++cs}`;
      const p = body as Record<string, unknown> & { metadata: Record<string, string>; line_items: Array<{ price_data: { unit_amount: number } }> };
      params.push(p);
      sessions[id] = {
        id,
        url: `https://checkout.stripe.com/c/pay/${id}`,
        status: "open",
        payment_status: "unpaid",
        metadata: p.metadata,
        amount_total: p.line_items[0].price_data.unit_amount,
        currency: "usd",
        livemode: false,
      };
      return sessions[id];
    }
    if (method === "GET" && path.startsWith("checkout/sessions/")) return sessions[decodeURIComponent(path.split("/")[2])] ?? {};
    return {};
  };
  return { admin, rows, rpcs, applied, stripe, calls, params, sessions };
}

const PLACE_ID = "00000000-0000-4000-8000-0000000000aa";
const GUEST_A = "00000000-0000-4000-8000-00000000c001";
const GUEST_B = "00000000-0000-4000-8000-00000000c002";
const PRO_ENDS = "2027-06-22T12:00:00Z";
const PRO_200: Place = { kind: "upgrade", proDaysLeft: 200, proEnds: PRO_ENDS, until: PRO_ENDS };

async function buy(s: ReturnType<typeof shop>, tier: 1 | 2, who = GUEST_A) {
  const user = { id: who, email: null } as unknown as AuthedUser;
  const res = await startRefill({ admin: s.admin, user }, { placeId: PLACE_ID, tier, returnUrl: "https://mesita.ai/p" }, { stripe: s.stripe, livemode: false });
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

const asPurchase = (r: Row) => r as unknown as RefillPurchase;
const paid = (s: ReturnType<typeof shop>, id: string) => Object.assign(s.sessions[id], { status: "complete", payment_status: "paid", payment_intent: `pi_${id}` });

Deno.test("plans on: a Pro place with 200 days left buying Max pays 49315 cents once and stays Max to the same day", async () => {
  const s = shop(PRO_200, { flag: true });
  const { status, body } = await buy(s, 2);
  assertEquals(status, 200);
  assertEquals(body.url, "https://checkout.stripe.com/c/pay/cs_1");
  assertEquals(body.notice, "Mesita Pro becomes Mesita Max until Jun 22; you pay only the difference");
  const check = s.rpcs.find((r) => r.name === "premier_refill_check")!;
  assertEquals(check.args.p_upgrade_ok, true);
  assertEquals(s.rpcs.find((r) => r.name === "premier_upgrade_quote")!.args, { p_place_id: PLACE_ID, p_pro_cents: 9900, p_max_cents: 99900 });

  const line = (s.params[0] as { line_items: Array<{ price_data: { unit_amount: number; currency: string; product_data: { name: string } } }> }).line_items[0];
  assertEquals(line.price_data.unit_amount, 49315);
  assertEquals(line.price_data.currency, "usd");
  assertEquals(line.price_data.product_data.name, "Upgrade · Mesita Pro to Mesita Max · Shows up highest · US$493.15 until Jun 22 · Bar");
  assertEquals((s.params[0] as { metadata: Record<string, string> }).metadata.purchase_kind, "upgrade");
  assertEquals(s.rows.length, 1);
  assertEquals([s.rows[0].kind, s.rows[0].tier, s.rows[0].days, s.rows[0].amount_cents], ["upgrade", 2, 200, 49315]);

  // Paid: the poll and the cron settle at once, then the poll again.
  paid(s, "cs_1");
  const row = asPurchase({ ...s.rows[0], stripe_checkout_session_id: "cs_1" });
  s.rows[0].stripe_checkout_session_id = "cs_1";
  const [poll, cron] = await Promise.all([
    settleRefillPurchase(s.admin, s.stripe, row, Date.now()),
    settleRefillPurchase(s.admin, s.stripe, row, Date.now()),
  ]);
  assertEquals([poll, cron], ["granted", "granted"]);
  assertEquals([...s.applied], [`purchase:${s.rows[0].id}`]);
  assertEquals(s.rows[0].ends_at, PRO_ENDS, "the end date does not move");
  const before = s.calls.length;
  assertEquals(await settleRefillPurchase(s.admin, s.stripe, asPurchase(s.rows[0]), Date.now()), "granted");
  assertEquals(s.calls.length, before, "a granted purchase calls nothing");
  assertEquals(s.calls.filter((c) => c === "POST refunds"), []);
});

Deno.test("plans on: a session whose amount differs from the stored quote is never settled", async () => {
  const s = shop(PRO_200, { flag: true });
  await buy(s, 2);
  s.rows[0].stripe_checkout_session_id = "cs_1";
  paid(s, "cs_1").amount_total = 99900; // the full Max price, not the quote
  assertEquals(await settleRefillPurchase(s.admin, s.stripe, asPurchase(s.rows[0]), Date.now()), "open");
  assertEquals(s.rpcs.some((r) => r.name === "premier_refill_settle"), false);
  assertEquals(s.applied.size, 0);
});

Deno.test("plans on: renewing a running Pro year charges the full price once, queued after the year", async () => {
  const until = "2028-06-22T12:00:00Z";
  const s = shop({ kind: "renew", proDaysLeft: 200, proEnds: PRO_ENDS, until }, { flag: true });
  const first = await buy(s, 1);
  assertEquals(first.status, 200);
  assertEquals(s.rpcs.some((r) => r.name === "premier_upgrade_quote"), false);
  const line = (s.params[0] as { line_items: Array<{ price_data: { unit_amount: number; product_data: { name: string } } }> }).line_items[0];
  assertEquals(line.price_data.unit_amount, 9900);
  assertEquals(line.price_data.product_data.name, "Another year · Mesita Premier · Shows up higher · US$99 for one more year · Bar");
  assertEquals([s.rows[0].kind, s.rows[0].days, s.rows[0].amount_cents], ["renew", 365, 9900]);

  // A second press while the first Checkout is open answers that Checkout,
  // with every field the first answer carried (MESITA-5893).
  const again = await buy(s, 1);
  assertEquals(again.body, { ...first.body, resumed: true });
  assertEquals(again.body.url, "https://checkout.stripe.com/c/pay/cs_1");
  assertEquals(s.calls.filter((c) => c === "POST checkout/sessions").length, 1);
  assertEquals(s.rows.length, 1);

  s.rows[0].stripe_checkout_session_id = "cs_1";
  paid(s, "cs_1");
  assertEquals(await settleRefillPurchase(s.admin, s.stripe, asPurchase(s.rows[0]), Date.now()), "granted");
  assertEquals(s.rows[0].ends_at, until, "the renewal ends a year after the running one");
});

Deno.test("plans on: Pro for a Max place is refused downgrade before any row or Stripe call", async () => {
  const s = shop({ kind: "renew", refused: "downgrade", proDaysLeft: 0, proEnds: PRO_ENDS, until: PRO_ENDS }, { flag: true });
  const { status, body } = await buy(s, 1);
  assertEquals(status, 200);
  assertEquals(body.code, "downgrade");
  assertEquals(s.rows.length, 0);
  assertEquals(s.calls, []);
});

Deno.test("plans on: another guest's open Checkout for the tier answers in_progress; an expired one clears the way", async () => {
  const s = shop({ kind: "new", proDaysLeft: 0, proEnds: PRO_ENDS, until: "2027-12-04T00:00:00Z" }, { flag: true });
  assertEquals((await buy(s, 2, GUEST_A)).status, 200);
  const other = await buy(s, 2, GUEST_B);
  assertEquals([other.status, other.body.code], [409, "in_progress"]);
  assertEquals(s.rows.length, 1);

  s.sessions.cs_1.status = "expired";
  const next = await buy(s, 2, GUEST_B);
  assertEquals(next.status, 200);
  assertEquals(next.body.url, "https://checkout.stripe.com/c/pay/cs_2");
  assertEquals(s.rows.map((r) => r.status), ["expired", "open"]);
});

Deno.test("plans on (money, MESITA-5893): one open purchase per place across tiers: another guest's Max blocks a Pro renewal", async () => {
  const s = shop({ kind: "renew", proDaysLeft: 200, proEnds: PRO_ENDS, until: "2028-06-22T12:00:00Z" }, { flag: true });
  assertEquals((await buy(s, 2, GUEST_A)).status, 200);
  const other = await buy(s, 1, GUEST_B);
  assertEquals([other.status, other.body.code], [409, "in_progress"]);
  assertEquals(s.rows.length, 1);
  assertEquals(s.calls.filter((c) => c === "POST checkout/sessions").length, 1);
});

Deno.test("plans on (money, MESITA-5893): the same guest's open Checkout for the other plan is closed, never resumed as this one", async () => {
  const s = shop({ kind: "renew", proDaysLeft: 200, proEnds: PRO_ENDS, until: "2028-06-22T12:00:00Z" }, { flag: true });
  const pro = await buy(s, 1, GUEST_A);
  assertEquals(pro.body.url, "https://checkout.stripe.com/c/pay/cs_1");
  s.rows[0].stripe_checkout_session_id = "cs_1";
  const max = await buy(s, 2, GUEST_A);
  assertEquals([max.status, max.body.url, max.body.resumed], [200, "https://checkout.stripe.com/c/pay/cs_2", undefined]);
  assertEquals(s.calls.includes("POST checkout/sessions/cs_1/expire"), true);
  assertEquals(s.rows.map((r) => [r.tier, r.status]), [[1, "expired"], [2, "open"]]);
});

Deno.test("plans on: two starts at once never open two Checkouts for one place and tier", async () => {
  for (const who of [[GUEST_A, GUEST_A], [GUEST_A, GUEST_B]]) {
    const s = shop(PRO_200, { flag: true });
    const answers = await Promise.all(who.map((g) => buy(s, 2, g)));
    const sessions = s.calls.filter((c) => c === "POST checkout/sessions").length;
    assertEquals(sessions <= 1, true, `${sessions} Checkouts`);
    for (const a of answers) {
      assertEquals(a.status === 200 ? typeof a.body.url : a.body.code, a.status === 200 ? "string" : "in_progress");
    }
    assertEquals(s.rows.filter((r) => r.status === "open").length, sessions);
    // Whoever stepped back closed its own row: the next press opens one.
    if (sessions === 0) {
      const retry = await buy(s, 2, who[0]);
      assertEquals(retry.status, 200);
      assertEquals(s.calls.filter((c) => c === "POST checkout/sessions").length, 1);
    }
  }
});

Deno.test("a purchase another start expired while Stripe was slow hands out no url and closes its Checkout", async () => {
  const s = shop(PRO_200, { flag: true });
  const inner = s.stripe;
  s.stripe = async (method, path, body, opts) => {
    const out = await inner(method, path, body, opts);
    if (method === "POST" && path === "checkout/sessions") for (const r of s.rows) r.status = "expired";
    return out;
  };
  const { status, body } = await buy(s, 2);
  assertEquals(status, 502);
  assertEquals(body.url, undefined);
  assertEquals(s.calls.includes("POST checkout/sessions/cs_1/expire"), true);
  assertEquals(s.rows[0].stripe_checkout_session_id, null);
});

Deno.test("plans off: the sale is today's full pack, the check never sells an upgrade", async () => {
  const fresh = shop({ kind: "new", proDaysLeft: 0, proEnds: PRO_ENDS, until: "2027-12-04T00:00:00Z" }, { flag: false });
  assertEquals((await buy(fresh, 2)).status, 200);
  assertEquals("p_upgrade_ok" in fresh.rpcs[0].args, false);
  assertEquals("kind" in fresh.rows[0], false, "the column's default, new");
  assertEquals([fresh.rows[0].days, fresh.rows[0].amount_cents], [365, 99900]);
  assertEquals("purchase_kind" in (fresh.params[0] as { metadata: Record<string, string> }).metadata, false);

  const pro = shop(PRO_200, { flag: false });
  const { body } = await buy(pro, 2);
  assertEquals(body.code, "upgrade_needed");
  assertEquals(pro.calls, []);
  assertEquals(pro.rows.length, 0);
});
