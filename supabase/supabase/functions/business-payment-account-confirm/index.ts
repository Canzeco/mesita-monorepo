// Supabase Edge Function — business-payment-account-confirm
//
// MESITA-7108: Business › Payments, "Keep this account". After a place changes
// hands, card sales pause until the new owner keeps the connected Stripe
// account (this door) or connects another (business-payment-onboarding-start
// with `replace`). The owner, or Mesita staff for them.
//
// Body: { place_id: uuid }
// Response: { ok: true }
// Errors: 409 { ok: false, code: "no_account", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessPlace } from "../_shared/business/place-door.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { confirmPaymentAccount } from "../_shared/business/connect-onboarding.ts";

serveJson("business-payment-account-confirm", async (req) => {
  const ctx = await requireBusinessPlace(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, placeId } = ctx;

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);
  return await confirmPaymentAccount(admin, { placeId, user, role: access.role });
});
