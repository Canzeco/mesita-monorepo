// W3 (MESITA-3307): the owner's money page and the operator's refunds.
//
//   maskGuest        who paid, as the owner sees it: the guest's name, else
//                    the email's local part cut to two characters; never the
//                    email itself.
//   refundPurchase   one voucher purchase, full or partial, through Stripe on
//                    the place's connected account.
//   refundPayment    one payment: its card part (card + tip) through Stripe
//                    first, then its credit part given back as credit.
//
// Every Stripe refund starts as a wallet_refund_attempts row, claimed by
// wallet_refund_begin for the cumulative amount it takes the row to (MESITA-6199:
// one pending or done attempt per row and target, so a double tap or a retry
// never refunds twice). Its Idempotency-Key is derived from that target, it
// carries Stripe-Account, and returns Mesita's fee with the
// money (refund_application_fee) only on a charge that carried one
// (fee_collected = application_fee: fee.ts, MESITA-5548; none while
// money_config.collect_fee is off). On such a charge the fee the row records
// as returned (fee_refunded_cents) is what Stripe says it returned, read
// after the refund (MESITA-5609, fee.ts recordFeeReturned); on any other
// charge the refund RPC writes the refunded share. The ledger is written by
// the same RPCs the Connect receiver calls, with the cumulative amount, so
// the receiver's later delivery of the same refund is a no-op.

import { TOMBSTONE_EMAIL_DOMAIN } from "../consumers/tombstone-email.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { errorMessage } from "../core/errors.ts";
import { toStripeAmount } from "./money.ts";
import { purchasesByPaymentIntent, spreadGone } from "./purchase-pi.ts";
import { FEE_FINDING_READ_FAILED, feeAtCharge, noteFeeFinding, recordFeeReturned } from "./fee.ts";

// ── Masking ───────────────────────────────────────────────────────────────

export function maskGuest(name: string | null | undefined, email: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (n) return n;
  // A closed account has no name; its stand-in email is nobody's (MESITA-4921).
  if ((email ?? "").endsWith(TOMBSTONE_EMAIL_DOMAIN)) return "Deleted guest";
  const local = (email ?? "").split("@")[0].trim();
  if (!local) return "Guest";
  return `${local.slice(0, 2)}•••`;
}

// ── Refunds ───────────────────────────────────────────────────────────────

export type RefundDeps = {
  admin: SupabaseClient;
  stripe: StripeCall;
  actor: string | null;
  /** Admin's purchase refund: re-check, under the guest's wallet lock and
   *  before any Stripe call, that the credit is not spent (MESITA-6199). */
  holdSpentCredit?: boolean;
};

export type PurchaseRow = {
  id: string;
  consumer_id: string | null;
  place_id: string;
  amount_cents: number;
  bonus_cents: number;
  refunded_cents: number;
  application_fee_cents: number;
  fee_collected: string;
  stripe_account_id: string;
  stripe_payment_intent_id: string | null;
  voucher: string | null;
  status: string;
  paid_at: string | null;
  livemode: boolean;
  currency: string;
  created_at: string;
};

export const PURCHASE_COLUMNS =
  "id, consumer_id, place_id, amount_cents, bonus_cents, refunded_cents, application_fee_cents, fee_collected, stripe_account_id, stripe_payment_intent_id, voucher, status, paid_at, livemode, currency, created_at";

export type PaymentRow = {
  id: string;
  consumer_id: string | null;
  place_id: string;
  credit_cents: number;
  card_cents: number;
  tip_cents: number;
  refunded_cents: number;
  credit_refunded_cents: number;
  application_fee_cents: number;
  fee_collected: string;
  stripe_account_id: string | null;
  stripe_payment_intent_id: string | null;
  status: string;
  paid_at: string | null;
  livemode: boolean;
  currency?: string | null;
  /** The part paid outside Mesita (MESITA-3545); its tip was paid at the
   *  table, never on Stripe. */
  outside_cents?: number;
};

export const PAYMENT_COLUMNS =
  "id, consumer_id, place_id, credit_cents, card_cents, tip_cents, refunded_cents, credit_refunded_cents, application_fee_cents, fee_collected, stripe_account_id, stripe_payment_intent_id, status, paid_at, livemode, outside_cents, currency";

/** What went through a card on this payment: card + tip, but only when a
 *  Stripe charge exists. A waiter-led bill paid in credits records its tip
 *  with no charge (it was paid at the table), so its card part is 0
 *  (MESITA-5419). Pure. */
export function paymentCardCents(row: PaymentRow): number {
  return row.stripe_payment_intent_id ? row.card_cents + row.tip_cents : 0;
}

/** Whether refunding this payment needs Stripe: a card part not all back
 *  yet. An outside bill never does: its tip was paid at the table
 *  (MESITA-3545). */
export function paymentNeedsStripe(row: PaymentRow): boolean {
  if ((row.outside_cents ?? 0) > 0) return false;
  return paymentCardCents(row) > row.refunded_cents;
}

/** The answer to an admin refund of credit the guest already spent. */
export const CREDIT_SPENT_ERROR =
  "The guest already spent part of this credit, so a full refund would leave them below zero. Settle it with the guest, then Mark resolved.";

export type RefundFailure = {
  ok: false;
  code: "nothing_to_refund" | "refund_failed" | "refund_in_progress" | "credit_spent";
  stripe_code?: string;
  /** credit_spent: what the guest already spent, in `currency`. */
  spent_cents?: number;
  currency?: string;
  error: string;
};

export type RefundResult =
  | { ok: true; card_refunded_cents: number; credit_refunded_cents: number; status: string | null }
  | RefundFailure;

/** Whether a Stripe error leaves the refund's fate unknown: the request may
 *  have reached Stripe and made the refund. A network error or timeout (not a
 *  StripeError at all), a 5xx, a 408, a 409 (the key is still in flight) and a
 *  429 are ambiguous. Any other 4xx is Stripe's definite refusal: nothing was
 *  refunded. Pure (MESITA-6233). */
export function isAmbiguousStripeError(err: unknown): boolean {
  if (!(err instanceof StripeError)) return true;
  const s = err.httpStatus;
  return s >= 500 || s === 408 || s === 409 || s === 429;
}

/** Stripe keeps an Idempotency-Key for 24 hours; a pending attempt older than
 *  this is reconciled against Stripe's refunds before it is sent again. */
const KEY_SAFE_SECONDS = 23 * 3600;

/** A refund that an attempt's request already made, found by the attempt id
 *  Mesita put in its metadata. Read only on an old takeover, where Stripe's
 *  key replay can no longer be relied on. */
async function refundOfAttempt(deps: RefundDeps, paymentIntent: string, account: string, attemptId: string): Promise<Record<string, unknown> | null> {
  const list = await deps.stripe("GET", `refunds?payment_intent=${encodeURIComponent(paymentIntent)}&limit=100`, undefined, { stripeAccount: account });
  const rows = Array.isArray(list.data) ? (list.data as { id?: unknown; metadata?: { attempt_id?: unknown } | null }[]) : [];
  return (rows.find((r) => r.metadata?.attempt_id === attemptId && r.id) as Record<string, unknown> | undefined) ?? null;
}

/** One Stripe refund of a direct charge. The attempt is claimed first for the
 *  cumulative amount `target` the row goes to (wallet_refund_begin), and the
 *  Stripe key comes from (row, target, earlier definitely refused tries), never
 *  from a fresh id: the same refund asked twice is one refund. An ambiguous
 *  error (network, timeout, 5xx) leaves the attempt pending, not failed: after
 *  the takeover age (MESITA-6233) wallet_refund_begin hands the same row to a
 *  retry, which sends the same key, so Stripe answers the first request's
 *  refund instead of making a second. Only a definite refusal marks failed. */
async function stripeRefund(
  deps: RefundDeps,
  target: { purchase_id?: string; payment_id?: string },
  args: { paymentIntent: string; account: string; amount: number; targetCents: number; withFee: boolean; currency?: string | null },
): Promise<{ ok: true; chargeId: string | null } | RefundFailure> {
  const { data, error } = await deps.admin.rpc("wallet_refund_begin", {
    p_purchase_id: target.purchase_id ?? null,
    p_payment_id: target.payment_id ?? null,
    p_amount_cents: args.amount,
    p_target_cents: args.targetCents,
    p_created_by: deps.actor,
    p_check_spent: deps.holdSpentCredit === true && target.purchase_id !== undefined,
  });
  if (error) throw new Error(`wallet_refund_begin: ${error.message}`);
  const begun = (data ?? {}) as {
    ok?: boolean;
    code?: string;
    attempt_id?: string;
    tries?: number;
    spent_cents?: number;
    currency?: string;
    taken_over?: boolean;
    amount_cents?: number;
    age_seconds?: number;
  };
  if (begun.ok !== true || !begun.attempt_id) {
    if (begun.code === "refund_in_progress") {
      return { ok: false, code: "refund_in_progress", error: "This refund is already under way or done. Reload before trying again." };
    }
    if (begun.code === "credit_spent") {
      return {
        ok: false,
        code: "credit_spent",
        spent_cents: Number(begun.spent_cents ?? 0),
        currency: String(begun.currency ?? args.currency ?? ""),
        error: CREDIT_SPENT_ERROR,
      };
    }
    throw new Error(`wallet_refund_begin: ${String(begun.code ?? "failed")}`);
  }
  const attemptId = begun.attempt_id;
  // A takeover resends the first call's own amount: the same key must carry the same body.
  const amount = begun.taken_over === true && typeof begun.amount_cents === "number" ? begun.amount_cents : args.amount;
  const idempotencyKey = `refund:${target.purchase_id ?? target.payment_id}:${args.targetCents}:${begun.tries ?? 0}`;
  let refund: Record<string, unknown> | null = null;
  try {
    if (begun.taken_over === true && Number(begun.age_seconds ?? 0) > KEY_SAFE_SECONDS) {
      // The key may have expired at Stripe: look for the refund this attempt may
      // already have made before sending another.
      refund = await refundOfAttempt(deps, args.paymentIntent, args.account, attemptId);
    }
    refund ??= await deps.stripe(
      "POST",
      "refunds",
      {
        payment_intent: args.paymentIntent,
        amount: toStripeAmount(amount, args.currency),
        ...(args.withFee ? { refund_application_fee: true } : {}),
        metadata: { attempt_id: attemptId },
      },
      { idempotencyKey, stripeAccount: args.account },
    );
  } catch (err) {
    if (isAmbiguousStripeError(err)) {
      // Unknown whether Stripe made the refund: the attempt stays pending, and
      // its takeover retries under the same key.
      const code = err instanceof StripeError ? (err.code || err.type || String(err.httpStatus)) : "network";
      return {
        ok: false,
        code: "refund_failed",
        stripe_code: code,
        error: `${errorMessage(err)}. The result is not known: do not start another refund; retry in about 15 minutes.`,
      };
    }
    const code = err instanceof StripeError ? (err.code || err.type || String(err.httpStatus)) : "network";
    await deps.admin
      .from("wallet_refund_attempts")
      .update({ status: "failed", error_code: code, updated_at: new Date().toISOString() })
      .eq("id", attemptId);
    return { ok: false, code: "refund_failed", stripe_code: code, error: errorMessage(err) };
  }
  await deps.admin
    .from("wallet_refund_attempts")
    .update({ status: "done", stripe_refund_id: String(refund.id ?? ""), updated_at: new Date().toISOString() })
    .eq("id", attemptId);
  const charge = refund.charge;
  const chargeId = typeof charge === "string" ? charge : String((charge as { id?: unknown } | null)?.id ?? "");
  return { ok: true, chargeId: chargeId || null };
}

/** After Mesita's own refund of a charge that carried the fee: what Stripe
 *  returned of it, read from Stripe and written on the rows (MESITA-5609,
 *  fee.ts). The refund is made and the ledger written by now, so a failure
 *  here is never thrown: it is a fee_returned_failed finding on Admin's
 *  Money issues (MESITA-5839), and the Connect receiver's charge.refunded for
 *  this same refund reads Stripe again, records it and clears the finding. */
async function noteFeeReturned(deps: RefundDeps, account: string, chargeId: string | null, rows: PurchaseRow[]): Promise<void> {
  const marked = rows.filter(feeAtCharge);
  if (!chargeId || marked.length === 0) return;
  try {
    const charge = await deps.stripe("GET", `charges/${encodeURIComponent(chargeId)}`, undefined, { stripeAccount: account });
    await recordFeeReturned(deps.admin, deps.stripe, charge.application_fee, rows);
  } catch (err) {
    const detail = { charge: chargeId, account, error: errorMessage(err).slice(0, 200) };
    console.error("[money-admin] fee_returned_failed", JSON.stringify(detail));
    try {
      await noteFeeFinding(deps.admin, FEE_FINDING_READ_FAILED, marked[0].id, detail);
    } catch (noteErr) {
      console.error("[money-admin] fee_finding_failed", JSON.stringify({ charge: chargeId, error: errorMessage(noteErr).slice(0, 200) }));
    }
  }
}

async function rpcOk(admin: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  const res = (data ?? {}) as Record<string, unknown>;
  if (res.ok !== true) throw new Error(`${fn}: ${String(res.code ?? "failed")}`);
  return res;
}

/** A voucher purchase: `amount` (default all that is left) back to the card.
 *
 *  A purchase in a basket (MESITA-3841; several rows on one PaymentIntent)
 *  refunds THE BASKET's charge: `amount` (default all that is left on the
 *  whole basket) comes off the shared charge and the new cumulative total is
 *  spread over the basket's rows in order, the Connect receiver's rule
 *  (spreadGone), so the receiver's later delivery of the same refund is a
 *  no-op and the two never count one peso twice. */
export async function refundPurchase(deps: RefundDeps, row: PurchaseRow, amount?: number): Promise<RefundResult> {
  if (row.stripe_payment_intent_id) {
    const basket = await purchasesByPaymentIntent<PurchaseRow>(deps.admin, row.stripe_payment_intent_id, PURCHASE_COLUMNS);
    if (basket.length > 1) return await refundBasket(deps, row, basket, amount);
  }
  const left = row.amount_cents - row.refunded_cents;
  const want = Math.min(amount ?? left, left);
  if (!row.paid_at || want <= 0 || !row.stripe_payment_intent_id) {
    return { ok: false, code: "nothing_to_refund", error: "Nothing left to refund on this purchase" };
  }
  const r = await stripeRefund(deps, { purchase_id: row.id }, {
    paymentIntent: row.stripe_payment_intent_id,
    account: row.stripe_account_id,
    amount: want,
    targetCents: row.refunded_cents + want,
    withFee: feeAtCharge(row),
    currency: row.currency,
  });
  if (!r.ok) return r;
  const total = row.refunded_cents + want;
  const res = await rpcOk(deps.admin, "wallet_refund_purchase", { p_purchase_id: row.id, p_amount_refunded: total });
  await noteFeeReturned(deps, row.stripe_account_id, r.chargeId, [row]);
  return { ok: true, card_refunded_cents: want, credit_refunded_cents: 0, status: (res.status as string) ?? null };
}

async function refundBasket(deps: RefundDeps, row: PurchaseRow, rows: PurchaseRow[], amount?: number): Promise<RefundResult> {
  const total = rows.reduce((sum, r) => sum + r.amount_cents, 0);
  const refunded = rows.reduce((sum, r) => sum + r.refunded_cents, 0);
  const left = total - refunded;
  const want = Math.min(amount ?? left, left);
  if (!row.paid_at || want <= 0 || !row.stripe_payment_intent_id) {
    return { ok: false, code: "nothing_to_refund", error: "Nothing left to refund on this purchase" };
  }
  // The attempt sits on one fixed row of the basket (the smallest id), whichever
  // row was tapped: two taps on two rows of one charge are one target.
  const guard = rows.map((r) => r.id).sort()[0];
  const r = await stripeRefund(deps, { purchase_id: guard }, {
    paymentIntent: row.stripe_payment_intent_id,
    account: row.stripe_account_id,
    amount: want,
    targetCents: refunded + want,
    withFee: rows.some(feeAtCharge),
    currency: row.currency,
  });
  if (!r.ok) return r;
  let status: string | null = null;
  for (const share of spreadGone(rows, refunded + want)) {
    const before = rows.find((x) => x.id === share.id)!;
    if (share.cents <= before.refunded_cents) continue;
    const res = await rpcOk(deps.admin, "wallet_refund_purchase", { p_purchase_id: share.id, p_amount_refunded: share.cents });
    if (share.id === row.id || status === null) status = (res.status as string) ?? status;
  }
  await noteFeeReturned(deps, row.stripe_account_id, r.chargeId, rows);
  console.log("[money-admin] refund_basket", JSON.stringify({ purchase_id: row.id, rows: rows.length, refunded_cents: want }));
  return { ok: true, card_refunded_cents: want, credit_refunded_cents: 0, status };
}

/** How a payment refund splits: the card part (card + tip) first, then the
 *  credit part. Pure. */
export function splitPaymentRefund(row: PaymentRow, amount?: number): { card: number; credit: number } {
  const cardLeft = Math.max(0, paymentCardCents(row) - row.refunded_cents);
  const creditLeft = row.credit_cents - row.credit_refunded_cents;
  const want = Math.max(0, Math.min(amount ?? cardLeft + creditLeft, cardLeft + creditLeft));
  const card = Math.min(want, cardLeft);
  return { card, credit: Math.min(want - card, creditLeft) };
}

/** A payment: its card part through Stripe, then its credit part as credit
 *  (a credit-only payment makes no Stripe call). */
export async function refundPayment(deps: RefundDeps, row: PaymentRow, amount?: number): Promise<RefundResult> {
  // An outside bill refunds whole (MESITA-3545): the credit part back, no
  // Stripe. A partial amount is not offered for it.
  if ((row.outside_cents ?? 0) > 0) {
    if (!row.paid_at || row.status === "refunded" || row.status === "needs_review") {
      return { ok: false, code: "nothing_to_refund", error: "Nothing left to refund on this payment" };
    }
    const res = await rpcOk(deps.admin, "wallet_refund_outside", { p_payment_id: row.id });
    console.log("[money-admin] refund_outside", JSON.stringify({
      payment_id: row.id,
      credit_refunded_cents: res.credit_refunded_cents ?? 0,
      uncovered_cents: res.uncovered_cents ?? 0,
    }));
    return {
      ok: true,
      card_refunded_cents: 0,
      credit_refunded_cents: Number(res.credit_refunded_cents ?? 0),
      status: (res.status as string) ?? null,
    };
  }
  const { card, credit } = splitPaymentRefund(row, amount);
  if (!row.paid_at || card + credit <= 0) {
    return { ok: false, code: "nothing_to_refund", error: "Nothing left to refund on this payment" };
  }
  let status: string | null = null;
  if (card > 0) {
    if (!row.stripe_payment_intent_id || !row.stripe_account_id) {
      return { ok: false, code: "refund_failed", error: "The card part has no Stripe charge" };
    }
    const r = await stripeRefund(deps, { payment_id: row.id }, {
      paymentIntent: row.stripe_payment_intent_id,
      account: row.stripe_account_id,
      amount: card,
      targetCents: row.refunded_cents + card,
      withFee: feeAtCharge(row),
      currency: row.currency,
    });
    if (!r.ok) return r;
    const total = row.refunded_cents + card;
    const res = await rpcOk(deps.admin, "wallet_refund_payment", { p_payment_id: row.id, p_amount_refunded: total });
    status = (res.status as string) ?? null;
  }
  if (credit > 0) {
    const { data, error } = await deps.admin
      .from("wallet_refund_attempts")
      .insert({ payment_id: row.id, amount_cents: credit, created_by: deps.actor })
      .select("id")
      .single();
    if (error || !data) throw new Error(`wallet_refund_attempts: ${error?.message ?? "no row"}`);
    const res = await rpcOk(deps.admin, "wallet_refund_credit", { p_attempt_id: (data as { id: string }).id });
    status = (res.status as string) ?? status;
  }
  return { ok: true, card_refunded_cents: card, credit_refunded_cents: credit, status };
}
