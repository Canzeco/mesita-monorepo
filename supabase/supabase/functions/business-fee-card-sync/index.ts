// Supabase Edge Function — business-fee-card-sync
//
// MESITA-6648: the owner is back from the card page (business-fee-card-setup):
// web lands on Payments with fee_card=saved, the phone's browser closes.
// Stores the newest card on the place's customer as its card for Mesita's
// fee on bids, and tries a failed or no_card fee charge again at once, so a
// paused place takes bids as soon as it pays. A pending charge is the cron's
// (it may be processing at Stripe) and is never touched here; the new
// attempt is taken by a guarded attempts write, so racing the cron charges
// at most once (MESITA-6666). The owner and Mesita staff only.
//
// Body: { place_id: uuid }
// Response: { ok: true, charge: "paid" | "failed" | "no_card" | "pending" | null, bid_fee: BidFeeView }
//   (bid_fee is the Payments row as it stands now, so the screen redraws it)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { bidFeeViewOf, retryAfterCard, saveNewestCard } from "../_shared/wallet/bid-fee.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient, StripeError } from "../_shared/integrations/stripe/stripe.ts";
import { errorMessage } from "../_shared/core/errors.ts";

serveJson("business-fee-card-sync", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await flagOn(admin, "bid_fee_charge"))) return json({ ok: false, code: "not_available" }, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "stripe_off", error: "Stripe isn't set up on this server" }, 503);
  const stripe = stripeClient(key);
  const livemode = paymentsLivemode();
  try {
    const saved = await saveNewestCard({ admin, stripe, livemode }, placeId);
    const charge = typeof saved === "string" ? null : await retryAfterCard({ admin, stripe, livemode, now: () => new Date() }, placeId);
    const { data, error } = await admin.rpc("place_bid_fee_summary", { p_place_id: placeId, p_livemode: livemode });
    if (error) throw new Error(`place_bid_fee_summary: ${error.message}`);
    return json({ ok: true, charge, bid_fee: bidFeeViewOf(data) });
  } catch (err) {
    console.error(`[business-fee-card-sync] ${placeId}: ${errorMessage(err)}`);
    if (err instanceof StripeError) {
      return json({ ok: false, code: "stripe", error: "Stripe couldn't save the card right now." }, 502);
    }
    throw err;
  }
});
