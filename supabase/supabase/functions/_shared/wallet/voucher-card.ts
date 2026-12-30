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
//   1. the buy (voucher-buy.ts) checks the card is on the caller's own
//      customer (ownCard) after consumer-voucher-buy ran every voucher gate
//      (voucherBuyGate, voucher-card-gates.ts);
//   2. openPurchaseRow (voucher-open.ts) opens ONE `opening` row under the
//      tap's request_id (the Credits Limit first), or names the guest's open
//      purchase of the same vouchers at the place (MESITA-5848), which this
//      tap resumes: one open purchase per guest, place and voucher;
//   3. the card is cloned to the place's account;
//   4. the PaymentIntent is created there UNCONFIRMED (card only, the
//      voucherMetadata: mesita_kind wallet_voucher, purchase_id, …) and
//      stored on the row (opening → open), so a PI that later succeeds always
//      has a row that names it;
//   5. it is confirmed with use_stripe_sdk: succeeded credits at once
//      (wallet_credit_purchase, the RPC every voucher credit calls); requires_action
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
// wallet_voucher), the cron and the Wallet read all settle by PI; unfinished
// past the purchase's pay window (purchasePayWindowMs: its pay_window_minutes,
// ten minutes on a row that stores none) → cancel first, then release.

//
// The pure rules are voucher-card-gates.ts's; a PaymentIntent's steps and
// the express open are voucher-card-steps.ts's (MESITA-7043).

import { toStripeAmount, voucherPriceCents } from "./money.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { MoneyVoucherKey } from "./money-state.ts";
import type { AccountRow } from "../business/payments.ts";
import { type PurchaseStore, purchaseStore } from "./purchase-pi.ts";
import type { CardStep } from "../bills/tab-card.ts";
import { type VoucherCatalogLine, voucherName } from "./vouchers.ts";
import { type BuyRefusal, openPurchaseRow, voucherMetadata } from "./voucher-open.ts";
import { type PurchaseOrigin, sameUnits } from "./voucher-basket.ts";
import { availableAtFor, type VoucherPlace } from "./wallet.ts";
import { type StripeCall, StripeError, stripeErrorCode } from "../integrations/stripe/stripe.ts";
import { chargeFeeParams, chargeFollowsRows } from "./fee.ts";
import { storedStatus } from "./voucher-purchase.ts";
import { type ChargedCard, chargedCardOf, inFlight, type PurchaseChannel, replayStatus, THREE_D_SECURE_ANY, threeDSecureFor } from "./voucher-card-gates.ts";
import { cancelQuietly, type CardBuyRefusal, type ExpressBuyOk, type ExpressStep, expressStepOf, logKeyMismatch, openExpressIntent, refuse, refuseFeeMoved, releaseAll, replayFeeGate, stepOf, stopUnpaid, type Units } from "./voucher-card-steps.ts";

/** `earlier` (MESITA-5848): the answer is about the guest's earlier
 *  purchase of the same vouchers, still open under another request_id, which
 *  this tap resumed instead of opening a second one. `resumed`
 *  (MESITA-7791): the answer is about a twin, with or without its
 *  PaymentIntent, whose row keeps ANOTHER request_id: this tap's request_id
 *  has no row, so sending it again can never finish that purchase. */
type CardBuyOk = { ok: true; purchase_id: string; card: CardStep; earlier?: true; resumed?: true; charged_card?: ChargedCard };

/** The card a resumed twin's PaymentIntent charges, best effort: a failed
 *  read names no card and changes nothing else. */
async function readChargedCard(stripe: StripeCall, account: string, piId: string, purchaseId: string): Promise<ChargedCard | null> {
  try {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, { expand: ["payment_method"] }, { stripeAccount: account });
    return chargedCardOf(pi);
  } catch (err) {
    console.error("[voucher-card] charged_card_read_failed", JSON.stringify({ purchase_id: purchaseId, code: stripeErrorCode(err) }));
    return null;
  }
}

/** How a buy pays: a saved card the server copies and confirms, or express
 *  pay the browser confirms (MESITA-4384). */
type VoucherSource = { kind: "card"; customer: string; platformPm: string } | { kind: "express" };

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
    /** MESITA-8092: Big's price now in this currency (the offer's own line),
     *  for the 3-D Secure rule by basket total. Absent (the replay of a
     *  request_id, which reads no offer): the code's seed price. */
    bigPriceCents?: number | null;
    /** MESITA-8140: the tap came from app.mesita.ai, the app in a browser: the
     *  saved card's bank is always asked for 3-D Secure, whatever the basket. */
    browser?: boolean;
    /** MESITA-7108: the account the place sells on now (sellingAccount), null
     *  when a new owner has not settled it. A purchase opened on another one
     *  takes no new money: it is cancelled, never confirmed. Absent: the
     *  caller opened the row a moment ago. */
    sellsOn?: string | null;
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
  // MESITA-8078: a web purchase runs express pay's steps with a typed card.
  const web = express && row.channel === "web";
  const amount = all.reduce((sum, r) => sum + r.amount_cents, 0);
  const bonus = all.reduce((sum, r) => sum + (r.bonus_cents ?? 0), 0);
  const moved = args.sellsOn !== undefined && args.sellsOn !== account;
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
      const gate = await replayFeeGate(store, stripe, ref, all, moved ? await stopUnpaid(stripe, ref, read) : read);
      if (!("pi" in gate)) return gate;
      const r = await expressStepOf(store, stripe, ref, gate.pi, {
        publishableKey: args.publishableKey,
        amount: toStripeAmount(amount, args.currency),
        createdAt: row.created_at,
        payWindowMinutes: row.pay_window_minutes ?? null,
        nowMs: args.nowMs,
        web,
      });
      return r.ok ? expressDone(r.step) : r;
    }
    const read = await stripe("GET", `payment_intents/${encodeURIComponent(row.stripe_payment_intent_id)}`, undefined, { stripeAccount: account });
    // MESITA-5838: never confirm, or hand back to confirm, a charge whose fee is not the rows'.
    const gate = await replayFeeGate(store, stripe, ref, all, moved ? await stopUnpaid(stripe, ref, read) : read);
    if (!("pi" in gate)) return gate;
    const r = await stepOf(store, stripe, ref, gate.pi, args.publishableKey);
    return r.ok ? done(r.step) : r;
  }
  if (row.status !== "opening" || row.stripe_checkout_session_id) return closed();
  if (moved) {
    await releaseAll(store, ref, "account_changed");
    return closed();
  }
  if (followers.some((f) => f.status !== "opening")) {
    // A follower the cron already failed: the basket is all or nothing.
    await releaseAll(store, ref, "basket_closed");
    return closed();
  }
  const followerKeys = followers.map((f) => f.voucher as MoneyVoucherKey);
  // MESITA-5548: Mesita's fee, when the switch is on (fee.ts decides, and
  // marks the rows first). A throw leaves the rows `opening`: no charge.
  const fee = await chargeFeeParams(store, row.id, all, { collect: args.collectFee === true, currency: args.currency });
  // MESITA-8092: the bank's check also by the basket's total against Big's price.
  const bigPriceCents = args.bigPriceCents ?? voucherPriceCents("voucher_5000", args.currency);
  if (express) return await openExpressIntent(store, stripe, ref, { ...args, amount, bonus, count: all.length, followerKeys, fee, feeRows: all, web, bigPriceCents });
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
      ...(args.browser ? THREE_D_SECURE_ANY : threeDSecureFor([args.voucher, ...followerKeys], { totalCents: amount, bigPriceCents })),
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
    const code = stripeErrorCode(err);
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
    .select("id, voucher, place_id, currency, status, stripe_checkout_session_id, stripe_payment_intent_id, pay_source, channel")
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
  /** MESITA-7728: null until the purchase's PaymentIntent is stored. */
  stripe_payment_intent_id?: string | null;
  pay_source: string;
  /** MESITA-8078: "web" on a web purchase; null or absent, the phone. */
  channel?: string | null;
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
    /** MESITA-8078: "web" for the one-place web app (kept on the rows). */
    channel?: PurchaseChannel | null;
    /** MESITA-8140: from app.mesita.ai (runVoucherCard's `browser`). */
    browser?: boolean;
    /** MESITA-5548: money_config.collect_fee (fee.ts). */
    collectFee?: boolean;
    /** MESITA-5659: money_config.guest_pay_window_minutes as it reads now;
     *  openPurchaseRow keeps it on the rows. */
    payWindowMinutes?: number;
    /** MESITA-5551: the offer's catalog the guest's lines were checked
     *  against; openPurchaseRow refuses a price that moved since. */
    seen?: Partial<Record<MoneyVoucherKey, Pick<VoucherCatalogLine, "price_cents" | "credit_cents">>>;
    /** The purchase rows' reader and writer; absent, purchaseStore(admin). */
    store?: PurchaseStore;
  },
): Promise<CardBuyOk | ExpressBuyOk | CardBuyRefusal | BuyRefusal> {
  const store = args.store ?? purchaseStore(admin);
  const opened = await openPurchaseRow(admin, { ...args, paySource: args.source.kind });
  if (!opened.ok) return opened;
  let purchaseId: string;
  let earlier = false;
  let resumed = false;
  let leadVoucher: MoneyVoucherKey = args.voucher;
  let twinAccount: string | null = null;
  if (opened.duplicate && opened.twinId) {
    // MESITA-5848: the guest's open purchase of these same vouchers here,
    // under another request_id. It is resumed, never opened again: no second
    // row, no second PaymentIntent. One paid another way (express, or an
    // older row's Checkout) is not this tap's to continue: the guest waits for it.
    const twin = await store.read(opened.twinId);
    if (
      !twin || twin.consumer_id !== args.consumerId || twin.place_id !== args.place.id || twin.stripe_checkout_session_id ||
      (twin.pay_source ?? "card") !== args.source.kind ||
      // MESITA-8078: a web purchase and a phone one never resume each other.
      (twin.channel ?? null) !== (args.channel ?? null)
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
    // MESITA-7791: either way the purchase is the twin's row, under the
    // twin's request_id, never this tap's.
    resumed = true;
    twinAccount = twin.stripe_account_id ?? null;
  } else if (opened.duplicate) {
    const row = await readRequestRow(admin, args.consumerId, args.requestId);
    if (!row) {
      return refuse(409, "in_progress", "Your purchase is already on its way.");
    }
    if (row.stripe_checkout_session_id || row.voucher !== args.voucher || row.place_id !== args.place.id || row.pay_source !== args.source.kind || (row.channel ?? null) !== (args.channel ?? null)) {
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
    browser: args.browser,
    bigPriceCents: args.seen?.voucher_5000?.price_cents ?? null,
    sellsOn: args.account.stripe_account_id,
  });
  if (!res.ok || !resumed) return res;
  if (!earlier) return { ...res, resumed: true };
  // MESITA-5906: a card tap that resumed the twin names the card the twin
  // charges, which may not be the card this tap chose.
  if ("card" in res && twinAccount) {
    const card = await readChargedCard(stripe, twinAccount, res.card.payment_intent_id, purchaseId);
    if (card) return { ...res, earlier: true, resumed: true, charged_card: card };
  }
  return { ...res, earlier: true, resumed: true };
}
