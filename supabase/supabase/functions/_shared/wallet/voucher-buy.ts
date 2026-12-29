// A guest buys a basket of vouchers at one place, on a saved card or express
// pay, after the body was checked (consumer-voucher-buy, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { readCustomer } from "../consumers/stripe-customer.ts";
import { readAccount } from "../business/payments.ts";
import { readVoucherPlace } from "./wallet.ts";
import { ownCard } from "../bills/tab-card.ts";
import { openVoucherCard, readFollowerVouchers, readRequestRow, type RequestRow, runVoucherCard } from "./voucher-card.ts";
import { readMoneyConfig } from "./money-config.ts";
import { purchaseStore } from "./purchase-pi.ts";
import { voucherOffer } from "./vouchers.ts";
import { sellingAccount } from "./voucher-limit.ts";
import { basketUnits, type BasketItem, type PurchaseOrigin, sameUnits } from "./voucher-basket.ts";
import { buyRefusal, priceChanged, SPECIAL_OFF, specialBuyRefusal } from "./voucher-open.ts";
import { collectSwitchFor } from "./fee.ts";
import { isSpecialVoucher } from "./money-state.ts";
import { specialGate } from "./special.ts";
import { offerLines } from "./vouchers.ts";
import { paymentsLivemode, paymentsPublishableKey, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { limitGiveBack, limitSubjectId, limitTake } from "../core/limits.ts";
import { capabilityOffBody, capabilityRefusal } from "../core/capabilities.ts";
import { isUuid } from "../places/place-id.ts";
import { webBuyOn } from "../core/web-places.ts";
import type { PurchaseChannel } from "./voucher-card-gates.ts";

/** MESITA-7728: whether a request id's purchase may be answered while Payments
 *  is off. Only one whose PaymentIntent already exists (the row names it), or
 *  one that left `opening` and so can only be read: the replay then reads that
 *  PaymentIntent, or says the purchase is closed. A row still `opening` with
 *  no PaymentIntent is a purchase that never reached Stripe: answering it
 *  would create and confirm its PaymentIntent, a new charge. Pure. */
function heldAnswerable(row: Pick<RequestRow, "status" | "stripe_payment_intent_id">): boolean {
  return !!row.stripe_payment_intent_id || row.status !== "opening";
}

/** MESITA-7728, PAYMENTS OFF KEEPS WHAT A GUEST HOLDS. The buy door's lock,
 *  asked once. On: `{ heldOnly: false }`, the buy as always. Off, a request id
 *  whose purchase of this guest already has its PaymentIntent (heldAnswerable)
 *  passes as `{ heldOnly: true }`: the buy then answers from that purchase
 *  (the replay) and opens nothing, so a bank check or a wallet sheet started
 *  before the switch can be finished and a lost answer asked again. Every
 *  other tap is `refuse`, the 404 `not_available` of any closed door, before
 *  a row, a limit slot or a Stripe call: also a request id whose row is still
 *  `opening` with no PaymentIntent. One read of app_config and, only while
 *  off, one of wallet_purchases. */
export async function heldPurchaseDoor(admin: SupabaseClient, userId: string, requestId: unknown): Promise<{ refuse: Response } | { heldOnly: boolean }> {
  const off = await capabilityRefusal(admin, "payments");
  if (!off) return { heldOnly: false };
  if (!isUuid(requestId)) return { refuse: off };
  const row = await readRequestRow(admin, userId, requestId);
  return row && heldAnswerable(row) ? { heldOnly: true } : { refuse: off };
}

/** MESITA-5760: what the guest reads when the purchases of the window are
 *  used up. No number: the limit is Pato's to change (app_limits). The
 *  window rolls (24 h from each purchase, not a calendar day), so the apps
 *  say when buying opens again from `retry_at` in the guest's own time
 *  (place-profile lib/limit-reopen.ts, MESITA-5896); this line is for a
 *  client that reads only `error`. */
export const DAILY_LIMIT_ERROR = "You've reached the purchase limit for now. Try again later.";

/** MESITA-5760 (Genesis M3, point 24): one slot of the guest's daily voucher
 *  purchases (app_limits voucher_buys_per_guest_day, limit_take). Null when
 *  the buy may go on; otherwise the answer to send, and nothing was written
 *  beyond limit_take's own take or hit. A refusal is 429 `daily_limit` with
 *  `retry_at` (when a slot frees); limit_take logs it in app_limit_hits. A
 *  take that could not be asked refuses too (500): a money door never sells
 *  past a limit it could not read. */
export async function takeVoucherBuySlot(admin: SupabaseClient, userId: string, requestId: string): Promise<Response | null> {
  // MESITA-5896: the slot is the request_id's. Two taps of one purchase at
  // the same moment both pass the replay (no row yet) and both get here:
  // the second finds the first's take and takes nothing.
  const take = await limitTake(admin, "voucher_buys_per_guest_day", limitSubjectId(userId), requestId);
  if (take.status === "allowed") return null;
  if (take.status === "refused") {
    console.log("[consumer-voucher-buy]", JSON.stringify({ outcome: "daily_limit", retry_at: take.retryAt }));
    return json({ ok: false, code: "daily_limit", error: DAILY_LIMIT_ERROR, retry_at: take.retryAt }, 429);
  }
  console.error("[consumer-voucher-buy]", JSON.stringify({ outcome: "limit_failed", error: take.error }));
  return json({ ok: false, error: "Couldn't start the purchase. Try again." }, 500);
}

/** MESITA-5760: after a tap that took a slot, keeps it only when a purchase
 *  row of this request_id exists. With none (the tap was refused before its
 *  row, or resumed an earlier purchase), the request_id's own take goes
 *  back (MESITA-5896: by its ref, never another purchase's): the same
 *  request_id tapped again finds no row, skips the replay and takes again,
 *  and one purchase never costs two slots. A row's tap keeps its slot, and
 *  its retries are the replay, which takes none. Never throws: a slot that
 *  could not be given back only errs toward fewer buys. */
export async function settleVoucherBuySlot(admin: SupabaseClient, userId: string, requestId: string): Promise<void> {
  try {
    if (await readRequestRow(admin, userId, requestId)) return;
    const back = await limitGiveBack(admin, "voucher_buys_per_guest_day", limitSubjectId(userId), requestId);
    if (!back.ok) console.error("[consumer-voucher-buy]", JSON.stringify({ outcome: "limit_give_back_failed", error: back.error }));
  } catch (e) {
    console.error("[consumer-voucher-buy]", JSON.stringify({ outcome: "limit_give_back_failed", error: errorMessage(e) }));
  }
}

/** The buy past the body gates: `cardPmId` is "" when `express`. */
export async function buyVoucher(
  admin: SupabaseClient,
  userId: string,
  input: {
    placeId: string;
    requestId: string;
    items: BasketItem[];
    origin: PurchaseOrigin | null;
    express: boolean;
    cardPmId: string;
    /** MESITA-7728: Payments is off, so only the replay may answer. */
    heldOnly?: boolean;
    /** MESITA-8078: "web" for the one-place web app; absent, the phone. */
    channel?: PurchaseChannel | null;
    /** MESITA-8140: from app.mesita.ai, the app in a browser. */
    browser?: boolean;
  },
): Promise<Response> {
  const { placeId, requestId, express, cardPmId } = input;
  const channel = input.channel ?? null;
  const web = channel === "web";
  // One row per unit, the lead first (the smallest kind).
  const units = basketUnits(input.items);
  const voucher = units[0];
  const followers = units.slice(1);
  const kinds = input.items.map((i) => i.voucher);

  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const place = placeRes.place;
  if (!place || place.state !== "active") return json({ ok: false, error: "This place can't sell vouchers" }, 404);

  const livemode = paymentsLivemode();
  // One read for the buy: the express kill switch, MESITA-5548, whether
  // the charge carries Mesita's fee (fee.ts; off by default), and,
  // MESITA-5659, the minutes the guest has to pay.
  const money = await readMoneyConfig(admin);

  // The same saved-card tap again (the screen asks once Stripe.js finished
  // a bank check, or after a lost answer): the gates ran when its row was
  // opened, and they would now count that very row (one per
  // visit), so it only reads where its PaymentIntent stands.
  {
    const replay = await readRequestRow(admin, userId, requestId);
    // MESITA-7728: Payments is off and this purchase has no PaymentIntent yet:
    // answering it would create one. Refused as any new tap, nothing written.
    if (replay && input.heldOnly && !heldAnswerable(replay)) return json(capabilityOffBody("payments"), 404);
    if (replay) {
      const key = paymentsStripeKey();
      if (!key) return json({ ok: false, error: "Payments are not available right now" }, 503);
      const stripe = stripeClient(key);
      // MESITA-4384: the row's pay_source decides; an express replay needs no card.
      const replayExpress = replay.pay_source === "express";
      // MESITA-8078: a web purchase is finished from the web, a phone one
      // from the phone; the other one's tap waits for it.
      if (replayExpress !== express || (replay.channel ?? null) !== channel) {
        return json({ ok: false, code: "in_progress", error: "Your purchase is already on its way." }, 409);
      }
      let customer: string | null = null;
      if (!replayExpress) {
        customer = await readCustomer(admin, userId, livemode);
        if (!customer || !(await ownCard(stripe, customer, cardPmId))) {
          return json({ ok: false, code: "card_not_found", error: "That card is not saved on your account" }, 404);
        }
      }
      if (
        replay.place_id !== placeId || replay.voucher !== voucher || replay.stripe_checkout_session_id ||
        !sameUnits(await readFollowerVouchers(admin, replay.id), followers)
      ) {
        return json({ ok: false, code: "in_progress", error: "Your purchase is already on its way." }, 409);
      }
      const res = await runVoucherCard(purchaseStore(admin), stripe, {
        purchaseId: replay.id,
        ...(customer ? { customer, platformPm: cardPmId } : {}),
        currency: replay.currency,
        placeId,
        placeName: place.name ?? null,
        consumerId: userId,
        voucher,
        publishableKey: paymentsPublishableKey(livemode),
        nowMs: Date.now(),
        // MESITA-7718: the switch of the STORED row's kind (a Special
        // purchase follows collect_special_share, never collect_fee).
        collectFee: collectSwitchFor(replay.voucher, money),
        browser: input.browser,
        // The gates above do not run again, but the owner may have changed.
        sellsOn: await sellingAccount(admin, placeId),
      });
      if (!res.ok) return json({ ok: false, code: res.code, error: res.error, ...(res.detail ?? {}) }, res.status);
      if ("express" in res) {
        console.log("[consumer-voucher-buy]", JSON.stringify({ outcome: res.express.status, place_id: placeId, voucher, purchase_id: res.purchase_id, express: true, replay: true }));
        return json({ ok: true, purchase_id: res.purchase_id, express: res.express, ...(web ? { channel } : {}) });
      }
      return json({ ok: true, purchase_id: res.purchase_id, card: res.card });
    }
  }

  // MESITA-7728: Payments is off and no purchase answered above: nothing new.
  if (input.heldOnly) return json(capabilityOffBody("payments"), 404);
  // MESITA-8078: the web sells only where it is switched on (the flag and the
  // place's own entry). After the replay: a purchase already open goes on.
  if (web && !(await webBuyOn(admin, placeId))) {
    console.log("[consumer-voucher-buy]", JSON.stringify({ outcome: "web_off", place_id: placeId }));
    return json({ ok: false, code: "not_available", error: "Buying credits on the web is not open at this place." }, 404);
  }

  // MESITA-4384: the kill switch stops a sheet that is already open too.
  // The wallets' kill switch is not the web's: a web card is typed, never a wallet.
  if (express && !web && money.express_wallets.length === 0) {
    return json({ ok: false, code: "disabled", error: "Apple Pay and Google Pay are off right now. Pay with a card." }, 409);
  }
  // MESITA-7718: a Special voucher is sold only with the flag AND the share
  // switch on. Refused here, before the offer is read and long before the
  // row: nothing is written and no limit slot is taken.
  const special = kinds.some(isSpecialVoucher);
  if (special && !(await specialGate(admin, money))) {
    console.log("[consumer-voucher-buy]", JSON.stringify({ outcome: "special_off", place_id: placeId, voucher }));
    return json({ ok: false, code: SPECIAL_OFF.code, error: SPECIAL_OFF.error }, SPECIAL_OFF.status);
  }
  const [offer, account] = await Promise.all([voucherOffer(admin, place, userId, livemode, special ? { special: true } : undefined), readAccount(admin, placeId)]);
  // Every voucher in the basket passes its own gates (MESITA-3841).
  for (const k of kinds) {
    const refusal = isSpecialVoucher(k) ? specialBuyRefusal(offer, k, account) : buyRefusal(offer, k, account);
    if (refusal) return json({ ok: false, code: refusal.code, error: refusal.error, ...(refusal.detail ?? {}) }, refusal.status);
  }
  // MESITA-5134: never charge an amount the guest did not see. Every line's
  // expected_cents must be today's price and credit for one unit.
  const lines = offerLines(offer);
  const changed = priceChanged(input.items, lines);
  if (changed) {
    return json({ ok: false, code: "price_changed", error: "Prices here changed. Check the new amounts.", lines: changed }, 409);
  }
  if (!account) return json({ ok: false, code: "no_account", error: "This place has not connected payments yet" }, 409);
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, error: "Payments are not available right now" }, 503);

  // MESITA-5760: the guest's daily purchases, after every gate of this buy
  // and before Stripe is asked (the card check included) or any row or
  // capacity hold opens. The replay above (the same request_id: a retried
  // tap) returned already, so it takes no second slot. A tap that ends with
  // no row of its own under this request_id (card_not_found, Stripe
  // unreachable, place_cap, in_progress, a resumed earlier purchase, a throw)
  // gives its slot back in the finally, so the guest's retry of the same
  // request_id, which finds no row and takes again, is not counted twice.
  const overLimit = await takeVoucherBuySlot(admin, userId, requestId);
  if (overLimit) return overLimit;

  try {
    const stripe = stripeClient(key);
    // A saved card: it must be on this guest's own customer, never an id
    // the browser made up. Express pay has no card yet (the wallet brings it).
    let source: { kind: "card"; customer: string; platformPm: string } | { kind: "express" } = { kind: "express" };
    if (!express) {
      const customer = await readCustomer(admin, userId, livemode);
      if (!customer || !(await ownCard(stripe, customer, cardPmId))) {
        return json({ ok: false, code: "card_not_found", error: "That card is not saved on your account" }, 404);
      }
      source = { kind: "card", customer, platformPm: cardPmId };
    }
    const card = await openVoucherCard(admin, stripe, {
      consumerId: userId,
      place,
      account,
      voucher,
      followers,
      currency: offer.currency,
      requestId,
      livemode,
      source,
      publishableKey: paymentsPublishableKey(livemode),
      nowMs: Date.now(),
      origin: input.origin,
      channel,
      // MESITA-7718: collect_special_share for a Special voucher, collect_fee
      // for every other one; never both (a Special voucher is bought alone).
      collectFee: collectSwitchFor(voucher, money),
      browser: input.browser,
      // MESITA-5659: the pay window as saved now, kept on the purchase.
      payWindowMinutes: money.guest_pay_window_minutes,
      // MESITA-5551: the lines priceChanged just passed; the row's own price
      // read must still agree.
      seen: lines,
    });
    if (!card.ok) {
      const detail = "detail" in card && card.detail ? card.detail : {};
      console.log("[consumer-voucher-buy]", JSON.stringify({ outcome: card.code, place_id: placeId, voucher, units: units.length }));
      return json({ ok: false, code: card.code, error: card.error, ...detail }, card.status);
    }
    // MESITA-5848: `earlier` when this tap resumed the guest's open purchase
    // of the same vouchers instead of opening a second one.
    // MESITA-7791: `resumed` on every such answer, also when the twin had no
    // PaymentIntent yet (no `earlier`): its row keeps another request_id, so
    // this tap's id cannot finish it. Additive; an older app ignores it.
    const earlier = { ...(card.earlier ? { earlier: true } : {}), ...(card.resumed ? { resumed: true } : {}) };
    if ("express" in card) {
      console.log("[consumer-voucher-buy]", JSON.stringify({ outcome: card.express.status, place_id: placeId, voucher, units: units.length, purchase_id: card.purchase_id, express: true, ...earlier }));
      return json({ ok: true, purchase_id: card.purchase_id, express: card.express, ...(web ? { channel } : {}), ...earlier });
    }
    console.log("[consumer-voucher-buy]", JSON.stringify({ outcome: card.card.status, place_id: placeId, voucher, units: units.length, purchase_id: card.purchase_id, ...earlier }));
    return json({ ok: true, purchase_id: card.purchase_id, card: card.card, ...earlier });
  } finally {
    await settleVoucherBuySlot(admin, userId, requestId);
  }
}
