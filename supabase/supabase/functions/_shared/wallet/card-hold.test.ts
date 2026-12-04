// MESITA-3856 (money): a held card. No card pays a bill since MESITA-4708, and
// MESITA-5452 dropped the tab that captured one: a held PaymentIntent the
// cron reads waits (never captured, never cancelled by it), and
// cancelReleasedHolds cancels each ended payment's hold once
// (tabcancel:<row>) and stamps it; a Stripe outage leaves it for the next call.

import { assertEquals } from "jsr:@std/assert@1";
import { cancelReleasedHolds, settleByPaymentIntent } from "../bills/settle-payment.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

type Rpc = { fn: string; args: Record<string, unknown> };

function fakeAdmin(answers: Record<string, unknown> = {}) {
  const rpcs: Rpc[] = [];
  const admin = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      const data = fn in answers ? answers[fn] : { ok: true, outcome: "paid" };
      return Promise.resolve({ data, error: null });
    },
  };
  return { admin: admin as unknown as Pick<SupabaseClient, "rpc">, rpcs };
}

function fakeStripe(handler: (method: string, path: string, opts?: Record<string, unknown>) => Record<string, unknown>) {
  const calls: Array<{ method: string; path: string; opts?: Record<string, unknown> }> = [];
  const stripe: StripeCall = (method, path, _params, opts) => {
    calls.push({ method, path, opts: opts as Record<string, unknown> | undefined });
    try {
      return Promise.resolve(handler(method, path, opts as Record<string, unknown> | undefined));
    } catch (err) {
      return Promise.reject(err);
    }
  };
  return { stripe, calls };
}

Deno.test("cancelReleasedHolds: one keyed cancel per ended hold, stamped; an outage leaves it", async () => {
  const rows = [
    { id: "pay-1", stripe_payment_intent_id: "pi_1", stripe_account_id: "acct_1" },
    { id: "pay-2", stripe_payment_intent_id: "pi_2", stripe_account_id: "acct_1" },
  ];
  const { admin, rpcs } = fakeAdmin({ wallet_released_holds: rows, wallet_hold_cancelled: null });
  const { stripe, calls } = fakeStripe((_m, path) => {
    if (path.includes("pi_2")) throw new Error("stripe down");
    return { id: "pi_1", status: "canceled" };
  });
  assertEquals(await cancelReleasedHolds(admin, stripe), 1);
  assertEquals(calls[0].opts?.idempotencyKey, "tabcancel:pay-1");
  assertEquals(rpcs.filter((r) => r.fn === "wallet_hold_cancelled").map((r) => r.args.p_payment_id), ["pay-1"]);
});

Deno.test("an already-cancelled hold (Stripe 400) is stamped, not retried forever", async () => {
  const { admin, rpcs } = fakeAdmin({ wallet_released_holds: [{ id: "pay-1", stripe_payment_intent_id: "pi_1", stripe_account_id: "acct_1" }] });
  const { stripe } = fakeStripe((_m, path) => {
    throw new StripeError(path, "invalid_request_error", "payment_intent_unexpected_state", 400, "already canceled");
  });
  assertEquals(await cancelReleasedHolds(admin, stripe), 1);
  assertEquals(rpcs.some((r) => r.fn === "wallet_hold_cancelled"), true);
});

const openRow = {
  id: "pay-1",
  stripe_checkout_session_id: null,
  stripe_account_id: "acct_1",
  stripe_payment_intent_id: "pi_1",
  created_at: new Date(Date.now() - 60 * 60_000).toISOString(),
};

Deno.test("the cron keeps a held card, even past PI_TTL: nothing captures or cancels it", async () => {
  const { admin, rpcs } = fakeAdmin();
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_1", status: "requires_capture", metadata: { payment_id: "pay-1" } }));
  assertEquals(await settleByPaymentIntent(admin, stripe, openRow, Date.now()), "pending");
  assertEquals(calls.filter((c) => c.method === "POST").length, 0);
  assertEquals(rpcs.length, 0);
});
