// Supabase Edge Function — business-fee-card-sync
//
// MESITA-6648: the owner is back from the card page (business-fee-card-setup)
// with fee_card_session=<id>. Stores that card as the place's card for
// Mesita's fee on bids, and tries an unpaid fee charge again at once, so a
// paused place takes bids as soon as it pays. The owner and Mesita staff only.
//
// Body: { place_id: uuid, session_id: string }
// Response: { ok: true, card: { brand, last4 }, charge: "paid" | "failed" | "no_card" | "pending" | null }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { retryAfterCard, saveCardFromSession } from "../_shared/wallet/bid-fee.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient, StripeError } from "../_shared/integrations/stripe/stripe.ts";
import { errorMessage } from "../_shared/core/errors.ts";

serveJson("business-fee-card-sync", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await flagOn(admin, "bid_fee_charge"))) return json({ ok: false, code: "not_available" }, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, session_id: sessionId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (typeof sessionId !== "string" || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
    return json({ ok: false, error: "session_id must be a Stripe Checkout session id" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "stripe_off", error: "Stripe isn't set up on this server" }, 503);
  const stripe = stripeClient(key);
  const livemode = paymentsLivemode();
  try {
    const saved = await saveCardFromSession({ admin, stripe, livemode }, placeId, sessionId);
    if (saved === "not_this_place") return json({ ok: false, code: "not_this_place", error: "That card page belongs to another place." }, 409);
    if (saved === "not_finished") return json({ ok: false, code: "not_finished", error: "The card wasn't saved. Try again." }, 409);
    const charge = await retryAfterCard({ admin, stripe, livemode, now: () => new Date() }, placeId);
    return json({ ok: true, card: { brand: saved.brand, last4: saved.last4 }, charge });
  } catch (err) {
    console.error(`[business-fee-card-sync] ${placeId}: ${errorMessage(err)}`);
    if (err instanceof StripeError) {
      return json({ ok: false, code: "stripe", error: "Stripe couldn't save the card right now." }, 502);
    }
    throw err;
  }
});
