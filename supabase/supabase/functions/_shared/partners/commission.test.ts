// The referral commission's facts (MESITA-5768, MESITA-7132), a money path.
// What must never happen: a commission of the wrong amount or currency, two
// for one purchase, a refund or a lost dispute that takes nothing back, a
// date Stripe did not give, or any call that moves money. The database and
// Stripe are fakes; where a commission stands is SQL, tested in
// tests/database/referral_payouts.test.sql, and paying it is
// commission-payout.test.ts.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { type CommissionRow, commissionCents, disputeFacts, fromPlaceCreate, fromRefillPurchase, purchaseStage, refundTakeBackCents } from "./commission-rules.ts";
import { factsOfCharge } from "./commission-stripe.ts";
import { chargeChanged, commissionStep } from "./commission.ts";
import { syncPartnerCommissions } from "./commission-sweep.ts";
import { type RefillPurchase, settleRefillPurchase } from "../premier/refill-purchase-rows.ts";
import { type PlaceCreateDb, type PlaceCreateRow, type Where } from "../places/place-create-row.ts";
import { refundRow } from "../places/place-create-refunds.ts";

const PARTNER = "00000000-0000-4000-8000-0000000000a1";
const CODE = "MESA2026";
const PURCHASE = "00000000-0000-4000-8000-0000000000b1";
const ROW = "00000000-0000-4000-8000-0000000000c1";
/** The guest account behind PARTNER, and another guest who pays. */
const REFERRER = "00000000-0000-4000-8000-0000000000d1";
const PAYER = "00000000-0000-4000-8000-0000000000d2";
/** The date Stripe gives for the buyer's money. */
const AVAILABLE = Date.parse("2026-12-20T00:00:00Z") / 1000;

type Purchase = Record<string, unknown> & { id: string; status: string };

/** The tables as Postgres answers them: one commission per purchase, and an
 *  UPDATE applied only while its filters hold. Every await yields, so two
 *  runners interleave. */
function store(opts: { flag?: boolean; refills?: Purchase[]; places?: Purchase[]; referrer?: string } = {}) {
  const commissions: Array<CommissionRow & { updated_at: string }> = [];
  const refills = opts.refills ?? [];
  const places = opts.places ?? [];
  let n = 0;
  const fits = (row: Record<string, unknown>, filters: Record<string, unknown>) =>
    Object.entries(filters).every(([key, want]) => {
      const [col, how] = key.split(":");
      if (how === "is") return (row[col] ?? null) === want;
      if (how === "lt") return Number(row[col]) < Number(want);
      return row[col] === want;
    });
  const table = async (op: FakeOp): Promise<FakeResult> => {
    await new Promise((r) => setTimeout(r, 0));
    if (op.table === "app_config") return { data: { feature_flags: { genesis_partners: opts.flag ?? true } } };
    if (op.table === "partner_codes") {
      return { data: op.filters.code === CODE ? { partner_id: PARTNER, code: CODE, partner: { consumer_id: opts.referrer ?? REFERRER } } : null };
    }
    if (op.table === "premier_refill_purchases") return { data: refills.find((r) => fits(r, op.filters)) ?? null };
    if (op.table === "place_creation_payments") return { data: places.find((r) => fits(r, op.filters)) ?? null };
    if (op.table !== "partner_commissions") throw new Error(`no such table here: ${op.table}`);
    if (op.kind === "upsert") {
      const p = op.payload as Partial<CommissionRow>;
      if (!commissions.some((c) => c.purchase_kind === p.purchase_kind && c.purchase_id === p.purchase_id)) {
        commissions.push(
          {
            taken_back_cents: 0,
            final_at: null,
            disputed_at: null,
            payout_id: null,
            ...p,
            id: `commission-${++n}`,
            created_at: new Date().toISOString(),
            updated_at: "",
          } as CommissionRow & { updated_at: string },
        );
      }
      return { data: null };
    }
    const hit = commissions.filter((c) => fits(c as unknown as Record<string, unknown>, op.filters));
    if (op.kind === "update") {
      for (const c of hit) {
        Object.assign(c, op.payload);
        assert(c.taken_back_cents >= 0 && c.taken_back_cents <= c.commission_cents, `taken back ${c.taken_back_cents}`);
      }
    }
    return { data: op.single ? (hit[0] ? { ...hit[0] } : null) : hit.map((c) => ({ ...c })) };
  };
  const rpc = (name: string, args: Record<string, unknown>): FakeResult => {
    if (name === "partner_commissions_to_step") {
      return { data: commissions.filter((c) => c.livemode === args.p_livemode && (!c.final_at || c.disputed_at)).map((c) => ({ ...c })) };
    }
    if (name === "partner_commissions_missing") {
      return {
        data: refills.filter((r) => r.livemode === args.p_livemode && r.partner_code && r.status === "granted" && !commissions.some((c) => c.purchase_id === r.id))
          .slice(0, Number(args.p_limit))
          .map((r) => ({ ...fromRefillPurchase(r as never), created_at: "" })),
      };
    }
    return { data: { outcome: "granted" } };
  };
  return { commissions, refills, places, fake: fakeAdmin({ table, rpc }) };
}

/** Stripe answering one succeeded charge as it is now. Anything that is not
 *  a read throws: nothing here may move money. */
function fakeStripe(opts: { charged: number; currency?: string; settle?: { currency: string; rate: number }; refunded?: number; disputes?: Array<{ status: string; created: number }> }) {
  const state = { refunded: opts.refunded ?? 0, disputes: opts.disputes ?? [], down: false };
  const calls: string[] = [];
  const currency = opts.currency ?? "usd";
  const charge = (id: string) => ({
    id,
    paid: true,
    status: "succeeded",
    amount: opts.charged,
    amount_captured: opts.charged,
    amount_refunded: state.refunded,
    disputed: state.disputes.length > 0,
    currency,
    balance_transaction: { amount: Math.round(opts.charged * (opts.settle?.rate ?? 1)), currency: opts.settle?.currency ?? currency, available_on: AVAILABLE },
  });
  const stripe: StripeCall = async (method, path) => {
    calls.push(`${method} ${path}`);
    await new Promise((r) => setTimeout(r, 0));
    if (state.down) throw new Error("Stripe is down");
    if (method === "GET" && path.startsWith("payment_intents/")) return { id: path.split("/")[1], status: "succeeded", latest_charge: charge("ch_paid") };
    if (method === "GET" && path.startsWith("charges/")) return charge(path.split("/")[1]);
    if (method === "GET" && path === "disputes") return { data: state.disputes };
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { stripe, state, calls };
}

const premier = (over: Partial<Purchase> = {}): Purchase => ({ id: PURCHASE, partner_code: CODE, livemode: false, stripe_payment_intent_id: "pi_1", status: "granted", ...over });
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
  assertEquals(commissionCents(89910), 44955);
  assertEquals(commissionCents(900), 450);
  assertEquals(commissionCents(900000), 450000); // MX$9,000 → MX$4,500
  assertEquals(commissionCents(5), 3); // 2.5 → 3
  assertEquals(commissionCents(0), 0);
});

Deno.test("commission (money, MESITA-6902): the add earns too: 50% of the whole charge, the place's line and the Premier line; the gross, so Stripe's fee is Mesita's", () => {
  const charge = (amount: number, refunded = 0) => ({
    id: "ch_1",
    paid: true,
    status: "succeeded",
    amount,
    amount_refunded: refunded,
    balance_transaction: { amount, fee: 332, currency: "usd", available_on: AVAILABLE },
  });
  const earns = (amount: number, refunded = 0) => commissionCents(factsOfCharge(charge(amount, refunded)).amountCents);
  assertEquals(earns(4000), 2000); // the add alone
  assertEquals(earns(16000), 8000); // Premier alone
  assertEquals(earns(20000), 10000); // both
  assertEquals(earns(20000, 16000), 2000); // the plan's part refunded
  assertEquals(earns(20000, 20000), 0);
});

Deno.test("commission: the available date is Stripe's; a charge without one is refused, never guessed", () => {
  const charge = (bt: Record<string, unknown>) => ({ id: "ch_1", paid: true, status: "succeeded", amount: 100, balance_transaction: { amount: 100, currency: "usd", ...bt } });
  assertEquals(factsOfCharge(charge({ available_on: AVAILABLE })).availableOn, "2026-12-20T00:00:00.000Z");
  let threw = false;
  try {
    factsOfCharge(charge({}));
  } catch {
    threw = true;
  }
  assert(threw);
});

Deno.test("commission: when each purchase is due, waits or is void; a disputed one is left to what Stripe says of the dispute", () => {
  assertEquals(purchaseStage("premier", "granted"), "due");
  assertEquals(purchaseStage("premier", "paid"), "wait");
  for (const s of ["refunded", "refund_needed", "expired"]) assertEquals(purchaseStage("premier", s), "void");
  for (const plan of [null, "none", "granted", "refunded", "disputed"]) assertEquals(purchaseStage("place_create", "created", plan), "due");
  for (const plan of ["pending", "refund_pending"]) assertEquals(purchaseStage("place_create", "created", plan), "wait");
  for (const s of ["paid", "creating", "open"]) assertEquals(purchaseStage("place_create", s), "wait");
  for (const s of ["refund_pending", "refunded", "expired"]) assertEquals(purchaseStage("place_create", s), "void");
  assertEquals([purchaseStage("premier", "disputed"), purchaseStage("place_create", "disputed")], ["due", "due"]);
});

Deno.test("take back: 50% of the refunded part, half up; all of it for a whole refund; one lost dispute decides, an open one only holds", () => {
  const row = { amount_paid_cents: 89910, commission_cents: 44955 };
  assertEquals(refundTakeBackCents(row, 89910), 0);
  assertEquals(refundTakeBackCents(row, 44955), 22478);
  assertEquals(refundTakeBackCents(row, 0), 44955);
  const d = (status: string) => ({ status, created: AVAILABLE });
  assertEquals(disputeFacts([]).state, "none");
  assertEquals(disputeFacts([d("won"), d("warning_closed")]).state, "none");
  assertEquals(disputeFacts([d("needs_response")]), { state: "open", since: "2026-12-20T00:00:00.000Z" });
  assertEquals(disputeFacts([d("a status Stripe adds later")]).state, "open");
  assertEquals(disputeFacts([d("won"), d("lost")]).state, "lost");
});

// ── Recording ──────────────────────────────────────────────────────────────

Deno.test("commission: a purchase charged 89910 with a code earns 44955 in its currency, final, with Stripe's date; no bank account is asked for and no money moves", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910 });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  const [c] = s.commissions;
  assertEquals([s.commissions.length, c.partner_id, c.amount_paid_cents, c.commission_cents, c.currency, c.stripe_charge_id], [1, PARTNER, 89910, 44955, "usd", "ch_paid"]);
  assertEquals([c.available_on, c.final_at !== null, c.disputed_at, c.taken_back_cents], ["2026-12-20T00:00:00.000Z", true, null, 0]);
  assert(st.calls.every((call) => call.startsWith("GET ")), st.calls.join(", "));
  assertEquals(s.fake.ops.filter((o) => o.table === "partners" || o.table === "payees"), []);
});

Deno.test("commission: a USD charge that settled in MXN earns 50% of the MXN it put in the balance", async () => {
  const s = store();
  await commissionStep(s.fake.client, fakeStripe({ charged: 10000, settle: { currency: "mxn", rate: 18 } }).stripe, fromRefillPurchase(premier() as never));
  assertEquals([s.commissions[0].commission_cents, s.commissions[0].currency], [90000, "mxn"]);
});

Deno.test("commission: settling twice, and two runners at once, leave one commission", async () => {
  const s = store();
  const st = fakeStripe({ charged: 89910 });
  const purchase = {
    ...premier({ status: "paid" }),
    place_id: "p",
    tier: 2,
    amount_cents: 89910,
    currency: "usd",
    stripe_checkout_session_id: "cs_1",
    refusal_code: null,
    ends_at: null,
    created_at: new Date().toISOString(),
  } as unknown as RefillPurchase;
  assertEquals(await settleRefillPurchase(s.fake.client, st.stripe, purchase, Date.now()), "granted");
  const p = fromRefillPurchase(premier() as never);
  await Promise.all([commissionStep(s.fake.client, st.stripe, p), commissionStep(s.fake.client, st.stripe, p)]);
  assertEquals([s.commissions.length, s.commissions[0].commission_cents], [1, 44955]);
});

Deno.test("commission: a referrer who pays with their own code earns nothing, on Premier and on a new place; Stripe is not asked", async () => {
  const s = store({ refills: [premier({ consumer_id: REFERRER })], places: [placeRow({ consumer_id: REFERRER })] });
  const st = fakeStripe({ charged: 16000 });
  assertEquals(await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier({ consumer_id: REFERRER }) as never)), null);
  assertEquals(await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(placeRow({ consumer_id: REFERRER }) as never)), null);
  assertEquals([s.commissions.length, st.calls.length], [0, 0]);
});

Deno.test("commission: someone else's code still earns its referrer 50%, whoever owns the place", async () => {
  const s = store({ refills: [premier({ consumer_id: PAYER })] });
  await commissionStep(s.fake.client, fakeStripe({ charged: 16000 }).stripe, fromRefillPurchase(premier({ consumer_id: PAYER }) as never));
  assertEquals([s.commissions.length, s.commissions[0].partner_id, s.commissions[0].commission_cents], [1, PARTNER, 8000]);
});

Deno.test("commission: no code, or genesis_partners off, records nothing and asks Stripe nothing", async () => {
  for (const [flag, code] of [[true, null], [false, CODE]] as const) {
    const s = store({ flag });
    const st = fakeStripe({ charged: 4000 });
    assertEquals(await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(placeRow({ status: "created", partner_code: code }) as never)), null);
    assertEquals([s.commissions.length, st.calls.length], [0, 0]);
  }
});

Deno.test("commission: a place paid with its plan waits while the plan starts, and a plan refunded leaves 50% of what was kept", async () => {
  const s = store();
  const st = fakeStripe({ charged: 20000 });
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(placeRow({ status: "created", plan_status: "pending" }) as never));
  assertEquals([s.commissions[0].commission_cents, s.commissions[0].final_at], [10000, null]);
  st.state.refunded = 16000;
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(placeRow({ status: "created", plan_status: "refunded" }) as never));
  const [c] = s.commissions;
  assertEquals([c.commission_cents - c.taken_back_cents, c.final_at !== null], [2000, true]);
});

Deno.test("commission: a place-creation payment refunded because the create failed takes its commission back whole", async () => {
  const paid = placeRow();
  const s = store({ places: [paid] });
  const st = fakeStripe({ charged: 90 });
  await commissionStep(s.fake.client, st.stripe, fromPlaceCreate(paid as never));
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
      await commissionStep(s.fake.client, stripe, fromPlaceCreate(row));
    },
  } as unknown as PlaceCreateDb;
  const after = await refundRow(db, (method, path) => method === "POST" && path === "refunds" ? Promise.resolve({ id: "re_1" }) : st.stripe(method, path), rows.get(ROW)!);
  assertEquals(after.status, "refunded");
  assertEquals([s.commissions[0].commission_cents, s.commissions[0].taken_back_cents], [45, 45]);
});

// ── Refunds and disputes ───────────────────────────────────────────────────

/** One recorded commission of 44955. */
async function earned(refunded = 0) {
  const s = store({ refills: [premier()] });
  const st = fakeStripe({ charged: 89910, refunded });
  await commissionStep(s.fake.client, st.stripe, fromRefillPurchase(premier() as never));
  const event = (why: "refund" | "dispute") => chargeChanged(s.fake.client, st.stripe, "premier", PURCHASE, why);
  return { s, st, event, row: s.commissions[0] };
}

Deno.test("take back: half the payment refunded takes half, the rest later takes the rest; the same event twice, and at once, takes it once", async () => {
  const { st, event, row } = await earned();
  st.state.refunded = 44955;
  await Promise.all([event("refund"), event("refund"), event("refund")]);
  assertEquals([row.commission_cents, row.taken_back_cents], [44955, 22478]);
  st.state.refunded = 89910;
  await event("refund");
  await event("refund");
  assertEquals(row.taken_back_cents, 44955);
});

Deno.test("dispute: open holds it and takes nothing; won lets it go on; lost takes it back whole, in any order of delivery", async () => {
  const { st, event, row } = await earned();
  // Stripe's event can arrive before its own list shows the dispute: the event is delivered again.
  await assertRejects(() => event("dispute"), Error, "no dispute yet");
  st.state.disputes = [{ status: "needs_response", created: AVAILABLE }];
  await event("dispute");
  assertEquals([row.disputed_at, row.taken_back_cents], ["2026-12-20T00:00:00.000Z", 0]);
  st.state.disputes = [{ status: "won", created: AVAILABLE }];
  await event("dispute");
  assertEquals([row.disputed_at, row.taken_back_cents], [null, 0]);
  st.state.disputes = [{ status: "lost", created: AVAILABLE }];
  await event("dispute");
  assertEquals([row.disputed_at, row.taken_back_cents], [null, 44955]);
  // The created event, late: Stripe's answer now is still lost.
  await event("dispute");
  assertEquals([row.disputed_at, row.taken_back_cents], [null, 44955]);
});

Deno.test("take back: a purchase with no commission asks Stripe nothing; Stripe down throws, so the event is delivered again", async () => {
  const none = store();
  const quiet = fakeStripe({ charged: 1 });
  assertEquals(await chargeChanged(none.fake.client, quiet.stripe, "premier", PURCHASE, "refund"), null);
  assertEquals(quiet.calls, []);
  const { st, event, row } = await earned();
  st.state.refunded = 89910;
  st.state.down = true;
  await assertRejects(() => event("refund"));
  assertEquals(row.taken_back_cents, 0);
});

// ── The cron ───────────────────────────────────────────────────────────────

Deno.test("sweep: records what a settle path missed, finishes what waits, and only reads Stripe; off, what exists is still kept up to date", async () => {
  const s = store({ refills: [premier(), premier({ id: "live", livemode: true })] });
  const st = fakeStripe({ charged: 89910 });
  assertEquals(await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 }), { recorded: 1, stepped: 0, failed: 0 });
  assertEquals(s.commissions.map((c) => [c.purchase_id, c.final_at !== null]), [[PURCHASE, true]]);
  assert(st.calls.every((call) => call.startsWith("GET ")), st.calls.join(", "));

  const off = store({ flag: false, refills: [premier()] });
  off.commissions.push({ ...s.commissions[0], final_at: null });
  st.state.refunded = 89910;
  assertEquals(await syncPartnerCommissions(off.fake.client, st.stripe, { livemode: false, limit: 100 }), { recorded: 0, stepped: 1, failed: 0, skipped: "flag_off" });
  assertEquals(off.commissions[0].taken_back_cents, 44955);
});

Deno.test("sweep: one row that fails never stops the others, and the pass stops at its time budget", async () => {
  const s = store({ refills: [premier({ id: "a" }), premier({ id: "b" })] });
  const st = fakeStripe({ charged: 89910 });
  await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 });
  for (const c of s.commissions) c.final_at = null;
  s.commissions[0].stripe_charge_id = null;
  const counts = await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100 });
  assertEquals([counts.stepped, counts.failed], [1, 1]);
  let t = 0;
  for (const c of s.commissions) c.final_at = null;
  assertEquals((await syncPartnerCommissions(s.fake.client, st.stripe, { livemode: false, limit: 100, clock: () => t += 30, budgetMs: 10 })).stopped, "time_budget");
});
