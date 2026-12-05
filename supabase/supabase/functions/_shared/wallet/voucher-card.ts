// Buying a voucher with a saved card, in one tap (MESITA-3552).
//
// The guest's card lives on Mesita's platform customer in the PAYMENTS mode
// (saved cards, MESITA-3523/3573). A voucher is a direct charge on the
// place's connected account, so the card is copied there first. Mesita's fee
// is on the charge only when money_config.collect_fee is on (fee.ts,
// MESITA-5548; off by default: no application fee). The machinery is the bill's card part's
// (tab-card.ts, MESITA-3563), on a wallet_purchases row instead of a
// wallet_payments one:
//
//   1. the EF checks the card is on the caller's own customer (ownCard) and
//      runs every voucher gate the Checkout path runs;
//   2. openPurchaseRow opens ONE `opening` row under the tap's request_id
//      (the Credits Limit first, as Checkout), or names the guest's open
//      purchase of the same vouchers at the place (MESITA-5848), which this
//      tap resumes: one open purchase per guest, place and voucher;
//   3. the card is cloned to the place's account;
//   4. the PaymentIntent is created there UNCONFIRMED (card only, the
//      Checkout's metadata: mesita_kind wallet_voucher, purchase_id, …) and
//      stored on the row (opening → open), so a PI that later succeeds always
//      has a row that names it;
//   5. it is confirmed with use_stripe_sdk: succeeded credits at once
//      (wallet_credit_purchase, the Checkout path's RPC); requires_action
//      hands Stripe.js the client_secret and the account; a decline cancels
//      it and fails the row (refusal card_declined + decline_code).
//
// Every Stripe call carries an Idempotency-Key named after the purchase id.
// A double tap carries the same request_id, so it finds the same row and
// makes one clone, one PI and one confirm. A new tap after a failure is a new
// request_id and a new row.
//
// One purchase, one key, one PaymentIntent, also across a flip of the fee
// switch (MESITA-5608). A retry whose body differs from the first try's
// (with or without application_fee_amount) is refused by Stripe's
// idempotency layer (400 idempotency_error): that answer proves a twin made,
// or is making, this purchase's PaymentIntent, so it reads as in progress
// and releases nothing. A second key would be a second PaymentIntent, and
// Stripe says to change a request's parameters only once the first is known
// to have failed, which a retry cannot know. The PaymentIntent's owner then
// checks it against the rows before it can take money (fee.ts,
// chargeFollowsRows), and so does the same tap's replay, on the PaymentIntent
// it reads (replayFeeGate, MESITA-5838). Any body drift, not only the fee,
// reads as in progress; it is logged as key_mismatch.
//
// A basket (MESITA-3841) is the same machinery on several rows: the lead (the
// tap's request_id, metadata.purchase_id) and its followers, ONE clone, ONE
// PaymentIntent for the sum, stored on every row at once (openPi); a
// succeeded PI credits every row, a decline or a cancel releases every row.
// All or nothing: Stripe charges the sum once or not at all.
//
// Settlement afterwards (a 3-D Secure check finished in the browser) is
// purchase-pi.ts's: the receiver (payment_intent.* with mesita_kind
// wallet_voucher), the cron and the Wallet read all settle by PI; ten
// minutes unfinished → cancel first, then release.

import { toStripeAmount } from "./money.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { MoneyVoucherKey } from "./money-state.ts";
import type { AccountRow } from "../business/payments.ts";
import { purchasePayWindowMs, type PurchaseStore, purchaseStore, recordPayWith } from "./purchase-pi.ts";
import { type CardStep, isPaymentMethodId } from "../bills/tab-card.ts";
import { type BuyRefusal, openPurchaseRow, type PurchaseOrigin, REFUSAL_FOR, sameUnits, type VoucherCatalogLine, voucherMetadata, voucherName } from "./vouchers.ts";
import { availableAtFor, type VoucherPlace } from "./wallet.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { chargeFeeParams, chargeFollowsRows, type FeeRow, intentFollowsRows } from "./fee.ts";
import { storedStatus } from "./voucher-purchase.ts";

export type CardBuyRefusal = { ok: false; status: number; code: string; error: string; detail?: Record<string, unknown> };
/** `earlier` (MESITA-5848): the answer is about the guest's earlier
 *  purchase of the same vouchers, still open under another request_id, which
 *  this tap resumed instead of opening a second one. */
export type CardBuyOk = { ok: true; purchase_id: string; card: CardStep; earlier?: true; charged_card?: ChargedCard };

/** MESITA-5906: the card a resumed purchase is charged on, as the guest
 *  reads it (the brand and the last four digits). A twin opened with one
 *  saved card and resumed by a tap with another is still charged on the
 *  first: the answer names it. */
export type ChargedCard = { brand: string; last4: string };

/** Pure: the card a PaymentIntent read with `expand: ["payment_method"]`
 *  charges, or null (not expanded, not a card, or no digits). */
export function chargedCardOf(pi: Record<string, unknown> | null | undefined): ChargedCard | null {
  const pm = pi?.payment_method;
  if (!pm || typeof pm !== "object") return null;
  const card = (pm as { card?: unknown }).card;
  if (!card || typeof card !== "object") return null;
  const { brand, last4 } = card as { brand?: unknown; last4?: unknown };
  if (typeof last4 !== "string" || !/^\d{4}$/.test(last4)) return null;
  return { brand: typeof brand === "string" && brand ? brand : "card", last4 };
}

/** The card a resumed twin's PaymentIntent charges, best effort: a failed
 *  read names no card and changes nothing else. */
async function readChargedCard(stripe: StripeCall, account: string, piId: string, purchaseId: string): Promise<ChargedCard | null> {
  try {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, { expand: ["payment_method"] }, { stripeAccount: account });
    return chargedCardOf(pi);
  } catch (err) {
    console.error("[voucher-card] charged_card_read_failed", JSON.stringify({ purchase_id: purchaseId, code: stripeCode(err) }));
    return null;
  }
}

/** MESITA-4384: express pay's step. The browser confirms the PaymentIntent
 *  (Stripe's Express Checkout Element: Apple Pay / Google Pay), so an open
 *  one answers its client secret and the amount Stripe holds; a settled one
 *  names the wallet that paid. */
export type ExpressStep =
  | { status: "succeeded"; payment_intent_id: string; pay_with: "apple_pay" | "google_pay" | "express" }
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
export type ExpressBuyOk = { ok: true; purchase_id: string; express: ExpressStep; earlier?: true };

/** How a buy pays: a saved card the server copies and confirms, or express
 *  pay the browser confirms (MESITA-4384). */
export type VoucherSource = { kind: "card"; customer: string; platformPm: string } | { kind: "express" };

/** The express/card choice of a buy body (MESITA-4384): exactly one of
 *  `express: true` and `card_pm_id`. Pure. */
export function expressBodyGate(body: Record<string, unknown>): { ok: true; express: boolean } | { ok: false; status: 400; code: "bad_body"; field: "express"; error: string } {
  const hasCard = body.card_pm_id !== undefined && body.card_pm_id !== null && body.card_pm_id !== "";
  const express = body.express === true;
  if (body.express !== undefined && body.express !== null && body.express !== true && body.express !== false) {
    return { ok: false, status: 400, code: "bad_body", field: "express", error: "express must be true or absent" };
  }
  if (express && hasCard) return { ok: false, status: 400, code: "bad_body", field: "express", error: "Send express or card_pm_id, not both" };
  return { ok: true, express };
}

/** The card gate of a voucher buy (MESITA-4065: no Stripe page, a saved card
 *  is required). Runs after the body shape and before any place, voucher or
 *  row work, so a refusal writes nothing. An old bundle's `return_url` is
 *  ignored; a malformed card id reads as a card that is not the guest's. */
export function voucherBuyGate(
  body: Record<string, unknown>,
): { ok: true; cardPmId: string } | { ok: false; status: 404 | 409; code: "card_required" | "card_not_found"; error: string } {
  const pm = body.card_pm_id;
  if (pm === undefined || pm === null || pm === "") {
    return { ok: false, status: 409, code: "card_required", error: "Add a card to buy credit." };
  }
  if (!isPaymentMethodId(pm)) {
    return { ok: false, status: 404, code: "card_not_found", error: "That card is not saved on your account" };
  }
  return { ok: true, cardPmId: pm };
}

function refuse(status: number, code: string, error: string, detail?: Record<string, unknown>): CardBuyRefusal {
  return { ok: false, status, code, error, ...(detail ? { detail } : {}) };
}

function stripeCode(err: unknown): string {
  if (err instanceof StripeError) return (err.code || err.type || "stripe_error").slice(0, 64);
  return "stripe_unreachable";
}

/** The twin request is still talking to Stripe under the same key (409
 *  idempotency_key_in_use), or it already ran under that key with another
 *  body (400 idempotency_error, MESITA-5608: the fee switch moved between
 *  the two tries). Either way the purchase's PaymentIntent is the twin's:
 *  the caller answers in_progress and releases nothing.
 *
 *  EVERY 400 idempotency_error reads as in progress, whatever differs in
 *  the body (the fee, or any other drift between two tries of one tap); the
 *  caller logs it as `key_mismatch` (MESITA-5838). Pure: no log here. */
export function inFlight(err: unknown): "key_in_use" | "key_mismatch" | null {
  if (!(err instanceof StripeError)) return null;
  if (err.code === "idempotency_key_in_use" || err.httpStatus === 409) return "key_in_use";
  return err.type === "idempotency_error" ? "key_mismatch" : null;
}

function logKeyMismatch(err: unknown, purchaseId: string, step: "pi" | "express_pi" | "confirm"): void {
  console.error("[voucher-card] key_mismatch", JSON.stringify({ purchase_id: purchaseId, step, path: err instanceof StripeError ? err.path : null }));
}

/** The same tap again, read from the stored rows alone, before Stripe
 *  (MESITA-5629). One vocabulary: each row is read by voucher-purchase.ts's
 *  storedStatus, the poll's own rule. `processing`: a row is under review
 *  and was never paid (`needs_review`, `paid_at` null), so the purchase is
 *  not bought and the screen waits; `paid`: every row was paid (paid,
 *  refunded, partly refunded, or flagged after it was paid); null: Stripe
 *  or the lead's status decides. Pure. */
export function replayStatus(rows: ReadonlyArray<{ status: string; paid_at?: string | null }>): "paid" | "processing" | null {
  const read = rows.map(storedStatus);
  if (read.includes("processing")) return "processing";
  return read.every((s) => s === "paid") ? "paid" : null;
}

async function cancelQuietly(stripe: StripeCall, account: string, piId: string, purchaseId: string): Promise<void> {
  try {
    await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/cancel`, {}, {
      stripeAccount: account,
      idempotencyKey: `vouchercard-cancel:${purchaseId}:${piId}`,
    });
  } catch (err) {
    console.error("[voucher-card] cancel_failed", JSON.stringify({ purchase_id: purchaseId, code: stripeCode(err) }));
  }
}

/** The rows one tap pays: the lead, then a basket's followers (MESITA-3841). */
type Units = { id: string; account: string; rows: Array<{ id: string; availableAt: string | null; bonusAvailableAt: string | null }> };

async function releaseAll(store: PurchaseStore, row: Units, code: string): Promise<void> {
  for (const r of row.rows) await store.release(r.id, code);
}

/** MESITA-5608: the PaymentIntent the rows now name does not carry the fee
 *  they say it does. Nothing was confirmed: cancel it and fail the rows. */
async function refuseFeeMoved(store: PurchaseStore, stripe: StripeCall, row: Units, piId: string): Promise<CardBuyRefusal> {
  console.error("[voucher-card] fee_moved", JSON.stringify({ purchase_id: row.id }));
  await cancelQuietly(stripe, row.account, piId, row.id);
  await releaseAll(store, row, "fee_moved");
  return refuse(502, "card_failed", "Couldn't start the payment. Try again.");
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
async function replayFeeGate(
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
async function stepOf(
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
async function expressStepOf(
  store: PurchaseStore,
  stripe: StripeCall,
  row: Units,
  pi: Record<string, unknown>,
  ctx: { publishableKey: string | null; amount: number; createdAt: string; payWindowMinutes: number | null; nowMs: number },
): Promise<{ ok: true; step: ExpressStep } | CardBuyRefusal> {
  const piId = String(pi.id);
  switch (pi.status) {
    case "succeeded": {
      for (const r of row.rows) await store.credit(r.id, piId, r.availableAt, r.bonusAvailableAt);
      const wallet = await recordPayWith(store, stripe, { leadId: row.id, account: row.account, pi });
      return { ok: true, step: { status: "succeeded", payment_intent_id: piId, pay_with: wallet ?? "express" } };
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

/** MESITA-5134: a basket with a Big (MX$10,000) asks the card's bank for
 *  3-D Secure, so a fraud chargeback on an authenticated payment moves to
 *  the bank; the web finishes the challenge through the requires_action
 *  path. Any other basket asks nothing extra. Pure. */
export function threeDSecureFor(units: readonly (string | null)[]): { payment_method_options?: { card: { request_three_d_secure: "any" } } } {
  return units.includes("voucher_5000") ? { payment_method_options: { card: { request_three_d_secure: "any" } } } : {};
}

/** MESITA-4384: open an express purchase's PaymentIntent: the server's own
 *  amount, card only (Apple Pay and Google Pay are cards), NO payment method
 *  and NO confirm; the row names it before the browser ever sees it. */
async function openExpressIntent(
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
      ...threeDSecureFor([args.voucher, ...args.followerKeys]),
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
        mesita_pay_with: "express",
      },
    }, { stripeAccount: ref.account, idempotencyKey: `voucherexpress-pi:${ref.id}` });
  } catch (err) {
    const busy = inFlight(err);
    if (busy === "key_mismatch") logKeyMismatch(err, ref.id, "express_pi");
    if (busy) return refuse(409, "in_progress", "Your purchase is already on its way.");
    const code = stripeCode(err);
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

/** Steps 3–5 for the row openPurchaseRow opened (or the same tap's row
 *  again). A thrown error is the door's 5xx: the row stays `opening` (no PI;
 *  the cron fails it after ten minutes) or `open` (a PI; the cron reads it). */
export async function runVoucherCard(
  store: PurchaseStore,
  stripe: StripeCall,
  args: {
    purchaseId: string;
    /** The saved card (pay_source card); unused on an express row. */
    customer?: string;
    platformPm?: string;
    currency: string;
    placeId: string;
    placeName: string | null;
    consumerId: string;
    voucher: MoneyVoucherKey;
    publishableKey: string | null;
    nowMs: number;
    /** MESITA-5548: money_config.collect_fee as the caller read it. Absent
     *  or false: today's charge, no application fee. */
    collectFee?: boolean;
  },
): Promise<CardBuyOk | ExpressBuyOk | CardBuyRefusal> {
  const row = await store.read(args.purchaseId);
  if (!row || !row.stripe_account_id) throw new Error("purchase_row_missing");
  const account = row.stripe_account_id;
  const followers = await store.followers(row.id);
  const all = [row, ...followers];
  const ref: Units = {
    id: row.id,
    account,
    rows: all.map((r) => ({
      id: r.id,
      availableAt: availableAtFor(r.voucher ?? args.voucher, args.nowMs, "paid"),
      bonusAvailableAt: availableAtFor(r.voucher ?? args.voucher, args.nowMs, "bonus"),
    })),
  };
  const done = (step: CardStep): CardBuyOk => ({ ok: true, purchase_id: row.id, card: step });
  const closed = () => refuse(409, "closed", "That purchase was cancelled. Tap again to start over.");

  // MESITA-4384: the lead's pay_source decides the path, never the body.
  const express = row.pay_source === "express";
  const amount = all.reduce((sum, r) => sum + r.amount_cents, 0);
  const bonus = all.reduce((sum, r) => sum + (r.bonus_cents ?? 0), 0);
  const expressDone = (step: ExpressStep): ExpressBuyOk => ({ ok: true, purchase_id: row.id, express: step });

  if (row.stripe_payment_intent_id) {
    // The same tap again: read where its PI stands.
    const stored = replayStatus(all);
    // Under review, never paid (MESITA-5629): answer only. No Stripe call,
    // no credit, no release; Admin's retry settle decides it.
    if (stored === "processing") {
      const step = { status: "processing" as const, payment_intent_id: row.stripe_payment_intent_id };
      return express ? expressDone(step) : done(step);
    }
    if (stored === "paid") {
      if (express) {
        const payWith = row.pay_with === "apple_pay" || row.pay_with === "google_pay" ? row.pay_with : "express";
        return expressDone({ status: "succeeded", payment_intent_id: row.stripe_payment_intent_id, pay_with: payWith });
      }
      return done({ status: "succeeded", payment_intent_id: row.stripe_payment_intent_id });
    }
    if (row.status !== "open" && storedStatus(row) !== "paid") return closed();
    if (express) {
      const read = await stripe("GET", `payment_intents/${encodeURIComponent(row.stripe_payment_intent_id)}`, { expand: ["latest_charge"] }, { stripeAccount: account });
      // MESITA-5838: never hand the browser a charge whose fee is not the rows'.
      const gate = await replayFeeGate(store, stripe, ref, all, read);
      if (!("pi" in gate)) return gate;
      const r = await expressStepOf(store, stripe, ref, gate.pi, {
        publishableKey: args.publishableKey,
        amount: toStripeAmount(amount, args.currency),
        createdAt: row.created_at,
        payWindowMinutes: row.pay_window_minutes ?? null,
        nowMs: args.nowMs,
      });
      return r.ok ? expressDone(r.step) : r;
    }
    const read = await stripe("GET", `payment_intents/${encodeURIComponent(row.stripe_payment_intent_id)}`, undefined, { stripeAccount: account });
    // MESITA-5838: never confirm, or hand back to confirm, a charge whose fee is not the rows'.
    const gate = await replayFeeGate(store, stripe, ref, all, read);
    if (!("pi" in gate)) return gate;
    const r = await stepOf(store, stripe, ref, gate.pi, args.publishableKey);
    return r.ok ? done(r.step) : r;
  }
  if (row.status !== "opening" || row.stripe_checkout_session_id) return closed();
  if (followers.some((f) => f.status !== "opening")) {
    // A follower the cron already failed: the basket is all or nothing.
    await releaseAll(store, ref, "basket_closed");
    return closed();
  }
  const followerKeys = followers.map((f) => f.voucher as MoneyVoucherKey);
  // MESITA-5548: Mesita's fee, when the switch is on (fee.ts decides, and
  // marks the rows first). A throw leaves the rows `opening`: no charge.
  const fee = await chargeFeeParams(store, row.id, all, { collect: args.collectFee === true, currency: args.currency });
  if (express) return await openExpressIntent(store, stripe, ref, { ...args, amount, bonus, count: all.length, followerKeys, fee, feeRows: all });
  if (!args.customer || !args.platformPm) throw new Error("card_source_missing");

  let pi: Record<string, unknown>;
  try {
    const cloned = await stripe("POST", "payment_methods", { customer: args.customer, payment_method: args.platformPm }, {
      stripeAccount: account,
      idempotencyKey: `vouchercard-clone:${row.id}`,
    });
    pi = await stripe("POST", "payment_intents", {
      amount: toStripeAmount(amount, args.currency),
      currency: args.currency,
      payment_method: String(cloned.id),
      payment_method_types: ["card"],
      ...fee,
      ...threeDSecureFor([args.voucher, ...followerKeys]),
      description: `${all.length > 1 ? `${all.length} vouchers` : voucherName(args.voucher, args.currency, amount)} · ${(args.placeName ?? "Mesita place")}`.slice(0, 250),
      metadata: voucherMetadata({
        purchaseId: row.id,
        placeId: args.placeId,
        consumerId: args.consumerId,
        voucher: args.voucher,
        currency: args.currency,
        bonusCents: bonus,
        amountCents: amount,
        ...(followerKeys.length > 0 ? { followers: followerKeys } : {}),
      }),
    }, { stripeAccount: account, idempotencyKey: `vouchercard-pi:${row.id}` });
  } catch (err) {
    const busy = inFlight(err);
    if (busy === "key_mismatch") logKeyMismatch(err, row.id, "pi");
    if (busy) return refuse(409, "in_progress", "Your purchase is already on its way.");
    const code = stripeCode(err);
    console.error("[voucher-card] start_failed", JSON.stringify({ purchase_id: row.id, code }));
    await releaseAll(store, ref, code);
    return refuse(502, "card_failed", "Couldn't start the card payment. Try again.", { stripe_code: code });
  }
  const piId = String(pi.id);

  if (!(await store.openPi(row.id, piId))) {
    // Nobody could credit a PI the row does not name: cancel it, release.
    await cancelQuietly(stripe, account, piId, row.id);
    await releaseAll(store, ref, "pi_write");
    return refuse(502, "card_failed", "Couldn't start the card payment. Try again.");
  }
  // MESITA-5608: never confirm a charge whose fee is not the rows'.
  if (!(await chargeFollowsRows(store, row.id, all, fee))) return await refuseFeeMoved(store, stripe, ref, piId);

  let confirmed: Record<string, unknown>;
  try {
    confirmed = await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/confirm`, { use_stripe_sdk: true }, {
      stripeAccount: account,
      idempotencyKey: `vouchercard-confirm:${row.id}`,
    });
  } catch (err) {
    const busy = inFlight(err);
    if (busy === "key_mismatch") logKeyMismatch(err, row.id, "confirm");
    if (busy) return refuse(409, "in_progress", "Your purchase is already on its way.");
    if (err instanceof StripeError && err.type === "card_error") {
      // A decline: Stripe left the PI requires_payment_method. Read it for
      // the decline code, then cancel and release.
      const after = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, { stripeAccount: account });
      const r = await stepOf(store, stripe, ref, { ...after, status: after.status === "succeeded" ? "succeeded" : "requires_payment_method" }, args.publishableKey);
      return r.ok ? done(r.step) : r;
    }
    throw err;
  }
  const r = await stepOf(store, stripe, ref, confirmed, args.publishableKey);
  return r.ok ? done(r.step) : r;
}

/** The row a tap's request_id already opened, if any. */
export async function readRequestRow(
  admin: SupabaseClient,
  consumerId: string,
  requestId: string,
): Promise<RequestRow | null> {
  const { data, error } = await admin.from("wallet_purchases")
    .select("id, voucher, place_id, currency, status, stripe_checkout_session_id, pay_source")
    .eq("consumer_id", consumerId).eq("request_id", requestId)
    .maybeSingle();
  if (error) throw new Error(`purchase_read: ${error.message}`);
  return (data as RequestRow | null) ?? null;
}

/** A tap's lead row as the replay reads it; pay_source 'card' on old rows. */
export type RequestRow = {
  id: string;
  voucher: string | null;
  place_id: string;
  currency: string;
  status: string;
  stripe_checkout_session_id: string | null;
  pay_source: string;
};

/** The vouchers a basket lead's followers hold (MESITA-3841), to tell the
 *  same tap's basket from another one under the same request_id. */
export async function readFollowerVouchers(admin: SupabaseClient, leadId: string): Promise<Array<string | null>> {
  const { data, error } = await admin.from("wallet_purchases").select("voucher").eq("basket_lead_id", leadId);
  if (error) throw new Error(`purchase_followers: ${error.message}`);
  return ((data ?? []) as Array<{ voucher: string | null }>).map((r) => r.voucher);
}

/** The whole saved-card buy after every gate passed: the row (or the same
 *  tap's row again), then runVoucherCard. A basket (MESITA-3841): `voucher`
 *  is the lead's unit and `followers` the rest. */
export async function openVoucherCard(
  admin: SupabaseClient,
  stripe: StripeCall,
  args: {
    consumerId: string;
    place: VoucherPlace;
    account: AccountRow;
    voucher: MoneyVoucherKey;
    currency: string;
    requestId: string;
    livemode: boolean;
    /** MESITA-4384: a saved card, or express pay (the browser confirms). */
    source: VoucherSource;
    publishableKey: string | null;
    nowMs: number;
    followers?: readonly MoneyVoucherKey[];
    /** MESITA-5145: where the buy started (pay_bill = the Pay Bill offer). */
    origin?: PurchaseOrigin | null;
    /** MESITA-5548: money_config.collect_fee (fee.ts). */
    collectFee?: boolean;
    /** MESITA-5659: money_config.guest_pay_window_minutes as it reads now;
     *  openPurchaseRow keeps it on the rows. */
    payWindowMinutes?: number;
    /** MESITA-5551: the offer's catalog the guest's lines were checked
     *  against; openPurchaseRow refuses a price that moved since. */
    seen?: Record<MoneyVoucherKey, Pick<VoucherCatalogLine, "price_cents" | "credit_cents">>;
    /** The purchase rows' reader and writer; absent, purchaseStore(admin). */
    store?: PurchaseStore;
  },
): Promise<CardBuyOk | ExpressBuyOk | CardBuyRefusal | BuyRefusal> {
  const store = args.store ?? purchaseStore(admin);
  const opened = await openPurchaseRow(admin, { ...args, paySource: args.source.kind });
  if (!opened.ok) return opened;
  let purchaseId: string;
  let earlier = false;
  let leadVoucher: MoneyVoucherKey = args.voucher;
  let twinAccount: string | null = null;
  if (opened.duplicate && opened.twinId) {
    // MESITA-5848: the guest's open purchase of these same vouchers here,
    // under another request_id. It is resumed, never opened again: no second
    // row, no second PaymentIntent. One paid another way (express, or a
    // Checkout) is not this tap's to continue: the guest waits for it.
    const twin = await store.read(opened.twinId);
    if (
      !twin || twin.consumer_id !== args.consumerId || twin.place_id !== args.place.id || twin.stripe_checkout_session_id ||
      (twin.pay_source ?? "card") !== args.source.kind
    ) {
      return refuse(409, "in_progress", "Your earlier purchase of this voucher is still on its way.");
    }
    purchaseId = twin.id;
    // The twin's own lead voucher names its PaymentIntent, whatever order
    // this tap listed the basket in.
    leadVoucher = (twin.voucher as MoneyVoucherKey | null) ?? args.voucher;
    // `earlier` only when the twin already has its PaymentIntent: a twin
    // still opening without one is charged by this tap, so it is not earlier.
    earlier = !!twin.stripe_payment_intent_id;
    twinAccount = twin.stripe_account_id ?? null;
  } else if (opened.duplicate) {
    const row = await readRequestRow(admin, args.consumerId, args.requestId);
    if (!row) {
      // Welcome's once-per-guest index refused it, not the request id.
      if (args.voucher !== "voucher_welcome") return refuse(409, "in_progress", "Your purchase is already on its way.");
      const { data: w, error: wErr } = await admin.from("wallet_purchases").select("id")
        .eq("consumer_id", args.consumerId).eq("place_id", args.place.id)
        .eq("voucher", "voucher_welcome").in("status", ["opening", "open"]).limit(1);
      if (wErr) throw new Error(`welcome_read: ${wErr.message}`);
      if ((w ?? []).length > 0) return refuse(409, "in_progress", "Your Welcome voucher is already on its way.");
      return { ok: false, status: 409, ...REFUSAL_FOR.used };
    }
    if (row.stripe_checkout_session_id || row.voucher !== args.voucher || row.place_id !== args.place.id || row.pay_source !== args.source.kind) {
      return refuse(409, "in_progress", "Your purchase is already on its way.");
    }
    if (!sameUnits(await readFollowerVouchers(admin, row.id), args.followers ?? [])) {
      return refuse(409, "in_progress", "Your purchase is already on its way.");
    }
    purchaseId = row.id;
  } else {
    purchaseId = opened.purchaseId;
  }
  const res = await runVoucherCard(store, stripe, {
    purchaseId,
    ...(args.source.kind === "card" ? { customer: args.source.customer, platformPm: args.source.platformPm } : {}),
    currency: args.currency,
    placeId: args.place.id,
    placeName: args.place.name ?? null,
    consumerId: args.consumerId,
    voucher: leadVoucher,
    publishableKey: args.publishableKey,
    nowMs: args.nowMs,
    collectFee: args.collectFee,
  });
  if (!res.ok || !earlier) return res;
  // MESITA-5906: a card tap that resumed the twin names the card the twin
  // charges, which may not be the card this tap chose.
  if ("card" in res && twinAccount) {
    const card = await readChargedCard(stripe, twinAccount, res.card.payment_intent_id, purchaseId);
    if (card) return { ...res, earlier: true, charged_card: card };
  }
  return { ...res, earlier: true };
}
