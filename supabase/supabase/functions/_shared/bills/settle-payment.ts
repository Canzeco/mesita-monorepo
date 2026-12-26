// Settling a mixed payment against Stripe (MESITA-3305, W2b): the twin of
// settlePurchase in wallet.ts for wallet_payments. Four importers, one rule:
// the Connect receiver (connect-event-dispatch.ts), the settle cron
// (settle-cron.ts, also admin-settle-retry's), consumer-payment-get
// (payment-poll.ts, a read of the payment the guest came back to) and the
// card bill (bill-card.ts) all read the payment on the place's connected
// account (its Checkout session, or its PaymentIntent) and call the same
// replay-safe RPCs, so two deliveries of one event write the spend once.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readCheckoutSession } from "../wallet/checkout-session.ts";
import { WALLET_CHECKOUT_TTL_SEC } from "../wallet/wallet.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { markHoldCancelled } from "./pay.ts";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { sendBillPaidPush } from "./bill-paid-push.ts";
import { countBillVisit } from "../rewards/bill-visit.ts";

export type OpenPayment = {
  id: string;
  stripe_checkout_session_id: string | null;
  stripe_account_id: string | null;
  created_at: string;
  expires_at?: string | null;
  /** An in-app card part (Pay at the table, MESITA-3563) has a
   *  PaymentIntent and no Checkout session (MESITA-3568). */
  stripe_payment_intent_id?: string | null;
};

/** How long an in-app PaymentIntent may sit unfinished (a 3-D Secure
 *  challenge the guest left) before the cron cancels it and frees the
 *  credit it held. */
const PI_TTL_MS = 10 * 60_000;

export type PaymentSettleOutcome = "paid" | "already_paid" | "pending" | "expired" | "mismatch" | "late_completion";

type SettleAnswer = { ok?: boolean; outcome?: string; code?: string; bill_id?: string } | null;

/** Stripe said paid: the hold becomes the spend (MESITA-3909).
 *  Idempotent through the RPC. The one door every paid payment passes (the
 *  Connect receiver's checkout.session.completed and payment_intent.succeeded,
 *  the settle cron, the guest's payment poll, the card bill's charge), so the place is told here
 *  (MESITA-5892): a fresh paid row sends one { kind: "payment", id } to its
 *  topic and the open Money/Payments page re-reads; a replay sends nothing. */
export async function settlePaidPayment(admin: SupabaseClient, paymentId: string, paymentIntent: string | null): Promise<PaymentSettleOutcome> {
  const { data, error } = await admin.rpc("wallet_settle_payment", { p_payment_id: paymentId, p_payment_intent: paymentIntent });
  if (error) throw new Error(`wallet_settle_payment: ${error.message}`);
  const res = data as SettleAnswer;
  if (!res?.ok) throw new Error(`wallet_settle_payment: ${res?.code ?? "unknown"}`);
  if (res.outcome === "already_paid") return "already_paid";
  if (res.outcome === "late_completion") {
    // MESITA-6653: money for a card bill's row already let go: flagged.
    if (res.bill_id) console.error("[settle-payment] bill_card_late_completion", JSON.stringify({ payment_id: paymentId, bill_id: res.bill_id }));
    return "late_completion";
  }
  await tellPlace(admin, "payment", paymentId);
  // MESITA-6653: a card bill's row paid its bill (pay_bill_card_paid): the
  // place's Monitor re-reads the visit and the guest's bill_paid row is pushed.
  if (typeof res.bill_id === "string") {
    await tellPlace(admin, "bill", res.bill_id);
    runInBackground(sendBillPaidPush(admin, res.bill_id));
    // MESITA-8039, One QR: the paid bill is also today's visit on the guest's card.
    runInBackground(countBillVisit(admin, res.bill_id));
  }
  return "paid";
}

/** Stripe said the Checkout expired (or it never got a session): the hold
 *  is released, nothing is written. */
export async function releasePayment(admin: Pick<SupabaseClient, "rpc">, paymentId: string, status: "expired" | "failed", error?: string): Promise<void> {
  const { error: err } = await admin.rpc("wallet_release_payment", { p_payment_id: paymentId, p_status: status, p_error: error ?? null });
  if (err) throw new Error(`wallet_release_payment: ${err.message}`);
}

/** Reads the payment's own session on its connected account and settles
 *  what it says. A row with no session and no account cannot be paid: past
 *  the Checkout window it is closed so it stops being read. */
export async function settlePayment(
  admin: SupabaseClient,
  stripe: StripeCall,
  payment: OpenPayment,
  nowMs: number,
  opts?: { signal?: AbortSignal },
): Promise<PaymentSettleOutcome> {
  const sessionId = payment.stripe_checkout_session_id;
  if (!sessionId && payment.stripe_payment_intent_id && payment.stripe_account_id) {
    return await settleByPaymentIntent(admin, stripe, payment, nowMs, opts);
  }
  if (!sessionId || !payment.stripe_account_id) {
    const ttl = payment.expires_at ? Date.parse(payment.expires_at) : Date.parse(payment.created_at) + WALLET_CHECKOUT_TTL_SEC * 1000;
    if (nowMs > ttl) {
      await releasePayment(admin, payment.id, "failed", "no_session");
      return "expired";
    }
    return "pending";
  }
  const c = await readCheckoutSession(stripe, sessionId, payment.id, undefined, {
    stripeAccount: payment.stripe_account_id,
    signal: opts?.signal,
    idKey: "payment_id",
  });
  if (c.kind === "mismatch") {
    console.error("[settle-payment] session_mismatch", JSON.stringify({ payment_id: payment.id, session_id: sessionId }));
    return "mismatch";
  }
  if (c.kind === "pending") return "pending";
  if (c.kind === "expired") {
    await releasePayment(admin, payment.id, "expired");
    return "expired";
  }
  return await settlePaidPayment(admin, payment.id, c.paymentIntent);
}

/** A payment paid inside the app (MESITA-3568): read its PaymentIntent on
 *  the connected account. succeeded → settle; canceled → release; still in
 *  flight → pending for PI_TTL_MS, then cancel it FIRST and release only when
 *  Stripe answers canceled (a PI that succeeded meanwhile settles, never
 *  fails). `letGo`: its guest asked to pay another way (MESITA-6799), so one
 *  that waits on THEM is cancelled now, the same way; one Stripe is working
 *  on still waits. */
export async function settleByPaymentIntent(
  admin: SupabaseClient,
  stripe: StripeCall,
  payment: OpenPayment,
  nowMs: number,
  opts?: { signal?: AbortSignal; letGo?: boolean },
): Promise<PaymentSettleOutcome> {
  const piId = payment.stripe_payment_intent_id as string;
  const account = payment.stripe_account_id as string;
  const path = `payment_intents/${encodeURIComponent(piId)}`;
  const pi = await stripe("GET", path, undefined, { stripeAccount: account, signal: opts?.signal });
  const meta = (pi.metadata ?? {}) as Record<string, unknown>;
  if (typeof meta.payment_id === "string" && meta.payment_id !== payment.id) {
    console.error("[settle-payment] pi_mismatch", JSON.stringify({ payment_id: payment.id, payment_intent: piId }));
    return "mismatch";
  }
  const decide = async (status: unknown): Promise<PaymentSettleOutcome | null> => {
    if (status === "succeeded") return await settlePaidPayment(admin, payment.id, piId);
    if (status === "canceled") {
      await releasePayment(admin, payment.id, "failed", "pi_canceled");
      return "expired";
    }
    return null;
  };
  const first = await decide(pi.status);
  if (first) return first;
  // A held card waits: no bill captures one.
  if (pi.status === "requires_capture") return "pending";
  const letGo = opts?.letGo === true && (pi.status === "requires_action" || pi.status === "requires_payment_method");
  if (pi.status === "processing" || (!letGo && nowMs - Date.parse(payment.created_at) < PI_TTL_MS)) return "pending";

  let after: Record<string, unknown>;
  try {
    after = await stripe("POST", `${path}/cancel`, { cancellation_reason: "abandoned" }, { stripeAccount: account, idempotencyKey: `tabpi-cancel:${payment.id}:${piId}`, signal: opts?.signal });
  } catch (err) {
    // The PI moved under us (it succeeded or is processing): read it again.
    if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
    after = await stripe("GET", path, undefined, { stripeAccount: account, signal: opts?.signal });
  }
  return (await decide(after.status)) ?? "pending";
}

/** Cancels the Stripe hold of every card part whose bill ended unpaid (X,
 *  Reject, expiry, a failed capture) and stamps it, so a hold never
 *  outlives its bill by more than one cron tick. A Stripe error leaves the
 *  row for the next call. */
export async function cancelReleasedHolds(
  admin: SupabaseClient,
  stripe: StripeCall,
): Promise<number> {
  const { data, error } = await admin.rpc("wallet_released_holds", { p_limit: 50 });
  if (error) throw new Error(`wallet_released_holds: ${error.message}`);
  let n = 0;
  for (const r of (data ?? []) as Array<{ id: string; stripe_payment_intent_id: string; stripe_account_id: string }>) {
    try {
      await stripe("POST", `payment_intents/${encodeURIComponent(r.stripe_payment_intent_id)}/cancel`, {}, {
        stripeAccount: r.stripe_account_id,
        idempotencyKey: `tabcancel:${r.id}`,
      });
    } catch (err) {
      // Already cancelled (or captured, which the row would show) answers 400.
      if (!(err instanceof StripeError) || err.httpStatus !== 400) {
        console.error("[pay-tab] hold_cancel_failed", JSON.stringify({ payment_id: r.id }));
        continue;
      }
    }
    const done = await markHoldCancelled(admin, r.id, new Date().toISOString());
    if (done.error) throw new Error(`hold_cancelled: ${done.error.message}`);
    n++;
  }
  return n;
}
