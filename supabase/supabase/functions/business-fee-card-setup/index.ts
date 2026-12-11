// Supabase Edge Function — business-fee-card-setup
//
// MESITA-6648: Business › Payments, "Add a card" on the Mesita fee row. The
// owner saves the card Mesita charges once a month for its 10% on bids: a
// Stripe Checkout page in setup mode on Mesita's own account (no money moves).
// Stripe sends the owner back to return_url with fee_card_session=<id>, which
// business-fee-card-sync stores. The owner and Mesita staff only.
//
// Body: { place_id: uuid, return_url: string }
// Response: { ok: true, url: string }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { readPlaces } from "../_shared/places/place-read.ts";
import { ensureFeeCustomer, startCardSetup } from "../_shared/wallet/bid-fee.ts";
import {
  isAllowedReturnUrl,
  paymentsLivemode,
  paymentsStripeKey,
  stripeClient,
  StripeError,
} from "../_shared/integrations/stripe/stripe.ts";
import { errorMessage } from "../_shared/core/errors.ts";

serveJson("business-fee-card-setup", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await flagOn(admin, "bid_fee_charge"))) return json({ ok: false, code: "not_available" }, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, return_url: returnUrl } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return json({ ok: false, error: "return_url is not a Mesita address" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "stripe_off", error: "Stripe isn't set up on this server" }, 503);
  const { data: place, error } = await readPlaces(admin, "name").eq("id", placeId).maybeSingle();
  if (error || !place) return json({ ok: false, error: "place not found" }, 404);

  const stripe = stripeClient(key);
  try {
    const customer = await ensureFeeCustomer({ admin, stripe, livemode: paymentsLivemode() }, placeId, String(place.name ?? ""), user.id);
    const url = await startCardSetup({ stripe }, customer, placeId, returnUrl);
    return json({ ok: true, url });
  } catch (err) {
    console.error(`[business-fee-card-setup] ${placeId}: ${errorMessage(err)}`);
    if (err instanceof StripeError) {
      return json({ ok: false, code: "stripe", error: "Stripe couldn't open the card page right now." }, 502);
    }
    throw err;
  }
});
