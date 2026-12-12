// The charge behind a place's Accept on a guest's bid (MESITA-6542, Bids 1).
//
// Bids 0 (MESITA-6541) decided the money: no hold when the bid is sent. The
// guest's saved card is checked then; when a place presses Accept the server
// charges the winning place's own connected account OFF-SESSION, the same
// direct charge as a voucher (voucher-card.ts), on the wallet_purchases row
// wallet_bid_accept_open opened (voucher `bid`, request_id = the bid id):
//
//   1. the card is cloned from the guest's platform customer to the place's
//      account;
//   2. the PaymentIntent is created there UNCONFIRMED and stored on the row
//      (opening → open), so a PaymentIntent that later succeeds always has a
//      row that names it (the webhook, the cron and the Wallet read settle it
//      by PaymentIntent, metadata mesita_kind wallet_voucher);
//   3. it is confirmed with off_session: true. The guest is not there: a bank
//      that asks for a check (requires_action) is a failure, never a step
//      handed to the place.
//
// succeeded credits the row (what was paid at once, the bonus 1 hour later:
// availableAtFor('bid')); processing leaves it to the settle paths; anything
// else cancels the PaymentIntent and fails the row. The caller writes the
// bid's own outcome (wallet_bid_accept_close) only from this answer, so a
// place never reads a win that was not paid.
//
// The guest's saved card is checked only on a FIRST charge (MESITA-6590):
// a row that already names a PaymentIntent is read on Stripe, never judged
// by the card. A replay after the guest removed the card still finds the
// charge an earlier press confirmed, so a paid bid is never closed as
// declined. A row failed before any charge is failed only while it names no
// PaymentIntent (store.release's onlyUncharged).
//
// A PLACE-SIDE refusal is not the guest's (MESITA-6591): a 4xx from the
// place's own Stripe account that is not a card error (restricted, a
// capability off, disconnected while the stored snapshot still read
// charging), or Mesita's own abort before confirming (pi_write, fee_moved).
// The row is released with a stripe_error that starts `bid_place:`
// (PLACE_SIDE), after any PaymentIntent it names was cancelled, and the
// answer is `place_refused`: the caller puts the bid back to live for every
// place (wallet_bid_accept_release). Only a card error, or a bank check the
// absent guest cannot pass, fails the bid.
//
// Every Stripe call carries an Idempotency-Key named after the purchase row
// (`bid-accept-pi:<purchase_id>`; MESITA-6591, it was the bid's id): two
// Accept presses on one row make one clone, one PaymentIntent and one
// confirm, and the next Accept after a place-side release opens a new row,
// so it never replays the refused call. A throw (Stripe unreachable)
// leaves the row as it is: the same place's next Accept replays it, and the
// settle cron fails a row left opening after its pay window.

import { toStripeAmount } from "./money.ts";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { chargeFeeParams, chargeFollowsRows } from "./fee.ts";
import { availableAtFor } from "./wallet.ts";
import { storedStatus } from "./voucher-purchase.ts";
import { inFlight } from "./voucher-card.ts";

export type BidChargeOutcome =
  | { outcome: "succeeded"; payment_intent_id: string }
  | { outcome: "processing"; payment_intent_id: string }
  | { outcome: "failed"; code: string }
  /** MESITA-6591: the place's own Stripe account refused, or Mesita aborted
   *  before confirming; the row is released `bid_place:<code>`. Not the
   *  guest's card: the bid stays live. */
  | { outcome: "place_refused"; code: string }
  | { outcome: "in_progress" };

/** The stripe_error prefix of a row released place-side (MESITA-6591);
 *  wallet_bid_accept_release and wallet_bids_expire read it. */
export const PLACE_SIDE = "bid_place:";

/** A Stripe refusal that is the guest's card, not the place's account. */
function cardRefusal(err: unknown): err is StripeError {
  return err instanceof StripeError && err.type === "card_error";
}

export type BidChargeArgs = {
  purchaseId: string;
  bidId: string;
  /** The guest's Stripe customer on Mesita's platform, or null when the
   *  saved card (`platformPm`) is no longer theirs. Called only on a first
   *  charge, never on a replay of a stored PaymentIntent (MESITA-6590). */
  guestCustomer: () => Promise<string | null>;
  platformPm: string;
  currency: string;
  placeId: string;
  placeName: string | null;
  consumerId: string;
  nowMs: number;
  /** money_config.collect_fee as the caller read it (fee.ts); off today. */
  collectFee?: boolean;
};

function stripeCode(err: unknown): string {
  if (err instanceof StripeError) return (err.code || err.type || "stripe_error").slice(0, 64);
  return "stripe_unreachable";
}

/** A Stripe answer that can never succeed on a retry of the same call: a
 *  card or request error (4xx other than 429 and the idempotency answers). */
function finalStripeRefusal(err: unknown): boolean {
  return err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429 &&
    inFlight(err) === null;
}

async function cancelQuietly(stripe: StripeCall, account: string, piId: string, bidId: string): Promise<void> {
  try {
    await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/cancel`, {}, {
      stripeAccount: account,
      idempotencyKey: `bid-accept-cancel:${bidId}:${piId}`,
    });
  } catch (err) {
    console.error("[bid-charge] cancel_failed", JSON.stringify({ bid_id: bidId, code: stripeCode(err) }));
  }
}

/** The description a place reads on its Stripe dashboard. Pure. */
export function bidChargeDescription(placeName: string | null): string {
  return `Bid for credits · ${placeName ?? "Mesita place"}`.slice(0, 250);
}

/** The PaymentIntent's metadata: the voucher settle paths' keys, plus the bid. Pure. */
export function bidChargeMetadata(args: {
  purchaseId: string;
  bidId: string;
  placeId: string;
  consumerId: string;
  amountCents: number;
  bonusCents: number;
}): Record<string, string> {
  return {
    mesita_kind: "wallet_voucher",
    purchase_id: args.purchaseId,
    place_id: args.placeId,
    consumer_id: args.consumerId,
    voucher: "bid",
    bid_id: args.bidId,
    amount_cents: String(args.amountCents),
    bonus_cents: String(args.bonusCents),
  };
}

/** Where a PaymentIntent leaves the bid: credits a succeeded one, fails the
 *  row of one that can no longer pay (cancelling it first when it still
 *  could). */
async function settle(
  store: PurchaseStore,
  stripe: StripeCall,
  row: PurchaseCardRow,
  account: string,
  pi: Record<string, unknown>,
  args: BidChargeArgs,
): Promise<BidChargeOutcome> {
  const piId = String(pi.id);
  switch (pi.status) {
    case "succeeded":
      await store.credit(row.id, piId, availableAtFor("bid", args.nowMs, "paid"), availableAtFor("bid", args.nowMs, "bonus"));
      return { outcome: "succeeded", payment_intent_id: piId };
    case "processing":
      return { outcome: "processing", payment_intent_id: piId };
    case "canceled":
      await store.release(row.id, "pi_canceled");
      return { outcome: "failed", code: "pi_canceled" };
    default: {
      // requires_payment_method (declined), requires_action (the bank asks
      // for a check the absent guest cannot pass), requires_confirmation.
      const last = (pi.last_payment_error ?? {}) as Record<string, unknown>;
      const code = String(
        last.decline_code ?? last.code ?? (pi.status === "requires_action" ? "authentication_required" : "declined"),
      ).slice(0, 48);
      await cancelQuietly(stripe, account, piId, args.bidId);
      await store.release(row.id, `card_declined:${code}`);
      return { outcome: "failed", code };
    }
  }
}

/** Charges the bid's purchase row once, or reads where its charge stands. */
export async function chargeBidPurchase(store: PurchaseStore, stripe: StripeCall, args: BidChargeArgs): Promise<BidChargeOutcome> {
  const row = await store.read(args.purchaseId);
  if (!row || !row.stripe_account_id) throw new Error("bid_purchase_missing");
  const account = row.stripe_account_id;

  // Already decided by an earlier press, the webhook or the cron.
  const stored = storedStatus(row);
  if (stored === "paid") return { outcome: "succeeded", payment_intent_id: row.stripe_payment_intent_id ?? "" };
  if (stored === "failed" || stored === "expired") return { outcome: "failed", code: `purchase_${stored}` };
  if (stored === "processing") return { outcome: "processing", payment_intent_id: row.stripe_payment_intent_id ?? "" };

  if (row.stripe_payment_intent_id) {
    // An earlier press made the PaymentIntent: read it; confirm it if that
    // press died before confirming.
    const read = await stripe("GET", `payment_intents/${encodeURIComponent(row.stripe_payment_intent_id)}`, undefined, { stripeAccount: account });
    if (read.status !== "requires_confirmation") return await settle(store, stripe, row, account, read, args);
    return await confirm(store, stripe, row, account, String(read.id), args);
  }
  if (row.status !== "opening") return { outcome: "failed", code: "closed" };

  // A first charge: the guest's saved card must still be theirs.
  const customer = await args.guestCustomer();
  if (!customer) {
    await store.release(row.id, "bid_card_missing", { onlyUncharged: true });
    // A twin press may have named a PaymentIntent meanwhile: read the row
    // again and let its charge decide.
    const after = await store.read(row.id);
    if (after?.stripe_payment_intent_id) return await chargeBidPurchase(store, stripe, args);
    return { outcome: "failed", code: "card_missing" };
  }

  const fee = await chargeFeeParams(store, row.id, [row], { collect: args.collectFee === true, currency: args.currency });
  let pi: Record<string, unknown>;
  try {
    const cloned = await stripe("POST", "payment_methods", { customer, payment_method: args.platformPm }, {
      stripeAccount: account,
      idempotencyKey: `bid-accept-clone:${row.id}`,
    });
    pi = await stripe("POST", "payment_intents", {
      amount: toStripeAmount(row.amount_cents, args.currency),
      currency: args.currency,
      payment_method: String(cloned.id),
      payment_method_types: ["card"],
      ...fee,
      description: bidChargeDescription(args.placeName),
      metadata: bidChargeMetadata({
        purchaseId: row.id,
        bidId: args.bidId,
        placeId: args.placeId,
        consumerId: args.consumerId,
        amountCents: row.amount_cents,
        bonusCents: row.bonus_cents ?? 0,
      }),
    }, { stripeAccount: account, idempotencyKey: `bid-accept-pi:${row.id}` });
  } catch (err) {
    if (inFlight(err)) return { outcome: "in_progress" };
    if (!finalStripeRefusal(err)) throw err;
    const code = stripeCode(err);
    if (!cardRefusal(err)) {
      // MESITA-6591: the place's account refused; no charge was made.
      console.error("[bid-charge] place_refused", JSON.stringify({ bid_id: args.bidId, step: "start", code }));
      await store.release(row.id, `${PLACE_SIDE}${code}`.slice(0, 64), { onlyUncharged: true });
      return { outcome: "place_refused", code };
    }
    console.error("[bid-charge] start_refused", JSON.stringify({ bid_id: args.bidId, code }));
    await store.release(row.id, `bid_start:${code}`.slice(0, 64), { onlyUncharged: true });
    return { outcome: "failed", code };
  }
  const piId = String(pi.id);
  if (!(await store.openPi(row.id, piId))) {
    await cancelQuietly(stripe, account, piId, args.bidId);
    await store.release(row.id, `${PLACE_SIDE}pi_write`);
    return { outcome: "place_refused", code: "pi_write" };
  }
  // MESITA-5608: never confirm a charge whose fee is not the row's.
  if (!(await chargeFollowsRows(store, row.id, [row], fee))) {
    await cancelQuietly(stripe, account, piId, args.bidId);
    await store.release(row.id, `${PLACE_SIDE}fee_moved`);
    return { outcome: "place_refused", code: "fee_moved" };
  }
  return await confirm(store, stripe, row, account, piId, args);
}

async function confirm(
  store: PurchaseStore,
  stripe: StripeCall,
  row: PurchaseCardRow,
  account: string,
  piId: string,
  args: BidChargeArgs,
): Promise<BidChargeOutcome> {
  let confirmed: Record<string, unknown>;
  try {
    confirmed = await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/confirm`, { off_session: true }, {
      stripeAccount: account,
      idempotencyKey: `bid-accept-confirm:${row.id}`,
    });
  } catch (err) {
    if (inFlight(err)) return { outcome: "in_progress" };
    if (finalStripeRefusal(err) && !cardRefusal(err)) {
      // MESITA-6591: the place's account refused the confirm. Read the
      // PaymentIntent first: one that took the money (or still may) is
      // settled as always; otherwise it is cancelled and the row released
      // place-side. A PaymentIntent already canceled was cancelled by a twin
      // press on its own place-side refusal: place-side too, never the
      // guest's. A GET the place's account refuses as well (disconnected)
      // reads as place-side: the refused confirm took no money.
      let after: Record<string, unknown> | null = null;
      try {
        after = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, { stripeAccount: account });
      } catch (readErr) {
        if (!finalStripeRefusal(readErr) || cardRefusal(readErr)) throw readErr;
      }
      if (after && (after.status === "succeeded" || after.status === "processing")) {
        return await settle(store, stripe, row, account, after, args);
      }
      const code = stripeCode(err);
      console.error("[bid-charge] place_refused", JSON.stringify({ bid_id: args.bidId, step: "confirm", code }));
      if (after?.status !== "canceled") await cancelQuietly(stripe, account, piId, args.bidId);
      await store.release(row.id, `${PLACE_SIDE}${code}`.slice(0, 64));
      return { outcome: "place_refused", code };
    }
    if (cardRefusal(err)) {
      // A decline (or authentication_required): Stripe left the PaymentIntent
      // unpaid. Read it for the code, then cancel and fail the row.
      const after = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, { stripeAccount: account });
      const status = after.status === "succeeded" || after.status === "processing" ? after.status : "requires_payment_method";
      const last = (after.last_payment_error ?? { code: err.code }) as Record<string, unknown>;
      return await settle(store, stripe, row, account, { ...after, status, last_payment_error: last }, args);
    }
    throw err;
  }
  return await settle(store, stripe, row, account, confirmed, args);
}

// ── An Accept that never finished (MESITA-6765) ────────────────────────────

/** How long a bid's purchase may stay unpaid before the settle cron frees
 *  the bid: an Accept is one request, and one that has not paid (and is not
 *  `processing` at Stripe) after 2 minutes died on the way. */
export const BID_ACCEPT_TIMEOUT_MS = 2 * 60_000;

/** The stripe_error of a row the settle cron released because its Accept
 *  never finished: place-side, so the bid goes back to live (or expired). */
export const ACCEPT_TIMEOUT = `${PLACE_SIDE}accept_timeout`;

/** Where the cron leaves a timed-out bid purchase:
 *  - `settle`: Stripe says succeeded; the caller's normal settle credits it;
 *  - `pending`: processing at Stripe, or something moved under us; read
 *    again next tick, never released;
 *  - `released`: released place-side (`bid_place:accept_timeout`);
 *  - `declined`: the guest's card refused (Stripe card_error), released
 *    `card_declined:<code>`, the bid fails. */
export type BidTimeoutOutcome = "settle" | "pending" | "released" | "declined";

/** The decline code of a PaymentIntent the guest's card refused, or null
 *  when nothing on it says the card refused. A bank check (requires_action)
 *  the absent guest cannot pass is a card refusal, as on the press. Pure. */
export function cardDeclineCode(pi: Record<string, unknown>): string | null {
  const last = pi.last_payment_error as Record<string, unknown> | null | undefined;
  if (last && typeof last === "object" && last.type === "card_error") {
    return String(last.decline_code ?? last.code ?? "declined").slice(0, 48);
  }
  if (pi.status === "requires_action") return "authentication_required";
  return null;
}

/** MESITA-6765: a bid's purchase still unpaid BID_ACCEPT_TIMEOUT_MS after it
 *  opened (the server died between the open and the confirm, or before any
 *  PaymentIntent). Never releases a row whose PaymentIntent could still
 *  succeed: the PaymentIntent is cancelled first, and the row is released
 *  only when Stripe answers `canceled`. A PaymentIntent that succeeded is
 *  credited by the caller (`settle`); one still processing is left alone.
 *  Only a card error fails the bid; anything else frees it place-side. */
export async function timeOutBidAccept(store: PurchaseStore, stripe: StripeCall, purchaseId: string): Promise<BidTimeoutOutcome> {
  const row = await store.read(purchaseId);
  if (!row || (row.status !== "opening" && row.status !== "open")) return "pending";
  if (row.stripe_checkout_session_id || !row.stripe_account_id) return "settle";
  const account = row.stripe_account_id;

  if (!row.stripe_payment_intent_id) {
    // No PaymentIntent was ever stored, so none can be confirmed: a twin
    // press creating one now finds the row failed (openPi refuses) and
    // cancels it. Released only while it still names none.
    await store.release(row.id, ACCEPT_TIMEOUT, { onlyUncharged: true });
    const after = await store.read(row.id);
    return after?.status === "failed" && !after.stripe_payment_intent_id ? "released" : "pending";
  }

  const piId = row.stripe_payment_intent_id;
  const path = `payment_intents/${encodeURIComponent(piId)}`;
  const pi = await stripe("GET", path, undefined, { stripeAccount: account });
  const ended = await endedAs(store, row.id, pi);
  if (ended) return ended;

  // Unconfirmed, declined or waiting on a bank check: cancel, read the
  // answer, then release.
  let after: Record<string, unknown>;
  try {
    after = await stripe("POST", `${path}/cancel`, { cancellation_reason: "abandoned" }, {
      stripeAccount: account,
      idempotencyKey: `bid-accept-timeout-cancel:${row.id}:${piId}`,
    });
  } catch (err) {
    // The PaymentIntent moved under us (a late confirm): read it again.
    if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
    after = await stripe("GET", path, undefined, { stripeAccount: account });
  }
  // A card refusal read before the cancel still names the guest's card.
  const code = cardDeclineCode(after) ?? cardDeclineCode(pi);
  return (await endedAs(store, row.id, after, code)) ?? "pending";
}

/** A PaymentIntent that took (or is taking) money, or was cancelled; null
 *  while it could still be confirmed. */
async function endedAs(
  store: PurchaseStore,
  id: string,
  pi: Record<string, unknown>,
  code: string | null = cardDeclineCode(pi),
): Promise<BidTimeoutOutcome | null> {
  switch (pi.status) {
    case "succeeded":
      return "settle";
    case "processing":
      return "pending";
    case "canceled":
      if (code) {
        await store.release(id, `card_declined:${code}`);
        return "declined";
      }
      await store.release(id, ACCEPT_TIMEOUT);
      return "released";
    default:
      return null;
  }
}
