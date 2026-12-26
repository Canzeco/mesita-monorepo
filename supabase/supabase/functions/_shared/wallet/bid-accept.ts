// BIDS (MESITA-6542): business-bid-accept's body (the place presses Accept)
// and the lines a place reads when an Accept does not win. Split out of
// bids.ts (MESITA-7035).

import { placesAwaitingSignature } from "./voucher-limit.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { ownCard } from "../bills/tab-card.ts";
import { readCustomer } from "../consumers/stripe-customer.ts";
import { readAccount } from "../business/payments.ts";
import { stripeStateOf } from "../business/payments-stripe-state.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient, type StripeCall } from "../integrations/stripe/stripe.ts";
import { readMoneyConfig } from "./money-config.ts";
import { purchaseStore, type PurchaseStore } from "./purchase-pi.ts";
import { chargeBidPurchase } from "./bid-charge.ts";
import { sendBidEndedPush } from "./bid-guest-push.ts";
import { runInBackground } from "../core/background.ts";
import { readVoucherPlace } from "./wallet.ts";
import { bidPlaceCents, bidView, NOT_AVAILABLE, readBid } from "./bid-view.ts";

/** What a place reads when another place won the bid first. */
export const TAKEN_LINE = "Taken by another place";

/** What a place reads when its Accept's charge failed (Bids 0, Q4;
 *  MESITA-7662: only its own Accept ends, the bid stays open for the others). */
const DECLINED_LINE = "The guest's card was declined. Nothing was charged, and this bid is closed for your place.";

/** What a place reads when it presses Accept after its own Not now
 *  (MESITA-7662: Not now is final for that bid). */
const PASSED_LINE = "You passed on this bid.";

/** What a place reads when its own Stripe account is not ready to charge:
 *  before an Accept, and when its account refused the charge (MESITA-6591). */
const NEEDS_STRIPE_LINE = "Finish connecting Stripe before accepting bids.";

/** What a place reads when Mesita stopped its Accept before any charge
 *  (MESITA-6591: pi_write, fee_moved, or a refusal it can no longer name).
 *  The bid stays open for every place. */
const RETRY_LINE = "This Accept didn't go through and nothing was charged. The bid is still open: try again.";

/** What a viewer reads from business-bid-accept and business-bid-decline:
 *  403 viewer_only. Owners and editors accept (MESITA-6944); a viewer reads
 *  the list but never accepts, and the apps grey Accept by the same rule. */
export const VIEWER_REFUSED_LINE = "Viewers can't accept a bid.";

/** What business-bid-accept needs besides the database: Stripe and the clock
 *  (the tests pass their own). */
export type AcceptDeps = { stripe?: StripeCall | null; livemode?: boolean; nowMs?: number; store?: PurchaseStore };

/** business-bid-accept's body: the place presses Accept. The bid's lock, the
 *  place's room and the purchase row first (wallet_bid_accept_open), then the
 *  off-session charge (bid-charge.ts); the win is written only after the
 *  charge succeeded (wallet_bid_accept_close). */
export async function acceptBid(admin: SupabaseClient, placeId: string, bidId: string, deps: AcceptDeps = {}): Promise<Response> {
  if (!(await flagOn(admin, "bids"))) return json(NOT_AVAILABLE, 404);
  // MESITA-6588: the money kill switch stops an Accept as it stops a Send;
  // an Accept charges the guest's card for credit.
  const money = await readMoneyConfig(admin);
  if (money.buying_paused) return json({ ok: false, code: "paused", error: "Buying credits is paused for now." }, 409);
  const livemode = deps.livemode ?? paymentsLivemode();
  const key = paymentsStripeKey();
  const stripe = deps.stripe ?? (key ? stripeClient(key) : null);
  if (!stripe) return json({ ok: false, error: "Payments are not available right now" }, 503);
  const nowMs = deps.nowMs ?? Date.now();

  const bid = await readBid(admin, bidId);
  if (!bid) return json({ ok: false, code: "not_found", error: "Bid not found" }, 404);
  if (bid.livemode !== livemode) return json({ ok: false, code: "not_found", error: "Bid not found" }, 404);
  const account = await readAccount(admin, placeId);
  if (!account || stripeStateOf(account, livemode) !== "charging") {
    return json({ ok: false, code: "needs_stripe", error: NEEDS_STRIPE_LINE }, 409);
  }

  // A signature on the Commerce account is missing: a new owner's (MESITA-7108)
  // or the guarantor's (MESITA-7125). The purchase's own lock refuses it too,
  // as place_cap.
  if ((await placesAwaitingSignature(admin, [placeId])).has(placeId)) {
    return json({ ok: false, code: "needs_agreement", error: "A signature on the Commerce account is missing. The owner finishes it in Payments first." }, 409);
  }

  const { data, error } = await admin.rpc("wallet_bid_accept_open", {
    p_bid_id: bidId,
    p_place_id: placeId,
    p_stripe_account_id: account.stripe_account_id,
  });
  if (error) throw new Error(`wallet_bid_accept_open: ${error.message}`);
  const open = data as {
    ok: boolean;
    code?: string;
    status?: string;
    purchase_id?: string;
    consumer_id?: string;
    card_pm_id?: string;
    currency?: string;
  };
  if (!open.ok) return acceptRefusal(open.code ?? "unknown");

  const store = deps.store ?? purchaseStore(admin);
  const purchaseId = open.purchase_id as string;
  type Moved = { ok?: boolean; code?: string; status?: string } | null;
  // MESITA-6591: the close names this press's purchase, so a stale press
  // never ends a bid that went back to live and was taken on another
  // purchase (by another place, or this one again).
  const close = async (outcome: "accepted" | "failed", code?: string): Promise<Moved> => {
    const { data: closed, error: closeErr } = await admin.rpc("wallet_bid_accept_close", {
      p_bid_id: bidId,
      p_outcome: outcome,
      p_code: code ?? null,
      p_purchase_id: purchaseId,
    });
    if (closeErr) throw new Error(`wallet_bid_accept_close: ${closeErr.message}`);
    return closed as Moved;
  };
  /** The line for a press whose purchase the bid no longer names: the bid
   *  moved on without it (released place-side, then live, taken or ended).
   *  `live` answers the caller's place-side line. */
  const movedOn = async (line: Response) => {
    const now = await readBid(admin, bidId);
    switch (now?.status) {
      case "live":
        return line;
      case "expired":
      case "cancelled":
      case "failed":
        return acceptRefusal(now.status);
      case "accepting":
      case "accepted":
        return now.accepted_place_id === placeId
          ? json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409)
          : acceptRefusal("taken");
      default:
        return json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409);
    }
  };
  const retry = () => json({ ok: false, code: "try_again", error: RETRY_LINE }, 409);
  const won = async () => {
    const closed = await close("accepted");
    if (closed && closed.ok === false && closed.code === "not_accepting") {
      console.error("[business-bid-accept]", JSON.stringify({ outcome: "paid_moved_on", bid_id: bidId, place_id: placeId, purchase_id: purchaseId }));
      return await movedOn(retry());
    }
    const after = await readBid(admin, bidId);
    console.log("[business-bid-accept]", JSON.stringify({ outcome: "accepted", bid_id: bidId, place_id: placeId, purchase_id: purchaseId }));
    return json({ ok: true, status: "accepted", bid: after ? { ...bidView(after, nowMs, placeId), place_cents: bidPlaceCents(after.amount_cents) } : null });
  };
  const lost = async (code: string) => {
    const closed = await close("failed", code);
    if (closed && closed.ok === false && closed.code === "not_accepting") {
      console.log("[business-bid-accept]", JSON.stringify({ outcome: "moved_on", bid_id: bidId, place_id: placeId, code }));
      return await movedOn(retry());
    }
    // MESITA-7662: `live` means the bid went back to the other places; only
    // a bid that ended `failed` tells the guest.
    console.log("[business-bid-accept]", JSON.stringify({ outcome: "card_declined", bid_id: bidId, place_id: placeId, code, bid_status: closed?.status ?? null }));
    // MESITA-6767: the guest hears it now (the row is the close's own,
    // written by trigger); the minute cron is the net.
    if (closed?.ok && closed.status === "failed") runInBackground(sendBidEndedPush(admin, bidId));
    return json({ ok: false, code: "card_declined", error: DECLINED_LINE }, 409);
  };
  /** MESITA-6591: a place-side refusal ends this place's Accept, not the
   *  bid: wallet_bid_accept_release puts it back to live for every place
   *  (only while the purchase was released place-side). Answers the
   *  release's own reply. */
  const release = async (code: string): Promise<Moved> => {
    const { data: rel, error: relErr } = await admin.rpc("wallet_bid_accept_release", { p_bid_id: bidId, p_place_id: placeId });
    if (relErr) throw new Error(`wallet_bid_accept_release: ${relErr.message}`);
    const answer = rel as Moved;
    console.log("[business-bid-accept]", JSON.stringify({ outcome: answer?.ok ? "place_refused" : "release_refused", bid_id: bidId, place_id: placeId, code, release: answer?.code ?? null }));
    return answer;
  };
  if (open.status === "accepted") return await won();

  const place = await readVoucherPlace(admin, placeId);
  const charge = await chargeBidPurchase(store, stripe, {
    purchaseId,
    bidId,
    // MESITA-6590: the saved card is checked on a first charge only, inside
    // chargeBidPurchase. A replay whose row names a PaymentIntent reads that
    // charge on Stripe, so a card removed after it was charged never closes
    // a paid bid as declined.
    guestCustomer: async () => {
      const customer = await readCustomer(admin, open.consumer_id as string, livemode);
      return customer && (await ownCard(stripe, customer, open.card_pm_id as string)) ? customer : null;
    },
    platformPm: open.card_pm_id as string,
    // MESITA-6773: the bid's own currency (its places'), never a constant.
    currency: (open.currency ?? bid.currency).toLowerCase(),
    placeId,
    placeName: place.ok ? place.place?.name ?? null : null,
    consumerId: open.consumer_id as string,
    nowMs,
    collectFee: money.collect_fee,
  });
  switch (charge.outcome) {
    case "succeeded":
      return await won();
    case "failed": {
      // A replay of a row an earlier press released place-side reads as
      // `purchase_failed`: the release decides (it applies only to a row
      // released `bid_place:*`), else the bid fails as before.
      // A bid this place no longer holds (released place-side by a twin
      // press or the cron, then live, taken or ended) is never failed by
      // this press: it reads where the bid stands.
      if (charge.code === "purchase_failed") {
        const rel = await release(charge.code);
        if (rel?.ok) return retry();
        if (rel?.code === "not_accepting") return await movedOn(retry());
      }
      return await lost(charge.code);
    }
    case "place_refused": {
      const line = charge.code === "pi_write" || charge.code === "fee_moved"
        ? retry()
        : json({ ok: false, code: "needs_stripe", error: NEEDS_STRIPE_LINE }, 409);
      const rel = await release(charge.code);
      if (rel?.ok) return line;
      // The cron (or a twin press) released the bid first: live again, so the
      // place still reads about its own Stripe.
      if (rel?.code === "not_accepting") return await movedOn(line);
      // Not released: a twin press named a PaymentIntent on the row meanwhile
      // (the release fails only an uncharged row); that press decides.
      return json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409);
    }
    case "processing":
      // The bank has not answered yet: no win is shown; the minute cron
      // settles the bid once the purchase settles.
      return json({ ok: true, status: "processing", error: "The guest's payment is still going through." }, 202);
    case "in_progress":
      return json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409);
  }
}

/** The refusal a place reads for each wallet_bid_accept_open code. Pure. */
export function acceptRefusal(code: string): Response {
  switch (code) {
    case "not_found":
      return json({ ok: false, code, error: "Bid not found" }, 404);
    case "taken":
      return json({ ok: false, code, error: TAKEN_LINE }, 409);
    case "expired":
      return json({ ok: false, code, error: "This bid expired." }, 409);
    case "cancelled":
      return json({ ok: false, code, error: "The guest cancelled this bid." }, 409);
    case "failed":
      return json({ ok: false, code, error: "This bid ended." }, 409);
    // MESITA-7662: this place already answered this bid.
    case "passed":
      return json({ ok: false, code, error: PASSED_LINE }, 409);
    case "card_declined":
      return json({ ok: false, code, error: DECLINED_LINE }, 409);
    case "place_cap":
      return json({ ok: false, code, error: "Your Prepaid capacity has no room for this bid right now." }, 409);
    // MESITA-7247: the guest is at their own limit here; the bid stays live.
    case "guest_cap":
      return json({ ok: false, code, error: "This guest can't hold more credit at your place right now." }, 409);
    case "place_off":
      return json({ ok: false, code, error: "This place can't accept bids right now." }, 409);
    case "no_account":
    case "currency_mismatch":
      return json({ ok: false, code, error: "This place can't accept this bid." }, 409);
    default:
      return json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409);
  }
}

/** business-bid-decline's body (MESITA-7662): the place answers Not now.
 *  Final for that place on that bid; nothing is charged, and when no place
 *  is left the bid ends at once (wallet_bid_decline). */
export async function declineBid(admin: SupabaseClient, placeId: string, bidId: string, byUserId: string | null): Promise<Response> {
  if (!(await flagOn(admin, "bids"))) return json(NOT_AVAILABLE, 404);
  const bid = await readBid(admin, bidId);
  if (!bid || bid.livemode !== paymentsLivemode()) return json({ ok: false, code: "not_found", error: "Bid not found" }, 404);
  const { data, error } = await admin.rpc("wallet_bid_decline", { p_bid_id: bidId, p_place_id: placeId, p_by: byUserId });
  if (error) throw new Error(`wallet_bid_decline: ${error.message}`);
  const res = data as { ok: boolean; code?: string; status?: string; bid_status?: string };
  if (!res.ok) return acceptRefusal(res.code ?? "unknown");
  console.log("[business-bid-decline]", JSON.stringify({ outcome: "not_now", bid_id: bidId, place_id: placeId, bid_status: res.bid_status ?? null }));
  return json({ ok: true, status: "not_now" });
}
