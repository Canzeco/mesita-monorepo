// MESITA-5768 — the partner's commission, a money path. A purchase charged
// with a partner code writes one partner_commissions row of 50% of what
// Stripe charged (half up) and one transfer of that amount in that currency
// to the partner's account, under the key partner-commission-<row id>. Two
// runners at once leave one row and one transfer; no code, no row and no
// transfer; a partner not ready waits for the cron; a failed create's refund
// voids the commission before any transfer; the flag off records nothing.
// The database (partner_commissions with its unique key, partners,
// partner_codes, the two purchase tables, the flag) and Stripe are fakes.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import {
  clampTakeBack,
  type CommissionRow,
  commissionCents,
  fromPlaceCreate,
  isBalanceRefusal,
  fromRefillPurchase,
  purchaseStage,
  refundTakeBackCents,
  reverseKey,
  statusAfter,
  transferIdempotencyKey,
  transferKey,
} from "./commission-rules.ts";
import { factsOfCharge } from "./commission-stripe.ts";
import { commissionStep, takeBackCommission } from "./commission.ts";
import { READY_EMBED, READY_FILTER, syncPartnerCommissions } from "./commission-sweep.ts";
import { type RefillPurchase, settleRefillPurchase } from "../premier/premier-purchase.ts";
import { type PlaceCreateDb, type PlaceCreateRow, type Where } from "../places/place-create-row.ts";
import { refundRow } from "../places/place-create-refunds.ts";

const PARTNER = "00000000-0000-4000-8000-0000000000a1";
const ACCOUNT = "acct_partner1";
const CODE = "MESA2026";
const PURCHASE = "00000000-0000-4000-8000-0000000000b1";
const ROW = "00000000-0000-4000-8000-0000000000c1";

type Partner = { id: string; stripe_account_id: string | null; stripe_livemode: boolean; payouts_ready: boolean; deactivated_at: string | null };
type Purchase = Record<string, unknown> & { id: string; status: string };

/** The foreign keys PostgREST can embed along, as the migrations declare
 *  them (pinned in tests/database/partners_tables.test.sql, MESITA-6819):
 *  partner_commissions_partner_code_fkey (partner_id, code) → partner_codes,
 *  partner_codes_partner_id_fkey (partner_id) → partners. No other path. */
const EMBEDS: Record<string, string[]> = { partner_commissions: ["partner_codes"], partner_codes: ["partners"], partners: [] };

/** PostgREST's answer to a select whose embed follows no foreign key: the
 *  whole read is refused (PGRST200). Null when every embed resolves. */
function embedRefusal(from: string, columns: string): string | null {
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= columns.length; i++) {
    const ch = columns[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if ((ch === "," && depth === 0) || i === columns.length) {
      items.push(columns.slice(start, i).trim());
      start = i + 1;
    }
  }
  for (const item of items) {
    const m = item.match(/^(\w+)(?:!\w+)?\(([\s\S]*)\)$/);
    if (!m) continue;
    if (!(EMBEDS[from] ?? []).includes(m[1])) return `Could not find a relationship between '${from}' and '${m[1]}' in the schema cache`;
    const inner = embedRefusal(m[1], m[2]);
    if (inner) return inner;
  }
  return null;
}

/** The tables as Postgres would answer them: one commission per purchase
 *  (an insert of a second is ignored, as upsert ignoreDuplicates), an UPDATE
 *  applied only while its filters still hold (the lease's or-filter
 *  included), and partner_commission_net / _unnet as the SQL runs them, one
 *  at a time (row locks). Every await yields, so two runners interleave. */
function store(opts: { flag?: boolean; partner?: Partial<Partner>; others?: Partner[]; refills?: Purchase[]; places?: Purchase[] } = {}) {
  const commissions: CommissionRow[] = [];
  const partner: Partner = { id: PARTNER, stripe_account_id: ACCOUNT, stripe_livemode: false, payouts_ready: true, deactivated_at: null, ...opts.partner };
  const others = opts.others ?? [];
  const refills = opts.refills ?? [];
  const places = opts.places ?? [];
  const nettedFrom = new Map<string, Record<string, number>>();
  let flag = opts.flag ?? true;
  let n = 0;
  const fits = (r: Record<string, unknown>, f: Record<string, unknown>) =>
    Object.entries(f).every(([k, v]) => {
      // partner_codes!inner(partners!inner(payouts_ready)), filtered on the
      // code's partner: the commission's partner_id is its code's (the FK).
      if (k === READY_FILTER) return [partner, ...others].find((p) => p.id === r.partner_id)?.payouts_ready === v;
      if (k === "or") {
        // The lease: working_until.is.null,working_until.lt.<iso>
        const cutoff = String(v).split("working_until.lt.")[1];
        return r.working_until == null || String(r.working_until) < cutoff;
      }
      if (k.endsWith(":in")) return (v as unknown[]).includes(r[k.slice(0, -3)]);
      if (k.endsWith(":not")) return r[k.slice(0, -4)] != null;
      if (k.endsWith(":gt") && typeof v === "number") return Number(r[k.slice(0, -3)]) > v;
      if (k.includes(":")) return true; // gte/lt on dates: every row is recent
      return r[k] === v;
    });
  const table = async (op: FakeOp): Promise<FakeResult> => {
    await new Promise((r) => setTimeout(r, 0));
    if (op.table === "app_config") return { data: { feature_flags: { genesis_partners: flag } } };
    if (op.table === "partner_codes") return { data: op.filters.code === CODE ? { partner_id: PARTNER, code: CODE } : null };
    if (op.table === "partners") {
      const p = [partner, ...others].find((x) => x.id === op.filters.id);
      return { data: p ? { ...p } : null };
    }
    const rows = op.table === "premier_refill_purchases" ? refills : op.table === "place_creation_payments" ? places : null;
    if (rows) {
      const hit = rows.filter((r) => fits(r, op.filters));
      return { data: op.single ? hit[0] ?? null : hit };
    }
    if (op.table !== "partner_commissions") return { data: null };
    const refused = op.kind === "select" ? embedRefusal(op.table, op.columns ?? "") : null;
    if (refused) return { data: null, error: { code: "PGRST200", message: refused } };
    if (op.kind === "upsert") {
      const p = op.payload as Partial<CommissionRow>;
      if (!commissions.some((c) => c.purchase_kind === p.purchase_kind && c.purchase_id === p.purchase_id)) {
        commissions.push(<CommissionRow> {
          taken_back_cents: 0,
          reversed_cents: 0,
          owed_back_cents: 0,
          recovered_cents: 0,
          netted_cents: null,
          working_until: null,
          ...p,
          id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
          stripe_transfer_id: null,
          created_at: new Date(Date.now() + n).toISOString(),
        });
      }
      return { data: null };
    }
    const hit = commissions.filter((c) => fits(c as unknown as Record<string, unknown>, op.filters));
    if (op.kind === "update") {
      for (const c of hit) {
        Object.assign(c, op.payload);
        checkRow(c);
      }
      return { data: hit.map((c) => ({ ...c })) };
    }
    return { data: op.single ? (hit[0] ? { ...hit[0] } : null) : hit.map((c) => ({ ...c })) };
  };
  /** partner_commissions_clawback_chk, as Postgres would refuse it. */
  const checkRow = (c: CommissionRow) => {
    assert(c.taken_back_cents >= 0 && c.taken_back_cents <= c.commission_cents, `taken_back ${c.taken_back_cents}`);
    assert(c.reversed_cents + c.owed_back_cents <= c.taken_back_cents, `reversed+owed ${c.reversed_cents}+${c.owed_back_cents} > ${c.taken_back_cents}`);
    assert(c.recovered_cents >= 0 && c.recovered_cents <= c.owed_back_cents, `recovered ${c.recovered_cents}`);
    assert(c.netted_cents === null || (c.netted_cents >= 0 && c.netted_cents <= c.commission_cents), `netted ${c.netted_cents}`);
    assert(c.status !== "transferred" || c.stripe_transfer_id !== null || c.netted_cents === c.commission_cents, "transferred without a transfer");
  };
  const rpc = async (name: string, args: Record<string, unknown>): Promise<FakeResult> => {
    await new Promise((r) => setTimeout(r, 0));
    if (name === "partner_commissions_missing") {
      // The SQL: coded purchases of this mode in a state that owes a row,
      // with none (anti-join), newest first, then the limit.
      const has = (kind: string, id: string) => commissions.some((c) => c.purchase_kind === kind && c.purchase_id === id);
      const out = [
        ...refills.filter((r) => r.partner_code && r.livemode === args.p_livemode && r.status === "granted" && !has("premier", r.id))
          .map((r) => ({ kind: "premier", id: r.id, partner_code: r.partner_code, livemode: r.livemode, payment_intent_id: r.stripe_payment_intent_id ?? null, charge_id: null, status: r.status, plan_status: null, created_at: String(r.created_at ?? "") })),
        ...places.filter((r) => r.partner_code && r.livemode === args.p_livemode && ["paid", "creating", "created"].includes(r.status) && !has("place_create", r.id))
          .map((r) => ({ kind: "place_create", id: r.id, partner_code: r.partner_code, livemode: r.livemode, payment_intent_id: r.payment_intent_id ?? null, charge_id: r.stripe_charge_id ?? null, status: r.status, plan_status: r.plan_status ?? null, created_at: String(r.created_at ?? "") })),
      ].sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { data: out.slice(0, Number(args.p_limit)) };
    }
    if (name === "partner_commission_take_backs_open") {
      const out = commissions
        .filter((c) => c.livemode === args.p_livemode && c.taken_back_cents > c.reversed_cents + c.owed_back_cents && c.status !== "pending" && c.status !== "void")
        .sort((a, b) => String((a as { updated_at?: string }).updated_at ?? "").localeCompare(String((b as { updated_at?: string }).updated_at ?? "")));
      return { data: out.slice(0, Number(args.p_limit)).map((c) => ({ ...c })) };
    }
    const id = String(args.p_commission);
    const r = commissions.find((c) => c.id === id);
    if (name === "partner_commission_net") {
      if (!r) return { error: { message: "not found" } };
      if (r.netted_cents !== null) return { data: r.netted_cents };
      if (r.status !== "pending") return { data: 0 };
      let left = r.commission_cents;
      let total = 0;
      const from: Record<string, number> = {};
      const debts = commissions
        .filter((c) => c.partner_id === r.partner_id && c.livemode === r.livemode && c.currency === r.currency && c.id !== r.id && c.owed_back_cents > c.recovered_cents)
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      for (const d of debts) {
        if (left <= 0) break;
        const take = Math.min(left, d.owed_back_cents - d.recovered_cents);
        d.recovered_cents += take;
        d.status = statusAfter(d);
        from[d.id] = take;
        total += take;
        left -= take;
      }
      r.netted_cents = total;
      nettedFrom.set(r.id, from);
      checkRow(r);
      return { data: total };
    }
    if (name === "partner_commission_unnet") {
      if (!r || r.status !== "pending" || r.netted_cents === null) return { data: 0 };
      for (const [debt, cents] of Object.entries(nettedFrom.get(r.id) ?? {})) {
        const d = commissions.find((c) => c.id === debt)!;
        d.recovered_cents -= Math.min(cents, d.recovered_cents);
        d.status = statusAfter(d);
      }
      const was = r.netted_cents;
      r.netted_cents = null;
      nettedFrom.delete(r.id);
      return { data: was };
    }
    return { data: { outcome: "granted" } };
  };
  return { commissions, partner, refills, places, fake: fakeAdmin({ table, rpc }), setFlag: (v: boolean) => (flag = v) };
}

/** Stripe for these calls: a succeeded PaymentIntent (or charge) of
 *  `charged` in `currency`; one transfer per idempotency key (a second POST
 *  under the same key answers the first transfer), listed by transfer_group;
 *  transfer reversals, one per key, counted in the transfer's
 *  amount_reversed. `refuse`: every transfer POST fails as Stripe would for
 *  a balance short; `refuseReversal`: every reversal fails as Stripe does
 *  when the partner's balance does not cover it. */
function fakeStripe(
  opts: {
    charged: number;
    currency?: string;
    refuse?: boolean;
    refuseReversal?: boolean;
    settle?: { currency: string; rate: number };
    refunded?: number;
    /** Transfers to this account fail as Stripe refuses one, and the
     *  refusal is kept under its idempotency key (Stripe saves the answer
     *  of a request that started executing). */
    refuseDestination?: string;
  } = { charged: 89910 },
) {
  const calls: Array<{ method: string; path: string; params?: Record<string, unknown>; key?: string }> = [];
  const byKey = new Map<string, Record<string, unknown>>();
  const keyParams = new Map<string, string>();
  const savedErrors = new Map<string, StripeError>();
  const transfers: Array<Record<string, unknown>> = [];
  const reversals: Array<{ transfer: string; amount: number; key: string }> = [];
  const currency = opts.currency ?? "usd";
  // The charge with its balance transaction expanded: what Mesita's balance
  // received, in the currency the charge settled in.
  const charge = (id: string) => ({
    id,
    paid: true,
    status: "succeeded",
    amount: opts.charged,
    amount_captured: opts.charged,
    amount_refunded: opts.refunded ?? 0,
    refunded: (opts.refunded ?? 0) >= opts.charged,
    currency,
    balance_transaction: {
      amount: Math.round(opts.charged * (opts.settle?.rate ?? 1)),
      currency: opts.settle?.currency ?? currency,
    },
  });
  const stripe: StripeCall = async (method, path, params, o) => {
    calls.push({ method, path, params, key: o?.idempotencyKey });
    await new Promise((r) => setTimeout(r, 0));
    if (method === "GET" && path.startsWith("payment_intents/")) {
      return { id: path.split("/")[1], status: "succeeded", latest_charge: charge("ch_paid"), amount_received: opts.charged, currency };
    }
    if (method === "GET" && path.startsWith("charges/")) return charge(path.split("/")[1]);
    if (method === "GET" && path === "transfers") {
      return { data: transfers.filter((t) => t.transfer_group === params?.transfer_group) };
    }
    const one = path.match(/^transfers\/([^/]+)(\/reversals)?$/);
    if (one) {
      const t = transfers.find((x) => x.id === decodeURIComponent(one[1]));
      if (!t) throw new StripeError(path, "invalid_request_error", "resource_missing", 404, "No such transfer");
      if (method === "GET" && !one[2]) return { ...t };
      if (method === "POST" && one[2]) {
        const key = o?.idempotencyKey ?? "";
        const known = byKey.get(key);
        if (known) return known;
        if (opts.refuseReversal) {
          throw new StripeError(path, "invalid_request_error", "balance_insufficient", 400, "Insufficient funds in the destination account");
        }
        const amount = Number(params?.amount);
        const left = Number(t.amount) - Number(t.amount_reversed ?? 0);
        if (amount > left) throw new StripeError(path, "invalid_request_error", "parameter_invalid_integer", 400, "Amount exceeds the transfer");
        t.amount_reversed = Number(t.amount_reversed ?? 0) + amount;
        const rev = { id: `trr_${reversals.length + 1}`, amount, transfer: t.id };
        reversals.push({ transfer: String(t.id), amount, key });
        byKey.set(key, rev);
        return rev;
      }
    }
    if (method === "POST" && path === "transfers") {
      if (opts.refuse) throw new StripeError("transfers", "invalid_request_error", "balance_insufficient", 400, "Insufficient funds");
      const key = o?.idempotencyKey ?? "";
      // Stripe: the same key with other parameters is refused for 24 h.
      const sent = keyParams.get(key);
      if (sent !== undefined && sent !== JSON.stringify(params)) {
        throw new StripeError("transfers", "idempotency_error", "", 400, "Keys for idempotent requests can only be used with the same parameters they were first used with.");
      }
      keyParams.set(key, JSON.stringify(params));
      const saved = savedErrors.get(key);
      if (saved) throw saved;
      if (opts.refuseDestination && params?.destination === opts.refuseDestination) {
        const err = new StripeError("transfers", "invalid_request_error", "account_invalid", 400, "The destination account cannot receive transfers.");
        savedErrors.set(key, err);
        throw err;
      }
      const known = byKey.get(key);
      if (known) return known;
      const t = { id: `tr_${transfers.length + 1}`, amount_reversed: 0, ...params };
      // The POST lands at Stripe before it answers: a racing GET sees it.
      transfers.push(t);
      byKey.set(key, t);
      return t;
    }
    throw new Error(`unexpected ${method} ${path}`);
  };
  return {
    stripe,
    calls,
    transfers,
    reversals,
    setRefuse: (v: boolean) => (opts.refuse = v),
    setRefuseReversal: (v: boolean) => (opts.refuseReversal = v),
    setRefunded: (v: number) => (opts.refunded = v),
  };
}

const premier = (over: Partial<Purchase> = {}): Purchase => ({
  id: PURCHASE,
  partner_code: CODE,
  livemode: false,
  stripe_payment_intent_id: "pi_1",
  status: "granted",
  ...over,
});

const placeRow = (over: Partial<Purchase> = {}): Purchase => ({
  id: ROW,
  partner_code: CODE,
  livemode: false,
  payment_intent_id: "pi_2",
  stripe_charge_id: "ch_place",
  status: "paid",
  ...over,
});

// ── The numbers ────────────────────────────────────────────────────────────

Deno.test("commission: 50% of what was paid, rounded half up, to the cent", () => {
  assertEquals(commissionCents(89910), 44955); // 44955.0
  assertEquals(commissionCents(900), 450);
  assertEquals(commissionCents(900000), 450000); // MX$9,000 → MX$4,500
  assertEquals(commissionCents(5), 3); // 2.5 → 3
  assertEquals(commissionCents(0), 0);
  assertEquals(transferKey("abc"), "partner-commission-abc");
});

Deno.test("commission (money, MESITA-6902): the add earns too: 50% of the whole charge, the place's line and the Premier line; the gross, so Stripe's fee is Mesita's", () => {
  const charge = (amount: number, refunded = 0) => ({
    id: "ch_1",
    paid: true,
    status: "succeeded",
    amount,
    amount_refunded: refunded,
    balance_transaction: { amount, fee: 332, currency: "usd" },
  });
  const earns = (amount: number, refunded = 0) => commissionCents(factsOfCharge(charge(amount, refunded)).amountCents);
  // The add alone with a code: US$50 less 20% charges US$40, the referrer earns US$20.
  assertEquals(earns(4000), 2000);
  // Premier alone with a code: US$160 charged, US$80 earned.
  assertEquals(earns(16000), 8000);
  // The add with Premier and a code: US$200 charged, US$100 earned.
  assertEquals(earns(20000), 10000);
  // The plan's part refunded (it could not start): 50% of the US$40 kept.
  assertEquals(earns(20000, 16000), 2000);
  // All of it refunded: nothing.
  assertEquals(earns(20000, 20000), 0);
});

Deno.test("commission (money, MESITA-6902): a coded add charged 4000 writes 2000 and transfers 2000; the same add with no code writes nothing and makes no Stripe call", async () => {
  const s = store();
  const st = fakeStripe({ charged: 4000, currency: "usd" });
  const row = placeRow({ status: "created", plan_status: "none", place_amount_cents: 4000, plan_amount_cents: 0, amount_cents: 4000 });
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(row as never));
  const c = s.commissions[0];
  assertEquals([s.commissions.length, c.purchase_kind, c.amount_paid_cents, c.commission_cents, c.currency, c.status], [1, "place_create", 4000, 2000, "usd", "transferred"]);
  assertEquals(st.transfers.map((t) => [t.amount, t.currency, t.destination]), [[2000, "usd", ACCOUNT]]);

  const none = store();
  const st2 = fakeStripe({ charged: 5000, currency: "usd" });
  assertEquals(await commissionStep(none.fake.client, st2.stripe, fromPlaceCreate({ ...row, partner_code: null } as never)), null);
  assertEquals([none.commissions.length, st2.calls.length, none.fake.ops.filter((o) => o.table === "partner_commissions").length], [0, 0, 0]);
});

Deno.test("commission: when each purchase is due, waits or is void", () => {
  assertEquals(purchaseStage("premier", "granted"), "due");
  assertEquals(purchaseStage("premier", "paid"), "wait");
  for (const s of ["refunded", "refund_needed", "disputed", "expired"]) assertEquals(purchaseStage("premier", s), "void");
  assertEquals(purchaseStage("place_create", "created"), "due");
  for (const plan of ["none", "granted", "refunded"]) assertEquals(purchaseStage("place_create", "created", plan), "due");
  for (const plan of ["pending", "refund_pending"]) assertEquals(purchaseStage("place_create", "created", plan), "wait");
  assertEquals(purchaseStage("place_create", "created", "disputed"), "void");
  for (const s of ["paid", "creating", "open"]) assertEquals(purchaseStage("place_create", s), "wait");
  for (const s of ["refund_pending", "refunded", "disputed", "expired"]) assertEquals(purchaseStage("place_create", s), "void");
});

// ── Money ──────────────────────────────────────────────────────────────────

Deno.test("commission: a purchase charged 89910 with a code writes 44955 and transfers 44955 in its currency, linked to the charge", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910, currency: "mxn" });
  const row = await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions.length, 1);
  const c = s.commissions[0];
  assertEquals([c.amount_paid_cents, c.commission_cents, c.currency, c.status, c.partner_id, c.code], [89910, 44955, "mxn", "transferred", PARTNER, CODE]);
  assertEquals(c.stripe_charge_id, "ch_paid");
  assertEquals(row?.stripe_transfer_id, "tr_1");
  assertEquals(st.transfers.length, 1);
  const t = st.transfers[0];
  assertEquals([t.amount, t.currency, t.destination, t.source_transaction, t.transfer_group], [44955, "mxn", ACCOUNT, "ch_paid", transferKey(c.id)]);
  assertEquals((t.metadata as Record<string, string>).commission_id, c.id);
  const post = st.calls.find((x) => x.method === "POST");
  assertEquals(post?.key, transferIdempotencyKey(c.id, ACCOUNT, 44955));
  assertEquals(post?.key, `partner-commission-${c.id}-${ACCOUNT}-44955`);
});

Deno.test("commission: charged 900 writes 450", async () => {
  const s = store();
  const st = fakeStripe({ charged: 900 });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions[0].commission_cents, 450);
  assertEquals(st.transfers[0].amount, 450);
});

Deno.test("commission: settle twice, and the poll racing the cron, leave one commission and one transfer under one key", async () => {
  const s = store({ refills: [premier()] });
  const st = fakeStripe({ charged: 89910 });
  const p = fromRefillPurchase(premier() as never);
  await Promise.all([
    commissionStep(s.fake.client, st.stripe, p),
    commissionStep(s.fake.client, st.stripe, p),
    syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 }),
  ]);
  await commissionStep(s.fake.client, st.stripe, p); // a late replay
  assertEquals(s.commissions.length, 1);
  assertEquals(s.commissions[0].status, "transferred");
  assertEquals(st.transfers.length, 1);
  const keys = new Set(st.calls.filter((x) => x.method === "POST").map((x) => x.key));
  assertEquals([...keys], [transferIdempotencyKey(s.commissions[0].id, ACCOUNT, 44955)]);
});

Deno.test("commission: settleRefillPurchase granting a coded purchase records and transfers once", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910 });
  const purchase = { ...premier({ status: "paid" }), place_id: "p", tier: 2, amount_cents: 89910, currency: "usd", stripe_checkout_session_id: "cs_1", refusal_code: null, ends_at: null, created_at: new Date().toISOString() } as unknown as RefillPurchase;
  assertEquals(await settleRefillPurchase(s.fake.client, st.stripe, purchase, Date.now()), "granted");
  assertEquals(await settleRefillPurchase(s.fake.client, st.stripe, purchase, Date.now()), "granted");
  assertEquals(s.commissions.length, 1);
  assertEquals(s.commissions[0].commission_cents, 44955);
  assertEquals(st.transfers.length, 1);
});

Deno.test("commission: a purchase with no code writes nothing and makes no Stripe call", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910 });
  assertEquals(await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier({ partner_code: null }) as never)), null);
  const purchase = { ...premier({ status: "paid", partner_code: null }), place_id: "p", tier: 2, amount_cents: 99900, currency: "usd", stripe_checkout_session_id: "cs_1", refusal_code: null, ends_at: null, created_at: new Date().toISOString() } as unknown as RefillPurchase;
  assertEquals(await settleRefillPurchase(s.fake.client, st.stripe, purchase, Date.now()), "granted");
  assertEquals(s.commissions.length, 0);
  assertEquals(st.calls.length, 0);
  assertEquals(s.fake.ops.filter((o) => o.table === "partner_commissions").length, 0);
});

Deno.test("commission: a partner with no ready account stays pending, and the cron transfers it once the account is ready", async () => {
  const s = store({ partner: { payouts_ready: false }, refills: [premier()] });
  const st = fakeStripe({ charged: 89910 });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions[0].status, "pending");
  assertEquals(st.transfers.length, 0);

  const waiting = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals((waiting as { waiting: number }).waiting, 1);
  assertEquals(s.commissions[0].status, "pending");

  s.partner.payouts_ready = true;
  const after = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals((after as { transferred: number }).transferred, 1);
  assertEquals(s.commissions[0].status, "transferred");
  assertEquals(st.transfers.length, 1);
  assertEquals(st.transfers[0].amount, 44955);
});

Deno.test("commission: a transfer Stripe refuses stays pending and the cron retries it", async () => {
  const s = store({ refills: [premier()] });
  const st = fakeStripe({ charged: 900, refuse: true });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions[0].status, "pending");
  st.setRefuse(false);
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(s.commissions[0].status, "transferred");
  assertEquals(st.transfers.length, 1);
});

Deno.test("commission: a transfer made but never written is found by its group, not made twice", async () => {
  const s = store({ refills: [premier()] });
  const st = fakeStripe({ charged: 900 });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  const c = s.commissions[0];
  // The row write was lost; Stripe's key window has passed (a new key would
  // make a second transfer if it were asked).
  Object.assign(c, { status: "pending", stripe_transfer_id: null });
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(c.status, "transferred");
  assertEquals(c.stripe_transfer_id, "tr_1");
  assertEquals(st.transfers.length, 1);
  assertEquals(st.calls.filter((x) => x.method === "POST").length, 1);
});

Deno.test("commission: a place-creation payment refunded because the create failed voids its commission, no transfer", async () => {
  const paid = placeRow({ status: "paid" });
  const s = store({ places: [paid] });
  const st = fakeStripe({ charged: 90 });
  // Paid: recorded, not transferred (the place does not exist yet).
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(paid as never));
  assertEquals(s.commissions.length, 1);
  assertEquals([s.commissions[0].status, s.commissions[0].commission_cents], ["pending", 45]);

  // The create failed: refundRow voids the commission before it refunds.
  const rows = new Map<string, PlaceCreateRow>([[ROW, { ...paid, status: "refund_pending", refund_attempts: 0, refund_reason: "create_failed" } as unknown as PlaceCreateRow]]);
  const db = {
    get: (id: string) => Promise.resolve(rows.get(id) ?? null),
    move: (id: string, where: Where, patch: Partial<PlaceCreateRow>) => {
      const r = rows.get(id);
      if (!r || r.status !== where.status) return Promise.resolve(null);
      Object.assign(r, patch);
      return Promise.resolve({ ...r });
    },
    partnerCommission: async (stripe: StripeCall, row: PlaceCreateRow) => {
      paid.status = row.status;
      await commissionStep(s.fake.client, stripe, fromPlaceCreate(row));
    },
  } as unknown as PlaceCreateDb;
  const refundStripe: StripeCall = async (method, path, params, o) => {
    if (method === "POST" && path === "refunds") return { id: "re_1" };
    return await st.stripe(method, path, params, o);
  };
  const after = await refundRow(db, refundStripe, rows.get(ROW)!);
  assertEquals(after.status, "refunded");
  assertEquals(s.commissions[0].status, "void");
  assertEquals(st.transfers.length, 0);

  // The cron leaves it void.
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(s.commissions[0].status, "void");
  assertEquals(st.transfers.length, 0);
});

Deno.test("commission: a created place transfers its commission", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910 });
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(placeRow({ status: "created" }) as never));
  assertEquals(s.commissions[0].status, "transferred");
  assertEquals(st.transfers[0].amount, 44955);
});

Deno.test("commission: a USD charge that settled in MXN transfers 50% of the MXN it put in the balance, in MXN", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910, currency: "usd", settle: { currency: "mxn", rate: 17.5 } });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  const c = s.commissions[0];
  // 89910 × 17.5 = 1573425; 50% = 786712.5 → 786713.
  assertEquals([c.amount_paid_cents, c.commission_cents, c.currency, c.status], [1573425, 786713, "mxn", "transferred"]);
  assertEquals([st.transfers[0].amount, st.transfers[0].currency], [786713, "mxn"]);
});

Deno.test("commission: a place paid with its plan waits while the plan starts, and a plan refunded leaves 50% of the place alone", async () => {
  const row = placeRow({ status: "created", plan_status: "pending" });
  const s = store({ places: [row] });
  const st = fakeStripe({ charged: 90810 }); // place 900 + plan 89910
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(row as never));
  assertEquals([s.commissions[0].status, s.commissions[0].commission_cents], ["pending", 45405]);
  assertEquals(st.transfers.length, 0);

  // The plan could not start: its 89910 went back to the payer.
  row.plan_status = "refunded";
  st.setRefunded(89910);
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  const c = s.commissions[0];
  assertEquals([c.status, c.amount_paid_cents, c.commission_cents], ["transferred", 900, 450]);
  assertEquals(st.transfers.length, 1);
  assertEquals(st.transfers[0].amount, 450);
});

Deno.test("commission: the cron records a coded purchase a settle path missed", async () => {
  const s = store({ refills: [premier()], places: [placeRow({ status: "created", id: "00000000-0000-4000-8000-0000000000c2" })] });
  const st = fakeStripe({ charged: 900 });
  const counts = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals((counts as { recorded: number }).recorded, 2);
  assertEquals(s.commissions.length, 2);
  assert(s.commissions.every((c) => c.status === "transferred"));
  assertEquals(st.transfers.length, 2);
});

Deno.test("commission: flag off, nothing is recorded even for a row that carries a code", async () => {
  const s = store({ flag: false, refills: [premier()] });
  const st = fakeStripe({ charged: 89910 });
  assertEquals(await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never)), null);
  const counts = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals([counts.skipped, counts.recorded, counts.transferred], ["flag_off", 0, 0]);
  assertEquals(s.commissions.length, 0);
  assertEquals(st.calls.length, 0);
});

Deno.test("commission: a partner who left, or whose account is from the other Stripe mode, is not paid", async () => {
  for (const partner of [{ deactivated_at: "2026-12-05T00:00:00Z" }, { stripe_livemode: true }, { stripe_account_id: null }]) {
    const s = store({ partner });
    const st = fakeStripe({ charged: 900 });
    await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
    assertEquals(s.commissions[0].status, "pending");
    assertEquals(st.transfers.length, 0);
  }
});

// ── Taking it back (MESITA-5786) ───────────────────────────────────────────

/** A transferred commission of 44955 on a premier purchase charged 89910. */
async function transferredRow(opts: { refuseReversal?: boolean } = {}) {
  const s = store({ refills: [premier()] });
  const st = fakeStripe({ charged: 89910, refuseReversal: opts.refuseReversal });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals([s.commissions[0].status, s.commissions[0].commission_cents, st.transfers.length], ["transferred", 44955, 1]);
  return { s, st, c: s.commissions[0] };
}

Deno.test("take back: the numbers — 50% of the refunded part, half up; all of it for a whole refund", () => {
  const row = { amount_paid_cents: 89910, commission_cents: 44955 };
  assertEquals(refundTakeBackCents(row, 0), 44955);
  assertEquals(refundTakeBackCents(row, 44955), 22478); // 44955 × 50% = 22477.5 → 22478
  assertEquals(refundTakeBackCents(row, 89910), 0);
  assertEquals(refundTakeBackCents({ amount_paid_cents: 90000, commission_cents: 45000 }, 45000), 22500);
  assertEquals(reverseKey("abc", 44955), "partner-commission-reverse-abc-44955");
  const base = { status: "transferred" as const, commission_cents: 100, taken_back_cents: 100, reversed_cents: 60, owed_back_cents: 0, recovered_cents: 0 };
  assertEquals(statusAfter(base), "transferred"); // 40 not settled yet
  assertEquals(statusAfter({ ...base, reversed_cents: 100 }), "reversed");
  assertEquals(statusAfter({ ...base, owed_back_cents: 40 }), "owed_back");
  assertEquals(statusAfter({ ...base, owed_back_cents: 40, recovered_cents: 40 }), "reversed");
  assertEquals(statusAfter({ ...base, taken_back_cents: 60 }), "transferred");
});

Deno.test("take back: a full refund of a transferred 44955 makes one reversal of 44955 and the row reads reversed; the same event twice makes one", async () => {
  const { s, st, c } = await transferredRow();
  st.setRefunded(89910);
  const first = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  const again = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(first, { outcome: "reversed", commission_id: c.id, taken_back_cents: 44955 });
  assertEquals(again.outcome, "reversed");
  assertEquals(st.reversals.length, 1);
  assertEquals([st.reversals[0].amount, st.reversals[0].transfer, st.reversals[0].key], [44955, "tr_1", reverseKey(c.id, 44955)]);
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents, c.owed_back_cents], ["reversed", 44955, 44955, 0]);
  assert(c.working_until === null, "the lease is handed back");
});

Deno.test("take back: deliveries at once (Stripe's event, its twin, and the dispute) make one reversal", async () => {
  const { s, st, c } = await transferredRow();
  st.setRefunded(89910);
  const runs = await Promise.allSettled([
    takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund"),
    takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund"),
    takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "dispute"),
  ]);
  // A runner that found the row held is told so (the event answers 5xx and
  // Stripe delivers it again); its retry changes nothing.
  for (const r of runs) if (r.status === "rejected") assert(String(r.reason).includes("commission_busy"), String(r.reason));
  await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(st.reversals.length, 1);
  assertEquals(st.reversals[0].amount, 44955);
  assertEquals([c.status, c.reversed_cents, c.owed_back_cents], ["reversed", 44955, 0]);
});

Deno.test("take back: a reversal Stripe refuses for the partner's balance leaves owed_back 44955; the next commission of 50000 transfers 5045 and the debt reads recovered", async () => {
  const { s, st, c } = await transferredRow({ refuseReversal: true });
  st.setRefunded(89910);
  const out = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(out.outcome, "owed_back");
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents, c.owed_back_cents, c.recovered_cents], ["owed_back", 44955, 0, 44955, 0]);
  assertEquals(st.reversals.length, 0);

  // The partner's next purchase: charged 100000, commission 50000.
  const NEXT = "00000000-0000-4000-8000-0000000000b2";
  s.refills.push(premier({ id: NEXT, stripe_payment_intent_id: "pi_next" }));
  const st2 = fakeStripe({ charged: 100000 });
  await commissionStep(s.fake.client, st2.stripe, fromRefillPurchase(premier({ id: NEXT, stripe_payment_intent_id: "pi_next" }) as never));
  const next = s.commissions.find((x) => x.purchase_id === NEXT)!;
  assertEquals([next.status, next.commission_cents, next.netted_cents], ["transferred", 50000, 44955]);
  assertEquals(st2.transfers.length, 1);
  assertEquals(st2.transfers[0].amount, 5045);
  assertEquals([c.status, c.recovered_cents], ["reversed", 44955]);
});

Deno.test("take back: a debt larger than the next commission takes it whole (transferred for zero, no transfer), the rest waits for the one after; never a negative transfer", async () => {
  const { s, st, c } = await transferredRow({ refuseReversal: true });
  st.setRefunded(89910);
  await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(c.owed_back_cents, 44955);

  const small = "00000000-0000-4000-8000-0000000000b3";
  s.refills.push(premier({ id: small }));
  const st2 = fakeStripe({ charged: 30000 }); // commission 15000
  await commissionStep(s.fake.client, st2.stripe, fromRefillPurchase(premier({ id: small }) as never));
  const a = s.commissions.find((x) => x.purchase_id === small)!;
  assertEquals([a.status, a.commission_cents, a.netted_cents, a.stripe_transfer_id], ["transferred", 15000, 15000, null]);
  assertEquals(st2.transfers.length, 0);
  assertEquals([c.status, c.recovered_cents], ["owed_back", 15000]);

  const big = "00000000-0000-4000-8000-0000000000b4";
  s.refills.push(premier({ id: big }));
  const st3 = fakeStripe({ charged: 100000 }); // commission 50000
  await commissionStep(s.fake.client, st3.stripe, fromRefillPurchase(premier({ id: big }) as never));
  const b = s.commissions.find((x) => x.purchase_id === big)!;
  assertEquals([b.netted_cents, st3.transfers[0].amount], [29955, 50000 - 29955]);
  assertEquals([c.status, c.recovered_cents], ["reversed", 44955]);
});

Deno.test("take back: two of the partner's commissions transferring at once recover one debt once", async () => {
  const first = await transferredRow({ refuseReversal: true });
  const { s, c } = first;
  first.st.setRefunded(89910);
  await takeBackCommission(s.fake.client, first.st.stripe, "premier", PURCHASE, "refund");
  const ids = ["00000000-0000-4000-8000-0000000000b5", "00000000-0000-4000-8000-0000000000b6"];
  for (const id of ids) s.refills.push(premier({ id }));
  const st = fakeStripe({ charged: 100000 });
  await Promise.all(ids.map((id) => commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier({ id }) as never))));
  const rows = ids.map((id) => s.commissions.find((x) => x.purchase_id === id)!);
  assertEquals(rows.reduce((t, r) => t + (r.netted_cents ?? 0), 0), 44955);
  assertEquals(c.recovered_cents, 44955);
  assertEquals(st.transfers.reduce((t, x) => t + Number(x.amount), 0), 100000 - 44955);
});

Deno.test("take back: a refund of half the payment takes back half the commission, to the cent; the rest refunded later takes the rest", async () => {
  const { s, st, c } = await transferredRow();
  st.setRefunded(44955);
  const out = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(out, { outcome: "transferred", commission_id: c.id, taken_back_cents: 22478 });
  assertEquals(st.reversals.map((r) => r.amount), [22478]);
  assertEquals([c.status, c.reversed_cents, c.owed_back_cents], ["transferred", 22478, 0]);

  st.setRefunded(89910);
  await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(st.reversals.map((r) => r.amount), [22478, 22477]);
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents], ["reversed", 44955, 44955]);
});

Deno.test("take back: a dispute on a commission still pending voids it and it is never sent", async () => {
  const s = store({ partner: { payouts_ready: false }, refills: [premier()] });
  const st = fakeStripe({ charged: 89910 });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions[0].status, "pending");
  const out = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "dispute");
  assertEquals(out.outcome, "void");
  s.partner.payouts_ready = true;
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(s.commissions[0].status, "void");
  assertEquals(st.transfers.length, 0);
});

Deno.test("take back: a purchase with no commission row answers none and makes no Stripe call", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910 });
  assertEquals(await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "dispute"), { outcome: "none" });
  assertEquals(st.calls.length, 0);
  assertEquals(s.commissions.length, 0);
});

Deno.test("take back: a reversal whose answer was lost is not made twice; the cron finishes it", async () => {
  const { s, st, c } = await transferredRow();
  st.setRefunded(89910);
  // Stripe makes the reversal but its answer never arrives.
  let lose = true;
  const flaky: StripeCall = async (method, path, params, o) => {
    const out = await st.stripe(method, path, params, o);
    if (lose && method === "POST" && path.endsWith("/reversals")) {
      lose = false;
      throw new StripeError(path, "api_error", "timeout", 500, "timeout");
    }
    return out;
  };
  let threw = false;
  try {
    await takeBackCommission(s.fake.client, flaky, "premier", PURCHASE, "refund");
  } catch {
    threw = true;
  }
  assert(threw, "the event answers 5xx");
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents, c.owed_back_cents], ["transferred", 44955, 0, 0]);
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(st.reversals.length, 1);
  assertEquals([c.status, c.reversed_cents, c.owed_back_cents], ["reversed", 44955, 0]);
});

Deno.test("take back: a purchase refunded by Mesita after its commission was transferred takes it back in full", async () => {
  const { s, st, c } = await transferredRow();
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier({ status: "refunded" }) as never));
  assertEquals(st.reversals.map((r) => r.amount), [44955]);
  assertEquals(c.status, "reversed");
});

// ── Settling completely (MESITA-5935) ──────────────────────────────────────

const id = (n: number, prefix = "d") => `00000000-0000-4000-8${prefix}00-${String(n).padStart(12, "0")}`;
const at = (n: number) => new Date(Date.UTC(2026, 10, 1) + n * 60_000).toISOString();

Deno.test("5935 sweep: older coded purchases with no commission are recorded even behind more than 100 newer ones that have theirs", async () => {
  const newer = Array.from({ length: 110 }, (_, i) => premier({ id: id(i + 1), created_at: at(1000 + i), stripe_payment_intent_id: `pi_${i}` }));
  const older = Array.from({ length: 5 }, (_, i) => premier({ id: id(i + 1, "e"), created_at: at(i), stripe_payment_intent_id: `pi_old_${i}` }));
  const s = store({ refills: [...newer] });
  const st = fakeStripe({ charged: 900 });
  for (const p of newer) await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(p as never));
  assertEquals(s.commissions.length, 110);
  s.refills.push(...older);
  const counts = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 });
  assertEquals(counts.recorded, 5);
  assertEquals(s.commissions.length, 115);
  for (const p of older) assertEquals(s.commissions.find((c) => c.purchase_id === p.id)?.status, "transferred");
});

Deno.test("5935 sweep: 150 coded purchases missed in the window are all recorded and transferred, 100 a run", async () => {
  const all = Array.from({ length: 150 }, (_, i) => premier({ id: id(i + 1), created_at: at(i), stripe_payment_intent_id: `pi_${i}` }));
  const s = store({ refills: all });
  const st = fakeStripe({ charged: 900 });
  const first = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 });
  const second = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 });
  assertEquals([first.recorded, second.recorded], [100, 50]);
  assertEquals(s.commissions.length, 150);
  assert(s.commissions.every((c) => c.status === "transferred"));
  assertEquals(st.transfers.length, 150);
});

Deno.test("5935 sweep: an unsettled take-back is finished even behind more than 100 older settled ones", async () => {
  const { s, st, c } = await transferredRow();
  // 110 commissions whose part take-back settled long ago (touched first).
  for (let i = 0; i < 110; i++) {
    s.commissions.push({
      ...c,
      id: id(i + 1, "f"),
      purchase_id: id(i + 1, "a"),
      stripe_transfer_id: `tr_settled_${i}`,
      taken_back_cents: 100,
      reversed_cents: 100,
      updated_at: at(i),
    } as CommissionRow);
  }
  // The real one: taken back in full, nothing reversed yet (a Stripe failure).
  Object.assign(c, { taken_back_cents: 44955, updated_at: at(5000) });
  const counts = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 });
  assertEquals(counts.taken_back, 1);
  assertEquals(st.reversals.map((r) => r.amount), [44955]);
  assertEquals([c.status, c.reversed_cents], ["reversed", 44955]);
});

Deno.test("5935 sweep: with genesis_partners off, an unfinished take-back still settles; nothing is recorded or transferred", async () => {
  const { s, st, c } = await transferredRow();
  Object.assign(c, { taken_back_cents: 44955 });
  s.refills.push(premier({ id: id(1), stripe_payment_intent_id: "pi_new" }));
  s.setFlag(false);
  const counts = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 });
  assertEquals(counts.skipped, "flag_off");
  assertEquals([counts.recorded, counts.transferred, counts.taken_back], [0, 0, 1]);
  assertEquals([c.status, c.reversed_cents], ["reversed", 44955]);
  assertEquals(st.transfers.length, 1); // the first one only
  assertEquals(s.commissions.length, 1);
});

Deno.test("5935 busy: a refund that finds a transferred row held records the take-back first; the cron settles it once", async () => {
  const { s, st, c } = await transferredRow();
  c.working_until = new Date(Date.now() + 60_000).toISOString(); // another runner holds it
  const out = await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier({ status: "refunded" }) as never));
  assertEquals(out, null); // swallowed, as before, but no longer lost
  assertEquals([c.taken_back_cents, c.reversed_cents, st.reversals.length], [44955, 0, 0]);
  c.working_until = null; // the holder is done
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(st.reversals.map((r) => r.amount), [44955]);
  assertEquals(c.status, "reversed");
});

Deno.test("5935 busy: a dispute that finds a pending row held leaves it void, never transferred", async () => {
  const s = store({ refills: [premier()] });
  const st = fakeStripe({ charged: 89910 });
  s.partner.payouts_ready = false;
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  const c = s.commissions[0];
  assertEquals(c.status, "pending");
  c.working_until = new Date(Date.now() + 60_000).toISOString();
  await assertRejects(() => takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "dispute"), Error, "commission_busy");
  assertEquals(c.taken_back_cents, 44955);
  // The holder, or the cron, now finds a take-back on a pending row: void.
  c.working_until = null;
  s.partner.payouts_ready = true;
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(c.status, "void");
  assertEquals(st.transfers.length, 0);
});

Deno.test("5935 busy: a dispute and a transfer racing on one pending row end with the transfer taken back, never kept", async () => {
  const s = store({ refills: [premier()] });
  const st = fakeStripe({ charged: 89910 });
  s.partner.payouts_ready = false;
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  s.partner.payouts_ready = true;
  await Promise.allSettled([
    syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 }),
    takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "dispute"),
  ]);
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  const c = s.commissions[0];
  const moved = st.transfers.reduce((t, x) => t + Number(x.amount), 0) - st.reversals.reduce((t, x) => t + x.amount, 0);
  assertEquals(moved, 0);
  assert(c.status === "void" || c.status === "reversed", c.status);
});

Deno.test("5935 account: a partner whose Stripe account changed is paid on the next run, never stalled by idempotency_error", async () => {
  const s = store({ partner: { stripe_account_id: "acct_old" }, refills: [premier()] });
  const st = fakeStripe({ charged: 89910, refuseDestination: "acct_old" });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions[0].status, "pending");
  s.partner.stripe_account_id = "acct_new";
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  const c = s.commissions[0];
  assertEquals(c.status, "transferred");
  assertEquals([st.transfers.length, st.transfers[0].destination, st.transfers[0].amount], [1, "acct_new", 44955]);
  const keys = st.calls.filter((x) => x.method === "POST").map((x) => x.key);
  assertEquals(keys, [transferIdempotencyKey(c.id, "acct_old", 44955), transferIdempotencyKey(c.id, "acct_new", 44955)]);
});

Deno.test("5935 reversed_at: written once; a redelivery keeps the first time", async () => {
  const { s, st, c } = await transferredRow();
  st.setRefunded(89910);
  await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(c.status, "reversed");
  assert(c.reversed_at, "reversed_at is set");
  c.reversed_at = "2026-12-01T00:00:00.000Z";
  await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "dispute");
  await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(c.reversed_at, "2026-12-01T00:00:00.000Z");
  assertEquals(st.reversals.length, 1);
});

// ── Never misfiled (MESITA-5950) ───────────────────────────────────────────

/** console.error lines while `run` runs. */
async function errorsDuring<T>(run: () => Promise<T>): Promise<{ result: T | Error; errors: string[] }> {
  const errors: string[] = [];
  const was = console.error;
  console.error = (...args: unknown[]) => void errors.push(args.map(String).join(" "));
  try {
    return { result: await run().catch((e: Error) => e), errors };
  } finally {
    console.error = was;
  }
}

Deno.test("5950 refusal: only Stripe's balance codes are a balance refusal; any other 4xx, 5xx or network failure is not", () => {
  const e = (type: string, code: string, status: number) => new StripeError("transfers/tr_1/reversals", type, code, status, "x");
  assert(isBalanceRefusal(e("invalid_request_error", "balance_insufficient", 400)));
  assert(isBalanceRefusal(e("invalid_request_error", "insufficient_funds", 402)));
  assert(!isBalanceRefusal(e("invalid_request_error", "transfer_reversal_failed", 400)));
  assert(!isBalanceRefusal(e("invalid_request_error", "parameter_invalid_integer", 400)));
  assert(!isBalanceRefusal(e("invalid_request_error", "", 400)));
  assert(!isBalanceRefusal(e("card_error", "", 402)));
  assert(!isBalanceRefusal(e("idempotency_error", "", 400)));
  assert(!isBalanceRefusal(e("api_error", "", 500)));
  assert(!isBalanceRefusal(e("rate_limit_error", "rate_limit", 429)));
  assert(!isBalanceRefusal(new Error("network")));
});

Deno.test("5950 refusal: a 400 with a non-balance code makes no owed_back, is logged as an error, and the sweep reverses it once Stripe takes it", async () => {
  const { s, st, c } = await transferredRow();
  st.setRefunded(89910);
  const ours: StripeCall = async (method, path, params, o) => {
    if (method === "POST" && path.endsWith("/reversals")) {
      throw new StripeError(path, "invalid_request_error", "parameter_invalid_integer", 400, "Invalid integer: 44955.0");
    }
    return await st.stripe(method, path, params, o);
  };
  const { result, errors } = await errorsDuring(() => takeBackCommission(s.fake.client, ours, "premier", PURCHASE, "refund"));
  assert(result instanceof StripeError, "the event answers 5xx and Stripe delivers it again");
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents, c.owed_back_cents], ["transferred", 44955, 0, 0]);
  assert(errors.some((l) => l.includes("reversal_rejected") && l.includes("parameter_invalid_integer")), errors.join("\n"));
  assertEquals(st.reversals.length, 0);

  // The sweep's retry, with the same bad answer: still no debt.
  await errorsDuring(() => syncPartnerCommissions(s.fake.client, ours, { livemode: false, limit: 10 }));
  assertEquals([c.reversed_cents, c.owed_back_cents], [0, 0]);

  // Fixed: the next sweep reverses it on Stripe.
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(st.reversals.map((r) => r.amount), [44955]);
  assertEquals([c.status, c.reversed_cents, c.owed_back_cents], ["reversed", 44955, 0]);
});

Deno.test("5950 refusal: a balance_insufficient reversal is still owed back, and logged as a refusal", async () => {
  const { s, st, c } = await transferredRow({ refuseReversal: true });
  st.setRefunded(89910);
  const { result, errors } = await errorsDuring(() => takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund"));
  assertEquals((result as { outcome: string }).outcome, "owed_back");
  assertEquals([c.reversed_cents, c.owed_back_cents], [0, 44955]);
  assert(errors.some((l) => l.includes("reversal_refused") && l.includes("balance_insufficient")), errors.join("\n"));
  assert(!errors.some((l) => l.includes("reversal_rejected")));
});

Deno.test("5950 restate: the take-back split is clamped under a lowered commission", () => {
  const z = { taken_back_cents: 0, reversed_cents: 0, owed_back_cents: 0, recovered_cents: 0 };
  assertEquals(clampTakeBack(z, 450), z);
  assertEquals(clampTakeBack({ ...z, taken_back_cents: 45405 }, 450), { ...z, taken_back_cents: 450 });
  assertEquals(clampTakeBack({ ...z, taken_back_cents: 100 }, 450), { ...z, taken_back_cents: 100 });
  assertEquals(
    clampTakeBack({ taken_back_cents: 1000, reversed_cents: 200, owed_back_cents: 800, recovered_cents: 500 }, 300),
    { taken_back_cents: 300, reversed_cents: 200, owed_back_cents: 100, recovered_cents: 100 },
  );
  assertEquals(clampTakeBack({ ...z, taken_back_cents: 50 }, 0), z);
});

Deno.test("5950 restate: a whole take-back landing while the charge is read is clamped to the lowered commission in the restate write, and the row ends void, never transferred", async () => {
  const row = placeRow({ status: "created", plan_status: "pending" });
  const s = store({ places: [row] });
  const st = fakeStripe({ charged: 90810 }); // place 900 + plan 89910
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(row as never));
  const c = s.commissions[0];
  assertEquals([c.status, c.commission_cents], ["pending", 45405]);

  // The plan could not start: its 89910 went back. While the sweep reads the
  // charge, a dispute records the whole take-back of the old commission
  // (recordTakeBack needs no lease).
  row.plan_status = "refunded";
  st.setRefunded(89910);
  let raced = false;
  const racing: StripeCall = async (method, path, params, o) => {
    const out = await st.stripe(method, path, params, o);
    if (!raced && method === "GET" && path.startsWith("charges/")) {
      raced = true;
      c.taken_back_cents = c.commission_cents; // 45405
    }
    return out;
  };
  // The fake refuses any write that breaks partner_commissions_clawback_chk
  // (checkRow): before the clamp, this restate failed on every run.
  const counts = await syncPartnerCommissions(s.fake.client, racing, { livemode: false, limit: 10 });
  assert(raced);
  assertEquals(counts.failed, 0);
  assertEquals([c.status, c.amount_paid_cents, c.commission_cents, c.taken_back_cents, c.reversed_cents, c.owed_back_cents], ["void", 900, 450, 450, 0, 0]);
  assertEquals(st.transfers.length, 0);
  assert(c.working_until === null, "the lease is handed back");
});

Deno.test("5950 budget: a sweep with more rows than its time budget stops before it, leaves the rest untouched, and the next run finishes them once", async () => {
  const all = Array.from({ length: 20 }, (_, i) => premier({ id: id(i + 1, "9"), created_at: at(i), stripe_payment_intent_id: `pi_b${i}` }));
  const s = store({ refills: all });
  const st = fakeStripe({ charged: 900 });
  // Every Stripe call takes one second of the fake clock.
  let now = 0;
  const starts: number[] = [];
  const slow: StripeCall = async (method, path, params, o) => {
    if (method === "GET" && path.startsWith("payment_intents/")) starts.push(now);
    now += 1000;
    return await st.stripe(method, path, params, o);
  };
  const first = await syncPartnerCommissions(s.fake.client, slow, { livemode: false, limit: 100, clock: () => now, budgetMs: 10_000 });
  assertEquals(first.stopped, "time_budget");
  assert(first.recorded > 0 && first.recorded < 20, `recorded ${first.recorded}`);
  assert(starts.every((t) => t < 10_000), `a row started past the budget: ${starts.join(",")}`);
  assertEquals(s.commissions.length, first.recorded);
  assert(s.commissions.every((c) => c.status === "transferred" && c.working_until === null));
  assertEquals(st.transfers.length, first.recorded);

  const second = await syncPartnerCommissions(s.fake.client, slow, { livemode: false, limit: 100, clock: () => now, budgetMs: 1_000_000 });
  assertEquals(second.stopped, undefined);
  assertEquals(first.recorded + second.recorded, 20);
  assertEquals(s.commissions.length, 20);
  assert(s.commissions.every((c) => c.status === "transferred"));
  assertEquals(st.transfers.length, 20);
  assertEquals(new Set(st.transfers.map((t) => t.transfer_group)).size, 20);
});

Deno.test("5950 budget: open take-backs run before the transfers, so a backlog never starves them", async () => {
  const { s, st, c } = await transferredRow();
  Object.assign(c, { taken_back_cents: 44955 });
  s.refills.push(...Array.from({ length: 5 }, (_, i) => premier({ id: id(i + 1, "8"), stripe_payment_intent_id: `pi_s${i}` })));
  let now = 0;
  const slow: StripeCall = async (method, path, params, o) => {
    now += 1000;
    return await st.stripe(method, path, params, o);
  };
  const counts = await syncPartnerCommissions(s.fake.client, slow, { livemode: false, limit: 100, clock: () => now, budgetMs: 2_000 });
  assertEquals([counts.taken_back, counts.stopped], [1, "time_budget"]);
  assertEquals([c.status, c.reversed_cents], ["reversed", 44955]);
});

// ── Codes before Stripe (MESITA-6280) ──────────────────────────────────────

Deno.test("6280 sweep: a ready partner's row is paid even behind more pages of waiting partners' rows than one run reads", async () => {
  const WAITING = "00000000-0000-4000-8000-0000000000a2";
  const s = store({
    partner: { payouts_ready: false },
    others: [{ id: WAITING, stripe_account_id: null, stripe_livemode: false, payouts_ready: false, deactivated_at: null }],
    refills: [premier()],
  });
  const st = fakeStripe({ charged: 89910 });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  const mine = s.commissions[0];
  assertEquals(mine.status, "pending");
  // 25 older rows of a partner with no Stripe yet: limit 2 × 10 pages reads 20.
  const t0 = Date.parse(mine.created_at);
  for (let i = 0; i < 25; i++) {
    s.commissions.push({ ...mine, id: id(i + 1, "f"), partner_id: WAITING, created_at: new Date(t0 - (25 - i) * 60_000).toISOString() });
  }
  s.partner.payouts_ready = true;
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 2 });
  assertEquals(mine.status, "transferred");
  assertEquals(st.transfers.length, 1);
  assert(s.commissions.filter((c) => c.partner_id === WAITING).every((c) => c.status === "pending"));
});

// ── The ready read follows the foreign keys (MESITA-6819) ──────────────────

Deno.test("6819 sweep: the ready read embeds along the real foreign keys; a ready partner's commission is transferred, no read fails", async () => {
  // The fake refuses an embed with no foreign key, as PostgREST does: the
  // old direct partners!inner(...) embed failed every cron run in production.
  assertEquals(embedRefusal("partner_commissions", "id, partners!inner(payouts_ready)"), "Could not find a relationship between 'partner_commissions' and 'partners' in the schema cache");
  assertEquals(embedRefusal("partner_commissions", `id, ${READY_EMBED}`), null);
  const s = store({ partner: { payouts_ready: false }, refills: [premier()] });
  const st = fakeStripe({ charged: 89910 });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions[0].status, "pending");
  s.partner.payouts_ready = true;
  const counts = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 });
  assertEquals(counts.failed, 0);
  assertEquals(s.commissions[0].status, "transferred");
  assertEquals(st.transfers.length, 1);
  assertEquals(st.transfers[0].amount, 44955);
  const ready = s.fake.ops.find((o) => o.table === "partner_commissions" && o.kind === "select" && (o.columns ?? "").includes(READY_EMBED));
  assert(ready, "the sweep ran the ready read");
  assertEquals(ready.filters[READY_FILTER], true);
});
