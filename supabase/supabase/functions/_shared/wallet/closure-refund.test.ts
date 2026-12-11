// MESITA-6355 (money): the closure refund's rule. The bonus is cancelled, not
// paid; credit is spent oldest first; a basket refunds once per charge.

import { assertEquals } from "jsr:@std/assert@1";
import { type ClosurePurchase, closureRefundPlan, refundsByCharge } from "./closure-refund.ts";

function p(id: string, at: string, over: Partial<ClosurePurchase> = {}): ClosurePurchase {
  return {
    id,
    amount_cents: 100000,
    bonus_cents: 15000,
    refunded_cents: 0,
    uncovered_cents: 0,
    reversed_cents: 0,
    created_at: at,
    stripe_payment_intent_id: `pi_${id}`,
    ...over,
  };
}

Deno.test("closure refund: an untouched purchase refunds its whole price and cancels its whole bonus", () => {
  const plan = closureRefundPlan([p("a", "2026-12-01")], 115000);
  assertEquals([plan.refund_cents, plan.cancel_cents], [100000, 15000]);
});

Deno.test("closure refund: a partly spent purchase refunds what is left less the bonus", () => {
  // MX$1,000 + MX$150, spent MX$500: MX$650 left, MX$500 back, MX$150 cancelled.
  const plan = closureRefundPlan([p("a", "2026-12-01")], 65000);
  assertEquals([plan.refund_cents, plan.cancel_cents], [50000, 15000]);
});

Deno.test("closure refund: spent into the bonus, nothing goes back to the card", () => {
  const plan = closureRefundPlan([p("a", "2026-12-01")], 5000);
  assertEquals([plan.refund_cents, plan.cancel_cents], [0, 5000]);
});

Deno.test("closure refund: credit is spent oldest first, so what is left is the newest purchase's", () => {
  const plan = closureRefundPlan([p("old", "2026-11-01"), p("new", "2026-12-01")], 115000);
  assertEquals(plan.rows.map((r) => [r.id, r.refund_cents, r.bonus_cents]), [["new", 100000, 15000]]);
});

Deno.test("closure refund: credit beyond the guest's own purchases (credit sent to them) is not refunded", () => {
  const plan = closureRefundPlan([p("a", "2026-12-01")], 135000);
  assertEquals([plan.refund_cents, plan.cancel_cents], [100000, 15000]);
});

Deno.test("closure refund: after the refund, what is left is the bonus and nothing more goes to the card", () => {
  // wallet_refund_purchase reversed MX$500 + MX$75 of the MX$650 left.
  const after = closureRefundPlan([p("a", "2026-12-01", { refunded_cents: 50000, reversed_cents: 57500 })], 7500);
  assertEquals([after.refund_cents, after.cancel_cents], [0, 7500]);
  // And an untouched one fully refunded has nothing left.
  const done = closureRefundPlan([p("b", "2026-12-01", { refunded_cents: 100000, reversed_cents: 115000 })], 0);
  assertEquals(done.rows, []);
});

Deno.test("closure refund: a negative or empty balance refunds nothing", () => {
  assertEquals(closureRefundPlan([p("a", "2026-12-01")], -100).rows, []);
});

Deno.test("closure refund: a basket's rows refund once, on their shared charge", () => {
  const plan = closureRefundPlan([
    p("a", "2026-12-01", { stripe_payment_intent_id: "pi_1", amount_cents: 10000, bonus_cents: 1000 }),
    p("b", "2026-12-01", { stripe_payment_intent_id: "pi_1", amount_cents: 10000, bonus_cents: 1000 }),
    p("c", "2026-11-01", { stripe_payment_intent_id: "pi_2", amount_cents: 10000, bonus_cents: 1000 }),
  ], 33000);
  assertEquals(refundsByCharge(plan).map((r) => r.cents).sort(), [10000, 20000]);
});

Deno.test("closure refund: credit an open bill holds is neither refunded nor cancelled (MESITA-6616)", () => {
  // MX$1,000 + MX$150 and a MX$100 gift (ledger MX$1,250), a bill holds MX$200:
  // MX$1,050 is the guest's to settle, of which the purchase's own is MX$1,050.
  const plan = closureRefundPlan([p("a", "2026-12-01")], 125000, 20000);
  assertEquals([plan.refund_cents, plan.cancel_cents], [90000, 15000]);
  // After the paid part is reversed, the MX$250 left less the MX$200 held
  // leaves MX$50 of bonus to cancel, never the whole MX$150.
  const after = closureRefundPlan([p("a", "2026-12-01", { refunded_cents: 100000, reversed_cents: 100000 })], 25000, 20000);
  assertEquals([after.refund_cents, after.cancel_cents], [0, 5000]);
  // A hold larger than the ledger plans nothing.
  assertEquals(closureRefundPlan([p("a", "2026-12-01")], 10000, 20000).rows, []);
});
