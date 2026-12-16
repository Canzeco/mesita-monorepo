// MESITA-5548 (money): Mesita's fee at the voucher charge, behind
// money_config.collect_fee. Off (the default): the PaymentIntent is today's,
// no application fee, nothing written. On: the rows are marked first, then
// the PaymentIntent carries the rows' stored fee; a retry follows the rows;
// two taps at once make one charge with one fee; a mark that fails charges
// nothing. The refund side of a marked row is money-admin.test.ts's.
//
// MESITA-5608 (money): the switch flips between two tries of one tap. The
// key is the purchase's alone, so Stripe refuses the second body; that reads
// as in progress and fails no row; a charge without the fee is never
// confirmed on rows that say it carries one.
//
// MESITA-5838 (money): the same rule on the same tap's replay. A stored
// PaymentIntent with no fee over rows marked application_fee is cancelled and
// the rows fail with fee_moved (card, express, a basket, two replays at once,
// a replay beside the first try's own guard); one that already took money is
// never cancelled, its rows' mark is corrected; rows and PaymentIntent that
// agree answer as today; inFlight logs nothing, its three call sites do.
//
// MESITA-5609 (money): what the ledger records as returned of the fee is what
// Stripe returned (recordFeeReturned), below; the doors that call it are
// connect-events.test.ts's and money-admin.test.ts's, the SQL is pgTAP's
// (wallet_fee_returned.test.sql and its _concurrent twin).
//
// MESITA-5610 (money): the fee has one home. The amount of a charge's fee is
// computed by voucherFeeCents in fee.ts and by no other file; the word a
// marked row carries is written in fee.ts alone; and the one statement that
// marks a row (markPurchaseFeeAtCharge) is pinned below, filter for filter,
// because pgTAP runs that same statement against Postgres
// (wallet_fee_at_charge.test.sql and its _concurrent twin).

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { correctFeeMark, type PurchaseCardRow, type PurchaseStore, settlePurchaseByPaymentIntent } from "./purchase-pi.ts";
import { runVoucherCard } from "./voucher-card.ts";
import { inFlight } from "./voucher-card-gates.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  chargeFeeParams,
  chargeFollowsRows,
  controllerFees,
  FEE_AT_CHARGE,
  FEE_FINDING_CURRENCY,
  FEE_FINDING_READ_FAILED,
  FEE_PAYER,
  feeAtCharge,
  intentFollowsRows,
  NO_FEE_AT_CHARGE,
  recordFeeReturned,
  spreadFeeReturned,
  storedFeeCents,
  voucherFeeCents,
} from "./fee.ts";
import { voucherPricesFrom } from "./money.ts";
import { markPurchaseFeeAtCharge, markPurchaseFeeNotTaken } from "./purchases.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { moneyConfigFrom } from "./money-config.ts";
import { CONNECT_CONTROLLER, CONNECT_CONTROLLER_NO_DASHBOARD } from "../business/payments-connect.ts";

const LEAD = "22222222-2222-4222-8222-222222222222";
const FOLLOWER = "33333333-3333-4333-8333-333333333333";
const NOW = Date.parse("2026-12-04T20:00:00Z");

function row(over: Partial<PurchaseCardRow> = {}): PurchaseCardRow {
  return {
    id: LEAD,
    status: "opening",
    consumer_id: "c",
    place_id: "p",
    voucher: "voucher_1000",
    amount_cents: 100000,
    bonus_cents: 15000,
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: null,
    created_at: new Date(NOW).toISOString(),
    pay_source: "card",
    application_fee_cents: 5000,
    fee_collected: "invoice",
    ...over,
  };
}

/** A point one try stops at until the test lets it go on. */
function gate() {
  let open!: () => void;
  let hit!: () => void;
  const released = new Promise<void>((r) => (open = r));
  const reached = new Promise<void>((r) => (hit = r));
  return {
    reached,
    released,
    open,
    pass: async () => {
      hit();
      await released;
    },
  };
}

/** A try that read the rows, then waited: what it holds is stale. */
function stale(store: PurchaseStore, wait: Promise<void>): PurchaseStore {
  return {
    ...store,
    followers: async (id) => {
      const f = await store.followers(id);
      await wait;
      return f;
    },
  };
}

/** One world: the rows, a Stripe that honours Idempotency-Key as its docs
 *  say (the same key and body answer the same object and make nothing new;
 *  the same key with another body is refused, 400 idempotency_error), and
 *  one ordered log. `hooks` stop a try before the row names its
 *  PaymentIntent, or inside Stripe's confirm. */
function world(initial: PurchaseCardRow, followers: PurchaseCardRow[] = [], opts: { markFails?: boolean } = {}) {
  const rows = new Map<string, PurchaseCardRow>([[initial.id, { ...initial }], ...followers.map((f) => [f.id, { ...f, basket_lead_id: initial.id }] as const)]);
  const log: string[] = [];
  const creates: Array<{ params: Record<string, unknown>; key: string }> = [];
  const made = new Map<string, { body: string; pi: Record<string, unknown> }>();
  const calls: string[] = [];
  /** MESITA-5838: every Stripe call, `METHOD path`, in order. */
  const stripeCalls: string[] = [];
  /** The one PaymentIntent Stripe holds, as a GET answers it. */
  let intent: Record<string, unknown> | null = null;
  const hooks: { beforeOpenPi?: () => Promise<void> | void; afterOpenPi?: () => Promise<void> | void; atConfirm?: () => Promise<void> } = {};
  const mine = (id: string) => [...rows.values()].filter((r) => r.id === id || r.basket_lead_id === id);
  const store: PurchaseStore = {
    read: (id) => Promise.resolve(rows.has(id) ? { ...rows.get(id)! } : null),
    followers: (leadId) => Promise.resolve([...rows.values()].filter((r) => r.basket_lead_id === leadId).map((r) => ({ ...r }))),
    openPi: async (id, pi) => {
      await hooks.beforeOpenPi?.();
      log.push(`openPi:${pi}`);
      for (const r of mine(id)) {
        if (r.status === "opening" && !r.stripe_payment_intent_id) rows.set(r.id, { ...r, status: "open", stripe_payment_intent_id: pi });
      }
      await hooks.afterOpenPi?.();
      return mine(id).every((r) => r.stripe_payment_intent_id === pi);
    },
    release: (id, code) => {
      const r = rows.get(id)!;
      if (r.status === "opening" || r.status === "open") {
        log.push(`release:${id === initial.id ? "lead" : "follower"}:${code}`);
        rows.set(id, { ...r, status: "failed" });
      }
      return Promise.resolve();
    },
    unmarkFee: (id, pi) => {
      log.push("unmarkFee");
      for (const r of mine(id)) {
        if (r.stripe_payment_intent_id === pi && r.fee_collected === FEE_AT_CHARGE) rows.set(r.id, { ...r, fee_collected: "invoice" });
      }
      return Promise.resolve();
    },
    credit: (id, pi) => {
      const r = rows.get(id)!;
      const already = r.status === "paid";
      if (!already) log.push(`credit:${id === initial.id ? "lead" : "follower"}`);
      rows.set(id, { ...r, status: "paid", stripe_payment_intent_id: pi });
      return Promise.resolve(already ? "already_paid" : "credited");
    },
    markFee: (id) => {
      log.push("markFee");
      if (opts.markFails) return Promise.resolve(false);
      for (const r of mine(id)) {
        if (r.status === "opening" && !r.stripe_payment_intent_id) rows.set(r.id, { ...r, fee_collected: FEE_AT_CHARGE });
      }
      return Promise.resolve(mine(id).every((r) => r.fee_collected === FEE_AT_CHARGE));
    },
  };
  const set = (status: string) => {
    if (intent) intent = { ...intent, status };
    return intent ? { ...intent } : { id: "pi_1", status };
  };
  const stripe: StripeCall = async (method, path, params, o) => {
    stripeCalls.push(`${method} ${path}`);
    const key = String((o as Record<string, unknown> | undefined)?.idempotencyKey ?? "");
    if (method === "POST" && path === "payment_intents") {
      creates.push({ params: params as Record<string, unknown>, key });
      const body = JSON.stringify(params);
      const first = made.get(key);
      if (first && first.body !== body) {
        throw new StripeError(path, "idempotency_error", "", 400, "Keys for idempotent requests can only be used with the same parameters they were first used with.");
      }
      if (!first) {
        log.push("pi.create");
        const p = params as Record<string, unknown>;
        const status = p.payment_method ? "requires_confirmation" : "requires_payment_method";
        made.set(key, { body, pi: { id: "pi_1", status, client_secret: "pi_1_secret", amount: p.amount, application_fee_amount: p.application_fee_amount ?? null } });
        intent = { ...made.get(key)!.pi };
      }
      return made.get(key)!.pi;
    }
    if (path === "payment_methods") return { id: "pm_cloned" };
    if (method === "POST" && path.endsWith("/confirm")) {
      calls.push("confirm");
      await hooks.atConfirm?.();
      return set("succeeded");
    }
    if (method === "POST" && path.endsWith("/cancel")) {
      calls.push("cancel");
      if (intent && (intent.status === "succeeded" || intent.status === "processing")) {
        throw new StripeError(path, "invalid_request_error", "payment_intent_unexpected_state", 400, "You cannot cancel this PaymentIntent");
      }
      return set("canceled");
    }
    if (method === "GET" && intent) return { ...intent };
    return { id: "pi_1", status: "succeeded" };
  };
  return {
    store,
    stripe,
    log,
    creates,
    calls,
    stripeCalls,
    hooks,
    row: (id: string) => rows.get(id)!,
    /** Stripe's PaymentIntent moves outside the buy (the browser, the bank). */
    intentIs: (over: Record<string, unknown>) => {
      intent = { ...(intent ?? { id: "pi_1", client_secret: "pi_1_secret", amount: 100000, application_fee_amount: null }), ...over };
    },
  };
}

const ARGS = {
  purchaseId: LEAD,
  customer: "cus_guest",
  platformPm: "pm_platform123",
  currency: "mxn",
  placeId: "p",
  placeName: "Cuerno",
  consumerId: "c",
  voucher: "voucher_1000" as const,
  publishableKey: "pk_test_abc",
  nowMs: NOW,
};

Deno.test("collect_fee is off unless it is exactly true", () => {
  assertEquals(moneyConfigFrom({}).collect_fee, false);
  assertEquals(moneyConfigFrom(null).collect_fee, false);
  assertEquals(moneyConfigFrom({ collect_fee: "true" }).collect_fee, false);
  assertEquals(moneyConfigFrom({ collect_fee: 1 }).collect_fee, false);
  assertEquals(moneyConfigFrom({ collect_fee: true }).collect_fee, true);
});

Deno.test("switch off: the saved-card charge is today's, no application fee, the rows untouched", async () => {
  for (const collectFee of [undefined, false]) {
    const w = world(row());
    const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, ...(collectFee === undefined ? {} : { collectFee }) });
    assert(res.ok && "card" in res && res.card.status === "succeeded");
    assertEquals(w.creates.length, 1);
    // Today's create, key for key (voucher-card.test.ts pins the values).
    assertEquals(Object.keys(w.creates[0].params).sort(), ["amount", "currency", "description", "metadata", "payment_method", "payment_method_types"]);
    assertEquals(w.log.includes("markFee"), false);
    assertEquals(w.row(LEAD).fee_collected, "invoice");
  }
});

Deno.test("switch off: the express charge is today's, no application fee", async () => {
  const w = world(row({ pay_source: "express" }));
  const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: false });
  assert(res.ok && "express" in res);
  assertEquals(Object.keys(w.creates[0].params).sort(), ["amount", "currency", "description", "metadata", "payment_method_types"]);
  assertEquals(w.row(LEAD).fee_collected, "invoice");
});

Deno.test("switch on: the rows are marked first, then the PaymentIntent carries the stored fee", async () => {
  const w = world(row());
  const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  assert(res.ok && "card" in res && res.card.status === "succeeded");
  assertEquals(w.creates[0].params.application_fee_amount, 5000);
  assertEquals(w.creates[0].params.amount, 100000);
  assertEquals(w.log, ["markFee", "pi.create", "openPi:pi_1", "credit:lead"]);
  assertEquals(w.row(LEAD).fee_collected, FEE_AT_CHARGE);
  // The refund of this row returns the fee's share.
  assert(feeAtCharge(w.row(LEAD)));
});

Deno.test("switch on: express pay carries the stored fee too", async () => {
  const w = world(row({ pay_source: "express" }));
  const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  assert(res.ok && "express" in res);
  assertEquals(w.creates[0].params.application_fee_amount, 5000);
  assertEquals(w.log.slice(0, 2), ["markFee", "pi.create"]);
});

Deno.test("switch on: a basket's one charge carries the sum of its rows' stored fees, each row marked", async () => {
  const w = world(row(), [row({ id: FOLLOWER, voucher: "voucher_200", amount_cents: 20000, bonus_cents: 2000, application_fee_cents: 1000 })]);
  const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  assert(res.ok);
  assertEquals(w.creates[0].params.amount, 120000);
  assertEquals(w.creates[0].params.application_fee_amount, 6000);
  assertEquals(w.row(LEAD).fee_collected, FEE_AT_CHARGE);
  assertEquals(w.row(FOLLOWER).fee_collected, FEE_AT_CHARGE);
});

Deno.test("switch on, two taps at once: one PaymentIntent, one fee, credited once", async () => {
  const w = world(row());
  const [a, b] = await Promise.all([
    runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true }),
    runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true }),
  ]);
  assert(a.ok && b.ok);
  // Both asked Stripe under the purchase's one key with the same body, so
  // Stripe made one PaymentIntent: one charge, one application fee.
  assertEquals(w.creates.length, 2);
  assertEquals(new Set(w.creates.map((c) => c.key)).size, 1);
  assertEquals(w.creates[0].params, w.creates[1].params);
  assertEquals(w.creates[0].params.application_fee_amount, 5000);
  assertEquals(w.log.filter((l) => l === "pi.create").length, 1);
  assertEquals(w.log.filter((l) => l === "credit:lead").length, 1);
});

Deno.test("a retry follows the row: marked rows keep their fee after the switch went off", async () => {
  const w = world(row({ fee_collected: FEE_AT_CHARGE }));
  const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: false });
  assert(res.ok);
  assertEquals(w.creates[0].params.application_fee_amount, 5000);
  assertEquals(w.log.includes("markFee"), false);
});

Deno.test("switch on, the mark fails: nothing is charged and the row stays opening", async () => {
  const w = world(row(), [], { markFails: true });
  await assertRejects(() => runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true }), Error, "fee_mark_failed");
  assertEquals(w.creates.length, 0);
  assertEquals(w.row(LEAD).status, "opening");
  // A store that cannot mark at all is refused the same way.
  await assertRejects(() => chargeFeeParams({}, LEAD, [row()], { collect: true, currency: "mxn" }), Error, "fee_mark_failed");
});

Deno.test("a row with no stored fee is charged as today, whatever the switch", async () => {
  const w = world(row({ application_fee_cents: 0 }));
  const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  assert(res.ok);
  assertEquals("application_fee_amount" in w.creates[0].params, false);
  assertEquals(w.log.includes("markFee"), false);
});

Deno.test("the fee is the stored one, in Stripe's units (whole yen)", async () => {
  assertEquals(storedFeeCents([{ application_fee_cents: 5000 }, { application_fee_cents: null }, { application_fee_cents: 1000 }]), 6000);
  const marked = [{ application_fee_cents: 50000, fee_collected: FEE_AT_CHARGE }];
  assertEquals(await chargeFeeParams({}, LEAD, marked, { collect: true, currency: "jpy" }), { application_fee_amount: 500 });
  assertEquals(await chargeFeeParams({}, LEAD, marked, { collect: true, currency: "mxn" }), { application_fee_amount: 50000 });
});

Deno.test("a refund returns the fee only on a charge that carried it", () => {
  assertEquals(feeAtCharge({ application_fee_cents: 1000, fee_collected: FEE_AT_CHARGE }), true);
  assertEquals(feeAtCharge({ application_fee_cents: 1000, fee_collected: "invoice" }), false);
  assertEquals(feeAtCharge({ application_fee_cents: 0, fee_collected: FEE_AT_CHARGE }), false);
  assertEquals(feeAtCharge({}), false);
});

// ── MESITA-5609 (money): the fee the ledger records as returned is the fee
//    Stripe returned, read from the charge's ApplicationFee. ───────────────

type FeeWrite = { name: string; args: Record<string, unknown> };

/** The ledger's one write, and a Stripe that answers the ApplicationFee. */
function feeWorld(fee: Record<string, unknown> | Error, rpcResult: { data?: unknown; error?: { message: string } } = { data: { ok: true, outcome: "recorded" } }) {
  const writes: FeeWrite[] = [];
  const reads: { path: string; account: string | undefined }[] = [];
  /** wallet_reconcile_findings (MESITA-5839): what was upserted, and what
   *  was cleared. */
  const findings: Record<string, unknown>[] = [];
  const cleared: Record<string, unknown>[] = [];
  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      if (name === "wallet_note_finding") {
        // MESITA-5888: the finding's one writer (a recurrence reopens it in SQL).
        findings.push({ check_key: args.p_check, subject_kind: args.p_subject_kind, subject_id: args.p_subject_id, detail: args.p_detail });
        return Promise.resolve({ data: "finding-1", error: null });
      }
      writes.push({ name, args });
      return Promise.resolve(rpcResult);
    },
    from: (table: string) => {
      assertEquals(table, "wallet_reconcile_findings");
      return {
        delete: () => {
          const filters: Record<string, unknown> = {};
          cleared.push(filters);
          const chain = {
            eq: (k: string, v: unknown) => (filters[k] = v, chain),
            then: (ok: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(ok),
          };
          return chain;
        },
      };
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
  const stripe: StripeCall = (_m, path, _p, opts) => {
    reads.push({ path, account: opts?.stripeAccount });
    return fee instanceof Error ? Promise.reject(fee) : Promise.resolve(fee);
  };
  return { admin, stripe, writes, reads, findings, cleared };
}

const MARKED = { id: LEAD, application_fee_cents: 1000, fee_collected: FEE_AT_CHARGE, currency: "mxn" };

Deno.test("fee returned: a charge with no application fee, or rows that carried none, reads nothing and writes nothing", async () => {
  const w = feeWorld(new Error("no stripe call expected"));
  assertEquals(await recordFeeReturned(w.admin, w.stripe, null, [MARKED]), null);
  assertEquals(await recordFeeReturned(w.admin, w.stripe, "", [MARKED]), null);
  assertEquals(await recordFeeReturned(w.admin, w.stripe, "fee_1", [{ ...MARKED, fee_collected: "invoice" }]), null);
  assertEquals(w.reads, []);
  assertEquals(w.writes, []);
});

Deno.test("fee returned: Stripe's amount_refunded on the fee is what the row records, read on Mesita's own account", async () => {
  const w = feeWorld({ id: "fee_1", amount: 1000, amount_refunded: 250, currency: "mxn" });
  assertEquals(await recordFeeReturned(w.admin, w.stripe, "fee_1", [MARKED]), 250);
  // The ApplicationFee is the platform's: no Stripe-Account.
  assertEquals(w.reads, [{ path: "application_fees/fee_1", account: undefined }]);
  assertEquals(w.writes, [{ name: "wallet_fee_returned", args: { p_purchase_id: LEAD, p_fee_returned: 250 } }]);
  // The charge's field may arrive expanded.
  const x = feeWorld({ id: "fee_1", amount: 1000, amount_refunded: 1000, currency: "mxn" });
  assertEquals(await recordFeeReturned(x.admin, x.stripe, { id: "fee_1", amount_refunded: 0 }, [MARKED]), 1000);
  assertEquals(x.writes[0].args.p_fee_returned, 1000);
});

Deno.test("fee returned: Stripe returned none (the place's own refund, a lost dispute), so none is recorded", async () => {
  const w = feeWorld({ id: "fee_1", amount: 1000, amount_refunded: 0, currency: "mxn" });
  assertEquals(await recordFeeReturned(w.admin, w.stripe, "fee_1", [MARKED]), 0);
  assertEquals(w.reads.length, 1);
  assertEquals(w.writes, []);
});

Deno.test("fee returned on a basket: Stripe's one number is spread over the marked rows in order, each capped at its own fee", async () => {
  const rows = [
    { id: "a", application_fee_cents: 1000, fee_collected: FEE_AT_CHARGE, currency: "mxn" },
    { id: "b", application_fee_cents: 1000, fee_collected: FEE_AT_CHARGE, currency: "mxn" },
    { id: "c", application_fee_cents: 5000, fee_collected: FEE_AT_CHARGE, currency: "mxn" },
  ];
  assertEquals(spreadFeeReturned(rows, 1500), [{ id: "a", cents: 1000 }, { id: "b", cents: 500 }, { id: "c", cents: 0 }]);
  assertEquals(spreadFeeReturned(rows, 99999), [{ id: "a", cents: 1000 }, { id: "b", cents: 1000 }, { id: "c", cents: 5000 }]);
  assertEquals(spreadFeeReturned(rows, -5), [{ id: "a", cents: 0 }, { id: "b", cents: 0 }, { id: "c", cents: 0 }]);
  const w = feeWorld({ id: "fee_b", amount: 7000, amount_refunded: 1500, currency: "mxn" });
  assertEquals(await recordFeeReturned(w.admin, w.stripe, "fee_b", rows), 1500);
  assertEquals(w.writes.map((c) => c.args), [{ p_purchase_id: "a", p_fee_returned: 1000 }, { p_purchase_id: "b", p_fee_returned: 500 }]);
});

Deno.test("fee returned: whole yen come back as the ledger's hundredths; a fee in another currency is not recorded", async () => {
  const yen = feeWorld({ id: "fee_y", amount: 500, amount_refunded: 125, currency: "jpy" });
  assertEquals(await recordFeeReturned(yen.admin, yen.stripe, "fee_y", [{ ...MARKED, application_fee_cents: 50000, currency: "jpy" }]), 12500);
  assertEquals(yen.writes[0].args.p_fee_returned, 12500);
  const usd = feeWorld({ id: "fee_u", amount: 50, amount_refunded: 50, currency: "usd" });
  assertEquals(await recordFeeReturned(usd.admin, usd.stripe, "fee_u", [MARKED]), null);
  assertEquals(usd.writes, []);
  // MESITA-5839: the mismatch is a finding on Money issues, not a log line alone.
  assertEquals(usd.findings.length, 1);
  assertEquals([usd.findings[0].check_key, usd.findings[0].subject_kind, usd.findings[0].subject_id], [FEE_FINDING_CURRENCY, "purchase", MARKED.id]);
  assertEquals(usd.findings[0].detail, { fee: "fee_u", fee_currency: "usd", row_currency: MARKED.currency, amount_refunded: 50 });
  assertEquals(usd.cleared, []);
  // The yen one was recorded: no finding, and an old read failure is cleared.
  assertEquals(yen.findings, []);
  assertEquals(yen.cleared, [{ check_key: FEE_FINDING_READ_FAILED, subject_kind: "purchase", subject_id: MARKED.id }]);
});

Deno.test("fee finding: a finding that cannot be written throws, so a receiver answers 500 and Stripe retries", async () => {
  const usd = feeWorld({ id: "fee_u", amount: 50, amount_refunded: 50, currency: "usd" });
  // deno-lint-ignore no-explicit-any
  (usd.admin as any).rpc = () => Promise.resolve({ data: null, error: { message: "timeout" } });
  await assertRejects(() => recordFeeReturned(usd.admin, usd.stripe, "fee_u", [MARKED]), Error, "fee_finding: timeout");
});

Deno.test("fee returned: a Stripe read or a ledger write that fails throws, so the caller retries; nothing is guessed", async () => {
  const down = feeWorld(new Error("stripe down"));
  await assertRejects(() => recordFeeReturned(down.admin, down.stripe, "fee_1", [MARKED]), Error, "stripe down");
  assertEquals(down.writes, []);
  const odd = feeWorld({ id: "fee_1" });
  await assertRejects(() => recordFeeReturned(odd.admin, odd.stripe, "fee_1", [MARKED]), Error, "application_fee_shape");
  const fee = { id: "fee_1", amount: 1000, amount_refunded: 250, currency: "mxn" };
  const dbDown = feeWorld(fee, { error: { message: "deadlock detected" } });
  await assertRejects(() => recordFeeReturned(dbDown.admin, dbDown.stripe, "fee_1", [MARKED]), Error, "wallet_fee_returned: deadlock detected");
  const refused = feeWorld(fee, { data: { ok: false, code: "not_found" } });
  await assertRejects(() => recordFeeReturned(refused.admin, refused.stripe, "fee_1", [MARKED]), Error, "wallet_fee_returned: not_found");
});

Deno.test("who pays Stripe: Mesita once the fee is collected; today's accounts stay as they were created", () => {
  assertEquals(FEE_PAYER, "account");
  assertEquals(controllerFees(true), { payer: "account" });
  assertEquals(controllerFees(false), { payer: "account" });
  for (const c of [CONNECT_CONTROLLER, CONNECT_CONTROLLER_NO_DASHBOARD]) assertEquals(c.fees, { payer: "account" });
});

// ── MESITA-5608: the switch flips between two tries of one tap ─────────────

Deno.test("switch unchanged: a retry after the first try died reuses the purchase's key and gets the same PaymentIntent", async () => {
  for (const collectFee of [false, true]) {
    const w = world(row());
    // The first try dies after Stripe made the PaymentIntent, before the row names it.
    w.hooks.beforeOpenPi = () => {
      throw new Error("died");
    };
    await assertRejects(() => runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee }), Error, "died");
    assertEquals(w.row(LEAD).status, "opening");
    w.hooks.beforeOpenPi = undefined;
    const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee });
    assert(res.ok && "card" in res && res.card.status === "succeeded");
    assertEquals(w.creates.map((c) => c.key), [`vouchercard-pi:${LEAD}`, `vouchercard-pi:${LEAD}`]);
    assertEquals(w.creates[0].params, w.creates[1].params);
    assertEquals(w.log.filter((l) => l === "pi.create").length, 1);
    assertEquals(w.row(LEAD).status, "paid");
  }
});

Deno.test("on to off, the twin is confirming the charge: the retry answers in_progress and the row is not failed", async () => {
  const w = world(row());
  const hold = gate();
  const confirming = gate();
  w.hooks.atConfirm = confirming.pass;
  // B read the rows before A marked them; by the time B decides, the switch is off.
  const b = runVoucherCard(stale(w.store, hold.released), w.stripe, { ...ARGS, collectFee: false });
  const a = runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  await confirming.reached;
  assertEquals(w.row(LEAD).status, "open");
  hold.open();
  const rb = await b;
  assert(!rb.ok);
  assertEquals(rb.code, "in_progress");
  // Same key, the other body: Stripe refused it, and nothing was released.
  assertEquals(w.creates.map((c) => c.key), [`vouchercard-pi:${LEAD}`, `vouchercard-pi:${LEAD}`]);
  assertEquals(w.creates[0].params.application_fee_amount, 5000);
  assertEquals("application_fee_amount" in w.creates[1].params, false);
  assertEquals(w.row(LEAD).status, "open");
  confirming.open();
  const ra = await a;
  assert(ra.ok && "card" in ra && ra.card.status === "succeeded");
  assertEquals(w.row(LEAD).status, "paid");
  assertEquals(w.row(LEAD).fee_collected, FEE_AT_CHARGE);
  assertEquals(w.log.filter((l) => l === "pi.create").length, 1);
  assertEquals(w.log.filter((l) => l === "credit:lead").length, 1);
});

Deno.test("off to on, the twin is confirming the charge: the retry cannot mark the rows, charges nothing and fails no row", async () => {
  const w = world(row());
  const hold = gate();
  const confirming = gate();
  w.hooks.atConfirm = confirming.pass;
  const b = runVoucherCard(stale(w.store, hold.released), w.stripe, { ...ARGS, collectFee: true });
  const a = runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: false });
  await confirming.reached;
  hold.open();
  await assertRejects(() => b, Error, "fee_mark_failed");
  assertEquals(w.creates.length, 1);
  assertEquals(w.row(LEAD).status, "open");
  confirming.open();
  const ra = await a;
  assert(ra.ok && "card" in ra && ra.card.status === "succeeded");
  assertEquals(w.row(LEAD).status, "paid");
  // The charge carried no fee and the row says so.
  assertEquals("application_fee_amount" in w.creates[0].params, false);
  assertEquals(w.row(LEAD).fee_collected, "invoice");
});

Deno.test("off to on, between the PaymentIntent and the row: the retry answers in_progress; the charge without the fee is cancelled, never confirmed", async () => {
  for (const pay_source of ["card", "express"]) {
    const w = world(row({ pay_source }));
    const naming = gate();
    w.hooks.beforeOpenPi = naming.pass;
    const a = runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: false });
    await naming.reached;
    // The twin reads the switch on: it marks the rows, then Stripe refuses its body.
    const rb = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
    assert(!rb.ok);
    assertEquals(rb.code, "in_progress");
    assertEquals(new Set(w.creates.map((c) => c.key)).size, 1);
    assertEquals(w.row(LEAD).status, "opening");
    assertEquals(w.row(LEAD).fee_collected, FEE_AT_CHARGE);
    naming.open();
    // The one PaymentIntent has no fee and the rows say it has: no money moves.
    const ra = await a;
    assert(!ra.ok);
    assertEquals(ra.code, "card_failed");
    assertEquals(w.calls, ["cancel"]);
    assertEquals(w.row(LEAD).status, "failed");
    assertEquals(w.log.filter((l) => l.startsWith("credit")).length, 0);
    assertEquals(w.log.filter((l) => l === "pi.create").length, 1);
  }
});

Deno.test("express, on to off: the retry answers in_progress and the open rows stay open for the browser's confirm", async () => {
  const w = world(row({ pay_source: "express" }));
  const hold = gate();
  const b = runVoucherCard(stale(w.store, hold.released), w.stripe, { ...ARGS, collectFee: false });
  const ra = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  assert(ra.ok && "express" in ra && ra.express.status === "requires_payment_method");
  hold.open();
  const rb = await b;
  assert(!rb.ok);
  assertEquals(rb.code, "in_progress");
  assertEquals(w.creates.map((c) => c.key), [`voucherexpress-pi:${LEAD}`, `voucherexpress-pi:${LEAD}`]);
  assertEquals(w.row(LEAD).status, "open");
  assertEquals(w.calls, []);
});

Deno.test("the first try died after Stripe made the PaymentIntent, then the switch flipped: the retry never fails the row", async () => {
  // Off to on: the other body is refused; the row waits for the cron (ten minutes, no charge).
  const up = world(row());
  up.hooks.beforeOpenPi = () => {
    throw new Error("died");
  };
  await assertRejects(() => runVoucherCard(up.store, up.stripe, { ...ARGS, collectFee: false }), Error, "died");
  up.hooks.beforeOpenPi = undefined;
  const refused = await runVoucherCard(up.store, up.stripe, { ...ARGS, collectFee: true });
  assert(!refused.ok);
  assertEquals(refused.code, "in_progress");
  assertEquals(up.row(LEAD).status, "opening");
  assertEquals(up.calls, []);

  // On to off: the rows were marked, the retry follows them: the same body, the same PaymentIntent.
  const down = world(row());
  down.hooks.beforeOpenPi = () => {
    throw new Error("died");
  };
  await assertRejects(() => runVoucherCard(down.store, down.stripe, { ...ARGS, collectFee: true }), Error, "died");
  down.hooks.beforeOpenPi = undefined;
  const again = await runVoucherCard(down.store, down.stripe, { ...ARGS, collectFee: false });
  assert(again.ok && "card" in again && again.card.status === "succeeded");
  assertEquals(down.creates[0].params, down.creates[1].params);
  assertEquals(down.creates[1].params.application_fee_amount, 5000);
  assertEquals(down.log.filter((l) => l === "pi.create").length, 1);
  assertEquals(down.row(LEAD).status, "paid");
});

Deno.test("a charge follows its rows: only a charge sent without the fee over rows marked since is refused", async () => {
  const reads: string[] = [];
  const at = (fee_collected: string) => ({
    read: (id: string) => {
      reads.push(id);
      return Promise.resolve({ application_fee_cents: 5000, fee_collected });
    },
  });
  const rows = [{ application_fee_cents: 5000, fee_collected: "invoice" }];
  assertEquals(await chargeFollowsRows(at("invoice"), LEAD, rows, {}), true);
  assertEquals(await chargeFollowsRows(at(FEE_AT_CHARGE), LEAD, rows, {}), false);
  assertEquals(await chargeFollowsRows({ read: () => Promise.resolve(null) }, LEAD, rows, {}), false);
  assertEquals(reads.length, 2);
  // A charge that carries the fee marked its rows first; rows with no fee have nothing to disagree on: no read.
  assertEquals(await chargeFollowsRows(at("invoice"), LEAD, rows, { application_fee_amount: 5000 }), true);
  assertEquals(await chargeFollowsRows(at(FEE_AT_CHARGE), LEAD, [{ application_fee_cents: 0 }], {}), true);
  assertEquals(reads.length, 2);
});

// ── MESITA-5838: the same tap's replay follows the rows too ────────────────

/** Try A reads the switch off; a twin reads it on and marks the rows while A
 *  is between its PaymentIntent and the rows; A names its PaymentIntent (no
 *  fee) on the rows, then dies before its own guard. */
async function diedAfterNaming(pay_source: string) {
  const w = world(row({ pay_source }));
  const naming = gate();
  w.hooks.beforeOpenPi = naming.pass;
  w.hooks.afterOpenPi = () => {
    throw new Error("died");
  };
  const a = runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: false });
  await naming.reached;
  const twin = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  assert(!twin.ok && twin.code === "in_progress");
  naming.open();
  await assertRejects(() => a, Error, "died");
  w.hooks.beforeOpenPi = undefined;
  w.hooks.afterOpenPi = undefined;
  assertEquals(w.row(LEAD).status, "open");
  assertEquals(w.row(LEAD).stripe_payment_intent_id, "pi_1");
  assertEquals(w.row(LEAD).fee_collected, FEE_AT_CHARGE);
  return w;
}

Deno.test("replay: a stored PaymentIntent with no fee over rows marked application_fee is cancelled and the rows fail with fee_moved; nothing is confirmed or handed back (card and express)", async () => {
  for (const pay_source of ["card", "express"]) {
    for (const collectFee of [false, true]) {
      const w = await diedAfterNaming(pay_source);
      const before = w.stripeCalls.length;
      const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee });
      assert(!res.ok, `${pay_source}: the replay must refuse`);
      assertEquals(res.code, "card_failed");
      // One read (the replay's own), one cancel; no confirm, no client secret.
      assertEquals(w.stripeCalls.slice(before), ["GET payment_intents/pi_1", "POST payment_intents/pi_1/cancel"]);
      assertEquals(w.calls, ["cancel"]);
      assertEquals(w.row(LEAD).status, "failed");
      assertEquals(w.log.filter((l) => l.startsWith("release")), ["release:lead:fee_moved"]);
      assertEquals(w.log.filter((l) => l.startsWith("credit")), []);
      assertEquals(w.log.filter((l) => l === "pi.create").length, 1);
    }
  }
});

Deno.test("replay, a basket: every row fails with fee_moved, nothing credited", async () => {
  const w = world(row(), [row({ id: FOLLOWER, voucher: "voucher_200", amount_cents: 20000, bonus_cents: 2000, application_fee_cents: 1000 })]);
  const naming = gate();
  w.hooks.beforeOpenPi = naming.pass;
  w.hooks.afterOpenPi = () => {
    throw new Error("died");
  };
  const a = runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: false });
  await naming.reached;
  await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  naming.open();
  await assertRejects(() => a, Error, "died");
  w.hooks.beforeOpenPi = undefined;
  w.hooks.afterOpenPi = undefined;
  const res = await runVoucherCard(w.store, w.stripe, ARGS);
  assert(!res.ok);
  assertEquals(w.log.filter((l) => l.startsWith("release")), ["release:lead:fee_moved", "release:follower:fee_moved"]);
  assertEquals([w.row(LEAD).status, w.row(FOLLOWER).status], ["failed", "failed"]);
  assertEquals(w.calls, ["cancel"]);
});

Deno.test("replay, two at once over a no-fee PaymentIntent: both refuse, one PaymentIntent cancelled, nothing confirmed or credited", async () => {
  for (const pay_source of ["card", "express"]) {
    const w = await diedAfterNaming(pay_source);
    const both = await Promise.all([runVoucherCard(w.store, w.stripe, ARGS), runVoucherCard(w.store, w.stripe, ARGS)]);
    for (const res of both) assert(!res.ok);
    assertEquals(w.calls.includes("confirm"), false);
    assertEquals(w.calls.every((c) => c === "cancel"), true);
    assertEquals(w.row(LEAD).status, "failed");
    assertEquals(w.log.filter((l) => l.startsWith("credit")), []);
    assertEquals(w.log.filter((l) => l.startsWith("release")), ["release:lead:fee_moved"]);
  }
});

Deno.test("replay while the first try's own guard resumes: both cancel the same PaymentIntent, nothing is confirmed", async () => {
  const w = world(row());
  const naming = gate();
  const guard = gate();
  w.hooks.beforeOpenPi = naming.pass;
  w.hooks.afterOpenPi = guard.pass;
  const a = runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: false });
  await naming.reached;
  await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: true });
  naming.open();
  await guard.reached;
  w.hooks.beforeOpenPi = undefined;
  w.hooks.afterOpenPi = undefined;
  // A is stalled between naming the PaymentIntent and its guard; the same tap again.
  const replay = await runVoucherCard(w.store, w.stripe, ARGS);
  assert(!replay.ok && replay.code === "card_failed");
  guard.open();
  const ra = await a;
  assert(!ra.ok && ra.code === "card_failed");
  assertEquals(w.calls.includes("confirm"), false);
  assertEquals(w.row(LEAD).status, "failed");
  assertEquals(w.log.filter((l) => l.startsWith("credit")), []);
});

Deno.test("replay: a PaymentIntent and rows that agree answer as today (both with the fee, both without), one GET and nothing else", async () => {
  for (const pay_source of ["card", "express"]) {
    // Both with the fee: the switch on, the first try died after naming it.
    const on = world(row({ pay_source }));
    on.hooks.afterOpenPi = () => {
      throw new Error("died");
    };
    await assertRejects(() => runVoucherCard(on.store, on.stripe, { ...ARGS, collectFee: true }), Error, "died");
    on.hooks.afterOpenPi = undefined;
    // Both without: the switch off.
    const off = world(row({ pay_source }));
    off.hooks.afterOpenPi = () => {
      throw new Error("died");
    };
    await assertRejects(() => runVoucherCard(off.store, off.stripe, { ...ARGS, collectFee: false }), Error, "died");
    off.hooks.afterOpenPi = undefined;
    for (const [w, collectFee] of [[on, false], [off, true]] as const) {
      const before = w.stripeCalls.length;
      const res = await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee });
      assert(res.ok, `${pay_source}: agreeing rows answer as today`);
      if ("card" in res) {
        assertEquals(res.card, { status: "requires_action", payment_intent_id: "pi_1", client_secret: "pi_1_secret", stripe_account: "acct_place", publishable_key: "pk_test_abc" });
      } else {
        assertEquals(res.express.status, "requires_payment_method");
      }
      assertEquals(w.stripeCalls.slice(before), [`GET payment_intents/pi_1`]);
      assertEquals(w.log.filter((l) => l.startsWith("release") || l === "unmarkFee"), []);
      assertEquals(w.row(LEAD).status, "open");
    }
  }
});

Deno.test("replay with collect_fee off and unmarked rows: the same Stripe calls as today, whatever the PaymentIntent's state", async () => {
  for (const status of ["succeeded", "processing", "requires_action", "canceled"]) {
    const w = world(row({ status: "open", stripe_payment_intent_id: "pi_1" }));
    w.intentIs({ status, client_secret: "pi_1_secret" });
    await runVoucherCard(w.store, w.stripe, { ...ARGS, collectFee: false });
    assertEquals(w.stripeCalls, ["GET payment_intents/pi_1"]);
    assertEquals(w.log.includes("unmarkFee"), false);
  }
});

Deno.test("replay: a PaymentIntent that already took money without the fee is never cancelled; the mark is corrected and the purchase stays paid (card and express)", async () => {
  for (const pay_source of ["card", "express"]) {
    const w = world(row({ pay_source, status: "open", stripe_payment_intent_id: "pi_1", fee_collected: FEE_AT_CHARGE }));
    w.intentIs({ status: "succeeded", application_fee_amount: null, latest_charge: { payment_method_details: { card: { wallet: { type: "apple_pay" } } } } });
    const res = await runVoucherCard(w.store, w.stripe, ARGS);
    assert(res.ok);
    if ("card" in res) assertEquals(res.card, { status: "succeeded", payment_intent_id: "pi_1" });
    else assertEquals(res.express.status, "succeeded");
    assertEquals(w.calls.includes("cancel"), false);
    assertEquals(w.log.filter((l) => l === "unmarkFee" || l.startsWith("credit")), ["unmarkFee", "credit:lead"]);
    assertEquals(w.row(LEAD).status, "paid");
    // No row says "fee taken at the charge" over a charge that took none, so its refund asks no fee back.
    assertEquals(w.row(LEAD).fee_collected, "invoice");
    assertEquals(feeAtCharge(w.row(LEAD)), false);
  }
});

Deno.test("replay: a processing PaymentIntent without the fee is not cancelled; the mark is corrected and the step waits", async () => {
  const w = world(row({ status: "open", stripe_payment_intent_id: "pi_1", fee_collected: FEE_AT_CHARGE }));
  w.intentIs({ status: "processing" });
  const res = await runVoucherCard(w.store, w.stripe, ARGS);
  assert(res.ok && "card" in res);
  assertEquals(res.card, { status: "processing", payment_intent_id: "pi_1" });
  assertEquals(w.calls, []);
  assertEquals(w.row(LEAD).fee_collected, "invoice");
  assertEquals(w.row(LEAD).status, "open");
});

Deno.test("replay: the no-fee PaymentIntent succeeded between the read and the cancel: it is credited with the mark corrected, never failed", async () => {
  const w = world(row({ pay_source: "express", status: "open", stripe_payment_intent_id: "pi_1", fee_collected: FEE_AT_CHARGE }));
  w.intentIs({ status: "requires_payment_method" });
  const real = w.stripe;
  let first = true;
  const raced: StripeCall = async (method, path, params, o) => {
    const answer = await real(method, path, params, o);
    // The browser confirmed it right after the replay's read.
    if (first && method === "GET") {
      first = false;
      w.intentIs({ status: "succeeded" });
    }
    return answer;
  };
  const res = await runVoucherCard(w.store, raced, ARGS);
  assert(res.ok && "express" in res);
  assertEquals(res.express.status, "succeeded");
  assertEquals(w.row(LEAD).status, "paid");
  assertEquals(w.row(LEAD).fee_collected, "invoice");
  assertEquals(w.log.filter((l) => l.startsWith("release")), []);
});

Deno.test("a PaymentIntent follows its rows: only one without a fee over marked rows with a stored fee disagrees", () => {
  const marked = [{ application_fee_cents: 5000, fee_collected: FEE_AT_CHARGE }];
  const plain = [{ application_fee_cents: 5000, fee_collected: "invoice" }];
  assertEquals(intentFollowsRows(marked, { application_fee_amount: 5000 }), true);
  assertEquals(intentFollowsRows(marked, { application_fee_amount: null }), false);
  assertEquals(intentFollowsRows(marked, {}), false);
  assertEquals(intentFollowsRows(marked, { application_fee_amount: 0 }), false);
  assertEquals(intentFollowsRows(plain, {}), true);
  assertEquals(intentFollowsRows([{ application_fee_cents: 0, fee_collected: FEE_AT_CHARGE }], {}), true);
  // A basket: a follower's mark counts too.
  assertEquals(intentFollowsRows([...plain, ...marked], {}), false);
});

Deno.test("correcting a mark: one statement, 'invoice' on the lead and its followers that name the PaymentIntent and still carry the mark; the amount is not written", async () => {
  const fake = fakeAdmin({ table: () => ({ data: [{ id: "lead" }] }) });
  const { error } = await markPurchaseFeeNotTaken(fake.client, "lead", "pi_1");
  assertEquals(error, null);
  assertEquals(fake.ops.length, 1);
  const op = fake.ops[0];
  assertEquals([op.table, op.kind], ["wallet_purchases", "update"]);
  assertEquals(op.filters, { or: "id.eq.lead,basket_lead_id.eq.lead", stripe_payment_intent_id: "pi_1", fee_collected: FEE_AT_CHARGE });
  const set = op.payload as Record<string, unknown>;
  assertEquals(Object.keys(set).sort(), ["fee_collected", "updated_at"]);
  assertEquals(set.fee_collected, NO_FEE_AT_CHARGE);
});

Deno.test("inFlight logs nothing; each call site logs key_mismatch for any body drift and answers in_progress", async () => {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
  try {
    const mismatch = new StripeError("payment_intents", "idempotency_error", "", 400, "Keys for idempotent requests can only be used with the same parameters");
    assertEquals(inFlight(mismatch), "key_mismatch");
    assertEquals(inFlight(new StripeError("payment_intents", "idempotency_error", "idempotency_key_in_use", 409, "in use")), "key_in_use");
    assertEquals(inFlight(new StripeError("payment_intents", "card_error", "card_declined", 402, "declined")), null);
    assertEquals(inFlight(new Error("x")), null);
    assertEquals(lines, []);

    // The three call sites: the card create, the express create, the confirm.
    const sites: Array<[string, (c: { method: string; path: string }) => boolean]> = [
      ["pi", (c) => c.method === "POST" && c.path === "payment_intents"],
      ["express_pi", (c) => c.method === "POST" && c.path === "payment_intents"],
      ["confirm", (c) => c.path.endsWith("/confirm")],
    ];
    for (const [step, refuses] of sites) {
      lines.length = 0;
      const w = world(row({ pay_source: step === "express_pi" ? "express" : "card" }));
      const stripe: StripeCall = (method, path, params, o) => refuses({ method, path }) ? Promise.reject(mismatch) : w.stripe(method, path, params, o);
      const res = await runVoucherCard(w.store, stripe, ARGS);
      assert(!res.ok && res.code === "in_progress");
      assertEquals(lines.filter((l) => l.includes("key_mismatch")).length, 1);
      assert(lines.some((l) => l.includes(`"step":"${step}"`)));
      assertEquals(w.log.filter((l) => l.startsWith("release")), []);
    }
  } finally {
    console.error = original;
  }
});

// ── One home (MESITA-5610) ─────────────────────────────────────────────────

Deno.test("the fee of a charge: the voucher's price times the place's fee, rounded down, never on the bonus", () => {
  // The code's prices and Mesita's 5% (MESITA-6725): MX$200 owes MX$10.
  assertEquals(voucherFeeCents("voucher_200"), 10_00);
  assertEquals(voucherFeeCents("voucher_5000"), 100_00);
  // The place's own fee (MESITA-5409).
  assertEquals(voucherFeeCents("voucher_200", "mxn", 1000), 20_00);
  assertEquals(voucherFeeCents("voucher_200", "mxn", 0), 0);
  // A stored price table (MESITA-5551): the fee is on the stored price.
  const t = voucherPricesFrom({ voucher_base_cents: { mxn: 15000, usd: 500, cad: 500 }, welcome_price_mult: 1, small_price_mult: 2, medium_price_mult: 10, big_price_mult: 50 });
  assertEquals(voucherFeeCents("voucher_200", "mxn", 500, t), 15_00);
  // Rounded down to the cent: 333 bps of MX$300.00 is 999.0; of US$10.00 is 33.3.
  assertEquals(voucherFeeCents("voucher_200", "mxn", 333, t), 9_99);
  assertEquals(voucherFeeCents("voucher_200", "usd", 333, t), 33);
});

Deno.test("marking a purchase: one statement, the fee's word on the lead and its followers, only while opening with no PaymentIntent; the amount is not written", async () => {
  const fake = fakeAdmin({ table: () => ({ data: [{ id: "lead" }] }) });
  const { error } = await markPurchaseFeeAtCharge(fake.client, "lead");
  assertEquals(error, null);
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops.length, 1);
  const op = fake.ops[0];
  assertEquals([op.table, op.kind], ["wallet_purchases", "update"]);
  // What wallet_fee_at_charge.test.sql runs: the same filters, the same two columns.
  assertEquals(op.filters, { or: "id.eq.lead,basket_lead_id.eq.lead", status: "opening", "stripe_payment_intent_id:is": null });
  const set = op.payload as Record<string, unknown>;
  assertEquals(Object.keys(set).sort(), ["fee_collected", "updated_at"]);
  assertEquals(set.fee_collected, FEE_AT_CHARGE);
});

Deno.test("one home: no other file of the wallet writes the fee's word or computes a fee", async () => {
  const dir = new URL(".", import.meta.url);
  const word: string[] = [];
  const computes: string[] = [];
  for await (const e of Deno.readDir(dir)) {
    if (!e.isFile || !e.name.endsWith(".ts")) continue;
    const src = await Deno.readTextFile(new URL(e.name, dir));
    // The word, quoted, in any file (tests import the constant too).
    if (src.includes(`"${FEE_AT_CHARGE}"`) || src.includes(`'${FEE_AT_CHARGE}'`)) word.push(e.name);
    // A fee computed: a rate applied with a fee's basis points, or a
    // function that answers fee cents.
    if (e.name.endsWith(".test.ts") || e.name === "fee.ts") continue;
    if (/\bbps\([^;\n]*fee/i.test(src) || /function \w*FeeCents\(/.test(src)) computes.push(e.name);
  }
  assertEquals(word, ["fee.ts"]);
  assertEquals(computes, []);
});

// ── MESITA-5888 (money): every settle path applies the fee check. The Wallet
//    read and the cron settle through settlePurchaseByPaymentIntent, the
//    Connect receiver through correctFeeMark directly: a PaymentIntent that
//    took money without the fee over rows marked with it corrects the mark
//    before the credit, as the buy's replay does. ──────────────────────────

function settleArgs(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    stripe_account_id: "acct_place",
    stripe_payment_intent_id: "pi_1",
    created_at: new Date(NOW - 60_000).toISOString(),
    available_at: null,
    bonus_available_at: null,
    pay_source: "card",
    ...over,
  };
}

function settledBasket() {
  const marked = { status: "open", stripe_payment_intent_id: "pi_1", fee_collected: FEE_AT_CHARGE };
  const w = world(row(marked), [row({ ...marked, id: FOLLOWER })]);
  w.intentIs({ id: "pi_1", status: "succeeded", application_fee_amount: null, metadata: { purchase_id: LEAD } });
  return w;
}

Deno.test("settle by PI: a no-fee PaymentIntent that succeeded over rows marked with the fee corrects the mark, then credits", async () => {
  const w = settledBasket();
  assertEquals(await settlePurchaseByPaymentIntent(w.store, w.stripe, settleArgs(LEAD), NOW), "credited");
  assertEquals(w.log, ["unmarkFee", "credit:lead"]);
  assertEquals([w.row(LEAD).fee_collected, w.row(FOLLOWER).fee_collected], [NO_FEE_AT_CHARGE, NO_FEE_AT_CHARGE]);
  // The follower's own settle finds nothing left to correct.
  assertEquals(await settlePurchaseByPaymentIntent(w.store, w.stripe, settleArgs(FOLLOWER, { basket_lead_id: LEAD }), NOW), "credited");
  assertEquals(w.log, ["unmarkFee", "credit:lead", "credit:follower"]);
});

Deno.test("settle by PI: a follower settled first corrects the whole basket's mark through its lead", async () => {
  const w = settledBasket();
  assertEquals(await settlePurchaseByPaymentIntent(w.store, w.stripe, settleArgs(FOLLOWER, { basket_lead_id: LEAD }), NOW), "credited");
  assertEquals([w.row(LEAD).fee_collected, w.row(FOLLOWER).fee_collected], [NO_FEE_AT_CHARGE, NO_FEE_AT_CHARGE]);
});

Deno.test("settle by PI: settlers at once (the Wallet read, the cron, a follower) credit each row once and end on the corrected mark", async () => {
  const w = settledBasket();
  const outs = await Promise.all([
    settlePurchaseByPaymentIntent(w.store, w.stripe, settleArgs(LEAD), NOW),
    settlePurchaseByPaymentIntent(w.store, w.stripe, settleArgs(LEAD), NOW),
    settlePurchaseByPaymentIntent(w.store, w.stripe, settleArgs(FOLLOWER, { basket_lead_id: LEAD }), NOW),
  ]);
  assertEquals(outs.filter((o) => o === "credited").length, 2);
  assertEquals(w.log.filter((l) => l.startsWith("credit:")).sort(), ["credit:follower", "credit:lead"]);
  assertEquals([w.row(LEAD).fee_collected, w.row(FOLLOWER).fee_collected], [NO_FEE_AT_CHARGE, NO_FEE_AT_CHARGE]);
  // Every credit came after a correction.
  assert(w.log.indexOf("unmarkFee") < w.log.findIndex((l) => l.startsWith("credit:")));
});

Deno.test("settle by PI: a PaymentIntent that carries the fee, an unmarked row, or one still waiting for the guest changes no mark", async () => {
  const withFee = settledBasket();
  withFee.intentIs({ application_fee_amount: 10000 });
  assertEquals(await settlePurchaseByPaymentIntent(withFee.store, withFee.stripe, settleArgs(LEAD), NOW), "credited");
  assertEquals(withFee.log, ["credit:lead"]);
  assertEquals(withFee.row(LEAD).fee_collected, FEE_AT_CHARGE);

  const unmarked = world(row({ status: "open", stripe_payment_intent_id: "pi_1" }));
  unmarked.intentIs({ status: "succeeded", application_fee_amount: null });
  assertEquals(await settlePurchaseByPaymentIntent(unmarked.store, unmarked.stripe, settleArgs(LEAD), NOW), "credited");
  assertEquals(unmarked.log, ["credit:lead"]);

  const waiting = settledBasket();
  waiting.intentIs({ status: "requires_action" });
  assertEquals(await settlePurchaseByPaymentIntent(waiting.store, waiting.stripe, settleArgs(LEAD), NOW), "pending");
  assertEquals(waiting.log, []);
  assertEquals(waiting.row(LEAD).fee_collected, FEE_AT_CHARGE);
});

Deno.test("settle by PI: a processing no-fee PaymentIntent over marked rows is corrected and left pending, never cancelled", async () => {
  const w = settledBasket();
  w.intentIs({ status: "processing" });
  assertEquals(await settlePurchaseByPaymentIntent(w.store, w.stripe, settleArgs(LEAD, { created_at: new Date(NOW - 60 * 60_000).toISOString() }), NOW), "pending");
  assertEquals(w.log, ["unmarkFee"]);
  assertEquals(w.calls, []);
});

Deno.test("receiver: correctFeeMark on payment_intent.succeeded corrects the lead and its followers; a failed write throws so Stripe retries", async () => {
  const w = settledBasket();
  const rows = [w.row(LEAD), w.row(FOLLOWER)];
  assertEquals(await correctFeeMark(w.store, { leadId: LEAD, piId: "pi_1", rows, pi: { status: "succeeded", application_fee_amount: null } }), true);
  assertEquals([w.row(LEAD).fee_collected, w.row(FOLLOWER).fee_collected], [NO_FEE_AT_CHARGE, NO_FEE_AT_CHARGE]);
  assertEquals(await correctFeeMark(w.store, { leadId: LEAD, piId: "pi_1", rows, pi: { status: "succeeded", application_fee_amount: 10000 } }), false);
  const broken: PurchaseStore = { ...w.store, unmarkFee: () => Promise.reject(new Error("purchase_unmark_fee: timeout")) };
  await assertRejects(
    () => correctFeeMark(broken, { leadId: LEAD, piId: "pi_1", rows, pi: { status: "succeeded" } }),
    Error,
    "purchase_unmark_fee: timeout",
  );
});

// ── MESITA-6768: no monthly charge path remains ─────────────────────────────

Deno.test("MESITA-6768: the monthly fee bill is gone: no cron, no card doors, no bid-fee module, and its cron job is unscheduled", async () => {
  const fns = new URL("../../", import.meta.url);
  for (const gone of ["cron-bid-fee-charge/", "business-fee-card-setup/", "business-fee-card-sync/", "_shared/wallet/bid-fee.ts"]) {
    let exists = true;
    try {
      await Deno.stat(new URL(gone, fns));
    } catch {
      exists = false;
    }
    assertEquals(exists, false, `${gone} must not come back: every Mesita fee is taken at the charge`);
  }
  const config = await Deno.readTextFile(new URL("../config.toml", fns));
  for (const slug of ["cron-bid-fee-charge", "business-fee-card-setup", "business-fee-card-sync"]) {
    assertEquals(config.includes(`[functions.${slug}]`), false, slug);
  }
  const migration = await Deno.readTextFile(new URL("../migrations/20270201050000_mesita_fee_at_the_charge.sql", fns));
  assert(migration.includes("select cron.unschedule('charge-bid-fees')"), "the charge-bid-fees job is unscheduled");
  assertEquals(/place_bid_fee_charges c\s+where/.test(migration), false, "wallet_bid_open no longer pauses bids for a fee");
});

// ━━━ MESITA-7108: the place sells on another account now ━━━━━━━━━━━━━━━━━━━━

Deno.test("an open purchase never charges an account the place no longer sells on", async () => {
  for (const sellsOn of [null, "acct_new"]) {
    // No PaymentIntent yet: none is created.
    const opening = world(row());
    const first = await runVoucherCard(opening.store, opening.stripe, { ...ARGS, sellsOn });
    assertEquals([first.ok, "code" in first && first.code], [false, "closed"]);
    assertEquals([opening.creates.length, opening.stripeCalls.length, opening.row(LEAD).status], [0, 0, "failed"]);

    // One waiting for its card check: cancelled, never confirmed.
    const open = world(row({ status: "open", stripe_payment_intent_id: "pi_1" }));
    open.intentIs({ status: "requires_action" });
    const second = await runVoucherCard(open.store, open.stripe, { ...ARGS, sellsOn });
    assertEquals(second.ok, false);
    assertEquals([open.calls.includes("cancel"), open.calls.includes("confirm"), open.row(LEAD).status], [true, false, "failed"]);

    // One already paid: the guest's credit arrives.
    const paid = world(row({ status: "open", stripe_payment_intent_id: "pi_1" }));
    paid.intentIs({ status: "succeeded" });
    const third = await runVoucherCard(paid.store, paid.stripe, { ...ARGS, sellsOn });
    assert(third.ok && "card" in third && third.card.status === "succeeded");
    assertEquals(paid.calls.includes("cancel"), false);
  }
});
