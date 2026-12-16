// Staff's Pay button (MESITA-7133). What must never happen: two payouts for
// one refund when two admins press or a request is sent again, a row nobody
// confirmed at that amount, a refund paid with another restaurant's money, a
// failed row that stops or hides the others, or a press while the flag is off.
//
// The database and Stripe are fakes; refund_payout_open's own rules run in
// tests/database/refund_ticket.test.sql.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { StripeV2Call } from "../integrations/stripe/stripe-v2.ts";
import type { CommissionPayoutDeps } from "../partners/commission-payout.ts";
import type { PayoutRow } from "../payouts/payout.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { cancelFailed, MAX_ROWS, payPayouts, type PressResult, readPresses } from "./payouts-pay.ts";

type Json = Record<string, unknown>;

const id = (kind: number, n: number) => `${String(kind).repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = id(4, 1);
const OTHER_ADMIN = id(4, 2);
const press = (n: number) => id(6, n);
const refundId = (n: number) => id(2, n);
const guest = (n: number) => id(1, n);

/** Guests 1..n, each with a refund of 22,000 under their own restaurant's account. */
function world(opts: { refunds: number; flag?: boolean; noBank?: number[]; unsettled?: number[]; breaks?: number[] }) {
  const refunds = Array.from({ length: opts.refunds }, (_, i) => ({
    n: i + 1,
    amount_cents: 22_000,
    status: opts.unsettled?.includes(i + 1) ? "payment_due" : "settled",
    payout_id: null as string | null,
  }));
  const payees = refunds.filter((r) => !opts.noBank?.includes(r.n)).map((r) => ({
    id: id(3, r.n),
    consumer_id: guest(r.n),
    livemode: false,
    stripe_recipient_id: `acct_${r.n}`,
    stripe_payout_method_id: "bank_1",
    ready: true,
    bank_changed_at: null,
  }));
  const payouts: PayoutRow[] = [];
  const log: Json[] = [];
  const table = async (op: FakeOp): Promise<FakeResult> => {
    await Promise.resolve();
    if (op.table === "app_config") return { data: { feature_flags: { global_payouts: opts.flag ?? true } } };
    if (op.table === "payout_config") return { data: { refund_account: "fa_refunds", referral_account: null } };
    if (op.table === "admin_operator_events") {
      log.push(op.payload as Json);
      return { data: null };
    }
    const rows = ({ payees, payouts } as unknown as Record<string, Json[]>)[op.table];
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
  const rpc = (name: string, a: Json): FakeResult => {
    const of = (want: unknown) => refunds.find((r) => refundId(r.n) === want);
    if (name === "commerce_refund_facts") {
      const r = of(a.p_refund_id)!;
      if (opts.breaks?.includes(r.n)) return { error: { message: "the database went away" } };
      return {
        data: [{
          refund_id: refundId(r.n),
          consumer_id: guest(r.n),
          commerce_account_id: id(5, r.n),
          place_id: id(7, r.n),
          amount_cents: r.amount_cents,
          currency: "mxn",
          ended_at: "2026-12-01T00:00:00Z",
          account_status: r.status,
          place_paid_at: null,
          available_on: null,
          payee: payees.find((p) => p.consumer_id === guest(r.n)) ?? null,
          payout: structuredClone(payouts.find((p) => p.id === r.payout_id) ?? null),
        }],
      };
    }
    if (name !== "refund_payout_open") throw new Error(`no such function here: ${name}`);
    const same = payouts.find((p) => p.request_id === a.p_request_id);
    if (same) return { data: { result: "joined", payout: { ...same } } };
    const r = of((a.p_pays as string[])[0])!;
    const taken = payouts.find((p) => p.id === r.payout_id && p.status !== "canceled");
    if (taken) return { data: { result: "taken", payout: { ...taken } } };
    if (r.status !== "settled") return { data: { code: "not_settled" } };
    if (r.amount_cents !== a.p_amount_cents) return { data: { code: "changed" } };
    const row = {
      id: crypto.randomUUID(),
      request_id: a.p_request_id,
      payee_id: id(3, r.n),
      livemode: false,
      kind: "refund",
      pays: a.p_pays,
      amount_cents: a.p_amount_cents,
      currency: "mxn",
      financial_account: "fa_refunds",
      stripe_payout_method_id: "bank_1",
      stripe_payout_id: null,
      status: "sending",
      failure_code: null,
      failure_detail: null,
      pressed_by: a.p_pressed_by,
      version: 0,
      created_at: new Date().toISOString(),
      posted_at: null,
      returned_at: null,
    } as PayoutRow;
    payouts.push(row);
    r.payout_id = row.id;
    return { data: { result: "opened", payout: { ...row } } };
  };
  const byKey = new Map<string, Json>();
  const stripe: StripeV2Call = async (method, path, params, o) => {
    await Promise.resolve();
    if (path.startsWith("money_management/financial_accounts/")) return { livemode: false, status: "open", balance: { available: { usd: { value: 10_000_000 } } } };
    if (path === "money_management/payout_methods") {
      return { data: [{ id: "bank_1", created: "2026-12-01T00:00:00Z", type: "bank_account", bank_account: { archived: false }, usage_status: { payments: "eligible" } }] };
    }
    if (path.startsWith("core/accounts")) {
      return { id: path.split("/")[2], livemode: false, configuration: { recipient: { capabilities: { bank_accounts: { local: { status: "active" } } } } }, defaults: { payout_methods: { mxn: "bank_1" } } };
    }
    if (method === "POST" && path === "money_management/payout_intents") {
      const key = o!.idempotencyKey!;
      if (!byKey.has(key)) byKey.set(key, { id: `poi_${byKey.size + 1}`, livemode: false, status: "processing", status_transitions: {}, next_action: null, metadata: params!.metadata });
      return { ...byKey.get(key)! };
    }
    const [, , intentId, action] = path.split("/");
    const intent = [...byKey.values()].find((i) => i.id === intentId)!;
    if (action === "cancel") intent.status = "canceled";
    return { ...intent };
  };
  const deps: CommissionPayoutDeps = { admin: fakeAdmin({ table, rpc }).client, stripe, livemode: false, wait: () => Promise.resolve(), charges: null };
  const send = async (rows: Json[], admin = ADMIN): Promise<{ status: number; code?: string; results: PressResult[] }> => {
    const res = await payPayouts(deps, admin, { page: "refunds", rows });
    return { status: res.status, ...(await res.json()) };
  };
  return { refunds, payouts, byKey, log, deps, send };
}
const row = (n: number, over: Json = {}) => ({ request_id: press(n), refund_id: refundId(n), expected_cents: 22_000, ...over });
const outcome = (r: { results: PressResult[] }) => r.results.map((x) => x.code ?? "ok");

Deno.test("a batch pays every row it can once, says why the others were not, and one that breaks stops nothing", async () => {
  const w = world({ refunds: 6, noBank: [2], unsettled: [3], breaks: [4] });
  w.refunds[4].amount_cents = 2_000;
  const all = [1, 2, 3, 4, 5, 6].map((n) => row(n));
  const first = await w.send(all);
  assertEquals(outcome(first), ["ok", "needs_bank", "not_settled", "failed", "changed", "ok"]);
  assertEquals(first.results.map((r) => r.request_id), all.map((r) => r.request_id));
  assertEquals(first.results[4].amount_cents, 2_000);
  // One restaurant's settled account never pays another one's guest.
  assertEquals(w.payouts.map((p) => p.pays), [[refundId(1)], [refundId(6)]]);
  // The whole request again, as a retry sends it: nothing is paid twice.
  assertEquals(outcome(await w.send(all)), ["ok", "needs_bank", "not_settled", "failed", "changed", "ok"]);
  assertEquals([w.payouts.length, w.byKey.size], [2, 2]);
  // Every press is in the admin log with who pressed it, refused ones too.
  assertEquals(w.log.length, 12);
  assert(w.log.every((l) => l.actor_user_id === ADMIN && l.source === "admin-payouts-pay"));
  assertEquals(w.log.slice(0, 2).map((l) => [l.outcome, (l.detail as Json).refund_id, (l.detail as Json).code]), [["succeeded", refundId(1), null], ["failed", refundId(2), "needs_bank"]]);
});

Deno.test("two admins pressing the same row at once send one payout", async () => {
  const w = world({ refunds: 1 });
  const [a, b] = await Promise.all([w.send([row(1)]), w.send([row(1, { request_id: press(99) })], OTHER_ADMIN)]);
  assertEquals([a.results[0].payout_id, w.payouts.length, w.byKey.size], [b.results[0].payout_id, 1, 1]);
});

Deno.test("with the flag off, or a body that is not rows of the page, nothing is paid or logged", async () => {
  const off = world({ refunds: 1, flag: false });
  assertEquals([(await off.send([row(1)])).status, (await off.send([row(1)])).code], [404, "not_available"]);
  assertEquals([off.payouts.length, off.log.length], [0, 0]);
  const w = world({ refunds: 2 });
  const wrong: Json[][] = [
    [],
    [row(1), row(2, { request_id: press(1) })],
    [row(1, { expected_cents: undefined })],
    [row(1, { expected_cents: "22000" })],
    [row(1, { request_id: "1" })],
    [{ request_id: press(1), consumer_id: guest(1), currency: "mxn", expected_cents: 22_000 }],
    Array.from({ length: MAX_ROWS + 1 }, (_, i) => row(i + 1)),
  ];
  for (const rows of wrong) assertEquals((await w.send(rows)).status, 400);
  assertEquals([w.payouts.length, w.log.length], [0, 0]);
  assertEquals(readPresses("referrals", [{ request_id: press(1), consumer_id: guest(1), currency: "usd", expected_cents: 5, refund_id: refundId(1) }]), [
    { request_id: press(1), expected_cents: 5, consumer_id: guest(1), currency: "usd" },
  ]);
});

Deno.test("only a payout that failed is canceled, and never one on its way or paid", async () => {
  const w = world({ refunds: 1 });
  await w.send([row(1)]);
  const cancel = async () => {
    const res = await cancelFailed(w.deps, ADMIN, { payout_id: w.payouts[0].id });
    return [res.status, (await res.json()).code ?? "ok", w.payouts[0].status];
  };
  assertEquals(await cancel(), [409, "not_failed", "sending"]);
  w.payouts[0].status = "posted";
  assertEquals(await cancel(), [409, "not_failed", "posted"]);
  w.payouts[0].status = "needs_staff";
  assertEquals(await cancel(), [200, "ok", "canceled"]);
});
