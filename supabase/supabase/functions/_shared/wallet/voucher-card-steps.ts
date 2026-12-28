// The steps of a voucher's PaymentIntent (MESITA-3552, MESITA-4384): a
// PaymentIntent's state as the guest's next step, the replay's fee gate
// (MESITA-5838), the express PaymentIntent's open, and the refusals that
// release the rows. Split from voucher-card.ts (MESITA-7043), whose header
// tells the whole buy.

import { toStripeAmount } from "./money.ts";
import type { MoneyVoucherKey } from "./money-state.ts";
import { purchasePayWindowMs, type PurchaseStore, recordPayWith } from "./purchase-pi.ts";
import type { CardStep } from "../bills/tab-card.ts";
import { voucherMetadata } from "./voucher-open.ts";
import { voucherName } from "./vouchers.ts";
import { cancelPaymentIntentQuietly, type StripeCall, StripeError, stripeErrorCode } from "../integrations/stripe/stripe.ts";
import { chargeFollowsRows, type FeeRow, intentFollowsRows } from "./fee.ts";
import { inFlight, THREE_D_SECURE_ANY, threeDSecureFor, WEB_MAX_DECLINES } from "./voucher-card-gates.ts";

export type CardBuyRefusal = { ok: false; status: number; code: string; error: string; detail?: Record<string, unknown> };

/** MESITA-4384: express pay's step. The browser confirms the PaymentIntent
 *  (Stripe's Express Checkout Element: Apple Pay / Google Pay), so an open
 *  one answers its client secret and the amount Stripe holds; a settled one
 *  names the wallet that paid. */
export type ExpressStep =
  | { status: "succeeded"; payment_intent_id: string; pay_with: "apple_pay" | "google_pay" | "express" | "card" }
  | { status: "processing"; payment_intent_id: string }
  | {
    status: "requires_payment_method" | "requires_action";
    payment_intent_id: string;
    client_secret: string;
    stripe_account: string;
    publishable_key: string;
    amount_cents: number;
    /** The last decline's text, when the wallet's card was declined. */
    decline_code?: string;
    error?: string;
  };
export type ExpressBuyOk = { ok: true; purchase_id: string; express: ExpressStep; earlier?: true; resumed?: true };

export function refuse(status: number, code: string, error: string, detail?: Record<string, unknown>): CardBuyRefusal {
  return { ok: false, status, code, error, ...(detail ? { detail } : {}) };
}

export function logKeyMismatch(err: unknown, purchaseId: string, step: "pi" | "express_pi" | "confirm"): void {
  console.error("[voucher-card] key_mismatch", JSON.stringify({ purchase_id: purchaseId, step, path: err instanceof StripeError ? err.path : null }));
}

export function cancelQuietly(stripe: StripeCall, account: string, piId: string, purchaseId: string): Promise<void> {
  return cancelPaymentIntentQuietly(stripe, account, piId, purchaseId, { keyPrefix: "vouchercard-cancel", logTag: "voucher-card", idField: "purchase_id" });
}

/** The rows one tap pays: the lead, then a basket's followers (MESITA-3841). */
export type Units = { id: string; account: string; rows: Array<{ id: string; availableAt: string | null; bonusAvailableAt: string | null }> };

export async function releaseAll(store: PurchaseStore, row: Units, code: string): Promise<void> {
  for (const r of row.rows) await store.release(r.id, code);
}

/** MESITA-5608: the PaymentIntent the rows now name does not carry the fee
 *  they say it does. Nothing was confirmed: cancel it and fail the rows. */
export async function refuseFeeMoved(store: PurchaseStore, stripe: StripeCall, row: Units, piId: string): Promise<CardBuyRefusal> {
  console.error("[voucher-card] fee_moved", JSON.stringify({ purchase_id: row.id }));
  await cancelQuietly(stripe, row.account, piId, row.id);
  await releaseAll(store, row, "fee_moved");
  return refuse(502, "card_failed", "Couldn't start the payment. Try again.");
}

/** MESITA-7108: the place no longer sells on this purchase's account (a new
 *  owner, or another account took over). A PaymentIntent that has not been
 *  paid is cancelled, so the usual steps release its rows; one that took
 *  money, or is taking it, is answered as it stands and settles. The cancel's
 *  answer decides, never the first read. */
export async function stopUnpaid(stripe: StripeCall, row: Units, pi: Record<string, unknown>, why = "account_changed"): Promise<Record<string, unknown>> {
  if (pi.status === "succeeded" || pi.status === "processing" || pi.status === "canceled") return pi;
  const piId = String(pi.id);
  let after: Record<string, unknown>;
  try {
    after = await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/cancel`, {}, {
      stripeAccount: row.account,
      idempotencyKey: `vouchercard-cancel:${row.id}:${piId}`,
    });
  } catch (err) {
    if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
    after = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, { expand: ["latest_charge"] }, { stripeAccount: row.account });
  }
  console.log(`[voucher-card] ${why}`, JSON.stringify({ purchase_id: row.id, status: after.status }));
  if (after.status === "canceled" || after.status === "succeeded" || after.status === "processing") return after;
  throw new Error(`${why}_cancel_unsettled: ${String(after.status)}`);
}

/** MESITA-5838: the same tap again, with the PaymentIntent the replay just
 *  read. The first try's guard (chargeFollowsRows) may never have run: the
 *  try died after its rows named a PaymentIntent created without the fee,
 *  over rows a twin marked with the fee (FEE_AT_CHARGE). The replay applies the same
 *  rule before anything is confirmed or handed back to the guest:
 *
 *  - the PaymentIntent and the rows agree (intentFollowsRows): the replay
 *    goes on as today, with no extra Stripe call or write;
 *  - it can still be cancelled: cancelled, the rows fail with `fee_moved`;
 *  - it already took money, or is taking it (succeeded, processing): it is
 *    never cancelled; the rows' mark is corrected to what the charge took
 *    ('invoice'), logged, and the replay goes on (a succeeded one credits);
 *  - it is already canceled: as today (the rows fail with pi_canceled).
 *
 *  The cancel's answer decides, never the first read: a PaymentIntent that
 *  moved meanwhile (the cancel answers 400) is read again, and one that
 *  succeeded is corrected and credited, never failed. */
export async function replayFeeGate(
  store: PurchaseStore,
  stripe: StripeCall,
  row: Units,
  rows: readonly FeeRow[],
  pi: Record<string, unknown>,
): Promise<{ pi: Record<string, unknown> } | CardBuyRefusal> {
  if (intentFollowsRows(rows, pi) || pi.status === "canceled") return { pi };
  const piId = String(pi.id);
  const correct = async (took: Record<string, unknown>) => {
    console.error("[voucher-card] fee_mark_corrected", JSON.stringify({ purchase_id: row.id, payment_intent: piId, status: took.status }));
    if (!store.unmarkFee) throw new Error("fee_unmark_unavailable");
    await store.unmarkFee(row.id, piId);
    return { pi: took };
  };
  if (pi.status === "succeeded" || pi.status === "processing") return await correct(pi);
  let after: Record<string, unknown>;
  try {
    // The first try's refuseFeeMoved cancels with this key and body too.
    after = await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/cancel`, {}, {
      stripeAccount: row.account,
      idempotencyKey: `vouchercard-cancel:${row.id}:${piId}`,
    });
  } catch (err) {
    if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
    after = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, { stripeAccount: row.account });
  }
  if (after.status === "canceled") {
    console.error("[voucher-card] fee_moved", JSON.stringify({ purchase_id: row.id, replay: true }));
    await releaseAll(store, row, "fee_moved");
    return refuse(502, "card_failed", "Couldn't start the payment. Try again.");
  }
  if (after.status === "succeeded" || after.status === "processing") return await correct(after);
  // Neither cancelled nor paying: nothing is handed back; the door's 5xx,
  // and the cron cancels it, then releases.
  throw new Error(`fee_moved_cancel_unsettled: ${String(after.status)}`);
}

/** A PaymentIntent's state as the guest's next step. Credits every row of a
 *  succeeded one; fails every row of one that can no longer pay. */
export async function stepOf(
  store: PurchaseStore,
  stripe: StripeCall,
  row: Units,
  pi: Record<string, unknown>,
  publishableKey: string | null,
): Promise<{ ok: true; step: CardStep } | CardBuyRefusal> {
  const piId = String(pi.id);
  switch (pi.status) {
    case "succeeded":
      for (const r of row.rows) await store.credit(r.id, piId, r.availableAt, r.bonusAvailableAt);
      return { ok: true, step: { status: "succeeded", payment_intent_id: piId } };
    case "processing":
      return { ok: true, step: { status: "processing", payment_intent_id: piId } };
    case "requires_action":
    case "requires_confirmation": {
      const secret = typeof pi.client_secret === "string" ? pi.client_secret : null;
      if (!publishableKey || !secret) {
        // The bank asks for a check the app cannot show: nothing was charged.
        await cancelQuietly(stripe, row.account, piId, row.id);
        await releaseAll(store, row, "needs_auth_unavailable");
        return refuse(409, "card_needs_auth", "This card needs a bank check we can't show yet. Try another card or pay on Stripe's page.");
      }
      return {
        ok: true,
        step: { status: "requires_action", payment_intent_id: piId, client_secret: secret, stripe_account: row.account, publishable_key: publishableKey },
      };
    }
    case "canceled":
      await releaseAll(store, row, "pi_canceled");
      return refuse(409, "card_declined", "The card payment was cancelled. Try again.");
    default: {
      // requires_payment_method: declined (or a failed 3-D Secure).
      const last = (pi.last_payment_error ?? {}) as Record<string, unknown>;
      const decline = String(last.decline_code ?? last.code ?? "declined").slice(0, 64);
      await cancelQuietly(stripe, row.account, piId, row.id);
      await releaseAll(store, row, `card_declined:${decline}`);
      return refuse(409, "card_declined", "Your card was declined. Try another card.", { decline_code: decline });
    }
  }
}

/** MESITA-4384: an EXPRESS PaymentIntent's state as the guest's next step.
 *  Never stepOf's default branch: a requires_payment_method PI here is the
 *  normal state BEFORE the browser confirms (and after a wallet decline, when
 *  the same PI takes another payment method), so it is kept, with its rows
 *  open, while it is inside its own pay window (MESITA-5659: the row's
 *  pay_window_minutes, kept from the open); the cron's cancel-then-release
 *  clears it after that. A succeeded PI credits every
 *  row and records the wallet (the one writer, purchase-pi.ts). */
export async function expressStepOf(
  store: PurchaseStore,
  stripe: StripeCall,
  row: Units,
  pi: Record<string, unknown>,
  ctx: { publishableKey: string | null; amount: number; createdAt: string; payWindowMinutes: number | null; nowMs: number; web?: boolean },
): Promise<{ ok: true; step: ExpressStep } | CardBuyRefusal> {
  const piId = String(pi.id);
  switch (pi.status) {
    case "succeeded": {
      for (const r of row.rows) await store.credit(r.id, piId, r.availableAt, r.bonusAvailableAt);
      const wallet = await recordPayWith(store, stripe, { leadId: row.id, account: row.account, pi });
      return { ok: true, step: { status: "succeeded", payment_intent_id: piId, pay_with: wallet ?? (ctx.web ? "card" : "express") } };
    }
    case "processing":
      return { ok: true, step: { status: "processing", payment_intent_id: piId } };
    case "canceled":
      await releaseAll(store, row, "pi_canceled");
      return refuse(409, "closed", "That payment was cancelled. Tap again to start over.");
    default: {
      // requires_payment_method | requires_action | requires_confirmation.
      if (ctx.nowMs - Date.parse(ctx.createdAt) >= purchasePayWindowMs(ctx.payWindowMinutes)) {
        // Too old to take a payment now; the cron cancels it, then releases.
        return refuse(409, "closed", "That payment timed out. Tap again to start over.");
      }
      const secret = typeof pi.client_secret === "string" ? pi.client_secret : null;
      if (!ctx.publishableKey || !secret) return refuse(503, "payments_unavailable", "Payments are not available right now");
      const last = (pi.last_payment_error ?? null) as Record<string, unknown> | null;
      const decline = last ? String(last.decline_code ?? last.code ?? "declined").slice(0, 64) : null;
      // MESITA-8078: a web purchase's card is typed, so one purchase could be
      // used to try card after card. After WEB_MAX_DECLINES declined charges
      // it is cancelled; the cancel's answer decides, so a charge that went
      // through meanwhile is credited, never failed.
      if (ctx.web && last && pi.status !== "requires_action" && (await declinedCharges(stripe, row.account, piId)) >= WEB_MAX_DECLINES) {
        const after = await stopUnpaid(stripe, row, pi, "web_declines");
        if (after.status !== "canceled") return await expressStepOf(store, stripe, row, after, ctx);
        await releaseAll(store, row, "web_declines");
        return refuse(409, "closed", "Too many declined tries. Start over.");
      }
      return {
        ok: true,
        step: {
          status: pi.status === "requires_action" ? "requires_action" : "requires_payment_method",
          payment_intent_id: piId,
          client_secret: secret,
          stripe_account: row.account,
          publishable_key: ctx.publishableKey,
          amount_cents: typeof pi.amount === "number" ? pi.amount : ctx.amount,
          ...(decline ? { decline_code: decline, error: "Your bank declined it. Try another way to pay." } : {}),
        },
      };
    }
  }
}

/** MESITA-8078: how many charges of this PaymentIntent the bank declined. */
async function declinedCharges(stripe: StripeCall, account: string, piId: string): Promise<number> {
  const list = await stripe("GET", "charges", { payment_intent: piId, limit: 10 }, { stripeAccount: account });
  const data = Array.isArray(list.data) ? (list.data as Array<Record<string, unknown>>) : [];
  return data.filter((c) => c.status === "failed").length;
}

/** MESITA-4384: open an express purchase's PaymentIntent: the server's own
 *  amount, card only (Apple Pay and Google Pay are cards), NO payment method
 *  and NO confirm; the row names it before the browser ever sees it. */
export async function openExpressIntent(
  store: PurchaseStore,
  stripe: StripeCall,
  ref: Units,
  args: {
    currency: string;
    placeId: string;
    placeName: string | null;
    consumerId: string;
    voucher: MoneyVoucherKey;
    publishableKey: string | null;
    amount: number;
    /** The rows' stored bonus, summed (the place's pick at buy time, MESITA-4764). */
    bonus: number;
    count: number;
    followerKeys: MoneyVoucherKey[];
    /** MESITA-5548: `{}` or the application fee (fee.ts). */
    fee: { application_fee_amount?: number };
    /** The rows as they were read before the fee was decided. */
    feeRows: readonly FeeRow[];
    /** MESITA-8078: a web purchase: a typed card, and 3-D Secure always. */
    web?: boolean;
    /** MESITA-8092: Big's price in this currency, for 3-D Secure by total. */
    bigPriceCents?: number | null;
  },
): Promise<ExpressBuyOk | CardBuyRefusal> {
  if (!args.publishableKey) {
    await releaseAll(store, ref, "no_publishable_key");
    return refuse(503, "payments_unavailable", "Payments are not available right now");
  }
  const amount = toStripeAmount(args.amount, args.currency);
  let pi: Record<string, unknown>;
  try {
    pi = await stripe("POST", "payment_intents", {
      amount,
      currency: args.currency,
      payment_method_types: ["card"],
      ...args.fee,
      ...(args.web ? THREE_D_SECURE_ANY : threeDSecureFor([args.voucher, ...args.followerKeys], { totalCents: args.amount, bigPriceCents: args.bigPriceCents })),
      description: `${args.count > 1 ? `${args.count} vouchers` : voucherName(args.voucher, args.currency, args.amount)} · ${(args.placeName ?? "Mesita place")}`.slice(0, 250),
      metadata: {
        ...voucherMetadata({
          purchaseId: ref.id,
          placeId: args.placeId,
          consumerId: args.consumerId,
          voucher: args.voucher,
          currency: args.currency,
          bonusCents: args.bonus,
          amountCents: args.amount,
          ...(args.followerKeys.length > 0 ? { followers: args.followerKeys } : {}),
        }),
        mesita_pay_with: args.web ? "card" : "express",
        ...(args.web ? { mesita_channel: "web" } : {}),
      },
    }, { stripeAccount: ref.account, idempotencyKey: `voucherexpress-pi:${ref.id}` });
  } catch (err) {
    const busy = inFlight(err);
    if (busy === "key_mismatch") logKeyMismatch(err, ref.id, "express_pi");
    if (busy) return refuse(409, "in_progress", "Your purchase is already on its way.");
    const code = stripeErrorCode(err);
    console.error("[voucher-card] express_start_failed", JSON.stringify({ purchase_id: ref.id, code }));
    await releaseAll(store, ref, code);
    return refuse(502, "card_failed", "Couldn't start the payment. Try again.", { stripe_code: code });
  }
  const piId = String(pi.id);
  if (!(await store.openPi(ref.id, piId))) {
    await cancelQuietly(stripe, ref.account, piId, ref.id);
    await releaseAll(store, ref, "pi_write");
    return refuse(502, "card_failed", "Couldn't start the payment. Try again.");
  }
  // MESITA-5608: never hand the browser a charge whose fee is not the rows'.
  if (!(await chargeFollowsRows(store, ref.id, args.feeRows, args.fee))) return await refuseFeeMoved(store, stripe, ref, piId);
  const secret = typeof pi.client_secret === "string" ? pi.client_secret : null;
  if (!secret) {
    await cancelQuietly(stripe, ref.account, piId, ref.id);
    await releaseAll(store, ref, "no_client_secret");
    return refuse(502, "card_failed", "Couldn't start the payment. Try again.");
  }
  return {
    ok: true,
    purchase_id: ref.id,
    express: {
      status: "requires_payment_method",
      payment_intent_id: piId,
      client_secret: secret,
      stripe_account: ref.account,
      publishable_key: args.publishableKey,
      amount_cents: amount,
    },
  };
}
