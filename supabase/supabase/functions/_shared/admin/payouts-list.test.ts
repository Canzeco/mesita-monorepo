// Admin › Refunds' list (MESITA-7133). What must never happen: a row in
// Ready, or with a Pay button, that the press would refuse or must not pay; an
// amount counted twice; money said to be there when it is not known.

import { assertEquals } from "jsr:@std/assert@1";
import type { PayoutRow } from "../payouts/payout.ts";
import type { RefundFacts } from "../refunds/refund.ts";
import { type PayoutListRow, readyInUsd, readyTotals, refundRows, sortRows } from "./payouts-list.ts";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const BEFORE = "2026-12-16T11:55:00.000Z";
const LATER = "2026-12-20T00:00:00.000Z";
const person = { name: "Ana López", code: "1234", closed: false };
const payee = { id: "payee", consumer_id: "ana", ready: true, stripe_payout_method_id: "bank_1", bank_changed_at: null as string | null };

const payout = (over: Partial<PayoutRow> = {}): PayoutRow => ({
  id: "po",
  request_id: "r",
  payee_id: "payee",
  livemode: false,
  kind: "refund",
  pays: ["x"],
  amount_cents: 5_000,
  currency: "usd",
  financial_account: "fa",
  stripe_payout_method_id: "bank_1",
  stripe_payout_id: "poi_1",
  status: "sending",
  failure_code: null,
  failure_detail: null,
  pressed_by: "admin",
  version: 1,
  created_at: BEFORE,
  posted_at: null,
  returned_at: null,
  ...over,
} as PayoutRow);
const places = (rows: PayoutListRow[]) => rows.map((r) => [r.stands, r.why, r.amount_cents, r.can.join("+")]);

Deno.test("a Refund is in one section, and Pay is offered only where a press can pay", () => {
  const base: RefundFacts = {
    refund_id: "rf",
    consumer_id: "ana",
    commerce_account_id: "ca",
    place_id: "pl",
    amount_cents: 22_000,
    currency: "mxn",
    ended_at: BEFORE,
    account_status: "settled",
    not_recovered_at: null,
    place_paid_at: BEFORE,
    available_on: LATER,
    payee,
    payout: null,
  };
  const at = (over: Partial<RefundFacts>, changed: string | null = null) =>
    places(refundRows({
      refunds: [{ ...base, ...over }],
      people: new Map([["ana", person]]),
      accounts: new Map([["ca", { number: 2, place_name: "Probe" }]]),
      bankChangedAt: new Map(changed ? [["ana", changed]] : []),
      waitDays: 3,
    }, NOW))[0];
  assertEquals(at({}), ["ready", null, 22_000, "pay"]);
  assertEquals(at({}, BEFORE), ["clearing", "bank_changed", 22_000, ""]);
  assertEquals(at({ account_status: "payment_due" }), ["waiting", null, 22_000, ""]);
  // MESITA-7180: given up, and there is no press for it.
  assertEquals(at({ account_status: "in_collection", not_recovered_at: LATER }), ["not_recovered", null, 22_000, ""]);
  assertEquals(at({ account_status: "clearing" }), ["clearing", null, 22_000, ""]);
  assertEquals(at({ payee: null }), ["needs_bank", null, 22_000, ""]);
  assertEquals(at({ consumer_id: null, payee: null }), ["problem", "no_account", 22_000, ""]);
  assertEquals(at({ payout: payout() }), ["on_its_way", null, 22_000, ""]);
  assertEquals(at({ payout: payout({ status: "posted" }) }), ["paid", null, 22_000, ""]);
  const unconfirmed = payout({ stripe_payout_id: null, created_at: "2026-12-16T10:00:00Z" });
  assertEquals(at({ payout: unconfirmed }), ["problem", "not_confirmed", 22_000, "pay"]);
  assertEquals(at({ payout: unconfirmed, account_status: "payment_due" }), ["problem", "place_owes", 22_000, ""]);
  assertEquals(at({ payout: { ...unconfirmed, created_at: "2026-11-01T00:00:00Z" } }), ["problem", "check_stripe", 22_000, ""]);
  assertEquals(at({ payout: payout({ status: "needs_staff", failure_code: "insufficient_funds" }) }), ["problem", "insufficient_funds", 22_000, "pay+cancel"]);
  assertEquals(at({ payout: payout({ status: "needs_bank", failure_code: "payout_method_declined" }) }), ["needs_bank", "payout_method_declined", 22_000, ""]);
});

Deno.test("the totals are what is ready, and dollars are guessed for no currency without a rate", async () => {
  const row = (over: Partial<PayoutListRow>): PayoutListRow => ({
    key: crypto.randomUUID(), stands: "ready", consumer_id: "ana", name: "Ana", code: null, amount_cents: 1_000, currency: "usd",
    at: null, why: null, can: ["pay"], payout_id: null, refund_id: "rf", account: null, ...over,
  });
  const ready = readyTotals([row({}), row({ consumer_id: "beto" }), row({ currency: "mxn", amount_cents: 18_001 }), row({ currency: "mxn", amount_cents: 1 }), row({ stands: "problem", amount_cents: 9 })]);
  assertEquals(ready, [{ currency: "mxn", people: 1, cents: 18_002 }, { currency: "usd", people: 2, cents: 2_000 }]);
  assertEquals(await readyInUsd(ready, () => Promise.resolve({ rate: "18", rate_date: "2026-12-15" })), { usd_cents: 3_001, rate_date: "2026-12-15" });
  assertEquals(await readyInUsd(ready, () => Promise.resolve(null)), null);
  assertEquals(sortRows([row({ key: "a", stands: "paid", at: BEFORE }), row({ key: "b", stands: "paid", at: LATER }), row({ key: "c" })]).map((r) => r.key), ["c", "b", "a"]);
});
