// Paying referral commissions (MESITA-7132). What must never happen: two
// payouts for one press or for the same commissions, money sent for a
// commission that is clearing, on hold, taken back or of the other Stripe
// mode, money sent while the flag is off or Stripe has no bank account, a
// refund after the payment forgotten, or a returned payout read as paid.
//
// The database and Stripe are fakes. The fake database counts the way the
// SQL does (partner_commission_standing, referral_ledger,
// referral_payout_open); the SQL itself is tested in
// tests/database/referral_payouts.test.sql.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { fromFileUrl } from "jsr:@std/path@1";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import type { StripeV2Call } from "../integrations/stripe/stripe-v2.ts";
import type { PayeeRow } from "../payouts/payee.ts";
import { type PayoutRow, syncPayout } from "../payouts/payout.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import type { CommissionRow } from "./commission-rules.ts";
import { chargeChanged } from "./commission.ts";
import { type CommissionPayoutDeps, payCommissions } from "./commission-payout.ts";

type Json = Record<string, unknown>;

const ANA = "11111111-1111-4111-8111-111111111111";
const PARTNER = "22222222-2222-4222-8222-222222222222";
const PAYEE = "33333333-3333-4333-8333-333333333333";
const ADMIN = "44444444-4444-4444-8444-444444444444";
const press = (n: number) => `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`;
const PAST = "2026-12-01T00:00:00.000Z";
const FUTURE = "2999-01-01T00:00:00.000Z";

type Commission = CommissionRow & { updated_at?: string };
type Charge = { amount: number; refunded: number; disputes: Array<{ status: string; created: number }>; available: string };

let made = 0;
/** A commission of half of `paid`, final, its money available, in test mode. */
const commission = (id: string, paid: number, over: Partial<Commission> = {}): Commission => ({
  id,
  partner_id: PARTNER,
  code: "MESA2026",
  purchase_kind: "premier",
  purchase_id: `purchase-${id}`,
  amount_paid_cents: paid,
  commission_cents: paid / 2,
  currency: "usd",
  livemode: false,
  stripe_charge_id: `ch_${id}`,
  created_at: new Date(Date.parse(PAST) + ++made).toISOString(),
  taken_back_cents: 0,
  final_at: PAST,
  available_on: PAST,
  disputed_at: null,
  payout_id: null,
  ...over,
});

function world(
  opts: {
    commissions: Commission[];
    flag?: boolean;
    payee?: Partial<PayeeRow> | null;
    livemode?: boolean;
    account?: string | null;
    minimum?: number;
    noChargesKey?: boolean;
  },
) {
  const livemode = opts.livemode ?? false;
  const commissions = opts.commissions;
  const payees: PayeeRow[] = opts.payee === null ? [] : [{
    id: PAYEE,
    consumer_id: ANA,
    livemode,
    stripe_recipient_id: "acct_1",
    stripe_payout_method_id: "bank_1",
    ready: true,
    bank_changed_at: null,
    ...opts.payee,
  }];
  const payouts: PayoutRow[] = [];
  const charges = new Map<string, Charge>();
  const purchases: Json[] = [];
  /** A commission's charge at Stripe and its purchase row. */
  const bought = (c: Commission) => {
    charges.set(c.stripe_charge_id!, { amount: c.amount_paid_cents, refunded: 0, disputes: [], available: c.available_on ?? PAST });
    purchases.push({ id: c.purchase_id, partner_code: c.code, livemode: c.livemode, stripe_payment_intent_id: null, status: "granted" });
  };
  commissions.forEach(bought);
  const account = opts.account === undefined ? "fa_referrals" : opts.account;
  const rowsOf: Record<string, Json[]> = {
    payees: payees as unknown as Json[],
    payouts: payouts as unknown as Json[],
    partner_commissions: commissions as unknown as Json[],
    partners: [{ id: PARTNER, consumer_id: ANA, deactivated_at: null }],
    premier_refill_purchases: purchases,
  };
  const matches = (row: Json, op: FakeOp) =>
    Object.entries(op.filters).every(([key, want]) => {
      const [col, how] = key.split(":");
      if (how === "in") return (want as unknown[]).includes(row[col]);
      if (how === "is") return (row[col] ?? null) === want;
      if (how === "lt") return Number(row[col]) < Number(want);
      return row[col] === want;
    });
  const table = async (op: FakeOp): Promise<FakeResult> => {
    await Promise.resolve();
    if (op.table === "app_config") return { data: { feature_flags: { global_payouts: opts.flag ?? true, genesis_partners: true } } };
    if (op.table === "payout_config") return { data: { refund_account: null, referral_account: account } };
    const rows = rowsOf[op.table];
    if (!rows) throw new Error(`no such table here: ${op.table}`);
    const hit = rows.filter((r) => matches(r, op));
    if (op.kind === "update") for (const r of hit) Object.assign(r, op.payload);
    else if (op.kind !== "select") throw new Error(`unexpected ${op.kind} on ${op.table}`);
    const copies = hit.map((r) => ({ ...r }));
    if (op.table === "payouts") copies.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return { data: op.single ? (copies[0] ?? null) : copies };
  };

  // partner_commission_standing and referral_ledger, as the SQL counts.
  const sent = (c: Commission) => payouts.some((p) => p.id === c.payout_id && (p.status === "sending" || p.status === "posted"));
  const kept = (c: Commission) => (sent(c) && c.disputed_at ? 0 : c.commission_cents - c.taken_back_cents);
  const standing = (c: Commission) =>
    sent(c)
      ? "in_payout"
      : c.commission_cents <= c.taken_back_cents
      ? "void"
      : c.disputed_at
      ? "on_hold"
      : !c.final_at || !c.available_on || Date.parse(c.available_on) > Date.now()
      ? "clearing"
      : "payable";
  const ledger = (mode: boolean) =>
    [...new Set(commissions.filter((c) => c.livemode === mode).map((c) => c.currency))].map((currency) => {
      const mine = commissions.filter((c) => c.livemode === mode && c.currency === currency);
      const payable = mine.filter((c) => standing(c) === "payable");
      const sentCents = payouts.filter((p) => p.livemode === mode && p.currency === currency && (p.status === "sending" || p.status === "posted")).reduce((t, p) => t + p.amount_cents, 0);
      const debt = sentCents - mine.filter(sent).reduce((t, c) => t + kept(c), 0);
      const amount = payable.length === 0 ? 0 : Math.max(0, payable.reduce((t, c) => t + kept(c), 0) - debt);
      return {
        partner_id: PARTNER,
        currency,
        debt_cents: debt,
        pays: payable.map((c) => c.id).sort(),
        amount_cents: amount,
        below_minimum: currency === "usd" && amount > 0 && opts.minimum !== undefined && amount < opts.minimum,
      };
    });
  const payoutOpen = (args: Json): Json => {
    const payee = payees.find((p) => p.consumer_id === args.p_consumer_id && p.livemode === args.p_livemode)!;
    const same = payouts.find((p) => p.request_id === args.p_request_id);
    if (same) return { result: "joined", payout: { ...same } };
    const taken = payouts.find((p) => p.status !== "canceled" && p.pays.some((id) => (args.p_pays as string[]).includes(id)));
    if (taken) return { result: "taken", payout: { ...taken } };
    const row: PayoutRow = {
      id: crypto.randomUUID(),
      request_id: String(args.p_request_id),
      payee_id: payee.id,
      livemode: payee.livemode,
      kind: "referral",
      pays: args.p_pays as string[],
      amount_cents: Number(args.p_amount_cents),
      currency: String(args.p_currency),
      financial_account: account!,
      stripe_payout_method_id: payee.stripe_payout_method_id!,
      stripe_payout_id: null,
      status: "sending",
      failure_code: null,
      failure_detail: null,
      pressed_by: String(args.p_pressed_by),
      version: 1,
      created_at: new Date(Date.now() + payouts.length).toISOString(),
      posted_at: null,
      returned_at: null,
    };
    payouts.push(row);
    return { result: "opened", payout: { ...row } };
  };
  const rpc = (name: string, args: Json): FakeResult => {
    if (name === "referral_ledger") return { data: ledger(Boolean(args.p_livemode)) };
    if (name !== "referral_payout_open") throw new Error(`no such function here: ${name}`);
    const pays = [...(args.p_pays as string[])].sort();
    if (payouts.some((p) => p.request_id === args.p_request_id || (p.status !== "canceled" && p.pays.some((id) => pays.includes(id))))) return { data: payoutOpen(args) };
    const next = ledger(Boolean(args.p_livemode)).find((l) => l.currency === args.p_currency);
    if (!next || next.amount_cents <= 0) return { data: { code: "nothing_ready" } };
    if (JSON.stringify(next.pays) !== JSON.stringify(pays) || next.amount_cents !== args.p_amount_cents) return { data: { code: "changed" } };
    if (next.below_minimum) return { data: { code: "below_minimum" } };
    const answer = payoutOpen(args);
    for (const c of commissions) if (pays.includes(c.id)) c.payout_id = (answer.payout as PayoutRow).id;
    return { data: answer };
  };

  // Stripe's payouts API: one payout per idempotency key.
  const intents = new Map<string, Json>();
  const byKey = new Map<string, Json>();
  const v2: StripeV2Call = async (method, path, params, o) => {
    await Promise.resolve();
    if (path.startsWith("money_management/financial_accounts/")) {
      return { id: path.split("/")[2], livemode, status: "open", balance: { available: { usd: { value: 10_000_000, currency: "usd" } } } };
    }
    if (method === "GET" && path === "money_management/payout_methods") {
      return { data: [{ id: "bank_1", created: PAST, type: "bank_account", bank_account: { archived: false }, usage_status: { payments: "eligible" } }] };
    }
    if (path.startsWith("core/accounts")) {
      return {
        id: path.split("/")[2],
        livemode,
        configuration: { recipient: { capabilities: { bank_accounts: { local: { status: "active" } } } } },
        defaults: { payout_methods: { mxn: "bank_1" } },
      };
    }
    if (method === "POST" && path === "money_management/payout_intents") {
      const key = o!.idempotencyKey!;
      let intent = byKey.get(key);
      if (!intent) {
        intent = { id: `poi_${intents.size + 1}`, livemode, status: "processing", status_transitions: {}, next_action: null, metadata: params!.metadata, request: params };
        byKey.set(key, intent);
        intents.set(String(intent.id), intent);
      }
      return { ...intent };
    }
    const [, , id, action] = path.split("/");
    const intent = intents.get(id);
    if (!intent) throw new StripeError(path, "invalid_request_error", "not_found", 404, "No such payout");
    if (action === "cancel") intent.status = "canceled";
    return { ...intent };
  };
  // Stripe's charges, read with the buyers' key. Reads only.
  const v1Calls: string[] = [];
  const v1: StripeCall = async (method, path) => {
    v1Calls.push(`${method} ${path}`);
    await Promise.resolve();
    if (method !== "GET") throw new Error(`unexpected ${method} ${path}`);
    if (path === "disputes") return { data: [] };
    const id = path.split("/")[1];
    const ch = charges.get(id)!;
    return {
      id,
      paid: true,
      status: "succeeded",
      amount: ch.amount,
      amount_refunded: ch.refunded,
      disputed: ch.disputes.length > 0,
      balance_transaction: { amount: ch.amount, currency: commissions.find((c) => c.stripe_charge_id === id)!.currency, available_on: Date.parse(ch.available) / 1000 },
    };
  };
  const fake = fakeAdmin({ table, rpc });
  const deps: CommissionPayoutDeps = { admin: fake.client, stripe: v2, livemode, wait: () => Promise.resolve(), charges: opts.noChargesKey ? null : v1 };
  // What staff see and confirm, unless the case says another amount.
  const owed = (currency: string) =>
    payouts.find((p) => p.currency === currency && p.status === "sending" && !p.stripe_payout_id)?.amount_cents ??
      ledger(livemode).find((l) => l.currency === currency)?.amount_cents ?? 0;
  const pay = (n: number, currency = "usd", expected_cents = owed(currency)) =>
    payCommissions(deps, { request_id: press(n), consumer_id: ANA, currency, expected_cents, pressed_by: ADMIN });
  const sentTo = () => [...intents.values()].map((i) => (i.request as { amount: { value: number; currency: string } }).amount);
  const settle = (id: string, next: Json) => void Object.assign(intents.get(id)!, next);
  return {
    commissions,
    payees,
    payouts,
    charges,
    intents,
    deps,
    pay,
    sentTo,
    v1,
    v1Calls,
    /** One more purchase paid with the code. */
    earn: (id: string, paid: number) => {
      const c = commission(id, paid);
      commissions.push(c);
      bought(c);
    },
    posted: (id: string) => settle(id, { status: "posted", status_transitions: { posted_at: "2026-12-16T13:00:00Z" }, next_action: null }),
    returned: (id: string) =>
      settle(id, { status: "requires_action", status_transitions: { posted_at: "2026-12-16T13:00:00Z" }, next_action: { type: "handle_failure", handle_failure: { failure_reason: "payout_method_declined" } } }),
  };
}

Deno.test("one press sends one payout with everything that can be paid in that currency, and nothing else", async () => {
  const w = world({
    commissions: [
      commission("a", 20_000),
      commission("b", 16_000),
      commission("pesos", 400_000, { currency: "mxn" }),
      commission("clearing", 9_000, { available_on: FUTURE }),
      commission("not-final", 9_000, { final_at: null }),
      commission("on-hold", 9_000, { disputed_at: PAST }),
      commission("taken-back", 9_000, { taken_back_cents: 4_500 }),
      commission("live", 9_000, { livemode: true }),
    ],
  });
  const res = await w.pay(1);
  assert(res.ok);
  assertEquals([res.payout.kind, res.payout.amount_cents, res.payout.currency, res.payout.pays], ["referral", 18_000, "usd", ["a", "b"]]);
  assertEquals(w.sentTo(), [{ value: 18_000, currency: "usd" }]);
  assertEquals(w.commissions.filter((c) => c.payout_id).map((c) => c.id), ["a", "b"]);
  // The pesos are their own press, and their own payout.
  const pesos = await w.pay(2, "mxn");
  assert(pesos.ok);
  assertEquals(w.sentTo(), [{ value: 18_000, currency: "usd" }, { value: 200_000, currency: "mxn" }]);
});

Deno.test("a double press sends once: the same press twice at once, the same press again, and a new press for the same money", async () => {
  const w = world({ commissions: [commission("a", 20_000)] });
  const [x, y] = await Promise.all([w.pay(1), w.pay(1)]);
  assert(x.ok && y.ok);
  assertEquals(x.payout.id, y.payout.id);
  const again = await w.pay(1);
  assert(again.ok && again.joined);
  assertEquals((await w.pay(2)).ok, false);
  assertEquals([(await w.pay(2) as { code: string }).code, w.payouts.length, w.intents.size], ["nothing_ready", 1, 1]);
});

Deno.test("a refund before the payment makes the payout smaller, even when its event has not arrived; a whole one leaves nothing to pay", async () => {
  const w = world({ commissions: [commission("a", 20_000), commission("b", 16_000)] });
  w.charges.get("ch_a")!.refunded = 10_000;
  // Staff confirmed 18,000: nothing is sent until they see what it is now.
  assertEquals([await w.pay(1), w.intents.size], [{ ok: false, code: "changed", amount_cents: 13_000 }, 0]);
  const res = await w.pay(1, "usd", 13_000);
  assert(res.ok);
  assertEquals([res.payout.amount_cents, w.commissions[0].taken_back_cents], [5_000 + 8_000, 5_000]);

  const gone = world({ commissions: [commission("a", 20_000)] });
  gone.charges.get("ch_a")!.refunded = 20_000;
  assertEquals([(await gone.pay(1) as { code: string }).code, gone.intents.size], ["nothing_ready", 0]);
});

Deno.test("a refund after the payment comes off the next payout, and a debt larger than the next one sends nothing until it is covered", async () => {
  const w = world({ commissions: [commission("a", 20_000)] });
  const first = await w.pay(1);
  assert(first.ok);
  w.posted(first.payout.stripe_payout_id!);
  await syncPayout(w.deps, first.payout.id);
  // The buyer is refunded in full: the 10,000 already sent is owed back.
  w.charges.get("ch_a")!.refunded = 20_000;
  await chargeChanged(w.deps.admin, w.v1, "premier", "purchase-a", "refund");
  assertEquals(w.commissions[0].taken_back_cents, 10_000);

  w.earn("b", 12_000);
  assertEquals([(await w.pay(2) as { code: string }).code, w.intents.size], ["nothing_ready", 1]);
  w.earn("c", 14_000);
  const next = await w.pay(3);
  assert(next.ok);
  assertEquals([next.payout.amount_cents, next.payout.pays], [6_000 + 7_000 - 10_000, ["b", "c"]]);
});

Deno.test("an amount staff did not confirm is never sent: one more commission, a payout Stripe never confirmed, another sum", async () => {
  const w = world({ commissions: [commission("a", 20_000)] });
  w.earn("b", 2_000);
  for (const seen of [10_000, 12_000, 0]) {
    assertEquals([await w.pay(1, "usd", seen), w.intents.size, w.payouts.length], [{ ok: false, code: "changed", amount_cents: 11_000 }, 0, 0]);
  }
  assert((await w.pay(1, "usd", 11_000)).ok);
  // The same press again is the same payout, whatever amount it names.
  const again = await w.pay(1, "usd", 5);
  assert(again.ok && again.joined);
  assertEquals(w.sentTo(), [{ value: 11_000, currency: "usd" }]);
  // One Stripe never confirmed is finished only as the amount it carries.
  w.payouts[0].stripe_payout_id = null;
  w.earn("c", 2_000);
  assertEquals(await w.pay(2, "usd", 1_000), { ok: false, code: "changed", amount_cents: 11_000 });
  assert((await w.pay(2, "usd", 11_000)).ok);
  assertEquals([w.intents.size, w.payouts.length], [1, 1]);
});

Deno.test("a payout the bank returned makes its commissions payable again, and they are sent once more", async () => {
  const w = world({ commissions: [commission("a", 20_000)] });
  const first = await w.pay(1);
  assert(first.ok);
  w.returned(first.payout.stripe_payout_id!);
  const after = await syncPayout(w.deps, first.payout.id);
  assertEquals([after.status, after.returned_at !== null], ["needs_bank", true]);
  const second = await w.pay(2);
  assert(second.ok);
  assertEquals([second.payout.id !== first.payout.id, second.payout.amount_cents, second.payout.pays], [true, 10_000, ["a"]]);
  assertEquals([w.payouts.find((p) => p.id === first.payout.id)!.status, w.commissions[0].payout_id], ["canceled", second.payout.id]);
});

Deno.test("nothing is sent while the flag is off, with no bank account, with a bank account Stripe cannot pay, with no money account, or when Stripe cannot be read", async () => {
  const commissions = () => [commission("a", 20_000)];
  const cases: Array<[string, ReturnType<typeof world>]> = [
    ["not_available", world({ commissions: commissions(), flag: false })],
    ["needs_bank", world({ commissions: commissions(), payee: null })],
    ["needs_bank", world({ commissions: commissions(), payee: { stripe_recipient_id: null, stripe_payout_method_id: null, ready: false } })],
    ["not_set_up", world({ commissions: commissions(), account: null })],
    ["stripe_off", world({ commissions: commissions(), noChargesKey: true })],
  ];
  for (const [code, w] of cases) {
    assertEquals([(await w.pay(1) as { code: string }).code, w.intents.size, w.payouts.length], [code, 0, 0], code);
    assertEquals(w.commissions[0].payout_id, null, "the commission is still owed");
  }
});

Deno.test("test and live never mix: a live press pays live commissions to the live bank account only", async () => {
  const w = world({ livemode: true, commissions: [commission("test", 20_000), commission("live", 16_000, { livemode: true })] });
  const res = await w.pay(1);
  assert(res.ok);
  assertEquals([res.payout.livemode, res.payout.pays, res.payout.amount_cents], [true, ["live"], 8_000]);
  // A person with a bank account in test mode only is not paid live money.
  const other = world({ livemode: true, payee: { livemode: false }, commissions: [commission("live", 16_000, { livemode: true })] });
  assertEquals([(await other.pay(1) as { code: string }).code, other.intents.size], ["needs_bank", 0]);
});

Deno.test("under the least a payout may send, when one is set, nothing is sent", async () => {
  const w = world({ commissions: [commission("a", 20_000)], minimum: 50_000 });
  assertEquals([(await w.pay(1) as { code: string }).code, w.intents.size], ["below_minimum", 0]);
});

Deno.test("no path makes a Connect transfer or a connected account for a referrer any more", async () => {
  const dir = fromFileUrl(new URL("./", import.meta.url));
  for await (const file of Deno.readDir(dir)) {
    if (!file.name.endsWith(".ts") || file.name.endsWith(".test.ts")) continue;
    const src = await Deno.readTextFile(`${dir}${file.name}`);
    for (const banned of ['"transfers"', "transfers/", '"accounts"', "account_links", "login_links", "stripe_account_id"]) {
      assert(!src.includes(banned), `${file.name} still says ${banned}`);
    }
    // The only writes to Stripe from here go through _shared/payouts.
    assert(!/stripe\(\s*"(POST|DELETE)"/.test(src) && !/charges\(\s*"(POST|DELETE)"/.test(src), `${file.name} writes to Stripe`);
  }
});
