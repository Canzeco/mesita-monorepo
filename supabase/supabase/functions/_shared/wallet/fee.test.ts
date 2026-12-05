// MESITA-5548 (money): Mesita's fee at the voucher charge, behind
// money_config.collect_fee. Off (the default): the PaymentIntent is today's,
// no application fee, nothing written. On: the rows are marked first, then
// the PaymentIntent carries the rows' stored fee; a retry follows the rows;
// two taps at once make one charge with one fee; a mark that fails charges
// nothing. The refund side of a marked row is money-admin.test.ts's.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import { runVoucherCard } from "./voucher-card.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { chargeFeeParams, controllerFees, FEE_AT_CHARGE, FEE_PAYER, feeAtCharge, storedFeeCents } from "./fee.ts";
import { moneyConfigFrom } from "./money-config.ts";
import { CONNECT_CONTROLLER, CONNECT_CONTROLLER_NO_DASHBOARD } from "../business/payments.ts";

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

/** One world: the rows, a Stripe that honours Idempotency-Key (the same key
 *  answers the same object and makes nothing new), and one ordered log. */
function world(initial: PurchaseCardRow, followers: PurchaseCardRow[] = [], opts: { markFails?: boolean } = {}) {
  const rows = new Map<string, PurchaseCardRow>([[initial.id, { ...initial }], ...followers.map((f) => [f.id, { ...f, basket_lead_id: initial.id }] as const)]);
  const log: string[] = [];
  const creates: Array<{ params: Record<string, unknown>; key: string }> = [];
  const made = new Map<string, Record<string, unknown>>();
  const mine = (id: string) => [...rows.values()].filter((r) => r.id === id || r.basket_lead_id === id);
  const store: PurchaseStore = {
    read: (id) => Promise.resolve(rows.has(id) ? { ...rows.get(id)! } : null),
    followers: (leadId) => Promise.resolve([...rows.values()].filter((r) => r.basket_lead_id === leadId).map((r) => ({ ...r }))),
    openPi: (id, pi) => {
      log.push(`openPi:${pi}`);
      for (const r of mine(id)) {
        if (r.status === "opening" && !r.stripe_payment_intent_id) rows.set(r.id, { ...r, status: "open", stripe_payment_intent_id: pi });
      }
      return Promise.resolve(mine(id).every((r) => r.stripe_payment_intent_id === pi));
    },
    release: (id) => {
      const r = rows.get(id)!;
      if (r.status === "opening" || r.status === "open") rows.set(id, { ...r, status: "failed" });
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
  const stripe: StripeCall = (method, path, params, o) => {
    const key = String((o as Record<string, unknown> | undefined)?.idempotencyKey ?? "");
    if (method === "POST" && path === "payment_intents") {
      creates.push({ params: params as Record<string, unknown>, key });
      if (!made.has(key)) {
        log.push("pi.create");
        made.set(key, { id: "pi_1", status: "requires_confirmation", client_secret: "pi_1_secret", amount: (params as Record<string, unknown>).amount });
      }
      return Promise.resolve(made.get(key)!);
    }
    if (path === "payment_methods") return Promise.resolve({ id: "pm_cloned" });
    return Promise.resolve({ id: "pi_1", status: "succeeded" });
  };
  return { store, stripe, log, creates, row: (id: string) => rows.get(id)! };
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

Deno.test("who pays Stripe: Mesita once the fee is collected; today's accounts stay as they were created", () => {
  assertEquals(FEE_PAYER, "application");
  assertEquals(controllerFees(true), { payer: "application" });
  assertEquals(controllerFees(false), { payer: "account" });
  for (const c of [CONNECT_CONTROLLER, CONNECT_CONTROLLER_NO_DASHBOARD]) assertEquals(c.fees, { payer: "account" });
});
