// Supabase Edge Function — business-payment-onboarding-start
//
// MESITA-3296: Business › Payments, "Connect Stripe". Creates the place's
// Stripe Connect account if it has none (the posture is _shared/business/payments.ts's
// header: the place is the merchant of record and pays Stripe, Stripe bears
// losses, Mesita never holds the money; the create params are
// _shared/business/payments-connect.ts) and answers a Stripe-hosted onboarding link.
// Calling it again on an account still onboarding answers a fresh link. The
// owner and Mesita staff only: the account is the place's own Stripe
// relationship. Test mode until Pato flips PAYMENTS_STRIPE_MODE; agents never do.
//
// No charge is made here, ever: this is the account layer only.
//
// MESITA-7108: `replace: true` connects another account. The current one keeps
// selling until the new one can take cards; then they swap and the old one is
// archived. A new owner who has not confirmed the connected account is refused
// (409 confirm_stripe) without it: its setup is the former owner's.
//
// Body: { place_id: uuid, return_url: string, country?: MX|US, replace?: boolean }
// Response: { ok: true, url: string }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isConnectCountry } from "../_shared/business/payments-connect.ts";
import { isAllowedReturnUrl } from "../_shared/integrations/stripe/stripe.ts";
import { connectCountryFor, startPaymentOnboarding } from "../_shared/business/connect-onboarding.ts";

serveJson("business-payment-onboarding-start", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "payments");
  if (off) return off;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, return_url: returnUrl } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);
  const resolved = await connectCountryFor(admin, placeId, bodyRes.body.country);
  if (resolved instanceof Response) return resolved;
  const { country } = resolved;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return json({ ok: false, error: "return_url is not a Mesita address" }, 400);
  }
  // Permanent on the account Stripe is about to create, so checked first.
  if (!isConnectCountry(country)) return json({ ok: false, code: "invalid", error: "Stripe doesn't take accounts in this place's country yet" }, 400);

  return await startPaymentOnboarding(admin, { placeId, user, role: access.role }, { country, returnUrl, replace: bodyRes.body.replace === true });
});
