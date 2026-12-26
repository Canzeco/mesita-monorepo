// Supabase Edge Function — business-bid-accept
//
// MESITA-6542 (Bids 1): the place's owner accepts a guest's bid, by hand
// (never automatic). Behind the `bids` flag: off, 404 not_available. The
// owner, an editor or Mesita staff (canEdit, MESITA-6944); a viewer gets 403.
//
// The order (Bids 0, MESITA-6541; _shared/wallet/bid-accept.ts acceptBid):
//   1. the place's Stripe account is charging (409 needs_stripe);
//   2. wallet_bid_accept_open, under the bid's row lock: the bid is live,
//      before its time and was sent to this place; the bonus is read now
//      (50% falling 1 point every 2 minutes, never under 20%), in whole pesos;
//      the purchase row opens only if the place's credit lines have room for
//      the full credit, paid amount + bonus (409 place_cap); the bid reads
//      accepting, so every other place reads "Taken by another place";
//   3. the guest's saved card is charged OFF-SESSION on the place's account
//      (_shared/wallet/bid-charge.ts, idempotency key
//      bid-accept-pi:<purchase>);
//   4. only after the charge succeeded the bid reads accepted and the
//      credit is written: what was paid at once, the bonus 1 hour later.
//      A declined charge sets the bid to failed and the place reads "The
//      guest's card was declined. This bid is closed." A refusal by the
//      place's own Stripe account (not a card error) puts the bid back to
//      live for every place (409 needs_stripe), and so does Mesita's own
//      abort before confirming (409 try_again) (MESITA-6591,
//      wallet_bid_accept_release). No place ever reads a win that was not
//      paid. A charge still processing answers 202 with
//      no win; the minute cron (wallet_bids_expire) settles the bid.
// The same place pressing Accept again replays: one PaymentIntent, one win.
//
// Body: { place_id: uuid, bid_id: uuid }
// Response: 200 { ok: true, status: "accepted", bid: { …, bonus_bps,
//   bonus_cents, credit_cents, place_cents } } · 202 { ok: true, status:
//   "processing" }
// Refusals: 400 invalid · 401 · 403 viewer_only ("Viewers can't accept a
//   bid.": owners and editors accept, MESITA-6944) | google_only ·
//   404 not_found | not_available · 409 needs_stripe | taken | expired |
//   cancelled | failed | place_cap | guest_cap | card_declined | try_again |
//   in_progress ·
//   503 payments not configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { acceptBid, VIEWER_REFUSED_LINE } from "../_shared/wallet/bid-accept.ts";

serveJson("business-bid-accept", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, bid_id: bidId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);
  if (!isUuid(bidId)) return json({ ok: false, code: "invalid", error: "bid_id must be a uuid" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused(VIEWER_REFUSED_LINE);

  return await acceptBid(admin, placeId, bidId);
});
