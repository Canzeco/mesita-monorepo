// A guest's Refund (MESITA-7131). What must never happen: two payouts for one
// refund, money sent before the place's money is in Mesita's hands, while the
// flag is off or of the other Stripe mode, an amount that is not the row's, a
// returned payout read as paid, or a date said while the place has not paid.
//
// The database and Stripe are fakes. The fake database decides the way
// refund_payout_open does; the SQL itself is tested in
// tests/database/refund_ticket.test.sql.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { StripeError } from "../integrations/stripe/stripe.ts";
import type { StripeV2Call } from "../integrations/stripe/stripe-v2.ts";
import type { PayeeRow, PayoutDeps } from "../payouts/payee.ts";
import { type PayoutRow, syncPayout } from "../payouts/payout.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { payRefund } from "./pay-refund.ts";
import { refundNoticeEvent } from "./refund-notices.ts";
import { type RefundFacts, refundState, refundTickets } from "./refund.ts";

type Json = Record<string, unknown>;

const ANA = "11111111-1111-4111-8111-111111111111";
const REFUND = "22222222-2222-4222-8222-222222222222";
const PAYEE = "33333333-3333-4333-8333-333333333333";
const ADMIN = "44444444-4444-4444-8444-444444444444";
const PLACE = "55555555-5555-4555-8555-555555555555";
const press = (n: number) => `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`;
const PAST = "2026-12-01T00:00:00.000Z";

function world(opts: { status?: string; flag?: boolean; amount?: number; guest?: string | null; refundLive?: boolean; payee?: Partial<PayeeRow> | null } = {}) {
  const refund = { id: REFUND, consumer_id: opts.guest === undefined ? ANA : opts.guest, amount_cents: opts.amount ?? 22_000, livemode: opts.refundLive ?? false, payout_id: null as string | null };
  const account = { status: opts.status ?? "settled" };
  const payees: PayeeRow[] = opts.payee === null ? [] : [{
    id: PAYEE,
    consumer_id: ANA,
    livemode: false,
    stripe_recipient_id: "acct_1",
    stripe_payout_method_id: "bank_1",
    ready: true,
    bank_changed_at: null,
    ...opts.payee,
  }];
  const payouts: PayoutRow[] = [];
  const state = { bank: "bank_1", loseAnswer: false, beforeOpen: () => {} };
  const rowsOf: Record<string, Json[]> = { payees: payees as unknown as Json[], payouts: payouts as unknown as Json[], consumer_notifications: [] };
  const table = async (op: FakeOp): Promise<FakeResult> => {
    await Promise.resolve();
    if (op.table === "app_config") return { data: { feature_flags: { global_payouts: opts.flag ?? true } } };
    if (op.table === "payout_config") return { data: { refund_account: "fa_refunds", referral_account: null } };
    const rows = rowsOf[op.table];
    if (!rows) throw new Error(`no such table here: ${op.table}`);
    const hit = rows.filter((r) =>
      Object.entries(op.filters).every(([key, want]) => {
        const [col, how] = key.split(":");
        if (how === "in") return (want as unknown[]).includes(r[col]);
        if (how === "is") return (r[col] ?? null) === want;
        return how ? true : r[col] === want;
      })
    );
    if (op.kind === "update") for (const r of hit) Object.assign(r, op.payload);
    const copies = hit.map((r) => ({ ...r }));
    return { data: op.single ? (copies[0] ?? null) : copies };
  };
  const facts = (): RefundFacts => ({
    refund_id: refund.id,
    consumer_id: refund.consumer_id,
    commerce_account_id: PLACE,
    place_id: PLACE,
    amount_cents: refund.amount_cents,
    currency: "mxn",
    ended_at: PAST,
    account_status: account.status,
    not_recovered_at: null,
    place_paid_at: null,
    available_on: null,
    payee: payees[0] ?? null,
    payout: payouts.find((p) => p.id === refund.payout_id) ?? null,
  });
  const rpc = (name: string, a: Json): FakeResult => {
    if (name === "commerce_refund_facts") {
      const mine = a.p_livemode === refund.livemode && refund.amount_cents > 0 && (!a.p_refund_id || a.p_refund_id === refund.id);
      return { data: mine ? [structuredClone(facts())] : [] };
    }
    if (name !== "refund_payout_open") throw new Error(`no such function here: ${name}`);
    state.beforeOpen();
    const same = payouts.find((p) => p.request_id === a.p_request_id);
    if (same) return { data: { result: "joined", payout: { ...same } } };
    const taken = payouts.find((p) => p.status !== "canceled");
    if (taken) return { data: { result: "taken", payout: { ...taken } } };
    if (account.status !== "settled") return { data: { code: "not_settled" } };
    if (refund.amount_cents !== a.p_amount_cents || a.p_currency !== "mxn") return { data: { code: "changed" } };
    const row = {
      id: crypto.randomUUID(),
      request_id: String(a.p_request_id),
      payee_id: PAYEE,
      livemode: false,
      kind: "refund",
      pays: a.p_pays as string[],
      amount_cents: Number(a.p_amount_cents),
      currency: "mxn",
      financial_account: "fa_refunds",
      stripe_payout_method_id: payees[0].stripe_payout_method_id!,
      stripe_payout_id: null,
      status: "sending",
      failure_code: null,
      failure_detail: null,
      pressed_by: String(a.p_pressed_by),
      version: 0,
      created_at: new Date(Date.now() + payouts.length).toISOString(),
      posted_at: null,
      returned_at: null,
    } as PayoutRow;
    payouts.push(row);
    refund.payout_id = row.id;
    return { data: { result: "opened", payout: { ...row } } };
  };

  // Stripe's payouts API: one payout per idempotency key.
  const intents = new Map<string, Json>();
  const byKey = new Map<string, Json>();
  const stripe: StripeV2Call = async (method, path, params, o) => {
    await Promise.resolve();
    if (path.startsWith("money_management/financial_accounts/")) return { livemode: false, status: "open", balance: { available: { usd: { value: 10_000_000, currency: "usd" } } } };
    if (path === "money_management/payout_methods") {
      return { data: [{ id: state.bank, created: PAST, type: "bank_account", bank_account: { archived: false }, usage_status: { payments: "eligible" } }] };
    }
    if (path.startsWith("core/accounts")) {
      return { id: "acct_1", livemode: false, configuration: { recipient: { capabilities: { bank_accounts: { local: { status: "active" } } } } }, defaults: { payout_methods: { mxn: state.bank } } };
    }
    if (method === "POST" && path === "money_management/payout_intents") {
      const key = o!.idempotencyKey!;
      let intent = byKey.get(key);
      if (!intent) {
        intent = { id: `poi_${intents.size + 1}`, livemode: false, status: "processing", status_transitions: {}, next_action: null, metadata: params!.metadata, request: params };
        byKey.set(key, intent);
        intents.set(String(intent.id), intent);
      }
      if (state.loseAnswer) {
        state.loseAnswer = false;
        throw new TypeError("the connection dropped");
      }
      return { ...intent };
    }
    const [, , id, action] = path.split("/");
    const intent = intents.get(id);
    if (!intent) throw new StripeError(path, "invalid_request_error", "not_found", 404, "No such payout");
    if (action === "cancel") intent.status = "canceled";
    return { ...intent };
  };
  const deps: PayoutDeps = { admin: fakeAdmin({ table, rpc }).client, stripe, livemode: false, wait: () => Promise.resolve() };
  const stripeSays = async (n: number, next: Json) => {
    Object.assign(intents.get(`poi_${n}`)!, next);
    await syncPayout(deps, payouts[n - 1].id);
  };
  return {
    refund,
    account,
    payouts,
    intents,
    state,
    pay: (n: number, expected_cents = refund.amount_cents) => payRefund(deps, { request_id: press(n), refund_id: REFUND, expected_cents, pressed_by: ADMIN }),
    at: () => refundState(facts())?.state ?? "gone",
    posted: (n: number) => stripeSays(n, { status: "posted", status_transitions: { posted_at: "2026-12-16T13:00:00Z" }, next_action: null }),
    returned: (n: number) => stripeSays(n, { status: "requires_action", status_transitions: { posted_at: "2026-12-16T13:00:00Z" }, next_action: { type: "handle_failure", handle_failure: { failure_reason: "payout_method_declined" } } }),
  };
}
const code = (r: { ok: boolean }) => (r as { code?: string }).code ?? "ok";

Deno.test("one refund, one payout: two presses at once, the same press again, and a new press", async () => {
  const w = world();
  const [x, y] = await Promise.all([w.pay(1), w.pay(2)]);
  assert(x.ok && y.ok);
  assertEquals(x.payout.id, y.payout.id);
  assert((await w.pay(1)).ok);
  assertEquals([w.payouts.length, w.intents.size], [1, 1]);
  const sent = [...w.intents.values()][0].request as { amount: unknown };
  assertEquals(sent.amount, { value: 22_000, currency: "mxn" });
  assertEquals(w.at(), "on_its_way");
  await w.posted(1);
  assertEquals([w.at(), code(await w.pay(3)), w.intents.size], ["paid", "already_paid", 1]);
});

Deno.test("nothing is sent unless the account is settled, the flag is on, the mode is the same and somebody can be paid", async () => {
  for (const status of ["payment_due", "in_collection", "clearing"]) {
    const w = world({ status });
    assertEquals([code(await w.pay(1)), w.intents.size], ["not_settled", 0]);
  }
  const refusals: [Parameters<typeof world>[0], string][] = [
    [{ flag: false }, "not_available"],
    [{ refundLive: true }, "gone"],
    [{ amount: 0 }, "gone"],
    [{ guest: null }, "gone"],
    [{ payee: null }, "needs_bank"],
  ];
  for (const [opts, want] of refusals) {
    const w = world(opts);
    assertEquals([code(await w.pay(1)), w.intents.size], [want, 0]);
  }
});

Deno.test("what moves between the read and the opening pays nothing: the place's dispute, another amount", async () => {
  const disputed = world();
  disputed.state.beforeOpen = () => void (disputed.account.status = "payment_due");
  assertEquals([code(await disputed.pay(1)), disputed.intents.size], ["not_settled", 0]);
  const smaller = world();
  smaller.state.beforeOpen = () => void (smaller.refund.amount_cents = 2_000);
  assertEquals([await smaller.pay(1), smaller.intents.size], [{ ok: false, code: "changed", amount_cents: 2_000 }, 0]);
  // Nor an amount staff did not confirm.
  const other = world();
  assertEquals([await other.pay(1, 21_999), other.payouts.length], [{ ok: false, code: "changed", amount_cents: 22_000 }, 0]);
});

Deno.test("a press after a lost answer finishes the same payout, and waits when the place's money went back", async () => {
  const w = world();
  w.state.loseAnswer = true;
  assertEquals(code(await w.pay(1)), "stripe");
  w.account.status = "payment_due";
  assertEquals(code(await w.pay(2)), "not_settled");
  w.account.status = "settled";
  assert((await w.pay(2)).ok);
  assertEquals([w.payouts.length, w.intents.size], [1, 1]);
});

Deno.test("a returned payout asks for a bank account, then is paid again to the new one", async () => {
  const w = world();
  await w.pay(1);
  await w.posted(1);
  // Paid stays paid when the place disputes later.
  w.account.status = "payment_due";
  assertEquals(w.at(), "paid");
  await w.returned(1);
  assertEquals(w.at(), "waiting");
  w.account.status = "settled";
  assertEquals(w.at(), "needs_bank");
  w.state.bank = "bank_2";
  assert((await w.pay(2)).ok);
  assertEquals(w.payouts.map((p) => [p.status, p.stripe_payout_method_id]), [["canceled", "bank_1"], ["sending", "bank_2"]]);
});

Deno.test("the state, and what the guest reads: no date while waiting, nothing of an empty refund", () => {
  const base: RefundFacts = {
    refund_id: REFUND,
    consumer_id: ANA,
    commerce_account_id: PLACE,
    place_id: PLACE,
    amount_cents: 22_000,
    currency: "mxn",
    ended_at: PAST,
    account_status: "payment_due",
    not_recovered_at: null,
    place_paid_at: "2026-12-10T00:00:00Z",
    available_on: "2026-12-20T00:00:00Z",
    payee: null,
    payout: null,
  };
  const at = (over: Partial<RefundFacts>) => refundState({ ...base, ...over })?.state ?? null;
  const ready = { ready: true, stripe_payout_method_id: "bank_1" };
  assertEquals(
    [at({}), at({ account_status: "in_collection", payee: ready }), at({ account_status: "clearing" }), at({ account_status: "settled" }), at({ account_status: "settled", payee: ready }), at({ amount_cents: 0 })],
    ["waiting", "waiting", "clearing", "needs_bank", "ready", null],
  );
  assertEquals(refundTickets([base, { ...base, amount_cents: 0 }], true).map((t) => [t.ticket_status, t.place_paid_at, t.available_on]), [["waiting", null, null]]);
  assertEquals(refundTickets([{ ...base, account_status: "clearing" }], true)[0].available_on, "2026-12-20T00:00:00Z");
  // No bank account is asked for while nobody can add one.
  assertEquals([true, false].map((open) => refundTickets([{ ...base, account_status: "settled" }], open)[0].ticket_status), ["needs_bank", "ready"]);
});

Deno.test("what could not be recovered says so, asks for nothing, and a payment that comes later wins", () => {
  const lost: RefundFacts = {
    refund_id: REFUND, consumer_id: ANA, commerce_account_id: PLACE, place_id: PLACE, amount_cents: 22_000, currency: "mxn", ended_at: PAST,
    account_status: "in_collection", not_recovered_at: "2026-12-16T00:00:00Z", place_paid_at: "2026-12-10T00:00:00Z", available_on: "2026-12-20T00:00:00Z",
    payee: null, payout: null,
  };
  const [t] = refundTickets([lost], true);
  assertEquals([t.ticket_status, t.not_recovered_at, t.place_paid_at, t.available_on, t.bounced], ["not_recovered", "2026-12-16T00:00:00Z", null, null, false]);
  assertEquals(refundState({ ...lost, account_status: "clearing", not_recovered_at: null })?.state, "clearing");
  // Money that already left is not lost, whatever staff say later.
  assertEquals(refundState({ ...lost, payout: { status: "posted", stripe_payout_id: "po_1", created_at: PAST } as PayoutRow })?.state, "paid");
});

Deno.test("a push opens the refund and says no amount", () => {
  const row = (kind: string, payload: Json) => ({ id: press(7), consumer_id: ANA, kind, payload });
  const paid = refundNoticeEvent(row("refund_paid", { refund_id: REFUND, place_name: "Probe", amount_cents: 22_000 }))!;
  assertEquals(paid.message("en"), { title: "Probe", body: "Your Refund was paid to your bank.", data: { kind: "refund_paid", refund_id: REFUND } });
  assertEquals(refundNoticeEvent(row("bank_changed", {}))?.message("en").title, "Mesita");
  assertEquals(refundNoticeEvent(row("refund_paid", {})), null);
  assertEquals(refundNoticeEvent(row("booking", { refund_id: REFUND })), null);
});
