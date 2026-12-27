// MESITA-8053: what a place reads about its guests' refunds. It never learns
// that a guest has no bank account or that a payout failed, and never an id
// or a full name.
import { assertEquals } from "jsr:@std/assert@1";
import { placeRefundRows } from "./place-refunds.ts";
import type { RefundFacts } from "./refund.ts";

const base: RefundFacts = {
  refund_id: "r1", consumer_id: "c1", commerce_account_id: "a1", place_id: "p1", amount_cents: 50_000, currency: "mxn",
  ended_at: "2026-12-01T00:00:00Z", account_status: "payment_due", not_recovered_at: null, place_paid_at: null, available_on: null, payee: null, payout: null,
};
const names = new Map([["c1", { first_name: "Ana", last_name: "Ruiz" }]]);

Deno.test("a place reads a first name and one initial, the amount and one of five words", () => {
  assertEquals(placeRefundRows([base], names), [{ id: "r1", guest: "Ana R.", amount_cents: 50_000, currency: "MXN", status: "waiting" }]);
});

Deno.test("a guest with no bank account, and a failed payout, both read as with Mesita", () => {
  const settled = { ...base, account_status: "settled", place_paid_at: "2026-12-05T00:00:00Z" };
  const states = placeRefundRows([
    { ...settled, refund_id: "no-bank" },
    { ...settled, refund_id: "ready", payee: { ready: true, stripe_payout_method_id: "pm_1" } },
    { ...base, refund_id: "clearing", account_status: "clearing" },
  ], names).map((r) => [r.id, r.status]);
  assertEquals(states, [["no-bank", "with_mesita"], ["ready", "with_mesita"], ["clearing", "with_mesita"]]);
});

Deno.test("a refund nobody can be named for has no guest, and one of zero has no row", () => {
  assertEquals(placeRefundRows([{ ...base, consumer_id: null }], names)[0].guest, null);
  assertEquals(placeRefundRows([{ ...base, amount_cents: 0 }], names), []);
});

Deno.test("not recovered is said as it is", () => {
  assertEquals(placeRefundRows([{ ...base, account_status: "in_collection", not_recovered_at: "2026-12-20T00:00:00Z" }], names)[0].status, "not_recovered");
});
