// MESITA-5768 — the partner's commission, a money path. A purchase charged
// with a partner code writes one partner_commissions row of 30% of what
// Stripe charged (half up) and one transfer of that amount in that currency
// to the partner's account, under the key partner-commission-<row id>. Two
// runners at once leave one row and one transfer; no code, no row and no
// transfer; a partner not ready waits for the cron; a failed create's refund
// voids the commission before any transfer; the flag off records nothing.
// The database (partner_commissions with its unique key, partners,
// partner_codes, the two purchase tables, the flag) and Stripe are fakes.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import {
  type CommissionRow,
  commissionCents,
  commissionStep,
  fromPlaceCreate,
  fromRefillPurchase,
  purchaseStage,
  refundTakeBackCents,
  reverseKey,
  statusAfter,
  syncPartnerCommissions,
  takeBackCommission,
  transferKey,
} from "./commission.ts";
import { type RefillPurchase, settleRefillPurchase } from "../premier/premier-purchase.ts";
import { type PlaceCreateDb, type PlaceCreateRow, refundRow, type Where } from "../places/place-create-payment.ts";

const PARTNER = "00000000-0000-4000-8000-0000000000a1";
const ACCOUNT = "acct_partner1";
const CODE = "MESA2026";
const PURCHASE = "00000000-0000-4000-8000-0000000000b1";
const ROW = "00000000-0000-4000-8000-0000000000c1";

type Partner = { id: string; stripe_account_id: string | null; stripe_livemode: boolean; payouts_ready: boolean; deactivated_at: string | null };
type Purchase = Record<string, unknown> & { id: string; status: string };

/** The tables as Postgres would answer them: one commission per purchase
 *  (an insert of a second is ignored, as upsert ignoreDuplicates), an UPDATE
 *  applied only while its filters still hold (the lease's or-filter
 *  included), and partner_commission_net / _unnet as the SQL runs them, one
 *  at a time (row locks). Every await yields, so two runners interleave. */
function store(opts: { flag?: boolean; partner?: Partial<Partner>; refills?: Purchase[]; places?: Purchase[] } = {}) {
  const commissions: CommissionRow[] = [];
  const partner: Partner = { id: PARTNER, stripe_account_id: ACCOUNT, stripe_livemode: false, payouts_ready: true, deactivated_at: null, ...opts.partner };
  const refills = opts.refills ?? [];
  const places = opts.places ?? [];
  const nettedFrom = new Map<string, Record<string, number>>();
  let n = 0;
  const fits = (r: Record<string, unknown>, f: Record<string, unknown>) =>
    Object.entries(f).every(([k, v]) => {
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
    if (op.table === "app_config") return { data: { feature_flags: { genesis_partners: opts.flag ?? true } } };
    if (op.table === "partner_codes") return { data: op.filters.code === CODE ? { partner_id: PARTNER, code: CODE } : null };
    if (op.table === "partners") return { data: op.filters.id === partner.id ? { ...partner } : null };
    const rows = op.table === "premier_refill_purchases" ? refills : op.table === "place_creation_payments" ? places : null;
    if (rows) {
      const hit = rows.filter((r) => fits(r, op.filters));
      return { data: op.single ? hit[0] ?? null : hit };
    }
    if (op.table !== "partner_commissions") return { data: null };
    if (op.kind === "insert") {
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
  return { commissions, partner, refills, places, fake: fakeAdmin({ table, rpc }) };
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
  } = { charged: 89910 },
) {
  const calls: Array<{ method: string; path: string; params?: Record<string, unknown>; key?: string }> = [];
  const byKey = new Map<string, Record<string, unknown>>();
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

Deno.test("commission: 30% of what was paid, rounded half up, to the cent", () => {
  assertEquals(commissionCents(89910), 26973); // 26973.0
  assertEquals(commissionCents(900), 270);
  assertEquals(commissionCents(900000), 270000); // MX$9,000 → MX$2,700
  assertEquals(commissionCents(5), 2); // 1.5 → 2
  assertEquals(commissionCents(0), 0);
  assertEquals(transferKey("abc"), "partner-commission-abc");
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

Deno.test("commission: a purchase charged 89910 with a code writes 26973 and transfers 26973 in its currency, linked to the charge", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910, currency: "mxn" });
  const row = await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions.length, 1);
  const c = s.commissions[0];
  assertEquals([c.amount_paid_cents, c.commission_cents, c.currency, c.status, c.partner_id, c.code], [89910, 26973, "mxn", "transferred", PARTNER, CODE]);
  assertEquals(c.stripe_charge_id, "ch_paid");
  assertEquals(row?.stripe_transfer_id, "tr_1");
  assertEquals(st.transfers.length, 1);
  const t = st.transfers[0];
  assertEquals([t.amount, t.currency, t.destination, t.source_transaction, t.transfer_group], [26973, "mxn", ACCOUNT, "ch_paid", transferKey(c.id)]);
  assertEquals((t.metadata as Record<string, string>).commission_id, c.id);
  const post = st.calls.find((x) => x.method === "POST");
  assertEquals(post?.key, `partner-commission-${c.id}`);
});

Deno.test("commission: charged 900 writes 270", async () => {
  const s = store();
  const st = fakeStripe({ charged: 900 });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals(s.commissions[0].commission_cents, 270);
  assertEquals(st.transfers[0].amount, 270);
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
  assertEquals([...keys], [`partner-commission-${s.commissions[0].id}`]);
});

Deno.test("commission: settleRefillPurchase granting a coded purchase records and transfers once", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910 });
  const purchase = { ...premier({ status: "paid" }), place_id: "p", tier: 2, amount_cents: 89910, currency: "usd", stripe_checkout_session_id: "cs_1", refusal_code: null, ends_at: null, created_at: new Date().toISOString() } as unknown as RefillPurchase;
  assertEquals(await settleRefillPurchase(s.fake.client, st.stripe, purchase, Date.now()), "granted");
  assertEquals(await settleRefillPurchase(s.fake.client, st.stripe, purchase, Date.now()), "granted");
  assertEquals(s.commissions.length, 1);
  assertEquals(s.commissions[0].commission_cents, 26973);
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
  assertEquals(st.transfers[0].amount, 26973);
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
  assertEquals([s.commissions[0].status, s.commissions[0].commission_cents], ["pending", 27]);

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
  assertEquals(st.transfers[0].amount, 26973);
});

Deno.test("commission: a USD charge that settled in MXN transfers 30% of the MXN it put in the balance, in MXN", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910, currency: "usd", settle: { currency: "mxn", rate: 17.5 } });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  const c = s.commissions[0];
  // 89910 × 17.5 = 1573425; 30% = 472027.5 → 472028.
  assertEquals([c.amount_paid_cents, c.commission_cents, c.currency, c.status], [1573425, 472028, "mxn", "transferred"]);
  assertEquals([st.transfers[0].amount, st.transfers[0].currency], [472028, "mxn"]);
});

Deno.test("commission: a place paid with its plan waits while the plan starts, and a plan refunded leaves 30% of the place alone", async () => {
  const row = placeRow({ status: "created", plan_status: "pending" });
  const s = store({ places: [row] });
  const st = fakeStripe({ charged: 90810 }); // place 900 + plan 89910
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(row as never));
  assertEquals([s.commissions[0].status, s.commissions[0].commission_cents], ["pending", 27243]);
  assertEquals(st.transfers.length, 0);

  // The plan could not start: its 89910 went back to the payer.
  row.plan_status = "refunded";
  st.setRefunded(89910);
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  const c = s.commissions[0];
  assertEquals([c.status, c.amount_paid_cents, c.commission_cents], ["transferred", 900, 270]);
  assertEquals(st.transfers.length, 1);
  assertEquals(st.transfers[0].amount, 270);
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
  assertEquals(await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 }), { skipped: "flag_off" });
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

/** A transferred commission of 26973 on a premier purchase charged 89910. */
async function transferredRow(opts: { refuseReversal?: boolean } = {}) {
  const s = store({ refills: [premier()] });
  const st = fakeStripe({ charged: 89910, refuseReversal: opts.refuseReversal });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  assertEquals([s.commissions[0].status, s.commissions[0].commission_cents, st.transfers.length], ["transferred", 26973, 1]);
  return { s, st, c: s.commissions[0] };
}

Deno.test("take back: the numbers — 30% of the refunded part, half up; all of it for a whole refund", () => {
  const row = { amount_paid_cents: 89910, commission_cents: 26973 };
  assertEquals(refundTakeBackCents(row, 0), 26973);
  assertEquals(refundTakeBackCents(row, 44955), 13487); // 44955 × 30% = 13486.5 → 13487
  assertEquals(refundTakeBackCents(row, 89910), 0);
  assertEquals(refundTakeBackCents({ amount_paid_cents: 90000, commission_cents: 27000 }, 45000), 13500);
  assertEquals(reverseKey("abc", 26973), "partner-commission-reverse-abc-26973");
  const base = { status: "transferred" as const, commission_cents: 100, taken_back_cents: 100, reversed_cents: 60, owed_back_cents: 0, recovered_cents: 0 };
  assertEquals(statusAfter(base), "transferred"); // 40 not settled yet
  assertEquals(statusAfter({ ...base, reversed_cents: 100 }), "reversed");
  assertEquals(statusAfter({ ...base, owed_back_cents: 40 }), "owed_back");
  assertEquals(statusAfter({ ...base, owed_back_cents: 40, recovered_cents: 40 }), "reversed");
  assertEquals(statusAfter({ ...base, taken_back_cents: 60 }), "transferred");
});

Deno.test("take back: a full refund of a transferred 26973 makes one reversal of 26973 and the row reads reversed; the same event twice makes one", async () => {
  const { s, st, c } = await transferredRow();
  st.setRefunded(89910);
  const first = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  const again = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(first, { outcome: "reversed", commission_id: c.id, taken_back_cents: 26973 });
  assertEquals(again.outcome, "reversed");
  assertEquals(st.reversals.length, 1);
  assertEquals([st.reversals[0].amount, st.reversals[0].transfer, st.reversals[0].key], [26973, "tr_1", reverseKey(c.id, 26973)]);
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents, c.owed_back_cents], ["reversed", 26973, 26973, 0]);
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
  assertEquals(st.reversals[0].amount, 26973);
  assertEquals([c.status, c.reversed_cents, c.owed_back_cents], ["reversed", 26973, 0]);
});

Deno.test("take back: a reversal Stripe refuses for the partner's balance leaves owed_back 26973; the next commission of 30000 transfers 3027 and the debt reads recovered", async () => {
  const { s, st, c } = await transferredRow({ refuseReversal: true });
  st.setRefunded(89910);
  const out = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(out.outcome, "owed_back");
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents, c.owed_back_cents, c.recovered_cents], ["owed_back", 26973, 0, 26973, 0]);
  assertEquals(st.reversals.length, 0);

  // The partner's next purchase: charged 100000, commission 30000.
  const NEXT = "00000000-0000-4000-8000-0000000000b2";
  s.refills.push(premier({ id: NEXT, stripe_payment_intent_id: "pi_next" }));
  const st2 = fakeStripe({ charged: 100000 });
  await commissionStep(s.fake.client, st2.stripe, fromRefillPurchase(premier({ id: NEXT, stripe_payment_intent_id: "pi_next" }) as never));
  const next = s.commissions.find((x) => x.purchase_id === NEXT)!;
  assertEquals([next.status, next.commission_cents, next.netted_cents], ["transferred", 30000, 26973]);
  assertEquals(st2.transfers.length, 1);
  assertEquals(st2.transfers[0].amount, 3027);
  assertEquals([c.status, c.recovered_cents], ["reversed", 26973]);
});

Deno.test("take back: a debt larger than the next commission takes it whole (transferred for zero, no transfer), the rest waits for the one after; never a negative transfer", async () => {
  const { s, st, c } = await transferredRow({ refuseReversal: true });
  st.setRefunded(89910);
  await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(c.owed_back_cents, 26973);

  const small = "00000000-0000-4000-8000-0000000000b3";
  s.refills.push(premier({ id: small }));
  const st2 = fakeStripe({ charged: 30000 }); // commission 9000
  await commissionStep(s.fake.client, st2.stripe, fromRefillPurchase(premier({ id: small }) as never));
  const a = s.commissions.find((x) => x.purchase_id === small)!;
  assertEquals([a.status, a.commission_cents, a.netted_cents, a.stripe_transfer_id], ["transferred", 9000, 9000, null]);
  assertEquals(st2.transfers.length, 0);
  assertEquals([c.status, c.recovered_cents], ["owed_back", 9000]);

  const big = "00000000-0000-4000-8000-0000000000b4";
  s.refills.push(premier({ id: big }));
  const st3 = fakeStripe({ charged: 100000 }); // commission 30000
  await commissionStep(s.fake.client, st3.stripe, fromRefillPurchase(premier({ id: big }) as never));
  const b = s.commissions.find((x) => x.purchase_id === big)!;
  assertEquals([b.netted_cents, st3.transfers[0].amount], [17973, 30000 - 17973]);
  assertEquals([c.status, c.recovered_cents], ["reversed", 26973]);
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
  assertEquals(rows.reduce((t, r) => t + (r.netted_cents ?? 0), 0), 26973);
  assertEquals(c.recovered_cents, 26973);
  assertEquals(st.transfers.reduce((t, x) => t + Number(x.amount), 0), 60000 - 26973);
});

Deno.test("take back: a refund of half the payment takes back half the commission, to the cent; the rest refunded later takes the rest", async () => {
  const { s, st, c } = await transferredRow();
  st.setRefunded(44955);
  const out = await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(out, { outcome: "transferred", commission_id: c.id, taken_back_cents: 13487 });
  assertEquals(st.reversals.map((r) => r.amount), [13487]);
  assertEquals([c.status, c.reversed_cents, c.owed_back_cents], ["transferred", 13487, 0]);

  st.setRefunded(89910);
  await takeBackCommission(s.fake.client, st.stripe, "premier", PURCHASE, "refund");
  assertEquals(st.reversals.map((r) => r.amount), [13487, 13486]);
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents], ["reversed", 26973, 26973]);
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
  assertEquals([c.status, c.taken_back_cents, c.reversed_cents, c.owed_back_cents], ["transferred", 26973, 0, 0]);
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 10 });
  assertEquals(st.reversals.length, 1);
  assertEquals([c.status, c.reversed_cents, c.owed_back_cents], ["reversed", 26973, 0]);
});

Deno.test("take back: a purchase refunded by Mesita after its commission was transferred takes it back in full", async () => {
  const { s, st, c } = await transferredRow();
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier({ status: "refunded" }) as never));
  assertEquals(st.reversals.map((r) => r.amount), [26973]);
  assertEquals(c.status, "reversed");
});
